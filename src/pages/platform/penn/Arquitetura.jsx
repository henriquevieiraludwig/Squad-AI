// Arquitetura v2 na tela: um interlocutor (PENN, A0), os agentes por bloco, regras transversais e as três
// camadas que todos leem e escrevem (fontes de dados, memória da empresa, base compartilhada).
// O mapa é vivo: mostra quais agentes estão liberados nesta empresa. A base compartilhada é mantida pela EC11.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { ErrorState, LoadingRows, PageHead, formatDate } from '../common.jsx';
import { Pill } from './ui.jsx';
import Select from '../../../components/Select.jsx';
import { ehProprietario } from '../perfil.js';

function useLoad(path) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api(path).then(setD).catch((e) => setError(e.message)), [path]);
  useEffect(() => {
    load();
  }, [load]);
  return { d, error, reload: load };
}

function Item({ i }) {
  if (i.tipo === 'modulo') {
    const corpo = (
      <>
        <strong>{i.label}</strong>
        <span>{i.papel}</span>
        {i.pendente && <small className="arq-pend">{i.pendente}</small>}
      </>
    );
    return <li className={`arq-item is-modulo ${i.pendente ? 'is-off' : ''}`}>{i.link ? <Link to={i.link}>{corpo}</Link> : <div>{corpo}</div>}</li>;
  }
  const corpo = (
    <>
      <strong>
        {i.codigo && <span className="arq-cod">{i.codigo}</span>}
        {i.label}
      </strong>
      <span>{i.papel}</span>
      {!i.liberado && <small className="arq-pend">Não liberado nesta empresa</small>}
    </>
  );
  return <li className={`arq-item ${i.liberado ? '' : 'is-off'}`}>{i.liberado ? <Link to={`/app/testar?agente=${i.agentId}`}>{corpo}</Link> : <div>{corpo}</div>}</li>;
}

