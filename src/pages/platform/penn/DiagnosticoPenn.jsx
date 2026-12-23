// Diagnóstico PENN: o plano da empresa em 9 capítulos, um de cada vez. Em cada capítulo: o conceito, as
// perguntas-guia uma por vez, a análise da IA (insights, confronto, lacunas) e a síntese que só o dono confirma.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { PageHead, ErrorState, LoadingRows, formatDate } from '../common.jsx';
import { Pill } from './ui.jsx';
import '../metodo/metodo.css';

const STATUS = { nao_iniciado: ['A fazer', 'neutral'], em_andamento: ['Em andamento', 'warn'], em_revisao: ['Para confirmar', 'warn'], confirmado: ['Confirmado', 'ok'] };
const NIVEL = { fraca: ['Fraca', 'danger'], ok: ['Razoável', 'warn'], forte: ['Forte', 'ok'] };

export default function DiagnosticoPenn({ notify }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [sel, setSel] = useState(null);
  const [relatorio, setRelatorio] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await api('/penn/diagnostico');
      setD(r);
      setSel((s) => s || r.atual || 9);
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function abrirRelatorio() {
    try {
      setRelatorio((await api('/penn/diagnostico/relatorio')).markdown);
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!d) return <LoadingRows rows={5} />;
  const cap = d.capitulos.find((c) => c.n === sel);

  return (
    <>
      <PageHead title="Diagnóstico PENN" lede="O plano da sua empresa em 9 capítulos, um de cada vez. O PENN explica, pergunta, confronta e resume; você responde e confirma. Nada avança sem a sua confirmação.">
        <button className="btn btn-secondary" onClick={abrirRelatorio} disabled={!d.confirmados}>
          Relatório
        </button>
      </PageHead>

      <section className="panel penn-dx-topo">
        <p className="penn-dx-progresso">
          <b>{d.progresso}</b> · {d.confirmados} de 9 confirmados
        </p>
        <ol className="penn-dx-caps">
          {d.capitulos.map((c) => (
            <li key={c.n}>
              <button className={`penn-dx-cap s-${c.status} ${c.n === sel ? 'sel' : ''}`} disabled={!c.aberto} onClick={() => setSel(c.n)} aria-current={c.n === sel ? 'step' : undefined} title={c.aberto ? c.titulo : 'Confirme o capítulo anterior para abrir'}>
                <span>{c.n}</span>
                <small>{c.titulo}</small>
              </button>
            </li>
          ))}
        </ol>
      </section>

      {cap && <Capitulo key={`${cap.n}-${cap.status}-${cap.versao}`} cap={cap} ciclo={d.ciclo} podeConfirmar={d.podeConfirmar} notify={notify} reload={load} onAvancar={(n) => setSel(n)} />}

      <section className="panel">
        <h3 style={{ marginTop: 0 }}>As regras do PENN</h3>
        <ul>
          {d.regras.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </section>

      {relatorio && <RelatorioDialog markdown={relatorio} onClose={() => setRelatorio(null)} />}
    </>
  );
}

// O método sabe parar: sem a informação que o capítulo exige, registra o que falta e quem decide, e espera.
function Parada({ cap, podeConfirmar, sugestao, notify, reload }) {
  const [aberto, setAberto] = useState(false);
  const [f, setF] = useState({ falta: sugestao?.falta || '', quem: sugestao?.quem || '' });
  const [busy, setBusy] = useState(false);
  async function enviar(path, body, msg) {
    setBusy(true);
    try {
      await api(`/penn/diagnostico/${cap.n}/${path}`, { method: 'POST', body });
      notify(msg);
      setAberto(false);
      await reload();
    } catch (err) {
      notify(err.message, 'error');
    }
    setBusy(false);
  }
  if (cap.parada) {
    return (
      <div className="form-alert" style={{ display: 'grid', gap: 6 }}>
        <b>Capítulo parado por falta de informação.</b>
        <span>O que falta: {cap.parada.falta}</span>
        <span>Quem precisa decidir: {cap.parada.quem}</span>
        <span className="muted small">O PENN não avança com lacuna: aponta o que falta e espera. Um plano que avança sem informação é ficção.</span>
        {podeConfirmar && (
          <div>
            <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => enviar('retomar', {}, `Capítulo ${cap.n} retomado.`)}>
              A informação chegou: retomar
            </button>
          </div>
        )}
      </div>
    );
  }
  if (!podeConfirmar) return null;
  return (
    <div>
      {sugestao && !aberto && (
        <p className="form-alert" style={{ margin: '0 0 8px' }}>
          A análise apontou que falta informação: {sugestao.falta}
        </p>
      )}
      {aberto ? (
        <div style={{ display: 'grid', gap: 8 }}>
          <div className="field">
            <label htmlFor={`par-f-${cap.n}`}>O que falta para fechar o capítulo</label>
            <input id={`par-f-${cap.n}`} className="input" value={f.falta} onChange={(e) => setF({ ...f, falta: e.target.value })} maxLength={800} placeholder="Ex.: o preço final de cada plano e a meta de margem" />
          </div>
          <div className="field">
            <label htmlFor={`par-q-${cap.n}`}>Quem precisa decidir ou trazer</label>
            <input id={`par-q-${cap.n}`} className="input" value={f.quem} onChange={(e) => setF({ ...f, quem: e.target.value })} maxLength={200} placeholder="Ex.: os sócios" />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-secondary btn-sm" disabled={busy || f.falta.trim().length < 5 || f.quem.trim().length < 2} onClick={() => enviar('parar', f, `Capítulo ${cap.n} parado até a informação chegar.`)}>
              Parar o capítulo
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setAberto(false)}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button className="btn btn-ghost btn-sm" onClick={() => setAberto(true)}>
          Falta informação para fechar este capítulo
        </button>
      )}
    </div>
  );
}

