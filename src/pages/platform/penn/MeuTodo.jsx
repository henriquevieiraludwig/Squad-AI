// Meu ToDo: as tarefas da pessoa. Para confirmar, anexa a evidência; depois o Gestor de Projetos valida.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { ErrorState, LoadingRows, EmptyState } from '../common.jsx';
import { IconListCheck } from '../../../components/Icons.jsx';
import { Pill, LEVEL_TONE } from './ui.jsx';

const fmtDue = (d) => d.split('-').reverse().slice(0, 2).join('/');

export default function MeuTodo({ user, notify }) {
  const [tasks, setTasks] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setTasks((await api('/tasks?scope=mine')).tasks);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <h1>Meu ToDo</h1>
          <p>
            {user.name} · o que é seu para fazer, com a prova que cada tarefa pede
          </p>
        </div>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!tasks && !error && <LoadingRows rows={3} />}
      {tasks && tasks.length === 0 && (
        <section className="panel">
          <EmptyState icon={<IconListCheck />} title="Nada para você agora" text="Quando alguém combinar uma tarefa com você, ela aparece aqui com o prazo e a evidência pedida." />
        </section>
      )}
      {tasks && tasks.length > 0 && (
        <ul className="ptodo">
          {tasks.map((t) => (
            <TodoCard key={t.id} t={t} onDone={load} notify={notify} />
          ))}
        </ul>
      )}
    </>
  );
}

function TodoCard({ t, onDone, notify }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [file, setFile] = useState('');
  const [busy, setBusy] = useState(false);
  const status =
    t.state === 6 ? (
      <Pill tone="ok">Validada</Pill>
    ) : t.state === 5 ? (
      <Pill tone="info">Confirmada, falta validar</Pill>
    ) : t.escalation.daysLate > 0 ? (
      <Pill tone={t.situation.tone}>{t.situation.label}</Pill>
    ) : (
      <Pill tone={LEVEL_TONE[t.level]}>{t.levelLabel}</Pill>
    );

  async function confirm() {
    setBusy(true);
    try {
      await api(`/tasks/${t.id}/confirm`, { method: 'POST', body: { note, file } });
      notify('Confirmado. Agora o Gestor de Projetos confere a evidência.');
      onDone();
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="panel ptodo-card">
      <div className="ptodo-top">
        <div>
          <strong>{t.what}</strong>
          <span className="muted">
            {fmtDue(t.dueDate)} · {t.stateLabel.toLowerCase()}
          </span>
        </div>
        {status}
      </div>
      {t.adjustNote && t.state === 4 && <p className="palert palert-warn">Ajuste pedido: {t.adjustNote}</p>}
      {t.canConfirm && !open && (
        <>
          <p className="muted">
            Passo {t.state} de 6. Para confirmar: {t.evidenceRule}.
          </p>
          <button className="btn btn-primary" onClick={() => setOpen(true)}>
            Confirmar que fiz
          </button>
        </>
      )}
      {t.canConfirm && open && (
        <div className="ptodo-confirm">
          <div className="field">
            <label htmlFor={`f-${t.id}`}>Evidência (nome do arquivo ou documento)</label>
            <input id={`f-${t.id}`} className="input" value={file} onChange={(e) => setFile(e.target.value)} placeholder="Ex.: proposta-assinada.pdf, foto-da-escala.jpg" />
          </div>
          <div className="field">
            <label htmlFor={`n-${t.id}`}>O que foi feito</label>
            <textarea id={`n-${t.id}`} className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="pactions">
            <button className="btn btn-secondary" onClick={() => setOpen(false)}>
              Cancelar
            </button>
            <button className="btn btn-primary" onClick={confirm} disabled={busy}>
              {busy ? 'Enviando…' : 'Confirmar'}
            </button>
          </div>
          <p className="hint">Depois, o Gestor de Projetos valida. Quem confirma não valida.</p>
        </div>
      )}
    </li>
  );
}
