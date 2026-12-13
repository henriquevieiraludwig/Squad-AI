import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../api.js';
import { PROVIDERS, PROVIDER_BY_ID, connectionFor, defaultMode } from '../../../shared/catalog.js';
import { IconChat } from '../../components/Icons.jsx';
import { can } from '../../auth.jsx';
import { ehProprietario } from './perfil.js';
import { podeAbrir } from './menu.js';
import { PageHead, SearchInput, FilterChips, Monogram, ErrorState, LoadingRows, AGENT_STATUS, formatDate } from './common.jsx';
import AgentAvatar from '../../components/AgentAvatar.jsx';
import CreateAgentDialog from '../../components/CreateAgentDialog.jsx';
import AgentMemory from '../../components/AgentMemory.jsx';
import SkillsPanel from '../../components/SkillsPanel.jsx';

const MODE_OPTIONS = [
  { value: 'off', label: 'Desligada' },
  { value: 'approval', label: 'Pede aprovação' },
  { value: 'auto', label: 'Automática' },
];

export default function AgentDetail({ user, notify, refreshSummary }) {
  // Na EC11 só o proprietário mexe nas ferramentas e na memória do gestor; no cliente, quem tem 'configurar'.
  const editable = can(user, 'configurar') && (!user?.isStudio || ehProprietario(user));
  // Treinar (editar instruções, skills) é só dos proprietários da EC11; o dono do cliente ajusta ferramentas e memória.
  const podeTreinar = ehProprietario(user);
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(null);
  const [query, setQuery] = useState('');
  const [view, setView] = useState('conectadas');
  const [editOpen, setEditOpen] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const [agent, integ] = await Promise.all([api(`/agents/${id}`), api('/integrations')]);
      setData(agent);
      setCatalog(integ);
    } catch (err) {
      setError(err.message);
    }
  }, [id]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const connected = useMemo(() => new Set((catalog?.providers || []).filter((p) => p.connected && !p.via).map((p) => p.id)), [catalog]);

  async function setMode(action, mode) {
    setSaving(action.id);
    try {
      const { tools } = await api(`/agents/${id}/tools`, { method: 'PUT', body: { actionId: action.id, mode } });
      setData((d) => ({ ...d, tools }));
      refreshSummary();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(null);
    }
  }

  async function setChannel(provider, take) {
    try {
      await api(`/channels/${provider}`, { method: 'PUT', body: { agentId: take ? Number(id) : null } });
      await load();
      notify(take ? `${data.agent.name} agora responde no ${PROVIDER_BY_ID[provider].name}.` : 'O canal ficou sem agente.');
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data || !catalog)
    return (
      <>
        <div className="skeleton" style={{ height: 72, marginBottom: 24 }} />
        <LoadingRows rows={4} />
      </>
    );

  const { agent, tools, processes = [] } = data;
  // Gestor liberado pela EC11: o cliente usa; instruções, skills, processos e ferramentas ficam com a EC11.
  const managed = Boolean(agent.managedByEc11);
  const st = AGENT_STATUS[agent.status] || { label: agent.status, cls: 'pill-neutral' };
  const q = query.trim().toLowerCase();
  const enabledCount = Object.keys(tools).length;

  // Ações agrupadas pela plataforma que guarda a conexão.
  const groups = PROVIDERS.filter((p) => !p.via)
    .map((p) => ({
      provider: p,
      isConnected: connected.has(p.id),
      actions: catalog.actions.filter((a) => connectionFor(a.provider) === p.id && (!q || `${a.label} ${a.service}`.toLowerCase().includes(q))),
    }))
    .filter((g) => g.actions.length && (view === 'todas' || (view === 'conectadas' ? g.isConnected : g.actions.some((a) => tools[a.id]))));

  const channelProviders = catalog.providers.filter((p) => p.channel);

  return (
    <>
      <PageHead
        back={{ to: '/app/agentes', label: 'Gestores' }}
        title={agent.name}
        lede={managed ? 'Gestor treinado pela EC11. As instruções, as skills e os processos são mantidos pela EC11; a sua empresa usa.' : agent.roleDescription || 'Sem descrição da função ainda.'}
      >
        {podeTreinar && !managed && (
          <button type="button" className="btn btn-secondary" onClick={() => setEditOpen(true)}>
            Editar agente
          </button>
        )}
        <Link to={`/app/testar?agente=${agent.id}`} className="btn btn-primary">
          <IconChat size={18} />
          {managed ? 'Conversar' : 'Testar conversa'}
        </Link>
      </PageHead>
      {podeTreinar && !managed && (
        <CreateAgentDialog
          open={editOpen}
          agent={agent}
          areas={data.areas || [agent.area]}
          onClose={() => setEditOpen(false)}
          onSaved={(updated) => {
            setData((d) => ({ ...d, agent: { ...d.agent, ...updated } }));
            setEditOpen(false);
            notify('Agente atualizado.');
            refreshSummary?.();
          }}
        />
      )}
      <p className="meta-line">
        <span className={`pill ${st.cls}`}>{st.label}</span>
        <span>{agent.area}</span>
        <span>{managed ? 'Liberado' : 'Criado'} em {formatDate(agent.createdAt)}</span>
        {!managed && <span className="tabular">{enabledCount} ações liberadas</span>}
      </p>

      <section className="panel" aria-labelledby="avatar-title">
        <div className="panel-head">
          <div>
            <h2 id="avatar-title">Ícone</h2>
            <p className="panel-sub">Aparece na lista de agentes e nas conversas.</p>
          </div>
        </div>
        <div className="avatar-edit">
          <AgentAvatar name={agent.name} area={agent.area} gestor={agent.gestor} size={64} />
          <p className="muted">No PENN App cada gestor é um ícone e um nome, sem rostos. O ícone segue a área do agente.</p>
        </div>
      </section>

      {!managed && (
        <>
      <section className="panel" aria-labelledby="know-title">
        <div className="panel-head">
          <div>
            <h2 id="know-title">O que este agente sabe</h2>
            <p className="panel-sub">Todo o Contexto da empresa, mais os processos abaixo.</p>
          </div>
          {podeAbrir(user, '/app/processos') && (
            <Link to="/app/processos" className="link">
              Gerenciar processos
            </Link>
          )}
        </div>
        {processes.length ? (
          <ul className="tags">
            {processes.map((p) => (
              <li key={p.id}>{p.title}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nenhum processo ainda. Mapeie o primeiro em Processos para o agente seguir as etapas da empresa.</p>
        )}
      </section>

      <AgentMemory agentId={agent.id} editable={editable} notify={notify} />

      <section className="panel" aria-labelledby="tools-title">
        <div className="panel-head">
          <div>
            <h2 id="tools-title">Ferramentas</h2>
            <p className="panel-sub">
              {editable
                ? 'Consultas costumam rodar sozinhas. Envios em nome da empresa devem pedir aprovação.'
                : 'Só administradores podem mudar as ferramentas deste agente.'}
            </p>
          </div>
        </div>
        <div className="toolbar toolbar-in-panel">
          <SearchInput id="tool-search" label="Buscar ações" value={query} onChange={setQuery} placeholder="Buscar ação, como e-mail ou agenda" />
          <FilterChips
            label="Mostrar"
            value={view}
            onChange={setView}
            options={[
              { value: 'conectadas', label: 'Plataformas conectadas' },
              { value: 'liberadas', label: 'Só liberadas', count: enabledCount },
              { value: 'todas', label: 'Todas' },
            ]}
          />
        </div>

        {groups.length === 0 && (
          <div className="empty">
            <h3>{view === 'conectadas' ? 'Nenhuma plataforma conectada ainda' : 'Nenhuma ação encontrada'}</h3>
            <p>
              {view === 'conectadas'
                ? 'Conecte o Microsoft 365, o Google Workspace ou um canal para liberar ações a este agente.'
                : 'Ajuste a busca ou o filtro.'}
            </p>
            {view === 'conectadas' && (
              <Link to="/app/integracoes" className="btn btn-secondary">
                Ver integrações
              </Link>
            )}
          </div>
        )}

        {groups.map(({ provider, isConnected, actions }) => (
          <div key={provider.id} className="tool-group">
            <div className="tool-group-head">
              <Monogram letter={provider.monogram} size={32} />
              <h3>{provider.name}</h3>
              {isConnected ? (
                <span className="pill pill-ok">Conectado</span>
              ) : (
                <Link to="/app/integracoes" className="link">
                  Conectar para liberar
                </Link>
              )}
            </div>
            <ul className="tool-list">
              {actions.map((a) => {
                const mode = tools[a.id] || 'off';
                return (
                  <li key={a.id} className={`tool ${isConnected ? '' : 'is-disabled'}`}>
                    <div className="tool-info">
                      <strong>{a.label}</strong>
                      <span>
                        {a.service}. <span className={a.risk === 'read' ? 'risk-read' : 'risk-write'}>{a.risk === 'read' ? 'Consulta' : 'Executa em nome da empresa'}</span>
                      </span>
                    </div>
                    <div className="segmented" role="radiogroup" aria-label={`Modo de ${a.label}`}>
                      {MODE_OPTIONS.map((o) => (
                        <label key={o.value} className={mode === o.value ? 'is-on' : ''}>
                          <input
                            type="radio"
                            name={`mode-${a.id}`}
                            value={o.value}
                            checked={mode === o.value}
                            disabled={!editable || !isConnected || saving === a.id}
                            onChange={() => setMode(a, o.value)}
                          />
                          {o.label}
                        </label>
                      ))}
                    </div>
                    {mode === 'off' && isConnected && editable && (
                      <button type="button" className="tool-suggest" onClick={() => setMode(a, defaultMode(a))} disabled={saving === a.id}>
                        Ligar com o modo recomendado
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>

        </>
      )}
      {podeTreinar && <SkillsPanel agentId={agent.id} notify={notify} />}

      <section className="panel" aria-labelledby="channels-title">
        <div className="panel-head">
          <div>
            <h2 id="channels-title">Canais de atendimento</h2>
            <p className="panel-sub">Em cada canal, um agente responde as mensagens que chegam.</p>
          </div>
        </div>
        <ul className="channel-list">
          {channelProviders.map((p) => {
            const mine = p.routeAgentId === agent.id;
            const other = p.routeAgentId && !mine ? catalog.agents.find((x) => x.id === p.routeAgentId) : null;
            return (
              <li key={p.id} className="channel">
                <Monogram letter={p.monogram} size={36} />
                <div className="channel-info">
                  <strong>{p.name}</strong>
                  <span>
                    {!p.connected
                      ? 'Canal não conectado.'
                      : mine
                        ? `Este agente responde em ${p.accountLabel}.`
                        : other
                          ? `Hoje quem responde é ${other.name}.`
                          : 'Conectado, sem agente respondendo.'}
                  </span>
                </div>
                {!editable ? null : !p.connected ? (
                  <Link to="/app/integracoes" className="btn btn-secondary btn-sm">
                    Conectar
                  </Link>
                ) : mine ? (
                  <button className="btn btn-secondary btn-sm" onClick={() => setChannel(p.id, false)}>
                    Parar de responder
                  </button>
                ) : (
                  <button className="btn btn-dark btn-sm" onClick={() => setChannel(p.id, true)}>
                    Responder neste canal
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
