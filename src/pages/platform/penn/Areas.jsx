// Arquitetura dos três andares: lista de áreas, a tela única de área (5 abas), a Sala do Dono e o
// Conselho Consultivo (bloqueado nesta fase). Indicador sem fonte aparece como "Aguardando fonte".
import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, useParams } from 'react-router-dom';
import { api } from '../../../api.js';
import { EmptyState, ErrorState, LoadingRows, PageHead, formatDate } from '../common.jsx';
import { IconLock } from '../../../components/Icons.jsx';
import { Pill } from './ui.jsx';
import Financeiro from './Financeiro.jsx';
import Plano from './Plano.jsx';
import TestChat from '../TestChat.jsx';

const ABAS = [
  { id: 'bi', label: 'BI' },
  { id: 'acoes', label: 'Ações' },
  { id: 'planos', label: 'Planos' },
  { id: 'pessoas', label: 'Pessoas e Agentes' },
  { id: 'config', label: 'Configurações', agir: true },
];
const ESTADOS = ['Entrada', 'Agenda', 'Lembrete', 'Execução', 'Validação', 'Fechamento'];
const ACESSO = { agir: 'Você responde por esta área', registros: 'Suas tarefas nesta área', indicadores: 'Só indicadores', nada: 'Sem acesso' };

function useAreas() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api('/areas').then(setD).catch((e) => setError(e.message));
  }, []);
  return { d, error };
}

