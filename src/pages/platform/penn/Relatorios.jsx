// Relatórios do Início. Duas famílias:
// 1) Indicadores do negócio: só com fonte aprovada (Fundação, trava 1). Sem fonte, o painel mostra o lugar
//    do número e por que ele está vazio; o exemplo fictício existe apenas para mostrar o formato, com aviso.
// 2) Operação: dados do próprio PENN (tarefas e ações dos gestores), com período declarado. Esses são reais.
import { useState } from 'react';
import { Link } from 'react-router-dom';

const fmtBRL = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

// Exemplo fictício (o mesmo da tela do site). Nunca aparece sem o aviso.
const EXEMPLO = {
  kpis: [
    ['Faturamento do mês', fmtBRL(61240), '98% da meta', 'ok'],
    ['Margem bruta', '38,2%', '−2,1 p.p. vs. mês anterior', 'warn'],
    ['Caixa hoje', fmtBRL(62000), 'Acima do mínimo', 'ok'],
    ['Inadimplência', '7,4%', 'Meta: até 4%', 'danger'],
  ],
  fat: [38, 41, 40, 44, 47, 46, 51, 53, 52, 56, 58, 61],
  meta: [40, 42, 44, 46, 48, 50, 52, 54, 56, 58, 60, 62],
  desp: [
    ['Folha', 41],
    ['Fornecedores', 33],
    ['Aluguel', 12],
    ['Marketing', 8],
    ['Outros', 6],
  ],
};
const KPI_NAMES = ['Faturamento do mês', 'Margem bruta', 'Caixa hoje', 'Inadimplência'];
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function LineChart({ fat, meta }) {
  const [hover, setHover] = useState(null);
  const W = 560, H = 180, P = 10;
  const all = [...fat, ...meta];
  const max = Math.max(...all) * 1.05, min = Math.min(...all) * 0.92;
  const x = (i) => P + (i * (W - P * 2)) / (fat.length - 1);
  const y = (v) => H - P - ((v - min) / (max - min)) * (H - P * 2);
  const path = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return (
    <div className="rchart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Faturamento realizado e meta por mês (exemplo fictício)" onMouseLeave={() => setHover(null)}>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} className="rgrid" />
        ))}
        <path d={`${path(fat)} L${x(fat.length - 1)} ${H} L${x(0)} ${H} Z`} className="rarea" />
        <path d={path(meta)} className="rline-meta" />
        <path d={path(fat)} className="rline" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} className="rcross" />}
        {hover !== null && <circle cx={x(hover)} cy={y(fat[hover])} r="4.5" className="rdot" />}
        {fat.map((_, i) => (
          <rect key={i} x={x(i) - (W / fat.length) / 2} y="0" width={W / fat.length} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hover !== null && (
        <div className="rtip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <b>{MESES[hover]}</b>
          <span>Realizado: R$ {fat[hover]} mil</span>
          <span>Meta: R$ {meta[hover]} mil</span>
        </div>
      )}
      <div className="raxis">
        {['Jan', 'Abr', 'Jul', 'Out', 'Dez'].map((m) => (
          <span key={m}>{m}</span>
        ))}
      </div>
    </div>
  );
}

function HBars({ rows, unit = '', max }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="rbars">
      {rows.map(([label, v]) => (
        <div key={label} className="rbar" title={`${label}: ${v}${unit}`}>
          <span>{label}</span>
          <i style={{ width: v ? `${Math.max(2, (v / top) * 100)}%` : 0 }} />
          <b>
            {v}
            {unit}
          </b>
        </div>
      ))}
    </div>
  );
}