function Capitulo({ cap, ciclo, podeConfirmar, notify, reload, onAvancar }) {
  const total = cap.perguntas.length;
  const primeiraVazia = cap.perguntas.findIndex((_, i) => !cap.respostas[i]);
  const [i, setI] = useState(primeiraVazia >= 0 ? primeiraVazia : total - 1);
  const [respostas, setRespostas] = useState(cap.respostas);
  const [busy, setBusy] = useState('');
  const [analise, setAnalise] = useState(cap.analise);
  const [sintese, setSintese] = useState(cap.analise?.sintese || cap.sintese || '');
  const [conferi, setConferi] = useState(false);
  const feitas = cap.perguntas.filter((_, k) => respostas[k]?.trim()).length;
  const [st, tom] = STATUS[cap.status];

  async function salvar(proxima) {
    setBusy('salvar');
    try {
      await api(`/penn/diagnostico/${cap.n}/respostas`, { method: 'PUT', body: { respostas: { [i]: respostas[i] || '' } } });
      if (proxima && i < total - 1) setI(i + 1);
    } catch (err) {
      notify(err.message, 'error');
    }
    setBusy('');
  }
  async function analisar() {
    setBusy('analisar');
    try {
      await api(`/penn/diagnostico/${cap.n}/respostas`, { method: 'PUT', body: { respostas } });
      const r = await api(`/penn/diagnostico/${cap.n}/analisar`, { method: 'POST' });
      setAnalise(r.analise);
      setSintese(r.analise.sintese);
    } catch (err) {
      notify(err.message, 'error');
    }
    setBusy('');
  }
  async function confirmar() {
    setBusy('confirmar');
    try {
      const r = await api(`/penn/diagnostico/${cap.n}/confirmar`, { method: 'POST', body: { sintese, conferiNumeros: conferi } });
      notify(`Capítulo ${cap.n} confirmado. ${r.progresso}.`);
      await reload();
      if (r.atual) onAvancar(r.atual);
    } catch (err) {
      notify(err.message, 'error');
      setBusy('');
    }
  }
  async function reabrir() {
    setBusy('reabrir');
    try {
      await api(`/penn/diagnostico/${cap.n}/reabrir`, { method: 'POST' });
      notify(`Capítulo ${cap.n} reaberto.`);
      await reload();
    } catch (err) {
      notify(err.message, 'error');
      setBusy('');
    }
  }

  return (
    <section className="panel penn-dx">
      <div className="penn-dx-cab">
        <span className="muted small">Capítulo {cap.n} de 9</span>
        <Pill tone={tom}>{st}</Pill>
      </div>
      <h2 style={{ margin: 0 }}>{cap.titulo}</h2>
      <div className="penn-dx-conceito">
        <p>
          <b>O que se decide:</b> {cap.decide}
        </p>
        <p>
          <b>O que se entrega:</b> {cap.entrega}
        </p>
        {cap.enfrentar && (
          <p>
            <b>O que este capítulo obriga a enfrentar:</b> {cap.enfrentar}
          </p>
        )}
        {cap.ferramentas && <p className="muted small">Ferramentas: {cap.ferramentas}</p>}
        <p>{cap.contexto}</p>
      </div>
      {cap.status !== 'confirmado' && <Parada cap={cap} podeConfirmar={podeConfirmar} sugestao={analise?.parar} notify={notify} reload={reload} />}

      {cap.status === 'confirmado' ? (
        <>
          <h3>O que ficou construído</h3>
          <p className="penn-dx-sintese">{cap.sintese}</p>
          <p className="muted small">Confirmado em {formatDate(cap.confirmadoEm, true)}.</p>
          {podeConfirmar && (
            <button className="btn btn-ghost" disabled={Boolean(busy)} onClick={reabrir}>
              Reabrir para revisar
            </button>
          )}
        </>
      ) : (
        <>
          <div className="penn-dx-pergunta">
            <p className="muted small">
              Pergunta {i + 1} de {total} · {feitas} respondida(s)
            </p>
            <label htmlFor={`pq-${cap.n}-${i}`} className="penn-dx-q">
              {cap.perguntas[i]}
            </label>
            <textarea id={`pq-${cap.n}-${i}`} className="input" rows={5} maxLength={3000} value={respostas[i] || ''} onChange={(e) => setRespostas((r) => ({ ...r, [i]: e.target.value }))} placeholder="Responda do seu jeito. Exemplo real vale mais que frase bonita." />
            <div className="penn-dx-nav">
              <button className="btn btn-ghost" disabled={i === 0 || Boolean(busy)} onClick={() => setI(i - 1)}>
                Anterior
              </button>
              <Link className="btn btn-ghost" to="/app/penn-ia">
                Pedir ajuda ao PENN
              </Link>
              <button className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => salvar(true)}>
                {i < total - 1 ? 'Salvar e próxima' : 'Salvar'}
              </button>
            </div>
            <div className="penn-dx-bolinhas" aria-hidden="true">
              {cap.perguntas.map((_, k) => (
                <button key={k} className={`${respostas[k]?.trim() ? 'feita' : ''} ${k === i ? 'atual' : ''}`} onClick={() => setI(k)} tabIndex={-1} />
              ))}
            </div>
          </div>

          <div className="penn-dx-analise">
            <button className="btn btn-primary" disabled={feitas < total || Boolean(busy)} onClick={analisar}>
              {busy === 'analisar' ? 'O PENN está analisando…' : analise ? 'Analisar de novo' : 'Analisar com o PENN'}
            </button>
            {feitas < total && <span className="muted small"> Responda as {total} perguntas para o PENN analisar.</span>}
          </div>

          {analise && (
            <>
              {analise.insights.length > 0 && (
                <div>
                  <h3>O que o PENN observou</h3>
                  <ul>
                    {analise.insights.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
              )}
              {analise.confronto.length > 0 && (
                <div>
                  <h3>Confronto das respostas</h3>
                  <ul className="penn-dx-confronto">
                    {analise.confronto.map((c) => (
                      <li key={c.pergunta}>
                        <Pill tone={NIVEL[c.nivel][1]}>{NIVEL[c.nivel][0]}</Pill>{' '}
                        <button className="link-btn" onClick={() => setI(c.pergunta - 1)}>
                          Pergunta {c.pergunta}
                        </button>
                        : {c.avaliacao}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {analise.lacunas.length > 0 && (
                <div>
                  <h3>O que faltou</h3>
                  <p className="muted small">Complete as respostas acima e peça a análise de novo, se quiser.</p>
                  <ul>
                    {analise.lacunas.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="field">
                <label htmlFor={`sint-${cap.n}`}>Síntese do capítulo (revise e ajuste com as suas palavras)</label>
                <textarea id={`sint-${cap.n}`} className="input" rows={8} value={sintese} onChange={(e) => setSintese(e.target.value)} maxLength={8000} />
              </div>
              {analise.numerosSemFonte?.length > 0 && (
                <label className="metodo-check form-alert">
                  <input type="checkbox" checked={conferi} onChange={(e) => setConferi(e.target.checked)} />
                  <span>A síntese tem número que não aparece nas suas respostas ({analise.numerosSemFonte.join(', ')}). Conferi e o número está certo.</span>
                </label>
              )}
              {podeConfirmar ? (
                <button className="btn btn-primary" disabled={Boolean(busy) || sintese.trim().length < 40} onClick={confirmar}>
                  {busy === 'confirmar' ? 'Confirmando…' : `Confirmar o capítulo ${cap.n}${cap.n < 9 ? ' e seguir' : ''}`}
                </button>
              ) : (
                <p className="muted">Só o dono confirma o capítulo. Avise o dono que a síntese está pronta.</p>
              )}
            </>
          )}
        </>
      )}
      <details className="penn-dx-ciclo">
        <summary>Como o PENN conduz cada capítulo</summary>
        <ol>
          {ciclo.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ol>
      </details>
    </section>
  );
}

function RelatorioDialog({ markdown, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  function baixar() {
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'diagnostico-penn.md';
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <dialog ref={ref} className="dialog dialog-wide" onClose={onClose} aria-labelledby="rel-penn">
      <div className="dialog-head">
        <h2 id="rel-penn">Relatório do Diagnóstico PENN</h2>
        <p>Só os capítulos confirmados. Documento confidencial.</p>
      </div>
      <div className="dialog-body">
        <pre className="doc-preview">{markdown}</pre>
      </div>
      <div className="dialog-foot">
        <button className="btn btn-ghost" onClick={onClose}>
          Fechar
        </button>
        <button className="btn btn-primary" onClick={baixar}>
          Baixar (.md)
        </button>
      </div>
    </dialog>
  );
}
