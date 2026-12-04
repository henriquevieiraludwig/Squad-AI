// Início: a lista do dia em 4 blocos (esperando decisão, vencidos, hoje, minhas tarefas).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { can } from '../../../auth.jsx';
import GestorIcon from '../../../components/GestorIcon.jsx';
import { gestorIdOf } from '../../../../shared/gestores.js';
import { ErrorState, LoadingRows } from '../common.jsx';
import UsageReport from '../UsageReport.jsx';
import { Pill, LEVEL_TONE } from './ui.jsx';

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

export default function Inicio({ user }) {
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
            <span className="capitalize">{dateLine()}</span> · sua lista de hoje
          </p>
        </div>
        <div className="page-head-actions">
          <Link to="/app/chat" className="btn btn-secondary">
            Perguntar ao PENN
          </Link>
        </div>
      </div>

      <div className="palert palert-info pkpi-wait">
        <strong>Indicadores do negócio</strong>
        <span>
          Faturamento, pedidos, ticket médio e caixa aparecem aqui quando a fonte de dados da empresa for aprovada (Fundação, trava 1). O PENN não mostra número sem fonte.
        </span>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {!d && !error && <LoadingRows rows={4} />}
      {d && (
        <div className="pgrid2">
          <section className="panel">
            <div className="panel-head">
              <h2>Esperando sua decisão ({d.waiting.length})</h2>
              {can(user, 'aprovar') && (
                <Link to="/app/aprovacoes" className="btn btn-primary btn-sm">
                  Abrir fila
                </Link>
              )}
            </div>
            {d.waiting.length === 0 ? (
              <p className="muted">Nada esperando você agora.</p>
            ) : (
              <ul className="plist">
                {d.waiting.map((w) => (
                  <li key={`${w.kind}-${w.id}`} className="prow">
                    <GestorIcon gestor={w.kind === 'acao' ? gestorIdOf({ area: w.area }) || 'generico' : 'projetos'} size={32} />
                    <div>
                      <strong>{w.title}</strong>
                      <span className="muted">{w.by}</span>
                    </div>
                    <Link to={w.kind === 'acao' ? '/app/aprovacoes' : '/app/plano'} className="link">
                      {w.kind === 'acao' ? 'Decidir' : w.kind === 'validar' ? 'Validar' : 'Aprovar'}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="pstack">
            <section className="panel">
              <div className="panel-head">
                <h2>Vencidos ({d.overdue.length})</h2>
                <Link to="/app/plano" className="btn btn-secondary btn-sm">
                  Ver plano
                </Link>
              </div>
              {d.overdue.length === 0 ? <p className="muted">Nenhuma tarefa atrasada.</p> : <ul className="plist">{d.overdue.map((t) => <TaskRow key={t.id} t={t} />)}</ul>}
            </section>
            <section className="panel">
              <div className="panel-head">
                <h2>Tarefas de hoje ({d.today.length})</h2>
              </div>
              {d.today.length === 0 ? <p className="muted">Nada vence hoje.</p> : <ul className="plist">{d.today.map((t) => <TaskRow key={t.id} t={t} />)}</ul>}
            </section>
            <section className="panel">
              <div className="panel-head">
                <h2>Minhas tarefas ({d.mine.length})</h2>
                <Link to="/app/todo" className="btn btn-secondary btn-sm">
                  Meu ToDo
                </Link>
              </div>
              {d.mine.length === 0 ? <p className="muted">Você não tem tarefas em aberto.</p> : <ul className="plist">{d.mine.map((t) => <TaskRow key={t.id} t={t} showWho={false} />)}</ul>}
            </section>
          </div>
        </div>
      )}
      {can(user, 'configurar') && (
        <div style={{ marginTop: 16 }}>
          <UsageReport />
        </div>
      )}
    </>
  );
}
