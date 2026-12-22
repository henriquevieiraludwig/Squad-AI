// Roteiro do Diagnóstico PENN (só proprietários da EC11): o contexto e as perguntas-guia de cada capítulo.
// O que a EC11 grava aqui vale para todos os clientes; sem roteiro gravado, vale o inicial.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { PageHead, ErrorState, LoadingRows } from '../common.jsx';
import { Pill } from '../penn/ui.jsx';
import './metodo.css';

export default function RoteiroPenn({ notify }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [aberto, setAberto] = useState(1);
  const load = useCallback(async () => {
    setError('');
    try {
      setD(await api('/metodo/penn-roteiro'));
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!d) return <LoadingRows rows={5} />;
  return (
    <>
      <PageHead title="Roteiro do PENN" lede="As perguntas-guia e o contexto de cada um dos 9 capítulos do Diagnóstico PENN. O que você grava aqui vale para todos os clientes na próxima pergunta." />
      {d.capitulos.map((c) => (
        <section className="panel" key={c.n}>
          <button className="critica-linha" onClick={() => setAberto(aberto === c.n ? null : c.n)} aria-expanded={aberto === c.n}>
            <span className="critica-cod">Cap. {c.n}</span>
            <span className="critica-txt">
              <b>{c.titulo}</b>
              <small>{c.perguntas.length} pergunta(s)</small>
            </span>
            <span className="critica-tags">{c.personalizado ? <Pill tone="ok">Roteiro da EC11</Pill> : <Pill>Inicial</Pill>}</span>
          </button>
          {aberto === c.n && <Editor cap={c} notify={notify} reload={load} />}
        </section>
      ))}
    </>
  );
}

function Editor({ cap, notify, reload }) {
  const [contexto, setContexto] = useState(cap.contexto);
  const [perguntas, setPerguntas] = useState(cap.perguntas.join('\n'));
  const [busy, setBusy] = useState(false);
  async function salvar() {
    setBusy(true);
    try {
      await api(`/metodo/penn-roteiro/${cap.n}`, { method: 'PUT', body: { contexto, perguntas } });
      notify(`Roteiro do capítulo ${cap.n} salvo.`);
      reload();
    } catch (err) {
      notify(err.message, 'error');
    }
    setBusy(false);
  }
  async function voltar() {
    setBusy(true);
    try {
      await api(`/metodo/penn-roteiro/${cap.n}`, { method: 'DELETE' });
      notify(`Capítulo ${cap.n} voltou ao roteiro inicial.`);
      reload();
    } catch (err) {
      notify(err.message, 'error');
    }
    setBusy(false);
  }
  return (
    <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
      <p className="muted small">
        Decide: {cap.decide} Entrega: {cap.entrega}
      </p>
      <div className="field">
        <label htmlFor={`ctx-${cap.n}`}>Contexto (o conceito explicado antes das perguntas)</label>
        <textarea id={`ctx-${cap.n}`} className="input" rows={3} value={contexto} onChange={(e) => setContexto(e.target.value)} maxLength={2000} />
      </div>
      <div className="field">
        <label htmlFor={`pq-${cap.n}`}>Perguntas-guia (uma por linha, na ordem em que o cliente responde)</label>
        <textarea id={`pq-${cap.n}`} className="input" rows={8} value={perguntas} onChange={(e) => setPerguntas(e.target.value)} />
      </div>
      <div className="critica-acoes">
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={salvar}>
          Salvar roteiro
        </button>
        {cap.personalizado && (
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={voltar}>
            Voltar ao inicial
          </button>
        )}
      </div>
    </div>
  );
}
