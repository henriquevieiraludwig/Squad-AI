// Planejamento estratégico: objetivos (empresa ou área) e metas. Sem dependência de server/.
// A meta mede por uma de duas fontes, nunca por estimativa:
// - indicador: o valor de um indicador com origem (piso da área, ex.: faturamento do mês);
// - tarefas: tarefas do plano de ação ligadas à meta (validadas ÷ total).
// Ritmo (cor de desempenho, CLAUDE.md): compara o progresso com o tempo decorrido do período.
// verde no ritmo; âmbar até 10 pontos atrás; vermelho além. Sem fonte: "Aguardando fonte".

export class EstrategiaError extends Error {}

const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const dia = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);

export function novoObjetivo(b) {
  const o = {
    title: texto(b.title, 160),
    why: texto(b.why, 600),
    area: b.area ? texto(b.area, 40) : null,
    parentId: b.parentId ? Number(b.parentId) : null,
    start: dia(b.start),
    end: dia(b.end),
    ownerId: b.ownerId ? Number(b.ownerId) : null,
  };
  const falta = [];
  if (!o.title) falta.push('o objetivo');
  if (!o.why) falta.push('por quê');
  if (!o.start || !o.end) falta.push('período (início e fim)');
  if (falta.length) throw new EstrategiaError(`Falta: ${falta.join(', ')}.`);
  if (o.end < o.start) throw new EstrategiaError('O fim do período vem antes do início.');
  if (o.area && !o.parentId) throw new EstrategiaError('O objetivo da área precisa nascer de um objetivo da empresa.');
  return o;
}

export function novaMeta(b) {
  const m = {
    title: texto(b.title, 160),
    kind: b.kind === 'indicador' ? 'indicador' : 'tarefas',
    kpiArea: b.kind === 'indicador' ? texto(b.kpiArea, 40) : null,
    kpiId: b.kind === 'indicador' ? texto(b.kpiId, 60) : null,
    target: b.kind === 'indicador' ? Number(b.target) : null,
    direction: b.direction === 'descer' ? 'descer' : 'subir',
    baseline: b.kind === 'indicador' && b.baseline !== '' && b.baseline !== null && b.baseline !== undefined ? Number(b.baseline) : null,
  };
  if (!m.title) throw new EstrategiaError('Dê um nome à meta.');
  if (m.kind === 'indicador') {
    if (!m.kpiArea || !m.kpiId) throw new EstrategiaError('Escolha o indicador que mede a meta.');
    if (!Number.isFinite(m.target)) throw new EstrategiaError('Informe o valor-alvo da meta.');
    if (m.baseline !== null && !Number.isFinite(m.baseline)) throw new EstrategiaError('O ponto de partida precisa ser um número.');
  }
  return m;
}

// Fração do período já decorrida (0 a 1).
export function decorrido(start, end, hoje) {
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T23:59:59Z`);
  const t = typeof hoje === 'string' ? Date.parse(`${hoje}T12:00:00Z`) : hoje.getTime();
  if (!(b > a)) return 1;
  return Math.min(1, Math.max(0, (t - a) / (b - a)));
}

export function ritmo(progresso, esperado) {
  const atraso = Math.round((esperado - progresso) * 100);
  if (progresso >= 1 || atraso <= 0) return { tom: 'ok', label: 'No ritmo', atraso: Math.max(0, atraso) };
  if (atraso <= 10) return { tom: 'warn', label: `${atraso} pontos atrás`, atraso };
  return { tom: 'danger', label: `${atraso} pontos atrás`, atraso };
}

// Avalia uma meta. kpi: { valor, origem } ou null; tarefas: [{ state }] ligadas à meta.
export function avaliarMeta(meta, { kpi = null, tarefas = [], start, end, hoje = new Date() }) {
  const esperado = decorrido(start, end, hoje);
  if (meta.kind === 'indicador') {
    if (!kpi || kpi.valor === null || kpi.valor === undefined || !kpi.origem) {
      return { estado: 'aguardando_fonte', texto: 'Aguardando fonte', esperado };
    }
    const atual = Number(kpi.valor);
    let progresso;
    if (meta.baseline !== null && meta.baseline !== undefined && meta.baseline !== meta.target) {
      progresso = (atual - meta.baseline) / (meta.target - meta.baseline);
    } else if (meta.direction === 'descer') {
      progresso = atual <= meta.target ? 1 : meta.target / atual;
    } else {
      progresso = meta.target === 0 ? 1 : atual / meta.target;
    }
    progresso = Math.max(0, Math.min(1, progresso));
    return { estado: 'ok', atual, alvo: meta.target, progresso, esperado, origem: kpi.origem, ...ritmo(progresso, esperado) };
  }
  if (!tarefas.length) return { estado: 'sem_tarefas', texto: 'Sem tarefas ligadas', esperado };
  const feitas = tarefas.filter((t) => t.state === 6).length;
  const progresso = feitas / tarefas.length;
  return { estado: 'ok', feitas, total: tarefas.length, progresso, esperado, origem: { rotulo: 'Plano de ação (tarefas validadas)' }, ...ritmo(progresso, esperado) };
}
