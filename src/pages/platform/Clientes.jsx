// Gestão de clientes, só no app da EC11: quem administra cada empresa, gestores liberados, matriz de
// permissões, plano e status. O cliente nunca vê esta tela.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { PageHead, SearchInput, ErrorState, LoadingRows, EmptyState, formatDate } from './common.jsx';
import { AcessosDialog } from '../partner/EstudioViews.jsx';
import { ClientDialog } from '../partner/PartnerViews.jsx';
import '../partner/partner.css';

export default function Clientes({ notify }) {
  const [lista, setLista] = useState(null);
  const [defaults, setDefaults] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [acessos, setAcessos] = useState(null);
  const [dialog, setDialog] = useState(null); // { mode: 'novo' } | { mode: 'editar', client }

  const load = useCallback(async () => {
    setError('');
    try {
      const [p, c] = await Promise.all([api('/platform/clientes'), api('/partner/me/clients')]);
      const extra = new Map(c.clients.map((x) => [x.id, x]));
      setDefaults(c.defaults);
      setLista(p.clientes.map((x) => ({ ...extra.get(x.id), ...x })));
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (lista || []).filter((c) => !t || `${c.name} ${c.ownerName} ${c.ownerEmail}`.toLowerCase().includes(t));
  }, [lista, q]);

  // O Diagnóstico Consultivo só aparece para a empresa com o plano Consultivo.
  async function mudarPlano(c, plano) {
    try {
      await api(`/platform/orgs/${c.id}/plano`, { method: 'PUT', body: { plano: plano || null } });
      notify(`${c.name}: ${plano === 'consultivo' ? 'Diagnóstico Consultivo' : plano === 'penn' ? 'PENN' : 'sem plano'}.`);
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  const done = (msg) => {
    setAcessos(null);
    setDialog(null);
    notify(msg);
    load();
  };

  return (
    <>
      <PageHead title="Clientes" lede="As empresas que usam o PENN. A EC11 decide os gestores e o que cada perfil pode fazer; o dono cuida da empresa dentro disso.">
        <button className="btn btn-primary" onClick={() => setDialog({ mode: 'novo' })} disabled={!defaults}>
          Novo cliente
        </button>
      </PageHead>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !lista ? (
        <LoadingRows rows={4} />
      ) : lista.length === 0 ? (
        <section className="panel">
          <EmptyState title="Nenhum cliente ainda" text="Crie o cliente e convide o dono por e-mail.">
            <button className="btn btn-secondary" onClick={() => setDialog({ mode: 'novo' })}>
              Novo cliente
            </button>
          </EmptyState>
        </section>
      ) : (
        <>
        <div className="toolbar">
          <SearchInput id="clientes-q" value={q} onChange={setQ} placeholder="Empresa, dono ou e-mail" label="Procurar cliente" />
        </div>
        <section className="panel panel-flush">
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Empresa</th>
                  <th scope="col">Dono</th>
                  <th scope="col">Assinatura</th>
                  <th scope="col">Gestores liberados</th>
                  <th scope="col">Permissões</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="visually-hidden">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.name}</strong>
                      <span className="muted cell-sub">
                        Desde {formatDate(c.createdAt)} · {c.pessoas} {c.pessoas === 1 ? 'pessoa' : 'pessoas'}
                      </span>
                    </td>
                    <td>
                      {c.ownerName && <strong>{c.ownerName}</strong>}
                      <span className={c.ownerName ? 'muted cell-sub' : ''}>{c.ownerEmail || '—'}</span>
                      {c.ownerPending && <span className="muted cell-sub">Convite pendente</span>}
                    </td>
                    <td>
                      <select className="input" style={{ minWidth: 170 }} aria-label={`Assinatura de ${c.name}`} value={c.plano || ''} onChange={(e) => mudarPlano(c, e.target.value)}>
                        <option value="">Sem plano</option>
                        <option value="penn">PENN</option>
                        <option value="consultivo">Diagnóstico Consultivo</option>
                      </select>
                    </td>
                    <td>{c.gestores || <span className="muted">Nenhum</span>}</td>
                    <td>{c.personalizada ? <span className="pill pill-warn">Personalizadas</span> : <span className="pill pill-neutral">Padrão</span>}</td>
                    <td>
                      <span className={`pill ${c.status === 'ativa' ? 'pill-ok' : 'pill-danger'}`}>{c.status === 'ativa' ? 'Ativo' : 'Suspenso'}</span>
                    </td>
                    <td className="num">
                      <button className="btn btn-secondary btn-sm" onClick={() => setAcessos(c)}>
                        Acessos
                      </button>{' '}
                      {c.limits && (
                        <button className="btn btn-ghost btn-sm" onClick={() => setDialog({ mode: 'editar', client: c })}>
                          Plano
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown.length === 0 && <p className="empty">Nenhum cliente com essa busca.</p>}
        </section>
        </>
      )}

      {acessos && <AcessosDialog client={acessos} onClose={() => setAcessos(null)} onDone={done} />}
      {dialog && <ClientDialog pid="me" defaults={defaults} dialog={dialog} onClose={() => setDialog(null)} onDone={done} />}
    </>
  );
}
