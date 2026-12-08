// Início: relatórios (indicadores do negócio com fonte e operação do PENN) e a lista do dia em 4 blocos.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { can } from '../../../auth.jsx';
import { ErrorState, LoadingRows } from '../common.jsx';
import UsageReport from '../UsageReport.jsx';
import Relatorios from './Relatorios.jsx';
import AvisosConta from '../VerifyBanner.jsx';
import { Pill, LEVEL_TONE } from './ui.jsx';
import { Hoje } from './Organizacao.jsx';

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
};
const dateLine = () => new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtDue = (d) => d.split('-').reverse().slice(0, 2).join('/');

function TaskRow({ t, showWho = true }) {
  return (
    <li className="prow">
      <div>
        <strong>{t.what}</strong>
        <span className="muted">
          {showWho ? `${t.responsibleName} · ` : ''}
          {t.levelLabel.toLowerCase()} · prazo {fmtDue(t.dueDate)}
        </span>
      </div>
      <Pill tone={t.escalation.daysLate > 0 ? t.situation.tone : LEVEL_TONE[t.level]}>{t.escalation.daysLate > 0 ? t.situation.label : t.levelLabel}</Pill>
    </li>
  );
}

export default function Inicio({ user, notify }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = () =>
    api('/home')
      .then(setD)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  const first = user.name.split(/\s+/)[0];

  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <h1>
            {greeting()}, {first}
          </h1>
          <p>
            {d && d.waiting.length > 0 ? `${d.waiting.length} ${d.waiting.length === 1 ? 'decisão esperando' : 'decisões esperando'} você · ` : ''}
            <span className={d && d.waiting.length > 0 ? '' : 'capitalize'}>{dateLine()}</span>
          </p>
        </div>
        <div className="page-head-actions">
          <Link to="/app/chat" className="btn btn-secondary">
            Perguntar ao PENN
          </Link>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {!d && !error && <LoadingRows rows={4} />}
      <AvisosConta user={user} notify={notify} />
      <Hoje />
      {d && <Relatorios d={d} canConfig={can(user, 'dados')} canApprove={can(user, 'aprovar')} />}
      {d && (
        <div className="pgrid2">
          <section className="panel">
            <div className="panel-head">
              <h2>Vencidos da equipe ({d.overdue.length})</h2>
              <Link to="/app/plano" className="btn btn-secondary btn-sm">
                Ver plano
              </Link>
            </div>
            {d.overdue.length === 0 ? <p className="muted">Nenhuma tarefa atrasada.</p> : <ul className="plist">{d.overdue.map((t) => <TaskRow key={t.id} t={t} />)}</ul>}
          </section>
          <section className="panel">
            <div className="panel-head">
              <h2>Vence hoje na equipe ({d.today.length})</h2>
            </div>
            {d.today.length === 0 ? <p className="muted">Nada vence hoje.</p> : <ul className="plist">{d.today.map((t) => <TaskRow key={t.id} t={t} />)}</ul>}
          </section>
        </div>
      )}
      {user.isStudio && (
        <div style={{ marginTop: 16 }}>
          <UsageReport />
        </div>
      )}
    </>
  );
}
