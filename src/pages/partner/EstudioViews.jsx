// Console da EC11: quais gestores cada cliente recebe e mudança de pessoa entre empresas.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { PageHead, SearchInput, EmptyState } from '../platform/common.jsx';

export function GestoresDialog({ client, onClose, onDone }) {
  const ref = useRef(null);
  const [modelos, setModelos] = useState(null);
  const [marcados, setMarcados] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
    (async () => {
      try {
        const [m, l] = await Promise.all([api('/platform/gestores'), api(`/platform/orgs/${client.id}/gestores`)]);
        setModelos(m.modelos);
        setMarcados(l.liberados);
      } catch (err) {
        setError(err.message);
        setModelos([]);
      }
    })();
  }, [client.id]);

  const toggle = (id) => setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));

  async function salvar(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api(`/platform/orgs/${client.id}/gestores`, { method: 'PUT', body: { modelos: marcados } });
      const partes = [];
      if (r.liberados?.length) partes.push(`liberados: ${r.liberados.join(', ')}`);
      if (r.retirados?.length) partes.push(`retirados: ${r.retirados.join(', ')}`);
      onDone(partes.length ? `${client.name}: ${partes.join('; ')}.` : 'Nada mudou.');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="dialog" onClose={onClose} aria-labelledby="gestores-title">
      <form onSubmit={salvar}>
        <div className="dialog-head">
          <h2 id="gestores-title">Gestores de {client.name}</h2>
          <p>O cliente usa os gestores marcados, sempre na versão mais nova que a EC11 treinou. Ao desmarcar, o gestor sai da empresa e para de responder; o histórico fica guardado.</p>
        </div>
        <div className="dialog-body">
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}
          {!modelos && <div className="skeleton" style={{ height: 120 }} />}
          {modelos?.length === 0 && !error && <p className="muted">Nenhum gestor criado na empresa da EC11 ainda.</p>}
          {modelos?.length > 0 && (
            <fieldset className="plan-picker">
              <legend className="label">Gestores da EC11</legend>
              {modelos.map((m) => (
                <label key={m.id} className="check-line" htmlFor={`g-${m.id}`}>
                  <input id={`g-${m.id}`} type="checkbox" checked={marcados.includes(m.id)} onChange={() => toggle(m.id)} />
                  <span>
                    <b>{m.name}</b>{' '}
                    <span className="muted">
                      · {m.area} · {m.skills} {m.skills === 1 ? 'skill ativa' : 'skills ativas'}
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn btn-ghost" onClick={() => ref.current?.close()}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={busy || !modelos?.length}>
            Salvar
          </button>
        </div>
      </form>
    </dialog>
  );
}

const PAPEIS = [
  ['admin', 'Administrador'],
  ['owner', 'Dono'],
  ['approver', 'Aprovador'],
  ['member', 'Membro'],
];

export function Pessoas({ notify }) {
  const [q, setQ] = useState('');
  const [users, setUsers] = useState(null);
  const [orgs, setOrgs] = useState([]);
  const [destino, setDestino] = useState({}); // userId -> { orgId, role }
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    api('/platform/orgs')
      .then((r) => setOrgs(r.orgs))
      .catch((e) => notify(e.message, 'error'));
  }, [notify]);

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        setUsers((await api(`/platform/users?q=${encodeURIComponent(q)}`)).users);
      } catch (e) {
        notify(e.message, 'error');
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, notify]);

  async function mover(u) {
    const d = destino[u.id] || {};
    if (!d.orgId) return notify('Escolha a empresa de destino.', 'error');
    setBusy(u.id);
    try {
      const r = await api(`/platform/users/${u.id}/move`, { method: 'POST', body: { orgId: Number(d.orgId), role: d.role || 'admin' } });
      const nome = orgs.find((o) => o.id === Number(d.orgId))?.name;
      notify(`${u.name} agora está na ${nome}. Ele precisa entrar de novo.${r.origemVazia ? ` A empresa "${r.origemVazia.name}" ficou sem ninguém; você pode excluí-la em Clientes.` : ''}`);
      setUsers((await api(`/platform/users?q=${encodeURIComponent(q)}`)).users);
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHead title="Pessoas" lede="Procure alguém pelo nome ou e-mail e leve para outra empresa, como os sócios que se cadastraram numa empresa própria." />
      <section className="panel">
        <SearchInput id="pessoas-q" value={q} onChange={setQ} placeholder="Nome ou e-mail" label="Procurar pessoa" />
        {users?.length === 0 && <EmptyState title="Ninguém encontrado" text="Confira o nome ou o e-mail." />}
        {users?.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Pessoa</th>
                  <th scope="col">Empresa atual</th>
                  <th scope="col">Levar para</th>
                  <th scope="col">
                    <span className="visually-hidden">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const d = destino[u.id] || {};
                  const set = (patch) => setDestino((all) => ({ ...all, [u.id]: { ...d, ...patch } }));
                  return (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.name}</strong>
                        <span className="muted cell-sub">{u.email}</span>
                      </td>
                      <td>
                        {u.orgName || '—'}
                        <span className="muted cell-sub">
                          {u.role} · {u.orgMembers} {u.orgMembers === 1 ? 'pessoa' : 'pessoas'}
                        </span>
                      </td>
                      <td>
                        <select className="input" aria-label={`Empresa de destino de ${u.name}`} value={d.orgId || ''} onChange={(e) => set({ orgId: e.target.value })}>
                          <option value="">Escolha…</option>
                          {orgs
                            .filter((o) => o.id !== u.orgId)
                            .map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name}
                              </option>
                            ))}
                        </select>
                        <select className="input" aria-label={`Papel de ${u.name}`} value={d.role || 'admin'} onChange={(e) => set({ role: e.target.value })} style={{ marginTop: 6 }}>
                          {PAPEIS.map(([v, l]) => (
                            <option key={v} value={v}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="num">
                        <button className="btn btn-secondary btn-sm" disabled={busy === u.id || !d.orgId} onClick={() => mover(u)}>
                          Mover
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
