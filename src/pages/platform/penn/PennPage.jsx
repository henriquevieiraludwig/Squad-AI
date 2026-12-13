// PENN: o plano da empresa se constrói enquanto ela opera (9 capítulos) + diretrizes permanentes do dono.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { can } from '../../../auth.jsx';
import { ErrorState, LoadingRows, formatDate } from '../common.jsx';
import { Pill } from './ui.jsx';
import Select from '../../../components/Select.jsx';

const tone = (p) => (p >= 80 ? 'ok' : p >= 40 ? 'warn' : 'neutral');

export default function PennPage({ user, notify }) {
  const [penn, setPenn] = useState(null);
  const [dirs, setDirs] = useState(null);
  const [error, setError] = useState('');
  const editable = can(user, 'diretrizes');
  const load = useCallback(async () => {
    try {
      const [p, d] = await Promise.all([api('/penn'), api('/directives')]);
      setPenn(p);
      setDirs(d.directives);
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
          <h1>Diretrizes</h1>
          <p>O plano da empresa se constrói enquanto ela opera</p>
        </div>
      </div>
      {error && <ErrorState message={error} onRetry={load} />}
      {!penn && !error && <LoadingRows rows={4} />}
      {penn && (
        <>
          <section className="panel">
            <div className="panel-head">
              <h2>Completude</h2>
              <strong className="tabular">{penn.total}% completo</strong>
            </div>
            <div className="pcomplete" role="img" aria-label={`PENN informal ${penn.total}% completo`}>
              {penn.chapters.map((c) => (
                <div key={c.chapter}>
                  <span className={`pcomplete-bar tone-${c.percent >= 80 ? 'ok' : c.percent >= 40 ? 'warn' : c.percent > 0 ? 'low' : 'empty'}`} style={{ '--h': `${Math.max(c.percent, 6)}%` }} />
                  <small>{c.chapter}</small>
                </div>
              ))}
            </div>
            {penn.missing > 0 && (
              <div className="palert palert-info">
                <strong>PENN informal incompleto</strong>
                <span>Faltam {penn.missing} capítulos. Preencha quando fizer sentido.</span>
              </div>
            )}
          </section>
          <div className="pgrid2">
            <section className="panel">
              <div className="panel-head">
                <h2>Os 9 capítulos</h2>
              </div>
              <table className="ptable">
                <thead>
                  <tr>
                    <th>Capítulo</th>
                    <th>Completude</th>
                    <th>Fragmentos</th>
                    <th>Origem principal</th>
                  </tr>
                </thead>
                <tbody>
                  {penn.chapters.map((c) => (
                    <tr key={c.chapter}>
                      <td className="pnowrap">Capítulo {c.chapter}</td>
                      <td>
                        <Pill tone={tone(c.percent)}>{c.percent}%</Pill>
                      </td>
                      <td className="tabular">{c.fragments}</td>
                      <td>{c.mainOrigin || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {editable && <NewFragment onSaved={load} notify={notify} />}
            </section>
            <Directives dirs={dirs} editable={editable} onChange={load} notify={notify} />
            <Horario editable={editable} notify={notify} version={dirs} />
          </div>
        </>
      )}
    </>
  );
}

function NewFragment({ onSaved, notify }) {
  const [chapter, setChapter] = useState('1');
  const [text, setText] = useState('');
  async function save(e) {
    e.preventDefault();
    try {
      await api('/penn/fragments', { method: 'POST', body: { chapter: Number(chapter), text, origin: 'Manual' } });
      setText('');
      notify('Fragmento registrado no PENN.');
      onSaved();
    } catch (err) {
      notify(err.message, 'error');
    }
  }
  return (
    <form className="pinline-form" onSubmit={save}>
      <Select className="input" value={chapter} onChange={(e) => setChapter(e.target.value)} aria-label="Capítulo">
        {Array.from({ length: 9 }, (_, i) => (
          <option key={i} value={i + 1}>
            Capítulo {i + 1}
          </option>
        ))}
      </Select>
      <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Acrescentar ao capítulo" aria-label="Texto do fragmento" />
      <button className="btn btn-secondary" type="submit" disabled={text.trim().length < 5}>
        Acrescentar
      </button>
    </form>
  );
}

function Directives({ dirs, editable, onChange, notify }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [scope, setScope] = useState('Todos');
  const [editing, setEditing] = useState(null);

  async function call(path, opts, msg) {
    try {
      await api(path, opts);
      notify(msg);
      onChange();
      return true;
    } catch (e) {
      notify(e.message, 'error');
      return false;
    }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Diretrizes permanentes</h2>
        {editable && !adding && (
          <button className="btn btn-secondary btn-sm" onClick={() => setAdding(true)}>
            Nova diretriz
          </button>
        )}
      </div>
      <p className="muted">Valem para os gestores já na mensagem seguinte. Se um pedido contrariar uma diretriz, o PENN aponta e não decide sozinho.</p>
      {adding && (
        <form
          className="pdir-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await call('/directives', { method: 'POST', body: { text, scope } }, 'Diretriz criada. Vale a partir da próxima mensagem.')) {
              setText('');
              setAdding(false);
            }
          }}
        >
          <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder='Ex.: "Compras acima de R$ 2.000 pedem duas cotações"' aria-label="Diretriz" autoFocus />
          <input className="input" value={scope} onChange={(e) => setScope(e.target.value)} placeholder="Vale para" aria-label="Vale para" />
          <div className="pactions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(false)}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={text.trim().length < 5}>
              Salvar
            </button>
          </div>
        </form>
      )}
      {dirs?.length === 0 && !adding && <p className="muted">Nenhuma diretriz ainda.</p>}
      <ul className="pdirs">
        {dirs?.map((d) => (
          <li key={d.id}>
            {editing?.id === d.id ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await call(`/directives/${d.id}`, { method: 'PUT', body: { text: editing.text } }, 'Diretriz atualizada.')) setEditing(null);
                }}
                className="pdir-form"
              >
                <input className="input" value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} aria-label="Diretriz" />
                <div className="pactions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
                    Cancelar
                  </button>
                  <button className="btn btn-primary btn-sm">Salvar</button>
                </div>
              </form>
            ) : (
              <>
                <strong>{d.text}</strong>
                <span className="muted">
                  {d.scope} · desde {formatDate(d.createdAt)}
                </span>
                {editable && (
                  <span className="pactions">
                    <button className="btn btn-ghost btn-sm" onClick={() => setEditing({ id: d.id, text: d.text })}>
                      Editar
                    </button>
                    <button className="btn btn-ghost btn-sm" onClick={() => call(`/directives/${d.id}/revoke`, { method: 'POST' }, 'Diretriz revogada.')}>
                      Revogar
                    </button>
                  </span>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// Horário comercial (T-407): fora dele nada sai; as diretrizes "nada no domingo/sábado" fecham o dia.
const ORDEM = [1, 2, 3, 4, 5, 6, 0];
const NOMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

function Horario({ editable, notify, version }) {
  const [d, setD] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/business-hours').then(setD).catch((e) => notify(e.message, 'error')), [notify]);
  useEffect(() => {
    load();
  }, [load, version]);
  if (!d) return null;

  const salvar = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      setD(await api('/business-hours', { method: 'PUT', body: { hours: form } }));
      setForm(null);
      notify('Horário comercial salvo.');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const setDia = (k, v) => setForm((f) => ({ dias: { ...f.dias, [k]: v } }));

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Horário comercial</h2>
        {editable && !form && (
          <button className="btn btn-secondary btn-sm" onClick={() => setForm(JSON.parse(JSON.stringify(d.hours)))}>
            Mudar horário
          </button>
        )}
      </div>
      <p className="muted">
        Fora deste horário os gestores não mandam nada: lembretes e tarefas agendadas ficam para a próxima abertura. Horário de Brasília.
      </p>
      {!form ? (
        <>
          <p>
            <strong>{d.descricao}</strong>
            {d.padrao && <span className="muted"> · horário padrão</span>}
          </p>
          {d.fechadosPorDiretriz.length > 0 && <p className="muted">Fechado por diretriz: {d.fechadosPorDiretriz.join(', ')}.</p>}
        </>
      ) : (
        <form onSubmit={salvar} className="phorario">
          {ORDEM.map((k) => {
            const v = form.dias[k];
            return (
              <div key={k} className="phorario-dia">
                <label className="phorario-check">
                  <input type="checkbox" checked={!!v} onChange={(e) => setDia(k, e.target.checked ? { abre: '08:00', fecha: '18:00' } : null)} />
                  {NOMES[k]}
                </label>
                {v ? (
                  <>
                    <input className="input" type="time" aria-label={`${NOMES[k]}: abre`} value={v.abre} onChange={(e) => setDia(k, { ...v, abre: e.target.value })} />
                    <span className="muted">até</span>
                    <input className="input" type="time" aria-label={`${NOMES[k]}: fecha`} value={v.fecha} onChange={(e) => setDia(k, { ...v, fecha: e.target.value })} />
                  </>
                ) : (
                  <span className="muted">Fechado</span>
                )}
              </div>
            );
          })}
          <div className="pactions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm(null)}>
              Cancelar
            </button>
            <button className="btn btn-primary btn-sm" disabled={busy}>
              Salvar horário
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
