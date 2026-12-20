import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api.js';
import { IconPlus } from '../../components/Icons.jsx';
import { MODULOS, CONSELHOS, DEFAULT_MODULES } from '../../../shared/planos.js';
import { useAuth } from '../../auth.jsx';
import { AcessosDialog } from './EstudioViews.jsx';
import { PageHead, SearchInput, FilterChips, EmptyState, ErrorState, LoadingRows, formatDate, fmtNumber } from '../platform/common.jsx';

const LIMIT_FIELDS = [
  ['messagesPerMonth', 'Mensagens por mês'],
  ['members', 'Pessoas na equipe'],
  ['knowledgeChars', 'Espaço de contexto (caracteres)'],
  ['comercialRespostasMes', 'Comercial IA: respostas do agente por mês'],
  ['comercialEnviosMes', 'Comercial IA: mensagens do agente por mês'],
];

// Plano do PENN: base (sempre) + módulos por área + conselhos. Não é por número de gestores.
const PLAN_ITEMS = [...MODULOS, ...CONSELHOS];
const modulesLabel = (mods) => {
  const list = PLAN_ITEMS.filter((m) => (mods || DEFAULT_MODULES).includes(m.id)).map((m) => m.label);
  return list.length ? `Base + ${list.join(', ')}` : 'Só a base';
};

