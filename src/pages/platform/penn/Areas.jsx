// Arquitetura dos três andares: lista de áreas, a tela única de área (6 abas) e a Sala do Dono
// (painel em Organizacao.jsx). Indicador sem fonte aparece como "Aguardando fonte".
import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, useParams } from 'react-router-dom';
import { api } from '../../../api.js';
import { can } from '../../../auth.jsx';
import { EmptyState, ErrorState, LoadingRows, PageHead, formatDate } from '../common.jsx';
import { IconLock } from '../../../components/Icons.jsx';
import { Pill } from './ui.jsx';
import TestChat from '../TestChat.jsx';
import Financeiro from './Financeiro.jsx';
import Plano from './Plano.jsx';
import { Estrategia, ProcessosArea, AtencaoArea, PainelDono } from './Organizacao.jsx';
import Select from '../../../components/Select.jsx';
import DashboardView from '../../../components/dashboard/DashboardView.jsx';

const ABAS = [
  { id: 'bi', label: 'BI' },
  { id: 'acoes', label: 'Ações' },
  { id: 'planos', label: 'Planos' },
  { id: 'processos', label: 'Processos' },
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

// Valor do indicador na unidade do catálogo (brl, pct, qtd, vezes).
export function valorKpi(k) {
  const v = Number(k.valor);
  if (k.unidade === 'pct') return `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
  if (k.unidade === 'vezes') return `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}x`;
  if (k.unidade === 'qtd') return v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function KpiCard({ k }) {
  const sem = k.estado !== 'ok';
  return (
    <div className={`rkpi ${sem ? 'tone-none' : ''}`} title={k.formula || undefined}>
      <span>{k.label}</span>
      <b>{sem ? '—' : valorKpi(k)}</b>
      <small>{sem ? k.texto || 'Aguardando fonte' : k.origem?.rotulo || 'Fonte registrada'}</small>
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
          ) : a.ativa === false ? (
            <Pill tone="neutral">Desativada</Pill>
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
  // A API já recorta: quem não é dono só recebe as áreas a que tem acesso.
  const dono = d.posicao === 'dono';
  const visiveis = d.areas.filter((a) => dono || a.acesso !== 'nada');
  return (
    <>
      <PageHead
        title={dono ? 'Áreas' : 'Minhas áreas'}
        lede={
          dono
            ? 'Cada área tem a mesma tela: indicadores, ações, planos, pessoas e agentes, configurações. Indicador sem fonte de dados aparece como "Aguardando fonte".'
            : d.posicao === 'superior'
              ? 'As áreas que você acompanha e, das que afetam a elas, só os indicadores. Indicador sem fonte de dados aparece como "Aguardando fonte".'
              : 'A área pela qual você responde. Indicador sem fonte de dados aparece como "Aguardando fonte".'
        }
      />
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

function AbaBI({ area, user }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api(`/areas/${area.id}/bi`).then(setD).catch((e) => setError(e.message));
  }, [area.id]);
  if (error) return <ErrorState message={error} />;
  if (!d) return <LoadingRows rows={2} />;
  return (
    <>
      {area.id === 'financeiro' && area.acesso !== 'indicadores' && d.numeros === 'ok' && can(user, 'financeiro') ? (
        <Financeiro embedded podeAgir={d.podeAgir} />
      ) : (
        <section className="panel">
          <div className="panel-head">
            <h2>Indicadores obrigatórios</h2>
          </div>
          <p className="muted">
            {d.numeros === 'sem_acesso'
              ? 'Os números do financeiro aparecem para quem tem acesso a eles. Fale com o responsável pela área se precisar.'
              : 'Definidos pela EC11 para toda empresa. Sem fonte de dados ligada, nenhum número é mostrado.'}
          </p>
          <div className="rkpis">
            {d.indicadores.map((k) => (
              <KpiCard key={k.id} k={k} />
            ))}
          </div>
        </section>
      )}
      {d.erp &&
        (d.erp.vazio ? (
          <EmptyState title={`${d.erp.title}: sem registros`} text="O ERP foi lido, mas ainda não há registros para mostrar neste período." />
        ) : (
          <div className="area-bi-exec">
            <DashboardView spec={d.erp} />
          </div>
        ))}
      {d.execucao &&
        (d.execucao.vazio ? (
          <EmptyState title="Ainda sem execução para medir" text="Os gráficos de execução aparecem quando a área tiver tarefas no plano de ação (criadas por pessoas, pelo Conselho ou pelos gestores)." />
        ) : (
          <div className="area-bi-exec">
            <DashboardView spec={d.execucao} />
          </div>
        ))}
      {area.acesso !== 'indicadores' && <AtencaoArea area={area} />}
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
  const pessoas = d.people.length ? (
    <p className="area-people-line">
      Pessoas da área:{' '}
      {d.people.map((p, i) => (
        <span key={p.id}>
          {i > 0 && ', '}
          <strong>{p.name}</strong>
          {p.jobTitle ? ` (${p.jobTitle})` : ''}
        </span>
      ))}
    </p>
  ) : (
    <p className="area-people-line">Ninguém marcado nesta área ainda. Defina a área de cada pessoa em Empresa → PENN (mapa de responsáveis).</p>
  );
  if (!gestores.length)
    return (
      <>
        {pessoas}
        <p className="muted">Nenhum gestor desta área está ativo na empresa.</p>
      </>
    );
  return (
    <>
      {pessoas}
      <div className="area-chat">
        <TestChat {...shared} agents={gestores} hideHead />
      </div>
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
        <Select className="input" value={s.rigor} onChange={(e) => setS({ ...s, rigor: e.target.value })}>
          <option value="padrao">Padrão (régua da tarefa)</option>
          <option value="reforcado">Reforçado (sempre com evidência)</option>
        </Select>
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
              <Select className="input" aria-label="Fonte do indicador" value={k.fonte || ''} onChange={(e) => muda(i, 'fonte', e.target.value || null)}>
                <option value="">Sem fonte ainda</option>
                {Object.entries(fontes).map(([id, label]) => (
                  <option key={id} value={id}>
                    Soma de {label}
                  </option>
                ))}
              </Select>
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
      {atual === 'bi' && <AbaBI area={area} user={shared.user} />}
      {atual === 'acoes' && <AbaAcoes area={area} />}
      {atual === 'planos' && (
        <>
          <Estrategia area={area} notify={shared.notify} embedded />
          <Plano user={shared.user} notify={shared.notify} area={area} />
        </>
      )}
      {atual === 'processos' && <ProcessosArea area={area} notify={shared.notify} />}
      {atual === 'pessoas' && <AbaPessoas area={area} shared={shared} />}
      {atual === 'config' && <AbaConfig area={area} notify={shared.notify} />}
    </>
  );
}

// Sala do Dono: painel do dono (Organizacao.jsx). A conversa com o PENN tem rota própria no menu.
export function SalaDoDono(shared) {
  return <PainelDono notify={shared.notify} />;
}
