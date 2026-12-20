// Início: para o dono, relatórios (indicadores do negócio com fonte e operação do PENN) e a lista do dia em 4 blocos.
// Para os demais perfis, a visão direta: o que fazer hoje, as próprias tarefas, o que espera a decisão da pessoa,
// os indicadores da própria área e a conversa com o PENN a um clique. A API já recorta tudo por área.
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
import { KpiCard } from './Areas.jsx';
import { AREA_BY_ID } from '../../../../shared/catalogoAreas.js';

// Conversa com o PENN (o interlocutor de IA), aberta a todos os perfis.
const PENN_IA = '/app/penn-ia';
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

// BI de uma área da pessoa, no topo da tela Hoje: os indicadores da área (com a origem de cada número) e a execução
// do plano (o mesmo painel da tela da área, resumido).
const EXECUCAO_TOPO = ['Em aberto', 'Atrasadas', 'Vencem em 7 dias', 'Concluídas no prazo'];
function IndicadoresDaArea({ areaId }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    api(`/areas/${areaId}/bi`)
      .then(setD)
      .catch(() => setD({ indicadores: [] }));
  }, [areaId]);
  const label = AREA_BY_ID[areaId]?.label || areaId;
  const execucao = d?.execucao && !d.execucao.vazio ? (d.execucao.kpis || []).filter((k) => EXECUCAO_TOPO.includes(k.label)) : [];
  return (
    <section className="panel panel-bi">
      <div className="panel-head">
        <h2>BI · {label}</h2>
        <Link to={`/app/area/${areaId}/bi`} className="btn btn-secondary btn-sm">
          Abrir o BI completo
        </Link>
      </div>
      {!d ? (
        <LoadingRows rows={1} />
      ) : d.contratada === false ? (
        <p className="muted">Esta área ainda não foi contratada.</p>
      ) : d.indicadores.length === 0 && !execucao.length ? (
        <p className="muted">Sem indicadores definidos para esta área.</p>
      ) : (
        <>
          {d.numeros === 'sem_acesso' && <p className="muted">Os números do financeiro aparecem para quem tem acesso a eles.</p>}
          {d.indicadores.length > 0 && (
            <div className="rkpis">
              {d.indicadores.map((k) => (
                <KpiCard key={k.id} k={k} />
              ))}
            </div>
          )}
          {execucao.length > 0 && (
            <>
              <h3 className="bi-sub">Execução do plano</h3>
              <div className="rkpis">
                {execucao.map((k) => (
                  <div key={k.label} className="rkpi">
                    <span>{k.label}</span>
                    <b>{k.value}</b>
                    <small>{k.trendText || k.detail || 'Plano de ação do PENN'}</small>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

// Visão direta de quem não é dono: só o que é da pessoa e da área dela.
function InicioSimples({ user, notify, d, error, load }) {
  const first = user.name.split(/\s+/)[0];
  const areas = (d?.minhasAreas || []).slice(0, 3);
  const nomes = areas.map((a) => AREA_BY_ID[a]?.label).filter(Boolean);
  const equipe = d && d.posicao !== 'colaborador';
  // Só mostra o caminho para o que a pessoa pode abrir (a regra do menu: Plano para superior ou quem tem tarefas).
  const podePlano = user.role === 'superior' || d?.posicao === 'superior' || can(user, 'tarefas');
  const podeAprovar = can(user, 'aprovar');
  const destino = (w) => (w.kind === 'acao' ? (podeAprovar ? '/app/aprovacoes' : null) : podePlano ? '/app/plano' : null);
  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <h1>
            {greeting()}, {first}
          </h1>
          <p>
            {nomes.length ? `${nomes.join(' · ')} · ` : ''}
            <span className={nomes.length ? '' : 'capitalize'}>{dateLine()}</span>
          </p>
        </div>
        <div className="page-head-actions">
          <Link to={PENN_IA} className="btn btn-primary">
            Conversar com o PENN
          </Link>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {!d && !error && <LoadingRows rows={4} />}
      <AvisosConta user={user} notify={notify} />
      {/* O BI fica sempre no topo (pedido de 20/12/2026). */}
      {areas.map((a) => (
        <IndicadoresDaArea key={a} areaId={a} />
      ))}
      <section className="panel">
        <div className="panel-head">
          <h2>Pergunte ao PENN</h2>
          <Link to={PENN_IA} className="btn btn-secondary btn-sm">
            Abrir conversa
          </Link>
        </div>
        <p className="muted">Dúvida sobre uma tarefa, um número ou um processo da sua área? O PENN responde e encaminha para quem sabe. Nenhum número sai sem fonte.</p>
      </section>
      <Hoje />
      {d && (
        <div className="pgrid2">
          <section className="panel">
            <div className="panel-head">
              <h2>Minhas tarefas ({d.mine.length})</h2>
              <Link to="/app/todo" className="btn btn-secondary btn-sm">
                Meu ToDo
              </Link>
            </div>
            {d.mine.length === 0 ? <p className="muted">Você não tem tarefas em aberto.</p> : <ul className="plist">{d.mine.map((t) => <TaskRow key={t.id} t={t} showWho={false} />)}</ul>}
          </section>
          <section className="panel">
            <div className="panel-head">
              <h2>Esperando você ({d.waiting.length})</h2>
              {d.waiting.some((w) => w.kind === 'acao') && podeAprovar && (
                <Link to="/app/aprovacoes" className="btn btn-secondary btn-sm">
                  Aprovações
                </Link>
              )}
            </div>
            {d.waiting.length === 0 ? (
              <p className="muted">Nada esperando a sua decisão.</p>
            ) : (
              <ul className="plist">
                {d.waiting.slice(0, 6).map((w) => (
                  <li key={`${w.kind}-${w.id}`} className="prow">
                    <div>
                      <strong>{w.title}</strong>
                      <span className="muted">{w.by || 'Gestor'}</span>
                    </div>
                    {destino(w) && (
                      <Link to={destino(w)} className="btn btn-secondary btn-sm">
                        {w.kind === 'acao' ? 'Decidir' : w.kind === 'validar' ? 'Validar' : 'Aprovar'}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
      {d && equipe && d.overdue.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2>Vencidos nas minhas áreas ({d.overdue.length})</h2>
            {podePlano && (
              <Link to="/app/plano" className="btn btn-secondary btn-sm">
                Ver plano
              </Link>
            )}
          </div>
          <ul className="plist">{d.overdue.map((t) => <TaskRow key={t.id} t={t} />)}</ul>
        </section>
      )}
    </>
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
  // Proprietário da plataforma (dono da EC11): só ele vê o relatório de uso da plataforma.
  const proprietario = Boolean(user.isProprietario);
  // Quem não é dono (na EC11 ou no cliente) tem a visão direta da própria área.
  if (user.role !== 'owner') return <InicioSimples user={user} notify={notify} d={d} error={error} load={load} />;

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
          <Link to={PENN_IA} className="btn btn-secondary">
            Perguntar ao PENN
          </Link>
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={load} />}
      {!d && !error && <LoadingRows rows={4} />}
      <AvisosConta user={user} notify={notify} />
      {/* O BI fica sempre no topo (pedido de 20/12/2026). */}
      {d && <Relatorios d={d} canConfig={can(user, 'dados')} canApprove={can(user, 'aprovar')} />}
      <Hoje />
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
      {proprietario && (
        <div style={{ marginTop: 16 }}>
          <UsageReport />
        </div>
      )}
    </>
  );
}
