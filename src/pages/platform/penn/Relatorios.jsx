// Relatórios do Início. Duas famílias:
// 1) Indicadores do negócio: só com fonte aprovada (Fundação, trava 1). Sem fonte, o painel mostra o lugar
//    do número e por que ele está vazio; o exemplo fictício existe apenas para mostrar o formato, com aviso.
// 2) Operação: dados do próprio PENN (tarefas e ações dos gestores), com período declarado. Esses são reais.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import GestorIcon from '../../../components/GestorIcon.jsx';
import { gestorIdOf } from '../../../../shared/gestores.js';
import { CATEGORIAS } from '../../../../domain/cargas.js';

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
const MESES_EXT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesExt = (p) => `${MESES_EXT[Number(p.slice(5, 7)) - 1]} de ${p.slice(0, 4)}`;
const mesCurto = (p) => `${MESES[Number(p.slice(5, 7)) - 1]}/${p.slice(2, 4)}`;
const fmtPct = (v) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const fmtMil = (v) => `R$ ${v} mil`;

function LineChart({ fat, meta = null, labels = MESES, fmt = fmtMil, aria = 'Faturamento realizado e meta por mês (exemplo fictício)' }) {
  const [hover, setHover] = useState(null);
  const W = 560, H = 180, P = 10;
  const all = [...fat, ...(meta || [])];
  const max = Math.max(...all) * 1.05, min = Math.min(...all) * 0.92;
  const x = (i) => P + (i * (W - P * 2)) / (fat.length - 1);
  const y = (v) => H - P - ((v - min) / (max - min)) * (H - P * 2);
  const path = (arr) => arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  return (
    <div className="rchart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={aria} onMouseLeave={() => setHover(null)}>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} className="rgrid" />
        ))}
        <path d={`${path(fat)} L${x(fat.length - 1)} ${H} L${x(0)} ${H} Z`} className="rarea" />
        {meta && <path d={path(meta)} className="rline-meta" />}
        <path d={path(fat)} className="rline" />
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} className="rcross" />}
        {hover !== null && <circle cx={x(hover)} cy={y(fat[hover])} r="4.5" className="rdot" />}
        {fat.map((_, i) => (
          <rect key={i} x={x(i) - (W / fat.length) / 2} y="0" width={W / fat.length} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />
        ))}
      </svg>
      {hover !== null && (
        <div className="rtip" style={{ left: `${(x(hover) / W) * 100}%` }}>
          <b>{labels[hover]}</b>
          <span>Realizado: {fmt(fat[hover])}</span>
          {meta && <span>Meta: {fmt(meta[hover])}</span>}
        </div>
      )}
      <div className="raxis">
        {labels.filter((_, i) => labels.length <= 6 || i % 3 === 0 || i === labels.length - 1).map((m) => (
          <span key={m}>{m}</span>
        ))}
      </div>
    </div>
  );
}