function WeekColumns({ weeks }) {
  const max = Math.max(1, ...weeks.map((w) => w.executed + w.refused + w.pending));
  const label = (w) => w.week.split('-').reverse().slice(0, 2).join('/');
  return (
    <div className="rcols" role="img" aria-label="Ações dos gestores por semana: executadas, recusadas e pendentes">
      {weeks.map((w) => {
        const total = w.executed + w.refused + w.pending;
        return (
          <div key={w.week} className="rcol" title={`Semana de ${label(w)}: ${w.executed} executadas, ${w.refused} recusadas, ${w.pending} pendentes`}>
            <div className="rcol-stack">
              {total === 0 && <i className="rcol-zero" />}
              {w.pending > 0 && <i className="s-pend" style={{ height: `${(w.pending / max) * 100}%` }} />}
              {w.refused > 0 && <i className="s-ref" style={{ height: `${(w.refused / max) * 100}%` }} />}
              {w.executed > 0 && <i className="s-exe" style={{ height: `${(w.executed / max) * 100}%` }} />}
            </div>
            <span>{label(w)}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function Relatorios({ reports, canConfig }) {
  const [exemplo, setExemplo] = useState(false);
  const r = reports || { tasksByState: [], actionsByWeek: [], onTime: { open: 0, late: 0 } };
  const totalActions = r.actionsByWeek.reduce((n, w) => n + w.executed + w.refused + w.pending, 0);
  const totalTasks = r.tasksByState.reduce((n, s) => n + s.n, 0);
  const onTimePct = r.onTime.open ? Math.round(((r.onTime.open - r.onTime.late) / r.onTime.open) * 100) : null;

  return (
    <div className="rwrap">
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Indicadores do negócio</h2>
            <p className="muted rsub">
              {exemplo ? 'Exemplo fictício: não são números da sua empresa.' : 'Aparecem quando a fonte de dados for aprovada (Fundação, trava 1). O PENN não mostra número sem fonte.'}
            </p>
          </div>
          <div className="rhead-actions">
            <button type="button" className={`btn btn-sm ${exemplo ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={exemplo} onClick={() => setExemplo((v) => !v)}>
              {exemplo ? 'Ocultar exemplo' : 'Ver exemplo'}
            </button>
            {canConfig && !exemplo && (
              <Link to="/app/fundacao" className="btn btn-secondary btn-sm">
                Aprovar fonte
              </Link>
            )}
          </div>
        </div>

        {exemplo && <div className="rexample-flag">Exemplo fictício</div>}
        <div className="rkpis">
          {(exemplo ? EXEMPLO.kpis : KPI_NAMES.map((n) => [n, '—', 'Aguardando fonte', 'none'])).map(([l, v, d, t]) => (
            <div key={l} className={`rkpi tone-${t}`}>
              <span>{l}</span>
              <b>{v}</b>
              <em>{d}</em>
              <small>{exemplo ? 'Fonte: exemplo' : 'Fonte: não aprovada'}</small>
            </div>
          ))}
        </div>

        <div className="rrow">
          <div className="rcard">
            <div className="rcard-head">
              <b>Faturamento × meta</b>
              {exemplo && (
                <span className="rlegend">
                  <i className="ink" /> Realizado <i className="gold" /> Meta
                </span>
              )}
            </div>
            {exemplo ? (
              <>
                <LineChart fat={EXEMPLO.fat} meta={EXEMPLO.meta} />
                <small className="rsrc">R$ mil por mês · exemplo fictício</small>
              </>
            ) : (
              <div className="rempty">
                <svg viewBox="0 0 560 120" aria-hidden="true">
                  <path d="M10 95 L90 82 L170 86 L250 64 L330 58 L410 40 L490 34 L550 22" />
                </svg>
                <span>Sem fonte de dados aprovada</span>
              </div>
            )}
          </div>
          <div className="rcard">
            <div className="rcard-head">
              <b>Despesas por categoria</b>
              {exemplo && <span className="rlegend">% do total</span>}
            </div>
            {exemplo ? (
              <HBars rows={EXEMPLO.desp} unit="%" max={41} />
            ) : (
              <div className="rempty">
                <span>Sem fonte de dados aprovada</span>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Operação</h2>
            <p className="muted rsub">Dados do próprio PENN: plano de ação e ações dos gestores.</p>
          </div>
        </div>
        <div className="rkpis rkpis-3">
          <div className={`rkpi tone-${onTimePct === null ? 'none' : onTimePct >= 90 ? 'ok' : onTimePct >= 80 ? 'warn' : 'danger'}`}>
            <span>Tarefas no prazo</span>
            <b>{onTimePct === null ? '—' : `${onTimePct}%`}</b>
            <em>{r.onTime.open ? `${r.onTime.late} de ${r.onTime.open} em aberto atrasadas` : 'Nenhuma tarefa em aberto'}</em>
            <small>Fonte: plano de ação · nativo · hoje</small>
          </div>
          <div className="rkpi tone-none">
            <span>Tarefas no plano</span>
            <b>{totalTasks}</b>
            <em>{r.tasksByState.find((s) => s.state === 6)?.n || 0} fechadas com evidência</em>
            <small>Fonte: plano de ação · nativo · desde o início</small>
          </div>
          <div className="rkpi tone-none">
            <span>Ações dos gestores</span>
            <b>{totalActions}</b>
            <em>{r.actionsByWeek.reduce((n, w) => n + w.pending, 0)} esperando decisão</em>
            <small>Fonte: fila de aprovações · nativo · 8 semanas</small>
          </div>
        </div>
        <div className="rrow">
          <div className="rcard">
            <div className="rcard-head">
              <b>Ações dos gestores por semana</b>
              <span className="rlegend">
                <i className="sq exe" /> Executadas <i className="sq ref" /> Recusadas <i className="sq pend" /> Pendentes
              </span>
            </div>
            <div className="rcols-wrap">
              <WeekColumns weeks={r.actionsByWeek} />
              {totalActions === 0 && <span className="rcols-empty">Nenhuma ação dos gestores nas últimas 8 semanas</span>}
            </div>
            <small className="rsrc">Últimas 8 semanas · Fonte: fila de aprovações · nativo</small>
          </div>
          <div className="rcard">
            <div className="rcard-head">
              <b>Plano de ação por estado</b>
              <span className="rlegend">tarefas</span>
            </div>
            <HBars rows={r.tasksByState.map((s) => [s.label, s.n])} />
            <small className="rsrc">Todas as tarefas · Fonte: plano de ação · nativo</small>
          </div>
        </div>
      </section>
    </div>
  );
}
