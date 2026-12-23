// Processos da empresa: o jeito de fazer a empresa andar sozinha, com gente e com os gerentes de IA.
// Começa de um modelo da EC11 ou contando um caso real (7 perguntas, uma por vez). O responsável confirma o
// desenho; a partir daí o processo roda pela frequência e cada passo vira tarefa no ToDo de quem executa.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { PageHead, ErrorState, LoadingRows, EmptyState, formatDate } from '../common.jsx';
import { Pill } from './ui.jsx';
import '../metodo/metodo.css';

const TOM_METODO = { falado: 'warn', confirmado: 'info', medido: 'ok' };

export default function ProcessosEmpresa({ notify }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [tela, setTela] = useState({ tipo: 'lista' });
  const load = useCallback(async () => {
    setError('');
    try {
      setD(await api('/processos-empresa'));
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!d) return <LoadingRows rows={5} />;
  const voltar = () => {
    setTela({ tipo: 'lista' });
    load();
  };
  if (tela.tipo === 'editor') return <Editor d={d} inicial={tela.rascunho} id={tela.id} notify={notify} onFim={(id) => (id ? setTela({ tipo: 'ver', id }) : voltar())} />;
  if (tela.tipo === 'entrevista') return <Entrevista d={d} notify={notify} onRascunho={(r) => setTela({ tipo: 'editor', rascunho: r })} onCancelar={voltar} />;
  if (tela.tipo === 'ver') return <Detalhe id={tela.id} d={d} notify={notify} onEditar={(rascunho) => setTela({ tipo: 'editor', rascunho, id: tela.id })} onVoltar={voltar} />;

  async function doModelo(id) {
    try {
      setTela({ tipo: 'editor', rascunho: (await api('/processos-empresa/rascunho', { method: 'POST', body: { modelo: id } })).rascunho });
    } catch (err) {
      notify(err.message, 'error');
    }
  }
  const tituloArea = (id) => d.areas.find((a) => a.id === id)?.titulo || id;

  return (
    <>
      <PageHead title="Processos" lede="O que se repete na empresa, escrito uma vez e cobrado sempre. Cada passo vai para o ToDo de quem executa na data certa; os passos simples podem ficar com o gerente de IA da área, e uma pessoa confere.">
        {d.podeCriar && (
          <button className="btn btn-primary" onClick={() => setTela({ tipo: 'entrevista' })}>
            Descrever um processo meu
          </button>
        )}
      </PageHead>

      {d.processos.length === 0 ? (
        <EmptyState title="Nenhum processo ainda" text={d.podeCriar ? 'Comece por um modelo abaixo ou conte como um trabalho acontece hoje.' : 'Quando você for responsável por um processo, ele aparece aqui.'} />
      ) : (
        <section className="panel">
          <h3 style={{ marginTop: 0 }}>Processos da empresa</h3>
          <ul className="proc-lista">
            {d.processos.map((p) => (
              <li key={p.id}>
                <button className="critica-linha" onClick={() => setTela({ tipo: 'ver', id: p.id })}>
                  <span className="critica-cod">{tituloArea(p.area)}</span>
                  <span className="critica-txt">
                    <b>{p.titulo}</b>
                    <small>
                      {p.cadencia} · {p.passos} passo(s){p.passosGerente ? `, ${p.passosGerente} com gerente de IA` : ''}
                      {!p.ativo ? ' · pausado' : ''}
                    </small>
                  </span>
                  <span className="critica-tags">
                    <Pill tone={TOM_METODO[p.metodo.id]}>{p.metodo.titulo}</Pill>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {d.podeCriar && (
        <section className="panel">
          <h3 style={{ marginTop: 0 }}>Modelos da EC11</h3>
          <p className="muted small">Processos que funcionam em outras empresas. Use como ponto de partida: você escolhe quem faz cada passo e ajusta ao seu jeito antes de confirmar.</p>
          {d.areas.map((a) => (
            <div key={a.id} style={{ marginBottom: 14 }}>
              <h4 style={{ margin: '8px 0' }}>{a.titulo}</h4>
              <div className="proc-modelos">
                {d.catalogo
                  .filter((m) => m.area === a.id)
                  .map((m) => (
                    <article key={m.id} className="proc-modelo">
                      <b>{m.titulo}</b>
                      <p className="muted small">{m.objetivo}</p>
                      <p className="small">
                        {m.cadencia} · {m.passos} passos
                      </p>
                      <button className="btn btn-secondary btn-sm" onClick={() => doModelo(m.id)}>
                        {m.adotado ? 'Usar de novo' : 'Usar este modelo'}
                      </button>
                    </article>
                  ))}
              </div>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

// As 7 perguntas, uma por vez. O caso real vira os passos sugeridos.
function Entrevista({ d, notify, onRascunho, onCancelar }) {
  const [i, setI] = useState(-1);
  const [r, setR] = useState({ titulo: '', area: 'financeiro' });
  const q = d.entrevista[i];
  async function gerar() {
    try {
      onRascunho((await api('/processos-empresa/rascunho', { method: 'POST', body: { entrevista: r } })).rascunho);
    } catch (err) {
      notify(err.message, 'error');
    }
  }
  return (
    <section className="panel penn-dx">
      <h2 style={{ margin: 0 }}>Descrever um processo</h2>
      {i === -1 ? (
        <>
          <p className="muted">Sete perguntas rápidas. Responda como se estivesse contando para um colega; o PENN transforma em passos e você ajusta.</p>
          <div className="field">
            <label htmlFor="pe-tit">Que trabalho é esse? Dê um nome curto.</label>
            <input id="pe-tit" className="input" value={r.titulo} onChange={(e) => setR({ ...r, titulo: e.target.value })} placeholder="Ex.: Cobrança de clientes atrasados" maxLength={120} />
          </div>
          <div className="field">
            <label htmlFor="pe-area">De que área?</label>
            <select id="pe-area" className="input" value={r.area} onChange={(e) => setR({ ...r, area: e.target.value })}>
              {d.areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.titulo}
                </option>
              ))}
            </select>
          </div>
        </>
      ) : (
        <div className="penn-dx-pergunta">
          <p className="muted small">
            Pergunta {i + 1} de {d.entrevista.length}
          </p>
          <label htmlFor={`pe-${q.id}`} className="penn-dx-q">
            {q.pergunta}
          </label>
          <p className="muted small" style={{ margin: 0 }}>
            {q.ajuda}
          </p>
          <textarea id={`pe-${q.id}`} className="input" rows={q.id === 'caso' ? 7 : 3} value={r[q.id] || ''} onChange={(e) => setR({ ...r, [q.id]: e.target.value })} />
        </div>
      )}
      <div className="penn-dx-nav">
        <button className="btn btn-ghost" onClick={i === -1 ? onCancelar : () => setI(i - 1)}>
          {i === -1 ? 'Cancelar' : 'Anterior'}
        </button>
        {i < d.entrevista.length - 1 ? (
          <button className="btn btn-primary" disabled={i === -1 && r.titulo.trim().length < 3} onClick={() => setI(i + 1)}>
            Próxima
          </button>
        ) : (
          <button className="btn btn-primary" disabled={!r.caso?.trim()} onClick={gerar}>
            Montar os passos
          </button>
        )}
      </div>
    </section>
  );
}

const vazioPasso = { titulo: '', executor: { tipo: 'pessoa', id: null }, nivel: 'importante', autonomia: 'C', prova: '', risco: '', instrucao: '' };

function Editor({ d, inicial, id, notify, onFim }) {
  const [f, setF] = useState({ kpis: [], gatilhos: '', correcoes: '', aprendizados: '', ...inicial });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setPasso = (i, patch) => setF((x) => ({ ...x, passos: x.passos.map((p, k) => (k === i ? { ...p, ...patch } : p)) }));
  const cad = f.cadencia || { tipo: 'semanal', diaSemana: 1, prazoDias: 2 };
  async function salvar() {
    setBusy(true);
    try {
      const body = { ...f, responsavelId: Number(f.responsavelId) || null };
      const r = id ? await api(`/processos-empresa/${id}`, { method: 'PUT', body }) : await api('/processos-empresa', { method: 'POST', body });
      notify(id ? 'Processo alterado. O responsável precisa confirmar o desenho de novo.' : 'Processo salvo. Agora o responsável confirma o desenho para ele começar a rodar.');
      onFim(id || r.id);
    } catch (err) {
      notify(err.message, 'error');
    }
    setBusy(false);
  }
  return (
    <section className="panel penn-dx">
      <h2 style={{ margin: 0 }}>{id ? 'Ajustar o processo' : 'Montar o processo'}</h2>
      <div className="cons-grade">
        <div className="field cons-larga">
          <label htmlFor="pr-tit">Nome</label>
          <input id="pr-tit" className="input" value={f.titulo} onChange={(e) => set('titulo', e.target.value)} maxLength={120} />
        </div>
        <div className="field cons-larga">
          <label htmlFor="pr-obj">O que este processo resolve</label>
          <input id="pr-obj" className="input" value={f.objetivo} onChange={(e) => set('objetivo', e.target.value)} maxLength={1000} />
        </div>
        <div className="field">
          <label htmlFor="pr-area">Área</label>
          <select id="pr-area" className="input" value={f.area} onChange={(e) => set('area', e.target.value)}>
            {d.areas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.titulo}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="pr-resp">Responsável</label>
          <select id="pr-resp" className="input" value={f.responsavelId || ''} onChange={(e) => set('responsavelId', e.target.value)}>
            <option value="">Escolha</option>
            {d.equipe.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nome}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="pr-cad">Frequência</label>
          <select id="pr-cad" className="input" value={cad.tipo} onChange={(e) => set('cadencia', { ...cad, tipo: e.target.value })}>
            {Object.entries(d.cadencias).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        {(cad.tipo === 'semanal' || cad.tipo === 'quinzenal') && (
          <div className="field">
            <label htmlFor="pr-dow">Dia da semana</label>
            <select id="pr-dow" className="input" value={cad.diaSemana || 1} onChange={(e) => set('cadencia', { ...cad, diaSemana: Number(e.target.value) })}>
              {d.diasSemana.slice(1).map((n, k) => (
                <option key={n} value={k + 1}>
                  {n}
                </option>
              ))}
            </select>
          </div>
        )}
        {cad.tipo === 'mensal' && (
          <div className="field">
            <label htmlFor="pr-dom">Dia do mês</label>
            <input id="pr-dom" type="number" min={1} max={28} className="input" value={cad.diaMes || 5} onChange={(e) => set('cadencia', { ...cad, diaMes: Number(e.target.value) })} />
          </div>
        )}
        <div className="field">
          <label htmlFor="pr-prazo">Prazo (dias úteis)</label>
          <input id="pr-prazo" type="number" min={0} max={20} className="input" value={cad.prazoDias ?? 2} onChange={(e) => set('cadencia', { ...cad, prazoDias: Number(e.target.value) })} />
        </div>
      </div>

      <h3 style={{ marginBottom: 0 }}>Passos</h3>
      <p className="muted small" style={{ margin: 0 }}>
        Em ordem. Passo de gerente de IA só com autonomia A ou B; o que é irreversível ou leva a assinatura de alguém (C) fica com uma pessoa.
      </p>
      {f.passos.map((p, i) => (
        <article key={i} className="cons-dor proc-passo">
          <div className="cons-grade">
            <div className="field cons-larga">
              <label htmlFor={`pp-t-${i}`}>Passo {i + 1}</label>
              <input id={`pp-t-${i}`} className="input" value={p.titulo} onChange={(e) => setPasso(i, { titulo: e.target.value })} maxLength={200} />
            </div>
            <div className="field">
              <label htmlFor={`pp-q-${i}`}>Quem faz</label>
              <select
                id={`pp-q-${i}`}
                className="input"
                value={p.executor.tipo === 'gerente' ? `g:${p.executor.gerente}` : p.executor.id ? `p:${p.executor.id}` : ''}
                onChange={(e) => {
                  const [t, v] = e.target.value.split(':');
                  setPasso(i, t === 'g' ? { executor: { tipo: 'gerente', gerente: v }, autonomia: p.autonomia === 'C' ? 'A' : p.autonomia } : { executor: { tipo: 'pessoa', id: Number(v) || null } });
                }}
              >
                <option value="">Escolha</option>
                <optgroup label="Pessoas">
                  {d.equipe.map((u) => (
                    <option key={u.id} value={`p:${u.id}`}>
                      {u.nome}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Gerentes de IA">
                  {Object.entries(d.gerentes).map(([k, g]) => (
                    <option key={k} value={`g:${k}`} disabled={!g.liberado}>
                      {g.nome}
                      {g.liberado ? '' : ' (não liberado)'}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>
            <div className="field">
              <label htmlFor={`pp-n-${i}`}>Importância</label>
              <select id={`pp-n-${i}`} className="input" value={p.nivel} onChange={(e) => setPasso(i, { nivel: e.target.value })}>
                {Object.entries(d.niveis).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.titulo}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`pp-a-${i}`}>Autonomia</label>
              <select id={`pp-a-${i}`} className="input" value={p.autonomia} onChange={(e) => setPasso(i, { autonomia: e.target.value })} title={d.autonomia[p.autonomia]?.regra}>
                {Object.entries(d.autonomia).map(([k, v]) => (
                  <option key={k} value={k} disabled={k === 'C' && p.executor.tipo === 'gerente'}>
                    {v.titulo}
                  </option>
                ))}
              </select>
            </div>
            <div className="field cons-larga">
              <label htmlFor={`pp-p-${i}`}>Como se prova que foi feito</label>
              <input id={`pp-p-${i}`} className="input" value={p.prova} onChange={(e) => setPasso(i, { prova: e.target.value })} placeholder={d.niveis[p.nivel]?.prova} maxLength={300} />
            </div>
            {p.executor.tipo === 'gerente' && (
              <div className="field cons-larga">
                <label htmlFor={`pp-i-${i}`}>Como o gerente deve fazer (opcional)</label>
                <input id={`pp-i-${i}`} className="input" value={p.instrucao || ''} onChange={(e) => setPasso(i, { instrucao: e.target.value })} maxLength={1500} />
              </div>
            )}
          </div>
          <div className="critica-acoes">
            <button className="btn btn-ghost btn-sm" disabled={i === 0} onClick={() => setF((x) => { const ps = [...x.passos]; [ps[i - 1], ps[i]] = [ps[i], ps[i - 1]]; return { ...x, passos: ps }; })}>
              Subir
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setF((x) => ({ ...x, passos: x.passos.filter((_, k) => k !== i) }))}>
              Tirar
            </button>
          </div>
        </article>
      ))}
      <div>
        <button className="btn btn-ghost" onClick={() => set('passos', [...f.passos, { ...vazioPasso }])}>
          Acrescentar passo
        </button>
      </div>

      <details>
        <summary className="muted">Indicadores, gatilhos, correções e aprendizados</summary>
        <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
          <div className="field">
            <label htmlFor="pr-kpi">Indicador que mostra se o processo funciona</label>
            <input id="pr-kpi" className="input" value={f.kpis[0]?.nome || ''} onChange={(e) => set('kpis', [{ ...(f.kpis[0] || {}), nome: e.target.value }])} placeholder="Ex.: inadimplência" />
          </div>
          <div className="cons-grade">
            <div className="field">
              <label htmlFor="pr-kf">Fonte</label>
              <input id="pr-kf" className="input" value={f.kpis[0]?.fonte || ''} onChange={(e) => set('kpis', [{ ...(f.kpis[0] || {}), fonte: e.target.value }])} placeholder="ERP, planilha…" />
            </div>
            <div className="field">
              <label htmlFor="pr-km">Meta</label>
              <input id="pr-km" className="input" value={f.kpis[0]?.meta || ''} onChange={(e) => set('kpis', [{ ...(f.kpis[0] || {}), meta: e.target.value }])} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="pr-gat">O que mais dispara o processo ou um alerta</label>
            <input id="pr-gat" className="input" value={f.gatilhos} onChange={(e) => set('gatilhos', e.target.value)} maxLength={600} />
          </div>
          <div className="field">
            <label htmlFor="pr-cor">Correções (causa raiz do que falhou)</label>
            <textarea id="pr-cor" className="input" rows={3} value={f.correcoes} onChange={(e) => set('correcoes', e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="pr-apr">Aprendizados</label>
            <textarea id="pr-apr" className="input" rows={3} value={f.aprendizados} onChange={(e) => set('aprendizados', e.target.value)} />
          </div>
        </div>
      </details>

      <div className="penn-dx-nav">
        <button className="btn btn-ghost" onClick={() => onFim(id || null)}>
          Cancelar
        </button>
        <button className="btn btn-primary" disabled={busy} onClick={salvar}>
          Salvar processo
        </button>
      </div>
    </section>
  );
}

function Detalhe({ id, d, notify, onEditar, onVoltar }) {
  const [x, setX] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      setX(await api(`/processos-empresa/${id}`));
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [id, notify]);
  useEffect(() => {
    load();
  }, [load]);
  if (!x) return <LoadingRows rows={4} />;
  const p = x.processo;
  const quem = (passo) => (passo.executor.tipo === 'gerente' ? d.gerentes[passo.executor.gerente]?.nome : d.equipe.find((u) => u.id === passo.executor.id)?.nome || 'pessoa que saiu');
  async function acao(path, body, msg) {
    setBusy(true);
    try {
      await api(`/processos-empresa/${id}/${path}`, { method: 'POST', body });
      notify(msg);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    }
    setBusy(false);
  }
  return (
    <>
      <PageHead manter title={p.titulo} lede={p.dados.objetivo}>
        <button className="btn btn-ghost" onClick={onVoltar}>
          Voltar
        </button>
        {p.podeEditar && (
          <button className="btn btn-secondary" onClick={() => onEditar({ ...p.dados })}>
            Ajustar
          </button>
        )}
      </PageHead>
      <section className="panel penn-dx">
        <div className="penn-dx-cab">
          <Pill tone={TOM_METODO[p.metodo.id]}>{p.metodo.titulo}</Pill>
          <span className="muted small">{p.metodo.texto}</span>
        </div>
        <p style={{ margin: 0 }}>
          <b>Frequência:</b> {p.cadencia} · <b>Responsável:</b> {d.equipe.find((u) => u.id === p.dados.responsavelId)?.nome || '—'} · versão {p.versao}
          {!p.ativo && ' · pausado'}
        </p>
        <ol className="proc-passos">
          {p.dados.passos.map((s, i) => (
            <li key={i}>
              <b>{s.titulo}</b>
              <span className="muted small">
                {' '}
                · {quem(s)} · {d.niveis[s.nivel]?.titulo} · autonomia {s.autonomia} · prova: {s.prova}
              </span>
            </li>
          ))}
        </ol>
        <div className="critica-acoes">
          {p.status === 'falado' && p.podeConfirmar && (
            <button className="btn btn-primary" disabled={busy} onClick={() => acao('confirmar', {}, 'Desenho confirmado. O processo roda pela frequência.')}>
              Confirmo que o processo é assim
            </button>
          )}
          {p.status === 'falado' && !p.podeConfirmar && <span className="muted">Falta o responsável confirmar o desenho para o processo começar a rodar.</span>}
          {p.status === 'confirmado' && p.podeEditar && (
            <>
              <button className="btn btn-secondary" disabled={busy || !p.ativo} onClick={() => acao('rodar', {}, 'Rodada gerada: as tarefas estão no ToDo de cada um.')}>
                Rodar agora
              </button>
              <button className="btn btn-ghost" disabled={busy} onClick={() => acao('ativo', { ativo: !p.ativo }, p.ativo ? 'Processo pausado.' : 'Processo retomado.')}>
                {p.ativo ? 'Pausar' : 'Retomar'}
              </button>
            </>
          )}
        </div>
      </section>

      <section className="panel">
        <h3 style={{ marginTop: 0 }}>Registro das rodadas</h3>
        {x.rodadas.length === 0 ? (
          <p className="muted">Ainda não rodou. {p.status === 'confirmado' ? 'A primeira rodada sai no próximo dia da frequência.' : ''}</p>
        ) : (
          x.rodadas.map((r) => (
            <div key={r.id} className="proc-rodada">
              <h4 style={{ margin: '6px 0' }}>
                {r.rotulo} · prazo {formatDate(r.prazo)}
                {r.manual ? ' · rodada manual' : ''}
              </h4>
              <table className="table">
                <thead>
                  <tr>
                    <th>Passo</th>
                    <th>Quem</th>
                    <th>Situação</th>
                    <th>Prova</th>
                  </tr>
                </thead>
                <tbody>
                  {r.tarefas.map((t) => (
                    <tr key={t.id}>
                      <td>{p.dados.passos[t.passo]?.titulo || `Passo ${t.passo + 1}`}</td>
                      <td>{t.agente ? `${t.agente}, conferido por ${t.responsavel}` : t.responsavel}</td>
                      <td>
                        <Pill tone={t.fechada ? 'ok' : t.nota ? 'warn' : 'neutral'}>{t.fechada ? 'Validada' : t.estado}</Pill>
                        {t.nota && <div className="muted small">{t.nota}</div>}
                      </td>
                      <td className="small">{t.prova || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))
        )}
        <p className="muted small">
          As tarefas de cada passo estão no <Link to="/app/todo">ToDo</Link> de quem executa e seguem a régua de cobrança. Quem executa não valida.
        </p>
      </section>
    </>
  );
}
