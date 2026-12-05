// Conselho Fiscal mensal (Onda 4): números do mês com origem, discussão e decisões que viram tarefas (RN-06).
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { EmptyState, ErrorState, LoadingRows, PageHead, formatDate } from '../common.jsx';
import { Pill } from './ui.jsx';

const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const KPI_LABEL = { faturamento: 'Faturamento', margemContribuicao: 'Margem de contribuição', pontoEquilibrio: 'Ponto de equilíbrio', resultado: 'Resultado', cmv: 'CMV', custoFixo: 'Custo fixo' };
const mesAnterior = () => {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
};
const novaDecisao = () => ({ what: '', why: '', responsibleId: '', dueDate: '', level: 'importante', where: '', how: '', howMuch: '' });

function Numeros({ numbers }) {
  if (!numbers || numbers.status !== 'ok') {
    return (
      <p className="muted">
        {numbers?.avisos?.[0] || 'Sem números do mês.'} <Link to="/app/fundacao">Ver a Fundação</Link>
      </p>
    );
  }
  const c = numbers.origem?.cargas?.[0];
  return (
    <>
      <ul className="pkpis fin-kpis">
        {Object.entries(numbers.kpis).map(([k, v]) => (
          <li key={k}>
            <span>{KPI_LABEL[k] || k}</span>
            <strong>{brl(v.valor)}</strong>
            <small className="fin-formula">{v.formula}</small>
          </li>
        ))}
      </ul>
      <p className="muted">
        Dado importado · {c?.arquivo} · período {numbers.periodo}
      </p>
    </>
  );
}

function Editor({ id, people, notify, onBack }) {
  const [c, setC] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ata, setAta] = useState('');

  const load = useCallback(async () => {
    const r = await api(`/councils/${id}`);
    setC({ ...r.council, participantsText: r.council.participants.join(', '), decisions: r.council.decisions.length ? r.council.decisions : [novaDecisao()] });
    if (r.council.status === 'fechada') setAta((await api(`/councils/${id}/minutes`)).text);
  }, [id]);
  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [load]);

  if (!c) return err ? <ErrorState message={err} /> : <LoadingRows rows={4} />;
  const fechada = c.status === 'fechada';
  const setDec = (i, patch) => setC((x) => ({ ...x, decisions: x.decisions.map((d, j) => (j === i ? { ...d, ...patch } : d)) }));
  const body = () => ({ participants: c.participantsText.split(',').map((s) => s.trim()).filter(Boolean), agenda: c.agenda, notes: c.notes, decisions: c.decisions });
  const salvar = async () => api(`/councils/${id}`, { method: 'PUT', body: body() });
  const run = async (fn, ok) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
      if (ok) notify?.(ok);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHead back={{ onClick: onBack, to: '/app/conselho', label: 'Conselho Fiscal' }} title={`Conselho de ${c.month}`} lede={fechada ? `Ata fechada em ${formatDate(c.closedAt)}. As decisões viraram tarefas.` : 'Revise os números, registre a discussão e as decisões. Cada decisão vira tarefa com responsável e prazo.'}>
        <Pill tone={fechada ? 'ok' : 'warn'}>{fechada ? 'Ata fechada' : 'Em andamento'}</Pill>
      </PageHead>
      {err && (
        <p className="form-error" role="alert">
          {err}
        </p>
      )}
      <section className="panel">
        <div className="panel-head">
          <h2>Números do mês</h2>
        </div>
        <Numeros numbers={c.numbers} />
      </section>

      {fechada ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Ata</h2>
            <Link to="/app/plano" className="btn btn-secondary btn-sm">
              Ver as tarefas
            </Link>
          </div>
          <pre className="pata">{ata}</pre>
        </section>
      ) : (
        <>
          <section className="panel pconselho-form">
            <label className="field">
              <span className="field-label">Participantes (separe por vírgula)</span>
              <input className="input" value={c.participantsText} onChange={(e) => setC({ ...c, participantsText: e.target.value })} />
            </label>
            <label className="field">
              <span className="field-label">Pauta</span>
              <textarea className="input" rows={2} value={c.agenda} onChange={(e) => setC({ ...c, agenda: e.target.value })} />
            </label>
            <label className="field">
              <span className="field-label">Discussão</span>
              <textarea className="input" rows={4} value={c.notes} onChange={(e) => setC({ ...c, notes: e.target.value })} />
            </label>
          </section>
          <section className="panel">
            <div className="panel-head">
              <h2>Decisões</h2>
            </div>
            {c.decisions.map((d, i) => (
              <fieldset key={i} className="pdecisao">
                <legend>Decisão {i + 1}</legend>
                <label className="field">
                  <span className="field-label">O que fazer</span>
                  <input className="input" value={d.what} onChange={(e) => setDec(i, { what: e.target.value })} />
                </label>
                <label className="field">
                  <span className="field-label">Por quê</span>
                  <input className="input" value={d.why} onChange={(e) => setDec(i, { why: e.target.value })} />
                </label>
                <label className="field">
                  <span className="field-label">Responsável</span>
                  <select className="input" value={d.responsibleId || ''} onChange={(e) => setDec(i, { responsibleId: Number(e.target.value) || '' })}>
                    <option value="">Escolha</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Prazo</span>
                  <input className="input" type="date" value={d.dueDate || ''} onChange={(e) => setDec(i, { dueDate: e.target.value })} />
                </label>
                <label className="field">
                  <span className="field-label">Nível</span>
                  <select className="input" value={d.level} onChange={(e) => setDec(i, { level: e.target.value })}>
                    <option value="critico">Crítico</option>
                    <option value="importante">Importante</option>
                    <option value="rotina">Rotina</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Como (opcional)</span>
                  <input className="input" value={d.how} onChange={(e) => setDec(i, { how: e.target.value })} />
                </label>
                {c.decisions.length > 1 && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setC({ ...c, decisions: c.decisions.filter((_, j) => j !== i) })}>
                    Tirar decisão
                  </button>
                )}
              </fieldset>
            ))}
            <div className="pdados-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setC({ ...c, decisions: [...c.decisions, novaDecisao()] })}>
                Adicionar decisão
              </button>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(salvar, 'Rascunho salvo.')}>
                Salvar rascunho
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await salvar();
                    await api(`/councils/${id}/close`, { method: 'POST' });
                  }, 'Ata fechada. As decisões já estão no plano de ação.')
                }
              >
                Fechar a ata
              </button>
            </div>
          </section>
        </>
      )}
    </>
  );
}