export function KpiCard({ k }) {
  const sem = k.estado !== 'ok';
  return (
    <div className={`rkpi ${sem ? 'tone-none' : ''}`}>
      <span>{k.label}</span>
      <b>{sem ? '—' : Number(k.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</b>
      <small>{sem ? 'Aguardando fonte' : k.origem?.rotulo || 'Fonte registrada'}</small>
    </div>
  );
}

function AreaCard({ a }) {
  const bloqueada = !a.contratada;
  return (
    <li>
      <Link to={`/app/area/${a.id}/bi`} className={`area-card ${bloqueada ? 'is-locked' : ''}`}>
        <span className="area-card-head">
          <strong>{a.label}</strong>
          {bloqueada ? (
            <Pill tone="neutral">Bloqueada</Pill>
          ) : (
            <Pill tone="ok">Ativa</Pill>
          )}
        </span>
        <span className="muted">{a.valor}</span>
        {!bloqueada && <small className="muted">{ACESSO[a.acesso]}</small>}
      </Link>
    </li>
  );
}

export function AreasLista() {
  const { d, error } = useAreas();
  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />;
  if (!d) return <LoadingRows rows={4} />;
  const visiveis = d.areas.filter((a) => !a.contratada || a.acesso !== 'nada');
  return (
    <>
      <PageHead title="Áreas" lede='Cada área tem a mesma tela: indicadores, ações, planos, pessoas e agentes, configurações. Indicador sem fonte de dados aparece como "Aguardando fonte".' />
      <ul className="area-grid">
        {visiveis.map((a) => (
          <AreaCard key={a.id} a={a} />
        ))}
      </ul>
    </>
  );
}

function Bloqueada({ area }) {
  return (
    <EmptyState title={`${area.label} ainda não foi contratada`} text={area.valor} icon={<IconLock />}>
      <ul className="area-entregas">
        {area.entregas.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
      <p className="muted">Para liberar esta área, fale com a EC11.</p>
    </EmptyState>
  );
}

function AbaBI({ area }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api(`/areas/${area.id}/bi`).then(setD).catch((e) => setError(e.message));
  }, [area.id]);
  if (error) return <ErrorState message={error} />;
  if (!d) return <LoadingRows rows={2} />;
  return (
    <>
      {area.id === 'financeiro' && area.acesso !== 'indicadores' ? (
        <Financeiro embedded />
      ) : (
        <section className="panel">
          <div className="panel-head">
            <h2>Indicadores obrigatórios</h2>
          </div>
          <p className="muted">Definidos pela EC11 para toda empresa. Sem fonte de dados ligada, nenhum número é mostrado.</p>
          <div className="rkpis">
            {d.indicadores.map((k) => (
              <KpiCard key={k.id} k={k} />
            ))}
          </div>
        </section>
      )}
      {d.livres.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2>Indicadores da empresa</h2>
          </div>
          <div className="rkpis">
            {d.livres.map((k) => (
              <KpiCard key={k.id} k={k} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function AbaAcoes({ area }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api(`/areas/${area.id}/acoes`).then(setD).catch((e) => setError(e.message));
  }, [area.id]);
  if (error) return <ErrorState message={error} />;
  if (!d) return <LoadingRows rows={3} />;
  if (!d.tasks.length) return <EmptyState title="Nenhuma ação nesta área" text="Tarefas criadas com esta área (no plano de ação, no Conselho ou pelos gestores) aparecem aqui." />;
  return (
    <div className="ptable-wrap">
      <table className="ptable">
        <thead>
          <tr>
            <th>O quê</th>
            <th>Responsável</th>
            <th>Prazo</th>
            <th>Etapa</th>
            <th>Pedida por</th>
          </tr>
        </thead>
        <tbody>
          {d.tasks.map((t) => (
            <tr key={t.id}>
              <td>{t.what}</td>
              <td>{t.responsibleName}</td>
              <td>{formatDate(t.dueDate)}</td>
              <td>{ESTADOS[t.state - 1]}</td>
              <td className="muted">{t.requestedByArea || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AbaPessoas({ area, shared }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api(`/areas/${area.id}/pessoas`).then(setD).catch((e) => setError(e.message));
  }, [area.id]);
  if (error) return <ErrorState message={error} />;
  if (!d) return <LoadingRows rows={3} />;
  const gestores = (shared.agents || []).filter((a) => d.agents.some((x) => x.id === a.id));
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>Pessoas</h2>
        </div>
        {d.people.length ? (
          <ul className="area-people">
            {d.people.map((p) => (
              <li key={p.id}>
                <strong>{p.name}</strong> <span className="muted">{p.jobTitle || ''}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Ninguém marcado nesta área ainda. Defina a área de cada pessoa em Empresa → PENN (mapa de responsáveis).</p>
        )}
      </section>
      {gestores.length > 0 ? (
        <div className="area-chat">
          <TestChat {...shared} agents={gestores} title={`Gestores de ${area.label}`} lede="Converse com os gestores desta área. Toda ação de escrita passa por aprovação." />
        </div>
      ) : (
        <p className="muted">Nenhum gestor desta área está ativo na empresa.</p>
      )}
    </>
  );
}

function AbaConfig({ area, notify }) {
  const [s, setS] = useState(null);
  const [fontes, setFontes] = useState({});
  const [livres, setLivres] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api(`/areas/${area.id}/config`)
      .then((r) => {
        setS(r.settings);
        setFontes(r.fontes || {});
        setLivres(r.settings.freeKpis);
      })
      .catch((e) => setError(e.message));
  }, [area.id]);
  if (error) return <ErrorState message={error} />;
  if (!s) return <LoadingRows rows={2} />;
  const muda = (i, campo, v) => setLivres((l) => l.map((k, j) => (j === i ? { ...k, [campo]: v } : k)));
  async function salvar(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api(`/areas/${area.id}/config`, { method: 'PUT', body: { ...s, freeKpis: livres } });
      setS(r.settings);
      setLivres(r.settings.freeKpis);
      notify?.('Configuração da área salva.');
    } catch (err) {
      notify?.(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }
  const temFontes = Object.keys(fontes).length > 0;
  return (
    <form className="panel area-config" onSubmit={salvar}>
      <label className="field">
        <span className="field-label">Rigor de prova</span>
        <select className="input" value={s.rigor} onChange={(e) => setS({ ...s, rigor: e.target.value })}>
          <option value="padrao">Padrão (régua da tarefa)</option>
          <option value="reforcado">Reforçado (sempre com evidência)</option>
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={s.evidenceRequired} onChange={(e) => setS({ ...s, evidenceRequired: e.target.checked })} /> Exigir anexo ao confirmar
      </label>
      <label className="check">
        <input type="checkbox" checked={s.alerts} onChange={(e) => setS({ ...s, alerts: e.target.checked })} /> Alertas da área
      </label>
      <fieldset className="field area-livres">
        <legend className="field-label">Indicadores próprios da empresa</legend>
        <small className="muted">
          Os obrigatórios da EC11 ({area.piso.map((p) => p.label).join(', ')}) não podem ser removidos. Um indicador próprio sem fonte aparece como "Aguardando fonte".
        </small>
        {livres.map((k, i) => (
          <div key={i} className="area-livre">
            <input className="input" aria-label="Nome do indicador" value={k.label} maxLength={60} onChange={(e) => muda(i, 'label', e.target.value)} />
            {temFontes && (
              <select className="input" aria-label="Fonte do indicador" value={k.fonte || ''} onChange={(e) => muda(i, 'fonte', e.target.value || null)}>
                <option value="">Sem fonte ainda</option>
                {Object.entries(fontes).map(([id, label]) => (
                  <option key={id} value={id}>
                    Soma de {label}
                  </option>
                ))}
              </select>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLivres((l) => l.filter((_, j) => j !== i))}>
              Remover
            </button>
          </div>
        ))}
        {livres.length < 12 && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setLivres((l) => [...l, { label: '', fonte: null }])}>
            Adicionar indicador
          </button>
        )}
      </fieldset>
      <button className="btn btn-primary" disabled={saving}>
        {saving ? 'Salvando…' : 'Salvar'}
      </button>
    </form>
  );
}

export function AreaPage(shared) {
  const { areaId, aba = 'bi' } = useParams();
  const { d, error } = useAreas();
  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />;
  if (!d) return <LoadingRows rows={4} />;
  const area = d.areas.find((a) => a.id === areaId);
  if (!area) return <Navigate to="/app/areas" replace />;
  if (!area.contratada)
    return (
      <>
        <PageHead title={area.label} back={{ to: '/app/areas', label: 'Áreas' }} />
        <Bloqueada area={area} />
      </>
    );
  if (area.acesso === 'nada') return <EmptyState title="Sem acesso a esta área" text="Fale com o dono da empresa se precisar acompanhar esta área." />;
  const abas = area.acesso === 'indicadores' ? ABAS.filter((a) => a.id === 'bi') : ABAS.filter((a) => !a.agir || (area.acesso === 'agir' && d.posicao !== 'colaborador'));
  const atual = abas.find((a) => a.id === aba) ? aba : 'bi';
  return (
    <>
      <PageHead title={area.label} lede={area.acesso === 'indicadores' ? 'Você vê só os indicadores desta área, porque ela afeta a sua.' : area.valor} back={{ to: '/app/areas', label: 'Áreas' }} />
      <nav className="subnav area-tabs" aria-label={`Abas de ${area.label}`}>
        {abas.map((a) => (
          <NavLink key={a.id} to={`/app/area/${area.id}/${a.id}`} className={() => `subnav-tab ${atual === a.id ? 'is-active' : ''}`}>
            {a.label}
          </NavLink>
        ))}
      </nav>
      {atual === 'bi' && <AbaBI area={area} />}
      {atual === 'acoes' && <AbaAcoes area={area} />}
      {atual === 'planos' && <Plano user={shared.user} notify={shared.notify} />}
      {atual === 'pessoas' && <AbaPessoas area={area} shared={shared} />}
      {atual === 'config' && <AbaConfig area={area} notify={shared.notify} />}
    </>
  );
}

// Sala do Dono: o consolidado das áreas e a conversa com o PENN (o interlocutor).
export function SalaDoDono(shared) {
  const { d, error } = useAreas();
  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />;
  if (!d) return <LoadingRows rows={4} />;
  const ativas = d.areas.filter((a) => a.contratada);
  return (
    <>
      <PageHead title="Sala do Dono" lede="Visão consolidada das áreas, os Conselhos e a conversa com o PENN.">
        <Link to="/app/sala/penn" className="btn btn-primary">
          Conversar com o PENN
        </Link>
      </PageHead>
      <section className="panel">
        <div className="panel-head">
          <h2>Áreas ativas</h2>
          <Link to="/app/areas" className="btn btn-ghost btn-sm">
            Ver todas
          </Link>
        </div>
        <ul className="area-grid">
          {ativas.map((a) => (
            <AreaCard key={a.id} a={a} />
          ))}
        </ul>
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Conselhos</h2>
        </div>
        <ul className="area-grid">
          <li>
            <Link to="/app/conselho" className="area-card">
              <strong>Conselho Fiscal</strong>
              <span className="muted">Fechamento do mês com os números conferidos contra a fonte e ata que vira tarefa.</span>
            </Link>
          </li>
          <li>
            <Link to="/app/conselho-consultivo" className="area-card is-locked">
              <strong>Conselho Consultivo</strong>
              <span className="muted">Estratégia com SWOT e PESTEL. Chega numa próxima fase.</span>
            </Link>
          </li>
        </ul>
      </section>
    </>
  );
}

export function SalaPenn(shared) {
  const penn = (shared.agents || []).find((a) => a.area === 'Interlocutor');
  return <TestChat {...shared} fixedAgent={penn || undefined} title="PENN" lede="O PENN conversa sobre a empresa toda e encaminha cada assunto para a área certa. Nenhum número sai sem fonte." />;
}

export function ConselhoConsultivo() {
  return (
    <>
      <PageHead title="Conselho Consultivo" />
      <EmptyState title="Ainda não disponível" text="Estratégia com SWOT e PESTEL, com cada número conferido contra a fonte. Chega numa próxima fase do PENN App." icon={<IconLock />} />
    </>
  );
}