function MemoriaEmpresa({ pode, notify }) {
  const { d, error, reload } = useLoad('/memoria-empresa');
  const [novo, setNovo] = useState('');
  if (error) return <ErrorState message={error} />;
  if (!d) return <LoadingRows rows={2} />;
  const incluir = async (e) => {
    e.preventDefault();
    try {
      await api('/memoria-empresa', { method: 'POST', body: { content: novo } });
      setNovo('');
      notify?.('Todos os gestores passam a saber.');
      reload();
    } catch (err) {
      notify?.(err.message, 'error');
    }
  };
  const apagar = async (id) => {
    await api(`/memoria-empresa/${id}`, { method: 'DELETE' });
    reload();
  };
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Memória da empresa</h2>
        <small className="muted">{d.memorias.length} lembrança(s)</small>
      </div>
      <p className="muted">Uma memória só, lida por todos os gestores: o que um aprende, todos sabem. Fica isolada nesta empresa.</p>
      {pode && (
        <form className="org-form" onSubmit={incluir}>
          <input className="input" value={novo} onChange={(e) => setNovo(e.target.value)} placeholder="Ex.: O fornecedor de embalagens é a Embalex; pedido mínimo de 500 unidades." aria-label="Nova lembrança" maxLength={300} />
          <button className="btn btn-secondary btn-sm">Incluir</button>
        </form>
      )}
      {d.memorias.length === 0 ? (
        <p className="muted">Vazia por enquanto. Os gestores guardam aqui o que aprendem nas conversas.</p>
      ) : (
        <ul className="arq-mem">
          {d.memorias.map((m) => (
            <li key={m.id}>
              <span>{m.content}</span>
              <small className="muted">
                {m.origem} · {formatDate(m.createdAt)}
              </small>
              {pode && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => apagar(m.id)}>
                  Apagar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function Arquitetura({ notify }) {
  const { d, error } = useLoad('/arquitetura');
  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />;
  if (!d) return <LoadingRows rows={5} />;
  return (
    <>
      <PageHead title="Como o PENN trabalha" lede="Um interlocutor, os agentes especialistas e uma memória por empresa. Você fala com o PENN; ele consulta quem sabe, junta numa resposta só e mostra quando os especialistas divergem." />

      <div className="arq-top">
        <div className="arq-a0">
          <span className="arq-cod">A0</span>
          <strong>
            {d.a0.label} · {d.a0.nome}
          </strong>
          <p>{d.a0.papel}</p>
          <Link to="/app/penn-ia" className="btn btn-primary btn-sm">
            Conversar com o PENN
          </Link>
        </div>
        <aside className="arq-regras">
          <span className="field-label">Regras transversais</span>
          <ul>
            {d.regras.map((r) => (
              <li key={r.id}>
                <strong>{r.label}</strong>
                <span>{r.texto}</span>
              </li>
            ))}
          </ul>
        </aside>
      </div>

      <div className="arq-blocos">
        {d.blocos.map((b) => (
          <section key={b.id} className="arq-bloco">
            <h2>{b.label}</h2>
            <ol>
              {b.itens.map((i) => (
                <Item key={i.gestor || i.id} i={i} />
              ))}
            </ol>
            {b.complementares.length > 0 && (
              <p className="arq-comp">
                Também neste bloco:{' '}
                {b.complementares.map((c, k) => (
                  <span key={c.gestor}>
                    {k > 0 && ', '}
                    <Link to={`/app/testar?agente=${c.agentId}`}>{c.nome || c.label}</Link>
                  </span>
                ))}
              </p>
            )}
          </section>
        ))}
      </div>
      <p className="arq-sep muted">todos leem e escrevem sobre</p>

      <div className="arq-camadas">
        {d.camadas.map((c) => (
          <div key={c.id} className="arq-camada">
            <strong>{c.label}</strong>
            <span>{c.texto}</span>
            {c.resumo && <small className="muted">{c.resumo}</small>}
            {c.link && (
              <Link to={c.link} className="btn btn-ghost btn-sm">
                Abrir
              </Link>
            )}
          </div>
        ))}
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Apoio transversal</h2>
        </div>
        <p className="muted">Configurados pela EC11 e acionados pelo PENN e pelos gestores, fora da conversa do dia a dia.</p>
        <ul className="arq-apoio">
          {d.apoio.map((a) => (
            <li key={a.gestor}>
              {a.label} <Pill tone={a.liberado ? 'ok' : 'neutral'}>{a.liberado ? 'Ativo' : 'Não liberado'}</Pill>
            </li>
          ))}
        </ul>
      </section>

      <MemoriaEmpresa pode={d.podeEditarMemoria} notify={notify} />
    </>
  );
}

// ---------- Base compartilhada ----------
const vazio = (kind = 'constituicao') => ({ kind, title: '', content: '' });
const STATUS = { rascunho: ['warn', 'Rascunho: aguarda curadoria'], aprovada: ['ok', 'Aprovada'], aposentada: ['neutral', 'Aposentada'] };

export function BaseCompartilhada({ notify, user }) {
  const { d, error, reload } = useLoad('/base');
  // Curadoria (nova entrada, aprovar, aposentar): só o proprietário da EC11. O servidor nega o resto.
  const curador = ehProprietario(user);
  const [edit, setEdit] = useState(null);
  const [aberta, setAberta] = useState(null);
  if (error) return <ErrorState message={error} />;
  if (!d) return <LoadingRows rows={3} />;
  const run = async (fn, ok) => {
    try {
      await fn();
      notify?.(ok);
      setEdit(null);
      reload();
    } catch (e) {
      notify?.(e.message, 'error');
    }
  };
  const salvar = (e) => {
    e.preventDefault();
    run(() => (edit.id ? api(`/base/${edit.id}`, { method: 'PUT', body: edit }) : api('/base', { method: 'POST', body: edit })), 'Salvo como rascunho. Outra pessoa da EC11 faz a curadoria.');
  };
  return (
    <>
      <PageHead
        title="Base compartilhada"
        lede={curador ? 'Conhecimento da EC11 que vale para todas as empresas. Nada entra em uso sem curadoria: quem escreve não aprova.' : 'Conhecimento da EC11 que os gestores seguem em todas as empresas. Só leitura; mantido pela EC11 com curadoria humana.'}
      >
        {curador && !edit && (
          <button type="button" className="btn btn-primary" onClick={() => setEdit(vazio())}>
            Nova entrada
          </button>
        )}
      </PageHead>
      {edit && (
        <form className="panel org-form-col" onSubmit={salvar}>
          {!edit.id && (
            <label className="field">
              <span className="field-label">Tipo</span>
              <Select className="input" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}>
                {d.tipos.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </label>
          )}
          <label className="field">
            <span className="field-label">Título</span>
            <input className="input" value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">Conteúdo</span>
            <textarea className="input" rows={10} value={edit.content} onChange={(e) => setEdit({ ...edit, content: e.target.value })} />
          </label>
          {edit.id && edit.status === 'aprovada' && <p className="muted">Editar uma entrada aprovada cria uma nova versão, que volta para curadoria.</p>}
          <div className="org-form">
            <button className="btn btn-primary btn-sm">Salvar rascunho</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      {d.tipos.map((t) => {
        const lista = d.entradas.filter((e) => e.kind === t.id);
        return (
          <section key={t.id} className="panel">
            <div className="panel-head">
              <h2>{t.label}</h2>
              <small className="muted">{t.texto}</small>
            </div>
            {lista.length === 0 ? (
              <p className="muted">{curador ? 'Nada ainda.' : 'A EC11 ainda não publicou nada aqui.'}</p>
            ) : (
              <ul className="arq-base">
                {lista.map((e) => (
                  <li key={e.id}>
                    <div className="org-meta-head">
                      <button type="button" className="arq-base-title" onClick={() => setAberta(aberta === e.id ? null : e.id)} aria-expanded={aberta === e.id}>
                        {e.title} <small className="muted">v{e.version}</small>
                      </button>
                      {curador && <Pill tone={STATUS[e.status][0]}>{STATUS[e.status][1]}</Pill>}
                    </div>
                    {aberta === e.id && <p className="arq-base-body">{e.content}</p>}
                    {curador && (
                      <div className="org-form">
                        {e.status !== 'aposentada' && (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit({ id: e.id, kind: e.kind, title: e.title, content: e.content, status: e.status })}>
                            Editar
                          </button>
                        )}
                        {e.status === 'rascunho' && e.createdBy !== user?.id && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => run(() => api(`/base/${e.id}/aprovar`, { method: 'POST' }), 'Aprovada. Os gestores passam a usar.')}>
                            Aprovar
                          </button>
                        )}
                        {e.status === 'rascunho' && e.createdBy === user?.id && <small className="muted">Outra pessoa da EC11 precisa aprovar.</small>}
                        {e.status !== 'aposentada' && (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => run(() => api(`/base/${e.id}/aposentar`, { method: 'POST' }), 'Aposentada.')}>
                            Aposentar
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </>
  );
}