export default function Conselho({ notify }) {
  const [list, setList] = useState(null);
  const [people, setPeople] = useState([]);
  const [open, setOpen] = useState(null);
  const [month, setMonth] = useState(mesAnterior());
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const [c, p] = await Promise.all([api('/councils'), api('/people')]);
    setList(c.councils);
    setPeople(p.people);
  }, []);
  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [load]);

  if (open) return <Editor id={open} people={people} notify={notify} onBack={() => (setOpen(null), load())} />;
  if (!list) return err ? <ErrorState message={err} /> : <LoadingRows rows={3} />;

  const abrir = async () => {
    setErr('');
    try {
      const r = await api('/councils', { method: 'POST', body: { month } });
      setOpen(r.council.id);
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <>
      <PageHead title="Conselho Fiscal" lede="O fechamento do mês: os números com origem, a discussão e as decisões, que viram tarefas com responsável.">
        <div className="pconselho-new">
          <input className="input" type="month" aria-label="Mês do Conselho" value={month} onChange={(e) => setMonth(e.target.value)} />
          <button type="button" className="btn btn-primary" onClick={abrir}>
            Abrir Conselho
          </button>
        </div>
      </PageHead>
      {err && (
        <p className="form-error" role="alert">
          {err}
        </p>
      )}
      {list.length === 0 ? (
        <EmptyState title="Nenhum Conselho ainda" text="Abra o Conselho do mês que acabou. Os números vêm das cargas aprovadas na Fundação." />
      ) : (
        <section className="panel">
          <ul className="plist">
            {list.map((c) => (
              <li key={c.id} className="prow">
                <div>
                  <strong>Conselho de {c.month}</strong>
                  <span className="muted">
                    {c.participants.join(', ')} · {c.decisions.length} decisão(ões)
                  </span>
                </div>
                <Pill tone={c.status === 'fechada' ? 'ok' : 'warn'}>{c.status === 'fechada' ? 'Ata fechada' : 'Em andamento'}</Pill>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(c.id)}>
                  Abrir
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