function ModulePicker({ idPrefix, value, onChange }) {
  const mods = value || DEFAULT_MODULES;
  const toggle = (id) => onChange(mods.includes(id) ? mods.filter((m) => m !== id) : [...mods, id]);
  return (
    <fieldset className="plan-picker">
      <legend className="label">Plano</legend>
      <label className="check-line">
        <input type="checkbox" checked disabled />
        <span>
          <b>Base</b> <span className="muted">· sempre incluída: PENN, Meu ToDo, plano de ação, PENN informal, aprovações e auditoria</span>
        </span>
      </label>
      {PLAN_ITEMS.map((m) => (
        <label key={m.id} className="check-line" htmlFor={`${idPrefix}-${m.id}`}>
          <input id={`${idPrefix}-${m.id}`} type="checkbox" checked={mods.includes(m.id)} onChange={() => toggle(m.id)} />
          <span>
            <b>{m.label}</b> <span className="muted">· {m.text}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

// ---------- Clientes ----------

export function Clients({ pid, partner, notify }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('todos');
  const [dialog, setDialog] = useState(null); // { mode: 'novo' } | { mode: 'editar', client }
  const [gestores, setGestores] = useState(null); // cliente cujos gestores a EC11 está liberando
  const { user } = useAuth();

  const load = useCallback(async () => {
    setError('');
    try {
      setData(await api(`/partner/${pid}/clients`));
    } catch (err) {
      setError(err.message);
    }
  }, [pid]);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    if (!data) return null;
    const q = query.trim().toLowerCase();
    return data.clients.filter((c) => (status === 'todos' || c.status === status) && (!q || `${c.name} ${c.ownerEmail}`.toLowerCase().includes(q)));
  }, [data, query, status]);

  const totals = data && data.clients.reduce((t, c) => ({ messages: t.messages + c.messages, tokens: t.tokens + c.tokens }), { messages: 0, tokens: 0 });

  return (
    <>
      <PageHead title="Clientes" lede={`Empresas atendidas com a marca ${partner.name}. Crie clientes, defina limites e acompanhe o uso do mês.`}>
        <button className="btn btn-primary" onClick={() => setDialog({ mode: 'novo' })}>
          <IconPlus />
          Novo cliente
        </button>
      </PageHead>

      {data && (
        <ul className="stats stats-3" aria-label="Resumo do mês">
          <li>
            <div className="stat">
              <span className="stat-value tabular">{data.clients.filter((c) => c.status === 'ativa').length}</span>
              <span className="stat-label">Clientes ativos</span>
            </div>
          </li>
          <li>
            <div className="stat">
              <span className="stat-value tabular">{fmtNumber(totals.messages)}</span>
              <span className="stat-label">Mensagens no mês</span>
            </div>
          </li>
          <li>
            <div className="stat">
              <span className="stat-value tabular">{fmtNumber(totals.tokens)}</span>
              <span className="stat-label">Tokens de IA no mês</span>
            </div>
          </li>
        </ul>
      )}

      {data?.clients.length > 0 && (
        <div className="toolbar">
          <SearchInput id="client-search" label="Buscar clientes" value={query} onChange={setQuery} placeholder="Buscar por empresa ou e-mail" />
          <FilterChips
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'todos', label: 'Todos' },
              { value: 'ativa', label: 'Ativos' },
              { value: 'suspensa', label: 'Suspensos' },
            ]}
          />
        </div>
      )}

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <LoadingRows rows={3} />
      ) : data.clients.length === 0 ? (
        <section className="panel">
          <EmptyState title="Nenhum cliente ainda" text="Crie o primeiro cliente. O responsável recebe um convite por e-mail para entrar com a sua marca.">
            <button className="btn btn-secondary" onClick={() => setDialog({ mode: 'novo' })}>
              Criar cliente
            </button>
          </EmptyState>
        </section>
      ) : (
        <section className="panel panel-flush">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Empresa</th>
                  <th scope="col">Administrador</th>
                  <th scope="col" className="num">
                    Mensagens no mês
                  </th>
                  <th scope="col">Plano</th>
                  <th scope="col" className="num">
                    Pessoas
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="visually-hidden">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => {
                  const pct = c.limits.messagesPerMonth ? Math.round((c.messages / c.limits.messagesPerMonth) * 100) : 0;
                  return (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.name}</strong>
                        <span className="muted cell-sub">Desde {formatDate(c.createdAt)}</span>
                        {c.accessUrl && (
                          <a className="link cell-sub" href={c.accessUrl} target="_blank" rel="noreferrer" title="Endereço de acesso da empresa">
                            {c.accessUrl.replace(/^https?:\/\//, '')}
                          </a>
                        )}
                      </td>
                      <td>
                        {c.ownerName && <strong>{c.ownerName}</strong>}
                        <span className={c.ownerName ? 'muted cell-sub' : ''}>{c.ownerEmail}</span>
                        {c.ownerPending && <span className="muted cell-sub">Convite pendente</span>}
                      </td>
                      <td className="num tabular">
                        {fmtNumber(c.messages)} / {c.limits.messagesPerMonth >= 1e9 ? '∞' : fmtNumber(c.limits.messagesPerMonth)}
                        <span className={`mini-bar ${pct >= 90 ? 'is-warn' : ''}`} aria-hidden="true">
                          <span style={{ width: `${Math.min(100, pct)}%` }} />
                        </span>
                      </td>
                      <td>
                        {modulesLabel(c.limits.modules)}
                        <span className="muted cell-sub">{c.agents} {c.agents === 1 ? 'gestor ativo' : 'gestores ativos'}</span>
                      </td>
                      <td className="num tabular">
                        {c.members} / {c.limits.members >= 1e9 ? '∞' : c.limits.members}
                      </td>
                      <td>
                        <span className={`pill ${c.status === 'ativa' ? 'pill-ok' : 'pill-danger'}`}>{c.status === 'ativa' ? 'Ativo' : 'Suspenso'}</span>
                      </td>
                      <td className="num">
                        {user?.isPlatformAdmin && (
                          <button className="btn btn-ghost btn-sm" onClick={() => setGestores(c)}>
                            Acessos
                          </button>
                        )}
                        <button className="btn btn-secondary btn-sm" onClick={() => setDialog({ mode: 'editar', client: c })}>
                          Gerenciar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {shown.length === 0 && <p className="empty">Nenhum cliente com esses filtros.</p>}
        </section>
      )}

      {gestores && (
        <AcessosDialog
          client={gestores}
          onClose={() => setGestores(null)}
          onDone={(msg) => {
            setGestores(null);
            notify(msg);
            load();
          }}
        />
      )}
      {dialog && (
        <ClientDialog
          pid={pid}
          defaults={data?.defaults}
          dialog={dialog}
          onClose={() => setDialog(null)}
          onDone={(msg) => {
            setDialog(null);
            notify(msg);
            load();
          }}
        />
      )}
    </>
  );
}

export function ClientDialog({ pid, defaults, dialog, onClose, onDone }) {
  const ref = useRef(null);
  const editing = dialog.mode === 'editar' ? dialog.client : null;
  const [name, setName] = useState(editing?.name || '');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [limits, setLimits] = useState(() => Object.fromEntries(LIMIT_FIELDS.map(([k]) => [k, editing?.customLimits?.[k] ?? ''])));
  const [modules, setModules] = useState(() => editing?.limits?.modules || defaults?.modules || DEFAULT_MODULES);
  const [fields, setFields] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmName, setConfirmName] = useState('');

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function removeClient() {
    setBusy(true);
    setError('');
    try {
      await api(`/partner/${pid}/clients/${editing.id}`, { method: 'DELETE', body: { confirm: confirmName } });
      onDone(`${editing.name} excluído com todos os dados.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setFields({});
    try {
      if (editing) {
        await api(`/partner/${pid}/clients/${editing.id}`, { method: 'PUT', body: { name, limits: { ...limits, modules } } });
        onDone('Cliente atualizado.');
      } else {
        await api(`/partner/${pid}/clients`, { method: 'POST', body: { name, ownerEmail, limits: { ...limits, modules } } });
        onDone(`Cliente criado. Enviamos o convite para ${ownerEmail}.`);
      }
    } catch (err) {
      setError(err.message);
      setFields(err.fields || {});
      setBusy(false);
    }
  }

  async function toggleStatus() {
    setBusy(true);
    try {
      const status = editing.status === 'ativa' ? 'suspensa' : 'ativa';
      await api(`/partner/${pid}/clients/${editing.id}`, { method: 'PUT', body: { status } });
      onDone(status === 'suspensa' ? `${editing.name} suspenso. A equipe dele não consegue mais usar a plataforma.` : `${editing.name} reativado.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="dialog" onClose={onClose} aria-labelledby="client-title">
      <form onSubmit={submit} noValidate>
        <div className="dialog-head">
          <h2 id="client-title">{editing ? editing.name : 'Novo cliente'}</h2>
          <p>{editing ? 'Ajuste o plano e os limites de uso deste cliente.' : 'O responsável recebe um convite para criar a senha e entrar com a sua marca.'}</p>
        </div>
        <div className="dialog-body">
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}
          <div className="field">
            <label htmlFor="c-name">Nome da empresa</label>
            <input id="c-name" className="input" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={fields.name ? 'true' : undefined} />
            {fields.name && <span className="field-error">{fields.name}</span>}
          </div>
          {!editing && (
            <div className="field">
              <label htmlFor="c-owner">E-mail do responsável</label>
              <input id="c-owner" className="input" type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} placeholder="nome@cliente.com.br" aria-invalid={fields.ownerEmail ? 'true' : undefined} />
              {fields.ownerEmail && <span className="field-error">{fields.ownerEmail}</span>}
            </div>
          )}
          <ModulePicker idPrefix="c-mod" value={modules} onChange={setModules} />
          <fieldset className="limits-grid">
            <legend className="label">Limites de uso</legend>
            {LIMIT_FIELDS.map(([k, label]) => (
              <div key={k} className="field">
                <label htmlFor={`l-${k}`}>{label}</label>
                <input
                  id={`l-${k}`}
                  className="input tabular"
                  inputMode="numeric"
                  value={limits[k]}
                  onChange={(e) => setLimits((l) => ({ ...l, [k]: e.target.value.replace(/\D/g, '') }))}
                  placeholder={`Padrão: ${fmtNumber(defaults?.[k])}`}
                />
              </div>
            ))}
          </fieldset>
          <p className="muted">Campos vazios usam o padrão do plano da plataforma.</p>
          {editing && (
            <div className="danger-zone">
              {!deleting ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDeleting(true)}>
                  Excluir cliente e todos os dados
                </button>
              ) : (
                <>
                  <p>
                    A exclusão é definitiva: agentes, contexto, conversas e usuários de {editing.name} são apagados. Digite o nome da empresa para confirmar.
                  </p>
                  <div className="inline-form">
                    <div className="field">
                      <label htmlFor="c-confirm" className="visually-hidden">
                        Nome da empresa
                      </label>
                      <input id="c-confirm" className="input" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={editing.name} />
                    </div>
                    <button type="button" className="btn btn-danger" disabled={busy || confirmName !== editing.name} onClick={removeClient}>
                      Excluir definitivamente
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
        <div className="dialog-foot">
          {editing && (
            <button type="button" className={`btn ${editing.status === 'ativa' ? 'btn-danger' : 'btn-secondary'} dialog-foot-left`} onClick={toggleStatus} disabled={busy}>
              {editing.status === 'ativa' ? 'Suspender cliente' : 'Reativar cliente'}
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {editing ? 'Salvar' : 'Criar e enviar convite'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

// ---------- Equipe do parceiro ----------

export function PartnerTeam({ pid, notify }) {
  const [data, setData] = useState(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api(`/partner/${pid}/team`));
    } catch (err) {
      setError(err.message);
    }
  }, [pid]);

  useEffect(() => {
    load();
  }, [load]);

  async function invite(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/partner/${pid}/team`, { method: 'POST', body: { email } });
      notify(`Convite enviado para ${email}.`);
      setEmail('');
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead title="Equipe" lede="Pessoas que administram este painel: clientes, marca e domínios." />
      <section className="panel">
        <form className="inline-form" onSubmit={invite} noValidate>
          <div className="field">
            <label htmlFor="pt-email">Convidar por e-mail</label>
            <input id="pt-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@suaempresa.com.br" aria-invalid={error ? 'true' : undefined} />
            {error && <span className="field-error">{error}</span>}
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy || !email}>
            Enviar convite
          </button>
        </form>
      </section>
      <section className="panel panel-flush">
        {!data ? (
          <div style={{ padding: 16 }}>
            <LoadingRows rows={2} />
          </div>
        ) : (
          <ul className="member-list">
            {data.members.map((m) => (
              <li key={m.id} className="member">
                <div className="member-info">
                  <strong>{m.name}</strong>
                  <span className="muted">{m.email}</span>
                </div>
                <span className="muted">Desde {formatDate(m.created_at)}</span>
              </li>
            ))}
            {data.invites.map((i) => (
              <li key={`i${i.id}`} className="member is-invite">
                <div className="member-info">
                  <strong>{i.email}</strong>
                  <span className="muted">Convite enviado em {formatDate(i.created_at)}</span>
                </div>
                <span className="pill pill-warn">Pendente</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
