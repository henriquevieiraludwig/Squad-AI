// BI de execução da área: indicadores, gráficos e conclusões calculados do plano de ação (porta nativa).
// Só conta o que está registrado: nada de estimativa nem número de modelo. Cada gráfico leva período e filtro.
// Entrada: tarefas da área [{ id, what, state (1..6), level, dueDate 'AAAA-MM-DD', createdAt, validatedAt, responsavel }].

export const ETAPAS = ['Entrada', 'Agenda', 'Lembrete', 'Execução', 'Validação', 'Fechamento'];
const NIVEIS = [
  ['critico', 'Crítico'],
  ['importante', 'Importante'],
  ['rotina', 'Rotina'],
];
const DIA = 86_400_000;

const dataISO = (d) => new Date(d).toISOString().slice(0, 10);
const diaUTC = (iso) => Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`);
const fmtDia = (ms) => {
  const d = new Date(ms);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const nf = (v) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(v);

// Segunda-feira (UTC) da semana do dia.
function inicioSemana(ms) {
  const dia = new Date(ms).getUTCDay(); // 0 = domingo
  return ms - ((dia + 6) % 7) * DIA;
}

export function painelExecucaoArea({ areaLabel, tarefas = [], hoje = new Date(), semanas = 8 }) {
  const hojeMs = diaUTC(dataISO(hoje));
  const abertas = tarefas.filter((t) => t.state < 6);
  const fechadas = tarefas.filter((t) => t.state === 6 && t.validatedAt);
  const atraso = (t) => Math.round((hojeMs - diaUTC(t.dueDate)) / DIA);
  const atrasadas = abertas.filter((t) => atraso(t) > 0);
  const vencem7 = abertas.filter((t) => atraso(t) <= 0 && atraso(t) >= -7);
  const desde = (dias) => fechadas.filter((t) => diaUTC(dataISO(t.validatedAt)) > hojeMs - dias * DIA);
  const ult30 = desde(30);
  const ult90 = desde(90);
  const noPrazo90 = ult90.filter((t) => diaUTC(dataISO(t.validatedAt)) <= diaUTC(t.dueDate));
  const ciclo = ult90.map((t) => (diaUTC(dataISO(t.validatedAt)) - diaUTC(dataISO(t.createdAt))) / DIA);
  const cicloMedio = ciclo.length ? ciclo.reduce((a, b) => a + b, 0) / ciclo.length : null;

  const periodo = `${fmtDia(hojeMs - (semanas * 7 - 1) * DIA)} a ${fmtDia(hojeMs)}`;
  const filtro = `Área ${areaLabel}`;
  const fonte = 'Plano de ação do PENN (registro nativo)';

  const kpis = [
    { label: 'Em aberto', value: String(abertas.length), detail: `${tarefas.length} registradas na área` },
    {
      label: 'Atrasadas',
      value: String(atrasadas.length),
      trend: atrasadas.length ? 'queda' : undefined,
      trendText: abertas.length ? `${nf(pct(atrasadas.length, abertas.length))}% das abertas` : undefined,
    },
    { label: 'Vencem em 7 dias', value: String(vencem7.length), detail: 'abertas, ainda no prazo' },
    { label: 'Concluídas em 30 dias', value: String(ult30.length), detail: 'validadas por quem não executou' },
    { label: 'Concluídas no prazo', value: ult90.length ? `${nf(pct(noPrazo90.length, ult90.length))}%` : '—', detail: ult90.length ? `${noPrazo90.length} de ${ult90.length} nos últimos 90 dias` : 'sem conclusões em 90 dias' },
    { label: 'Tempo médio até concluir', value: cicloMedio === null ? '—' : `${nf(cicloMedio)} dias`, detail: 'da criação à validação, 90 dias' },
  ];

  // Semanas: criadas x concluídas (fila crescendo ou diminuindo).
  const s0 = inicioSemana(hojeMs) - (semanas - 1) * 7 * DIA;
  const labelsSem = [];
  const criadas = [];
  const concluidas = [];
  for (let i = 0; i < semanas; i++) {
    const a = s0 + i * 7 * DIA;
    const b = a + 7 * DIA;
    labelsSem.push(fmtDia(a));
    criadas.push(tarefas.filter((t) => diaUTC(dataISO(t.createdAt)) >= a && diaUTC(dataISO(t.createdAt)) < b).length);
    concluidas.push(fechadas.filter((t) => diaUTC(dataISO(t.validatedAt)) >= a && diaUTC(dataISO(t.validatedAt)) < b).length);
  }

  // Prazo das abertas.
  const faixas = [
    ['Atraso de 8+ dias', (d) => d > 7],
    ['Atraso de 1 a 7 dias', (d) => d > 0 && d <= 7],
    ['Vencem em 7 dias', (d) => d <= 0 && d >= -7],
    ['Vencem em 8 a 30', (d) => d < -7 && d >= -30],
    ['Depois de 30 dias', (d) => d < -30],
  ];

  // Por responsável: abertas e atrasadas (até 8 pessoas, as mais carregadas).
  const porPessoa = new Map();
  for (const t of abertas) {
    const p = porPessoa.get(t.responsavel) || { abertas: 0, atrasadas: 0 };
    p.abertas += 1;
    if (atraso(t) > 0) p.atrasadas += 1;
    porPessoa.set(t.responsavel, p);
  }
  const pessoas = [...porPessoa.entries()].sort((a, b) => b[1].atrasadas - a[1].atrasadas || b[1].abertas - a[1].abertas).slice(0, 8);

  const sub = `${filtro} · ${periodo}`;
  const charts = [];
  if (tarefas.length) {
    charts.push({ type: 'linha', title: 'Criadas e concluídas por semana', subtitle: `${filtro} · últimas ${semanas} semanas (início da semana)`, labels: labelsSem, series: [{ name: 'Criadas', data: criadas }, { name: 'Concluídas', data: concluidas }], width: 'inteira' });
  }
  if (abertas.length) {
    charts.push({ type: 'barras', title: 'Abertas por etapa', subtitle: `${filtro} · hoje`, labels: ETAPAS.slice(0, 5), series: [{ name: 'Tarefas', data: ETAPAS.slice(0, 5).map((_, i) => abertas.filter((t) => t.state === i + 1).length) }] });
    charts.push({ type: 'rosca', title: 'Abertas por prioridade', subtitle: `${filtro} · hoje`, labels: NIVEIS.map(([, l]) => l), series: [{ name: 'Tarefas', data: NIVEIS.map(([k]) => abertas.filter((t) => t.level === k).length) }] });
    charts.push({ type: 'barras_horizontais', title: 'Prazo das abertas', subtitle: `${filtro} · hoje`, labels: faixas.map(([l]) => l), series: [{ name: 'Tarefas', data: faixas.map(([, f]) => abertas.filter((t) => f(atraso(t))).length) }] });
    charts.push({ type: 'barras', title: 'Carga por responsável', subtitle: `${filtro} · abertas hoje`, labels: pessoas.map(([n]) => n), series: [{ name: 'Abertas', data: pessoas.map(([, p]) => p.abertas) }, { name: 'Atrasadas', data: pessoas.map(([, p]) => p.atrasadas) }] });
  }

  // Conclusões: frases calculadas, sem opinião.
  const insights = [];
  if (abertas.length) insights.push(`${atrasadas.length} de ${abertas.length} tarefas abertas estão atrasadas (${nf(pct(atrasadas.length, abertas.length))}%).`);
  const cr4 = criadas.slice(-4).reduce((a, b) => a + b, 0);
  const co4 = concluidas.slice(-4).reduce((a, b) => a + b, 0);
  if (cr4 || co4) insights.push(`Nas últimas 4 semanas entraram ${cr4} e foram concluídas ${co4}: a fila ${cr4 > co4 ? 'cresceu' : cr4 < co4 ? 'diminuiu' : 'ficou estável'}.`);
  if (pessoas[0] && pessoas[0][1].atrasadas > 0) insights.push(`Mais atrasadas com ${pessoas[0][0]}: ${pessoas[0][1].atrasadas} de ${pessoas[0][1].abertas} abertas.`);
  const criticasAtrasadas = atrasadas.filter((t) => t.level === 'critico').length;
  if (criticasAtrasadas) insights.push(`${criticasAtrasadas} ${criticasAtrasadas === 1 ? 'tarefa crítica está atrasada' : 'tarefas críticas estão atrasadas'}.`);
  const emValidacao = abertas.filter((t) => t.state === 5).length;
  if (emValidacao) insights.push(`${emValidacao} ${emValidacao === 1 ? 'aguarda' : 'aguardam'} validação: concluir depende de quem valida, não de quem executou.`);

  const maisAntigas = [...atrasadas].sort((a, b) => atraso(b) - atraso(a)).slice(0, 5);
  const tables = maisAntigas.length
    ? [{ title: 'Atrasadas há mais tempo', columns: ['Tarefa', 'Responsável', 'Prazo', 'Dias de atraso', 'Etapa'], rows: maisAntigas.map((t) => [t.what, t.responsavel, fmtDia(diaUTC(t.dueDate)), String(atraso(t)), ETAPAS[t.state - 1]]) }]
    : [];

  return {
    title: `Execução de ${areaLabel}`,
    subtitle: 'Como a área está andando no plano de ação: entrada, prazo, carga e conclusão.',
    period: periodo,
    source: `${fonte} · ${sub}`,
    origem: { porta: 'nativo', rotulo: fonte, filtro, periodo },
    vazio: tarefas.length === 0,
    kpis,
    charts,
    insights,
    tables,
  };
}
