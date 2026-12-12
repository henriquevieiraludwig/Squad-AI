// Console da EC11: acessos de cada cliente (gestores e matriz de permissões) e mudança de pessoa entre empresas.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { PageHead, SearchInput, EmptyState } from '../platform/common.jsx';
import Select from '../../components/Select.jsx';

// Acessos de um cliente, definidos pela EC11: quais gestores ele recebe e o que cada perfil pode fazer.
// O cliente não vê esta tela nem a matriz; ele só percebe o que está liberado para ele.
export function AcessosDialog({ client, onClose, onDone }) {
  const ref = useRef(null);
  const [modelos, setModelos] = useState(null);
  const [marcados, setMarcados] = useState([]);
  const [ac, setAc] = useState(null); // { administrador, studio, capacidades, perfis, matriz, personalizada }
  const [matriz, setMatriz] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
    (async () => {
      try {
        const a = await api(`/platform/orgs/${client.id}/acessos`);
        setAc(a);
        setMatriz(a.matriz);
        if (!a.studio) {
          const [m, l] = await Promise.all([api('/platform/gestores'), api(`/platform/orgs/${client.id}/gestores`)]);
          setModelos(m.modelos);
          setMarcados(l.liberados);
        } else setModelos([]);
      } catch (err) {
        setError(err.message);
        setModelos([]);
      }
    })();
  }, [client.id]);

  const toggleGestor = (id) => setMarcados((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id]));
  const toggleCelula = (perfil, cap) =>
    setMatriz((m) => ({ ...m, [perfil]: m[perfil].includes(cap) ? m[perfil].filter((x) => x !== cap) : [...m[perfil], cap] }));

  async function salvar(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api(`/platform/orgs/${client.id}/gestores`, { method: 'PUT', body: { modelos: marcados } });
      await api(`/platform/orgs/${client.id}/acessos`, { method: 'PUT', body: { matriz } });
      const partes = [];
      if (r.liberados?.length) partes.push(`liberados: ${r.liberados.join(', ')}`);
      if (r.retirados?.length) partes.push(`retirados: ${r.retirados.join(', ')}`);
      onDone(`Acessos de ${client.name} salvos${partes.length ? ` (${partes.join('; ')})` : ''}.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function voltarPadrao() {
    setBusy(true);
    try {
      const r = await api(`/platform/orgs/${client.id}/acessos`, { method: 'PUT', body: { padrao: true } });
      setMatriz(r.matriz);
      setAc((a) => ({ ...a, personalizada: false }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="dialog dialog-wide" onClose={onClose} aria-labelledby="acessos-title">
      <form onSubmit={salvar}>
        <div className="dialog-head">
          <h2 id="acessos-title">Acessos de {client.name}</h2>
          <p>
            {ac?.administrador ? (
              <>
                Dono: <b>{ac.administrador.name}</b> · {ac.administrador.email}.{' '}
              </>
            ) : client.ownerEmail ? (
              <>Dono convidado: {client.ownerEmail}. </>
            ) : null}
            Ele controla a empresa dele dentro do que a EC11 liberar aqui.
          </p>
        </div>
        <div className="dialog-body">
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}
          {!ac && !error && <div className="skeleton" style={{ height: 160 }} />}
          {ac?.studio && <p className="muted">Esta é a empresa da EC11: o proprietário pode tudo e os demais perfis seguem o padrão. A matriz é só para clientes.</p>}

          {ac && !ac.studio && (
            <>
              <fieldset className="plan-picker">
                <legend className="label">Gestores liberados</legend>
                <p className="muted acessos-help">O cliente usa os gestores marcados, sempre na versão mais nova que a EC11 treinou. Ao desmarcar, o gestor para de responder; o histórico fica guardado.</p>
                {modelos?.length === 0 && <p className="muted">Nenhum gestor criado na empresa da EC11 ainda.</p>}
                {modelos?.map((m) => (
                  <label key={m.id} className="check-line" htmlFor={`g-${m.id}`}>
                    <input id={`g-${m.id}`} type="checkbox" checked={marcados.includes(m.id)} onChange={() => toggleGestor(m.id)} />
                    <span>
                      <b>{m.name}</b>{' '}
                      <span className="muted">
                        · {m.area} · {m.skills} {m.skills === 1 ? 'skill ativa' : 'skills ativas'}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>

              <fieldset className="plan-picker">
                <legend className="label">Permissões por perfil</legend>
                <p className="muted acessos-help">
                  O Dono segue a coluna Superior. {ac.personalizada ? 'Esta empresa tem permissões próprias.' : 'Esta empresa usa o padrão.'}
                </p>
                <div className="table-wrap">
                  <table className="data-table matriz-table">
                    <thead>
                      <tr>
                        <th scope="col">Função</th>
                        {ac.perfis.map((p) => (
                          <th key={p.id} scope="col" className="matriz-col">
                            {p.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {ac.capacidades.map((c) => (
                        <tr key={c.id}>
                          <th scope="row">{c.label}</th>
                          {ac.perfis.map((p) => (
                            <td key={p.id} className="matriz-col">
                              <input type="checkbox" aria-label={`${p.label}: ${c.label}`} checked={Boolean(matriz?.[p.id]?.includes(c.id))} onChange={() => toggleCelula(p.id, c.id)} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {ac.personalizada && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={voltarPadrao} disabled={busy}>
                    Voltar ao padrão
                  </button>
                )}
              </fieldset>
            </>
          )}
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn btn-ghost" onClick={() => ref.current?.close()}>
            {ac?.studio ? 'Fechar' : 'Cancelar'}
          </button>
          {ac && !ac.studio && (
            <button className="btn btn-primary" disabled={busy || !matriz}>
              Salvar acessos
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}

const PAPEIS = [
  ['superior', 'Superior'],
  ['responsavel', 'Responsável de área'],
  ['colaborador', 'Colaborador'],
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
      const r = await api(`/platform/users/${u.id}/move`, { method: 'POST', body: { orgId: Number(d.orgId), role: d.role || 'superior' } });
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
                        <Select className="input" aria-label={`Empresa de destino de ${u.name}`} value={d.orgId || ''} onChange={(e) => set({ orgId: e.target.value })}>
                          <option value="">Escolha…</option>
                          {orgs
                            .filter((o) => o.id !== u.orgId)
                            .map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.name}
                              </option>
                            ))}
                        </Select>
                        {orgs.find((o) => o.id === Number(d.orgId))?.isStudio ? (
                          <span className="muted cell-sub">Entra como proprietário da EC11</span>
                        ) : (
                          <Select className="input" aria-label={`Perfil de ${u.name}`} value={d.role || 'superior'} onChange={(e) => set({ role: e.target.value })} style={{ marginTop: 6 }}>
                            {PAPEIS.map(([v, l]) => (
                              <option key={v} value={v}>
                                {l}
                              </option>
                            ))}
                          </Select>
                        )}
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