function HBars({ rows, unit = '', max, fmt = null }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="rbars">
      {rows.map(([label, v]) => (
        <div key={label} className="rbar" title={`${label}: ${fmt ? fmt(v) : `${v}${unit}`}`}>
          <span>{label}</span>
          <i style={{ width: v ? `${Math.max(2, (v / top) * 100)}%` : 0 }} />
          <b>{fmt ? fmt(v) : `${v}${unit}`}</b>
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

const fmtDue = (d) => d.split('-').reverse().slice(0, 2).join('/');
const todayStr = () => new Date().toISOString().slice(0, 10);
const LEVEL_SHORT = { critico: 'Crítico', importante: 'Importante', rotina: 'Rotina' };

// Decisão pendente: o primeiro item real da fila de quem aprova.
function DecisionCard({ waiting, canApprove }) {
  const w = waiting[0];
  if (!w) {
    return (
      <div className="rcard rdecision">
        <div className="rcard-head">
          <b>Esperando sua decisão</b>
        </div>
        <p className="muted rdecision-empty">Nada esperando você agora.</p>
      </div>
    );
  }
  const href = w.kind === 'acao' ? '/app/aprovacoes' : '/app/plano';
  return (
    <div className="rcard rdecision">
      <div className="rdecision-who">
        <GestorIcon gestor={w.kind === 'acao' ? gestorIdOf({ area: w.area }) || 'generico' : 'projetos'} size={32} />
        <b>{w.by || 'Gestor'}</b>
      </div>
      <span className="rpill-wait">Aguarda sua decisão</span>
      <b className="rdecision-title">{w.title}</b>
      <dl>
        <dt>Tipo</dt>
        <dd>{w.kind === 'acao' ? 'Ação de gestor' : w.kind === 'validar' ? 'Validar tarefa' : 'Aprovar tarefa'}</dd>
        {w.at && (
          <>
            <dt>Desde</dt>
            <dd>{new Date(w.at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</dd>
          </>
        )}
      </dl>
      <div className="rdecision-actions">
        <Link to={href} className="btn btn-primary btn-sm">
          {w.kind === 'acao' ? (canApprove ? 'Decidir' : 'Ver') : w.kind === 'validar' ? 'Validar' : 'Aprovar'}
        </Link>
        {waiting.length > 1 && (
          <Link to={href} className="btn btn-secondary btn-sm">
            Ver as {waiting.length}
          </Link>
        )}
      </div>
    </div>
  );
}

// Meu ToDo de hoje: as tarefas abertas da pessoa, vencidas e de hoje primeiro.
function TodoCard({ mine }) {
  const t0 = todayStr();
  const list = [...mine].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 4);
  return (
    <div className="rcard">
      <div className="rcard-head">
        <b>Meu ToDo de hoje</b>
        <Link to="/app/todo" className="rlegend rlink">
          {mine.length} {mine.length === 1 ? 'tarefa' : 'tarefas'}
        </Link>
      </div>
      {list.length === 0 ? (
        <p className="muted">Você não tem tarefas em aberto.</p>
      ) : (
        <ul className="rtodo">
          {list.map((t) => {
            const late = t.escalation?.daysLate > 0;
            const when = late ? `atrasada D+${t.escalation.daysLate}` : t.dueDate === t0 ? 'vence hoje' : `prazo ${fmtDue(t.dueDate)}`;
            return (
              <li key={t.id} className={t.level === 'critico' || late ? 'crit' : ''}>
                {t.what}
                <small>
                  {LEVEL_SHORT[t.level] || t.levelLabel} · {when}
                </small>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default function Relatorios({ d, canConfig, canApprove }) {
  const [exemplo, setExemplo] = useState(() => {
    try {
      return localStorage.getItem('penn-inicio-exemplo') === '1';
    } catch {
      return false;
    }
  });
  const toggleExemplo = () =>
    setExemplo((v) => {
      try {
        localStorage.setItem('penn-inicio-exemplo', v ? '0' : '1');
      } catch {
        /* sem armazenamento: só não lembra a escolha */
      }
      return !v;
    });
  const r = d.reports || { tasksByState: [], actionsByWeek: [], onTime: { open: 0, late: 0 } };
  // Números do negócio (só para quem vê o financeiro): mês mais recente com leitura aprovada, com a origem.
  const f = d.financeiro || null;
  const real = f?.status === 'ok' && !exemplo;
  const k = real ? f.kpis : {};
  const sistema = f?.origem?.cargas?.[0]?.sistema;
  const fonteTxt = real ? `Fonte: ${[f.origem?.rotulo, sistema].filter(Boolean).join(' · ') || 'leitura aprovada'} · ${mesExt(f.periodo)}` : '';
  const AINDA_NAO = 'Fonte: o PENN ainda não lê este dado do ERP';
  const kpis = exemplo
    ? EXEMPLO.kpis.map((x) => [...x, 'Fonte: exemplo'])
    : real
      ? [
          ['Faturamento do mês', k.faturamento ? fmtBRL(k.faturamento.valor) : '—', k.faturamento ? `Soma das contas de faturamento` : 'Nenhuma conta em Faturamento no de-para', 'none', fonteTxt],
          ['Margem bruta', k.margemBruta ? fmtPct(k.margemBruta.percentual) : '—', k.margemBruta ? `${fmtBRL(k.margemBruta.valor)} · (Faturamento − CMV) ÷ Faturamento` : 'Falta conta de CMV no de-para', 'none', fonteTxt],
          ['Caixa hoje', '—', 'Saldo bancário ainda não é lido', 'none', AINDA_NAO],
          ['Inadimplência', '—', 'Títulos vencidos ainda não são lidos', 'none', AINDA_NAO],
        ]
      : KPI_NAMES.map((n) => [n, '—', 'Aguardando fonte', 'none', 'Fonte: não aprovada']);
  const serie = real ? f.serie.filter((x) => x.faturamento !== null) : [];
  const despesas = real
    ? Object.entries(f.categorias || {})
        .filter(([c, v]) => !['faturamento', 'outras'].includes(c) && v > 0)
        .map(([c, v]) => [CATEGORIAS[c], v])
        .sort((a, b) => b[1] - a[1])
    : [];
  const falta = exemplo ? [] : f?.falta || [];
  const totalActions = r.actionsByWeek.reduce((n, w) => n + w.executed + w.refused + w.pending, 0);
  const totalTasks = r.tasksByState.reduce((n, s) => n + s.n, 0);
  const onTimePct = r.onTime.open ? Math.round(((r.onTime.open - r.onTime.late) / r.onTime.open) * 100) : null;

  return (
    <div className="rwrap">
      <div className="rbar-top">
        <span className="muted">
          {exemplo ? (
            <b className="rexample-flag">Exemplo fictício: não são números da sua empresa</b>
          ) : real ? (
            `Números de ${mesExt(f.periodo)}, o mês mais recente com leitura aprovada.`
          ) : (
            'Indicadores do negócio aparecem quando a fonte de dados for aprovada. O PENN não mostra número sem fonte.'
          )}
        </span>
        <div className="rhead-actions">
          {canConfig && !exemplo && (!real || falta.length > 0) && (
            <Link to="/app/fundacao" className="btn btn-secondary btn-sm">
              {falta.length ? 'Resolver na Fundação' : 'Aprovar fonte'}
            </Link>
          )}
          <button type="button" className={`btn btn-sm ${exemplo ? 'btn-primary' : 'btn-secondary'}`} aria-pressed={exemplo} onClick={toggleExemplo}>
            {exemplo ? 'Ocultar exemplo' : 'Ver exemplo'}
          </button>
        </div>
      </div>

      {falta.length > 0 && (
        <div className="rfalta" role="status">
          <b>{real ? 'Também pendente nos dados:' : 'Para os números aparecerem, falta:'}</b>
          <ol>
            {falta.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ol>
        </div>
      )}

      <div className="rkpis">
        {kpis.map(([l, v, dd, t, src]) => (
          <div key={l} className={`rkpi tone-${t}`}>
            <span>{l}</span>
            <b>{v}</b>
            <em>{dd}</em>
            <small>{src}</small>
          </div>
        ))}
      </div>

      <div className="rrow">
        <div className="rcard">
          <div className="rcard-head">
            <b>{exemplo ? 'Faturamento × meta' : 'Faturamento por mês'}</b>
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
          ) : serie.length > 1 ? (
            <>
              <LineChart fat={serie.map((x) => x.faturamento)} labels={serie.map((x) => mesCurto(x.periodo))} fmt={fmtBRL} aria="Faturamento por mês, das leituras aprovadas" />
              <small className="rsrc">Meses com leitura aprovada · {fonteTxt.replace(/^Fonte: /, 'fonte: ')}</small>
            </>
          ) : serie.length === 1 ? (
            <div className="rempty">
              <span>
                {fmtBRL(serie[0].faturamento)} em {mesExt(serie[0].periodo)}. A linha aparece quando houver mais de um mês aprovado.
              </span>
            </div>
          ) : (
            <div className="rempty">
              <svg viewBox="0 0 560 120" aria-hidden="true">
                <path d="M10 95 L90 82 L170 86 L250 64 L330 58 L410 40 L490 34 L550 22" />
              </svg>
              <span>{real ? 'Nenhuma conta em Faturamento no de-para' : 'Sem fonte de dados aprovada'}</span>
            </div>
          )}
        </div>
        <DecisionCard waiting={d.waiting} canApprove={canApprove} />
      </div>

      <div className="rrow">
        <div className="rcard">
          <div className="rcard-head">
            <b>Despesas por categoria</b>
            {exemplo && <span className="rlegend">% do total</span>}
          </div>
          {exemplo ? (
            <HBars rows={EXEMPLO.desp} unit="%" max={41} />
          ) : despesas.length ? (
            <>
              <HBars rows={despesas} fmt={fmtBRL} />
              <small className="rsrc">Categorias do de-para · {fonteTxt.replace(/^Fonte: /, 'fonte: ')}</small>
            </>
          ) : (
            <div className="rempty">
              <span>{real ? 'Nenhuma conta de despesa no de-para deste mês' : 'Sem fonte de dados aprovada'}</span>
            </div>
          )}
        </div>
        <TodoCard mine={d.mine} />
      </div>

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
