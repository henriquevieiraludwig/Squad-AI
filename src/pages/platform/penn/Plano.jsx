// Plano de ação: as tarefas que a pessoa pode ver (a API recorta por área), com estado, nível, prazo e evidência.
// Dentro de uma área (aba Planos), mostra só as tarefas daquela área. A tarefa só fecha com prova.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../../api.js';
import { can } from '../../../auth.jsx';
import { ErrorState, LoadingRows, EmptyState } from '../common.jsx';
import { IconListCheck, IconPlus } from '../../../components/Icons.jsx';
import { Pill, LEVEL_TONE, TaskStepper } from './ui.jsx';
import Select from '../../../components/Select.jsx';

const fmtDue = (d) => d.split('-').reverse().slice(0, 2).join('/');
const FILTERS = [
  ['todas', 'Todas'],
  ['atrasadas', 'Atrasadas'],
  ['criticas', 'Críticas'],
  ['validar', 'Falta validar'],
  ['propostas', 'Propostas'],
];

export default function Plano({ user, notify, area = null }) {
  const [data, setData] = useState(null);
  const [people, setPeople] = useState([]);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('todas');
  const [person, setPerson] = useState('');
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const [t, p] = await Promise.all([api('/tasks'), api('/people')]);
      setData(t);
      setPeople(p.people);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const tasks = useMemo(() => (data?.tasks || []).filter((t) => !area || t.area === area.id), [data, area]);
  const shown = useMemo(
    () =>
      tasks.filter(
        (t) =>
          (filter === 'todas' ||
            (filter === 'atrasadas' && t.escalation.daysLate > 0 && t.state < 5) ||
            (filter === 'criticas' && t.level === 'critico') ||
            (filter === 'validar' && t.state === 5) ||
            (filter === 'propostas' && t.state === 1)) &&
          (!person || String(t.responsibleId) === person),
      ),
    [tasks, filter, person],
  );
  const counts = {
    late: tasks.filter((t) => t.escalation.daysLate > 0 && t.state < 5),
    validate: tasks.filter((t) => t.state === 5),
    open: tasks.filter((t) => t.state >= 2 && t.state <= 4 && t.escalation.daysLate <= 0),
    done: tasks.filter((t) => t.state === 6),
  };
  const sel = tasks.find((t) => t.id === selected) || null;

  async function act(path, body, msg) {
    try {
      await api(`/tasks/${sel.id}/${path}`, { method: 'POST', body });
      notify(msg);
      await load();
    } catch (e) {
      notify(e.message, 'error');
    }
  }

  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <h1>{area ? `Plano de ação · ${area.label}` : 'Plano de ação'}</h1>
          <p>{tasks.filter((t) => t.state < 6).length} ações em aberto · estado, nível, prazo e evidência</p>
        </div>
        {can(user, 'tarefas') && (
          <div className="page-head-actions">
            <button className="btn btn-primary" onClick={() => setCreating(true)}>
              <IconPlus /> Nova tarefa
            </button>
          </div>
        )}
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {!data && !error && <LoadingRows rows={5} />}
      {data && (
        <>
          <div className="pfilters">
            {FILTERS.map(([k, l]) => (
              <button key={k} type="button" className={`pchip ${filter === k ? 'is-on' : ''}`} onClick={() => setFilter(k)}>
                {l}
              </button>
            ))}
            <Select className="input pselect" value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Filtrar por pessoa">
              <option value="">Todas as pessoas</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>

          <ul className="pkpis">
            <li className="tone-danger">
              <span>Atrasadas</span>
              <strong>{counts.late.length}</strong>
              <Pill tone="danger">{counts.late.filter((t) => t.level === 'critico').length} crítica(s)</Pill>
            </li>
            <li className="tone-warn">
              <span>Falta validar</span>
              <strong>{counts.validate.length}</strong>
              <Pill tone="warn">Aguarda conferência</Pill>
            </li>
            <li className="tone-neutral">
              <span>Em andamento</span>
              <strong>{counts.open.length}</strong>
              <Pill>Dentro do prazo</Pill>
            </li>
            <li className="tone-ok">
              <span>Validadas</span>
              <strong>{counts.done.length}</strong>
              <Pill tone="ok">Com evidência</Pill>
            </li>
          </ul>

          {tasks.length === 0 ? (
            <section className="panel">
              <EmptyState icon={<IconListCheck />} title="Nenhuma ação no plano ainda" text="Crie uma tarefa ou peça ao PENN no chat. Toda tarefa tem um responsável, o que fazer, por quê e prazo." />
            </section>
          ) : (
            <section className="panel ptable-wrap">
              <table className="ptable">
                <thead>
                  <tr>
                    <th>Ação</th>
                    <th>Responsável</th>
                    <th>Nível</th>
                    <th>Prazo</th>
                    <th>Situação</th>
                    <th>Evidência</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((t) => (
                    <tr key={t.id} className={t.id === selected ? 'is-selected' : ''} onClick={() => setSelected(t.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSelected(t.id)}>
                      <td>{t.what}</td>
                      <td>{t.responsibleName}</td>
                      <td>
                        <Pill tone={LEVEL_TONE[t.level]}>{t.levelLabel}</Pill>
                      </td>
                      <td className="tabular">{fmtDue(t.dueDate)}</td>
                      <td>
                        <Pill tone={t.state === 1 ? 'gold' : t.situation.tone}>{t.state === 1 ? 'Proposta, aguarda aprovação' : t.situation.label}</Pill>
                      </td>
                      <td className="muted">{t.evidence?.file || (t.evidence?.note ? 'Declaração' : '—')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {shown.length === 0 && <p className="muted" style={{ padding: 16 }}>Nenhuma tarefa com esse filtro.</p>}
            </section>
          )}

          {sel && <TaskDetail t={sel} onAct={act} />}
          <p className="hint">Régua de cobrança: crítico e importante têm lembrete em D+1 e escalada em D+3; após 3 ciclos, renegociação do plano. Rotina: D+3 e D+7.</p>
        </>
      )}
      {creating && (
        <NewTask
          people={people}
          area={area}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            notify('Tarefa criada e colocada na agenda da pessoa.');
            load();
          }}
          notify={notify}
        />
      )}
    </>
  );
}

function TaskDetail({ t, onAct }) {
  const [note, setNote] = useState('');
  return (
    <section className="panel ptask-detail" aria-label={`Detalhe: ${t.what}`}>
      <div className="panel-head">
        <h2>{t.what}</h2>
        <span className="muted">{t.origin === 'agente' ? `Proposta por ${t.agentName || 'um gestor'}` : 'Criada pela equipe'}</span>
      </div>
      <TaskStepper state={t.state} />
      <dl className="pkv">
        <div>
          <dt>Por quê</dt>
          <dd>{t.why}</dd>
        </div>
        {t.how && (
          <div>
            <dt>Como</dt>
            <dd>{t.how}</dd>
          </div>
        )}
        <div>
          <dt>Evidência pedida</dt>
          <dd>{t.evidenceRule}</dd>
        </div>
        {t.evidence && (
          <div>
            <dt>Evidência enviada</dt>
            <dd>
              {t.evidence.file && <strong>{t.evidence.file}</strong>} {t.evidence.note}
            </dd>
          </div>
        )}
        {t.adjustNote && t.state === 4 && (
          <div>
            <dt>Ajuste pedido</dt>
            <dd>{t.adjustNote}</dd>
          </div>
        )}
      </dl>
      {t.state === 5 && <p>Confirmada por {t.confirmedByName}. Confirmar não é validar: quem valida confere a evidência.</p>}
      <div className="pactions">
        {t.canSchedule && (
          <button className="btn btn-primary" onClick={() => onAct('schedule', {}, 'Tarefa aprovada e colocada na agenda da pessoa.')}>
            Aprovar e agendar
          </button>
        )}
        {t.canValidate && (
          <>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="O que falta na evidência (para pedir ajuste)" aria-label="Motivo do ajuste" />
            <button className="btn btn-secondary" onClick={() => onAct('validate', { approved: false, note }, 'Ajuste pedido. A tarefa voltou para a execução.')}>
              Pedir ajuste
            </button>
            <button className="btn btn-primary" onClick={() => onAct('validate', { approved: true }, 'Evidência validada. Tarefa fechada.')}>
              Validar evidência
            </button>
          </>
        )}
        {t.state === 5 && !t.canValidate && <span className="muted">Aguardando outra pessoa validar.</span>}
      </div>
    </section>
  );
}

function NewTask({ people, onClose, onCreated, notify, area = null }) {
  const [v, setV] = useState({ what: '', why: '', responsibleId: '', dueDate: '', level: 'importante', how: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/tasks', { method: 'POST', body: { ...v, responsibleId: Number(v.responsibleId) || null, ...(area ? { area: area.id } : {}) } });
      onCreated();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="dialog-backdrop" role="presentation" onClick={onClose}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="nt-title" onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <div className="dialog-head">
          <h2 id="nt-title">Nova tarefa</h2>
          <p className="muted">Toda tarefa tem um nome responsável, o que fazer, por quê e prazo (5W2H).</p>
        </div>
        <div className="dialog-body">
          <div className="field">
            <label htmlFor="nt-what">O que fazer</label>
            <input id="nt-what" className="input" value={v.what} onChange={set('what')} placeholder="Ex.: Renegociar fornecedor de hortifruti" required />
          </div>
          <div className="field">
            <label htmlFor="nt-why">Por quê</label>
            <input id="nt-why" className="input" value={v.why} onChange={set('why')} placeholder="Ex.: CMV acima do orçado em novembro" required />
          </div>
          <div className="pform-2">
            <div className="field">
              <label htmlFor="nt-who">Responsável</label>
              <Select id="nt-who" className="input" value={v.responsibleId} onChange={set('responsibleId')} required>
                <option value="">Escolha a pessoa</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="field">
              <label htmlFor="nt-due">Prazo</label>
              <input id="nt-due" type="date" className="input" value={v.dueDate} onChange={set('dueDate')} required />
            </div>
          </div>
          <div className="field">
            <label htmlFor="nt-level">Nível</label>
            <Select id="nt-level" className="input" value={v.level} onChange={set('level')}>
              <option value="critico">Crítico: evidência verificável no ERP ou em documento</option>
              <option value="importante">Importante: declaração com anexo simples</option>
              <option value="rotina">Rotina: confirmação prática</option>
            </Select>
          </div>
          <div className="field">
            <label htmlFor="nt-how">Como (opcional)</label>
            <textarea id="nt-how" className="input" rows={2} value={v.how} onChange={set('how')} />
          </div>
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Criando…' : 'Criar tarefa'}
          </button>
        </div>
      </form>
    </div>
  );
}
