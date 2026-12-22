// Roteiro das entrevistas do Diagnóstico Consultivo (só proprietários da EC11): as perguntas SPIN de cada setor.
// O que a EC11 grava aqui vale para todos os clientes; sem roteiro gravado, vale o inicial.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { PageHead, ErrorState, LoadingRows } from '../common.jsx';
import { Pill } from '../penn/ui.jsx';
import './metodo.css';

export default function RoteiroConsultivo({ notify }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [aberto, setAberto] = useState('executivo');
  const load = useCallback(async () => {
    setError('');
    try {
      setD(await api('/metodo/consultivo-roteiro'));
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
      <PageHead title="Roteiro do Consultivo" lede="As perguntas das entrevistas investigativas, por setor e por bloco (situação, desafios, implicações e visão de solução). Vale para todos os clientes na próxima entrevista." />
      {d.setores.map((s) => (
        <section className="panel" key={s.id}>
          <button className="critica-linha" onClick={() => setAberto(aberto === s.id ? null : s.id)} aria-expanded={aberto === s.id}>
            <span className="critica-cod">{s.mvp ? 'MVP' : 'Opcional'}</span>
            <span className="critica-txt">
              <b>{s.titulo}</b>
              <small>{Object.values(s.blocos).flat().length} pergunta(s)</small>
            </span>
            <span className="critica-tags">{s.personalizado ? <Pill tone="ok">Roteiro da EC11</Pill> : <Pill>Inicial</Pill>}</span>
          </button>
          {aberto === s.id && <Editor setor={s} blocos={d.blocos} notify={notify} reload={load} />}
        </section>
      ))}
    </>
  );
}

function Editor({ setor, blocos, notify, reload }) {
  const [f, setF] = useState(Object.fromEntries(blocos.map((b) => [b.id, setor.blocos[b.id].join('\n')])));
  const [busy, setBusy] = useState(false);
  async function enviar(method, msg) {
    setBusy(true);
    try {
      await api(`/metodo/consultivo-roteiro/${setor.id}`, { method, body: method === 'PUT' ? f : undefined });
      notify(msg);
      reload();
    } catch (err) {
      notify(err.message, 'error');
    }
    setBusy(false);
  }
  return (
    <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
      {blocos.map((b) => (
        <div className="field" key={b.id}>
          <label htmlFor={`rc-${setor.id}-${b.id}`}>{b.titulo} (uma pergunta por linha)</label>
          <textarea id={`rc-${setor.id}-${b.id}`} className="input" rows={4} value={f[b.id]} onChange={(e) => setF((x) => ({ ...x, [b.id]: e.target.value }))} />
        </div>
      ))}
      <div className="critica-acoes">
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => enviar('PUT', `Roteiro de ${setor.titulo} salvo.`)}>
          Salvar roteiro
        </button>
        {setor.personalizado && (
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => enviar('DELETE', `${setor.titulo} voltou ao roteiro inicial.`)}>
            Voltar ao inicial
          </button>
        )}
      </div>
    </div>
  );
}
