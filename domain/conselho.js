// Conselho Fiscal mensal e ata (Onda 4). A ata só fecha com cada decisão virando tarefa com
// responsável, prazo e 5W2H (RN-06). Ata fechada não muda. Sem dependência de server/.
import { newTask, schedule, TaskError } from './tasks.js';

export class ConselhoError extends Error {}

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);

export function checarMes(mes) {
  if (!MES.test(String(mes || ''))) throw new ConselhoError('Informe o mês no formato AAAA-MM.');
  return mes;
}

// Rascunho: limpa os campos, sem exigir nada ainda.
export function limparRascunho({ participantes = [], pauta = '', notas = '', decisoes = [] } = {}) {
  return {
    participantes: (Array.isArray(participantes) ? participantes : []).map((p) => clean(p, 80)).filter(Boolean).slice(0, 30),
    pauta: clean(pauta, 4000),
    notas: clean(notas, 8000),
    decisoes: (Array.isArray(decisoes) ? decisoes : []).slice(0, 40).map((d) => ({
      what: clean(d.what, 200),
      why: clean(d.why, 500),
      where: clean(d.where, 200),
      how: clean(d.how, 500),
      howMuch: clean(d.howMuch, 100),
      responsibleId: Number(d.responsibleId) || null,
      dueDate: d.dueDate ? clean(d.dueDate, 10) : null,
      level: d.level || 'importante',
      // Conselho Consultivo: a decisão também vira objetivo da empresa no planejamento estratégico.
      virarObjetivo: Boolean(d.virarObjetivo),
      // Decisão que nasceu de uma recomendação da IA aceita pelo dono.
      recomendacaoId: Number(d.recomendacaoId) || null,
    })),
  };
}

// Fechamento: valida a ata e devolve as tarefas já agendadas (estado 2), uma por decisão.
export function fecharAta({ status, participantes, decisoes }, { equipe = [] } = {}) {
  if (status === 'fechada') throw new ConselhoError('Esta ata já foi fechada e não muda mais.');
  if (!participantes?.length) throw new ConselhoError('Registre quem participou do Conselho.');
  if (!decisoes?.length) throw new ConselhoError('Registre ao menos uma decisão. Se o mês não pede ação, escreva isso como decisão de rotina com responsável.');
  const ids = new Set(equipe.map(Number));
  return decisoes.map((d, i) => {
    try {
      const t = schedule(newTask(d));
      if (ids.size && !ids.has(t.responsibleId)) throw new TaskError('o responsável precisa ser alguém da equipe');
      return t;
    } catch (e) {
      if (e instanceof TaskError) throw new ConselhoError(`Decisão ${i + 1}: ${e.message}`);
      throw e;
    }
  });
}

// Três conselhos (Governança):
// - Fiscal: mensal, aberto no início do mês sobre os dados fechados do mês anterior;
// - Consultivo Menor: mensal, análise SWOT obrigatória para fechar a ata;
// - Consultivo Maior: trimestral, análise PESTAL (PESTEL no código) obrigatória para fechar a ata.
// 'consultivo' é o nome antigo do Consultivo Maior e continua aceito.
export const TIPOS_CONSELHO = {
  fiscal: { id: 'fiscal', label: 'Conselho Fiscal', periodicidade: 'mensal', exige: null },
  consultivo_menor: { id: 'consultivo_menor', label: 'Conselho Consultivo Menor', periodicidade: 'mensal', exige: 'swot' },
  consultivo_maior: { id: 'consultivo_maior', label: 'Conselho Consultivo Maior', periodicidade: 'trimestral', exige: 'pestel' },
};
export const tipoConselho = (k) => (k === 'consultivo' ? 'consultivo_maior' : TIPOS_CONSELHO[k] ? k : 'fiscal');
export const ehConsultivo = (k) => TIPOS_CONSELHO[tipoConselho(k)].exige !== null;

const mesDe = (d) => d.toISOString().slice(0, 7);

// Data e mês no fuso de Brasília (a empresa vive nele; em UTC, a noite do último dia já seria o mês seguinte).
// Único ponto de verdade para servidor, tela e demonstração.
const FMT_BRASILIA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
export const diaEmBrasilia = (date = new Date()) => FMT_BRASILIA.format(date);
export const mesEmBrasilia = (date = new Date()) => diaEmBrasilia(date).slice(0, 7);
function somaMeses(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  return mesDe(new Date(Date.UTC(a, m - 1 + n, 1)));
}
export const mesAnteriorA = (mes) => somaMeses(mes, -1);
// Mês fechado mais recente (o do Conselho Fiscal) no fuso de Brasília.
export const mesFechadoEmBrasilia = (date = new Date()) => mesAnteriorA(mesEmBrasilia(date));
export const inicioDoTrimestre = (mes) => {
  const [a, m] = mes.split('-').map(Number);
  return `${a}-${String(m - ((m - 1) % 3)).padStart(2, '0')}`;
};

// Período do conselho: o Maior guarda o primeiro mês do trimestre.
export function periodoDoConselho(kind, mes) {
  checarMes(mes);
  return TIPOS_CONSELHO[tipoConselho(kind)].periodicidade === 'trimestral' ? inicioDoTrimestre(mes) : mes;
}
export function rotuloPeriodo(kind, mes) {
  if (TIPOS_CONSELHO[tipoConselho(kind)].periodicidade !== 'trimestral') return mes;
  const [a, m] = mes.split('-').map(Number);
  return `${Math.floor((m - 1) / 3) + 1}º trimestre de ${a}`;
}

// Meses que o conselho cobre: o Maior cobre os três meses do trimestre (um conselho por trimestre).
export function mesesDoPeriodo(kind, mes) {
  const p = periodoDoConselho(kind, mes);
  return TIPOS_CONSELHO[tipoConselho(kind)].periodicidade === 'trimestral' ? [p, somaMeses(p, 1), somaMeses(p, 2)] : [p];
}

// Conselhos que já deviam estar abertos na data: o Fiscal do mês anterior (dados fechados), o Menor do mês
// corrente e o Maior do trimestre corrente. A abertura é idempotente (um por tipo e período).
export function conselhosDevidos(hoje) {
  const mes = String(hoje).slice(0, 7);
  checarMes(mes);
  return [
    { kind: 'fiscal', month: mesAnteriorA(mes) },
    { kind: 'consultivo_menor', month: mes },
    { kind: 'consultivo_maior', month: inicioDoTrimestre(mes) },
  ];
}

export const SWOT = [
  ['forcas', 'Forças'],
  ['fraquezas', 'Fraquezas'],
  ['oportunidades', 'Oportunidades'],
  ['ameacas', 'Ameaças'],
];
export const PESTEL = [
  ['politico', 'Político'],
  ['economico', 'Econômico'],
  ['social', 'Social'],
  ['tecnologico', 'Tecnológico'],
  ['ambiental', 'Ambiental'],
  ['legal', 'Legal'],
];

// Análise dos Consultivos: só texto escrito pelas pessoas (nada inventado), com limite de tamanho.
// O Menor guarda a SWOT; o Maior, a PESTAL (e pode registrar a SWOT do trimestre também).
export function limparAnalise(a = {}, kind = 'consultivo_maior') {
  const bloco = (src, chaves) => Object.fromEntries(chaves.map(([k]) => [k, clean(src?.[k], 2000)]));
  const k = tipoConselho(kind);
  if (k === 'consultivo_menor') return { swot: bloco(a?.swot, SWOT) };
  return { swot: bloco(a?.swot, SWOT), pestel: bloco(a?.pestel, PESTEL) };
}

// Trava de fechamento: o Menor não fecha sem a SWOT inteira; o Maior não fecha sem a PESTAL inteira.
// Item que não se aplica é escrito como tal ("não se aplica"), para a ata mostrar que foi pensado.
export function checarAnalise(kind, analysis = {}) {
  const exige = TIPOS_CONSELHO[tipoConselho(kind)].exige;
  if (!exige) return;
  const [nome, campos] = exige === 'swot' ? ['SWOT', SWOT] : ['PESTAL', PESTEL];
  const faltam = campos.filter(([k]) => !String(analysis?.[exige]?.[k] ?? '').trim()).map(([, label]) => label);
  if (faltam.length) throw new ConselhoError(`A ata só fecha com a análise ${nome} completa. Falta: ${faltam.join(', ')}. Se um item não se aplica, escreva "não se aplica".`);
}

// Decisões marcadas para virar objetivo: período do fechamento até o prazo da decisão.
export function objetivosDaAta(decisoes = [], { hoje }) {
  return decisoes
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => d.virarObjetivo)
    .map(({ d, i }) => ({ indice: i, title: d.what, why: d.why, start: hoje, end: d.dueDate && d.dueDate > hoje ? d.dueDate : hoje, ownerId: d.responsibleId }));
}

// ---------- Conselho Fiscal: consolidação do mês (código, não texto de modelo) ----------
export const KPIS_FISCAL = [
  ['faturamento', 'Faturamento', 'subir'],
  ['margemContribuicao', 'Margem de contribuição', 'subir'],
  ['cmv', 'CMV', 'descer'],
  ['custoFixo', 'Custo fixo', 'descer'],
  ['pontoEquilibrio', 'Ponto de equilíbrio', 'descer'],
  ['resultado', 'Resultado', 'subir'],
];
const round2 = (n) => Math.round(n * 100) / 100;
const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// atual e anterior: leituras do financeiro (status 'ok' com kpis {valor, formula}). metas: metas de indicador do
// Financeiro ({id, title, kpiId, target, direction}). Cada número leva o mês de onde veio.
// Tom: verde no ritmo, âmbar até 10% fora, vermelho além (desvio contra a meta).
export function consolidarFiscal({ mes, atual, anterior = null, metas = [] }) {
  if (atual?.status !== 'ok') return { status: atual?.status || 'sem_fonte', mes, resultados: [], desvios: [], alertas: [] };
  const k = atual.kpis || {};
  const kAnt = anterior?.status === 'ok' ? anterior.kpis || {} : {};
  const mesAnt = mesAnteriorA(mes);
  const resultados = KPIS_FISCAL.filter(([id]) => k[id]).map(([id, label, sentido]) => {
    const valor = Number(k[id].valor);
    const ant = kAnt[id] ? Number(kAnt[id].valor) : null;
    const variacao = ant !== null && ant !== 0 ? round2(((valor - ant) / Math.abs(ant)) * 100) : null;
    const piorou = variacao !== null && (sentido === 'subir' ? variacao < 0 : variacao > 0);
    return { id, label, valor, formula: k[id].formula, mes, anterior: ant, mesAnterior: ant === null ? null : mesAnt, variacao, piorou };
  });
  const desvios = metas
    .filter((m) => k[m.kpiId] && Number.isFinite(Number(m.target)))
    .map((m) => {
      const valor = Number(k[m.kpiId].valor);
      const alvo = Number(m.target);
      const diferenca = round2(valor - alvo);
      const atingiu = m.direction === 'descer' ? valor <= alvo : valor >= alvo;
      const fora = alvo !== 0 ? Math.abs(diferenca / alvo) * 100 : atingiu ? 0 : 100;
      const tom = atingiu ? 'ok' : fora <= 10 ? 'warn' : 'danger';
      return { metaId: m.id, titulo: m.title, kpiId: m.kpiId, alvo, valor, diferenca, percentualFora: atingiu ? 0 : round2(fora), tom, mes };
    });
  const alertas = [];
  if (k.resultado && Number(k.resultado.valor) < 0) alertas.push({ chave: 'resultado_negativo', tom: 'danger', texto: `Resultado negativo em ${mes}: ${brl(k.resultado.valor)}.` });
  if (k.faturamento && k.pontoEquilibrio && Number(k.faturamento.valor) < Number(k.pontoEquilibrio.valor)) {
    alertas.push({ chave: 'abaixo_equilibrio', tom: 'danger', texto: `Faturamento de ${mes} (${brl(k.faturamento.valor)}) abaixo do ponto de equilíbrio (${brl(k.pontoEquilibrio.valor)}).` });
  }
  for (const r of resultados) {
    if (r.piorou && Math.abs(r.variacao) > 10) alertas.push({ chave: `variacao:${r.id}`, tom: 'warn', texto: `${r.label} ${r.variacao < 0 ? 'caiu' : 'subiu'} ${Math.abs(r.variacao).toLocaleString('pt-BR')}% de ${mesAnt} para ${mes} (${brl(r.anterior)} para ${brl(r.valor)}).` });
  }
  for (const d of desvios.filter((x) => x.tom !== 'ok')) alertas.push({ chave: `meta:${d.metaId}`, tom: d.tom, texto: `Meta "${d.titulo}" fora do alvo em ${mes}: ${brl(d.valor)} contra ${brl(d.alvo)}.` });
  if (anterior?.status !== 'ok') alertas.push({ tom: 'neutral', texto: `Sem leitura aprovada de ${mesAnt}: a comparação com o mês anterior fica de fora.` });
  return { status: 'ok', mes, resultados, desvios, alertas };
}

// ---------- Recomendações da IA: nascem rascunho; só valem com aceite do dono ----------
// Texto do modelo vira lista; recomendação com número que não está nos dados enviados é descartada (RN-01).
export function lerRecomendacoes(texto, { fontes = [], numerosSemOrigem = null } = {}) {
  let lista;
  try {
    const bruto = String(texto || '').replace(/^```(?:json)?\s*|\s*```$/g, '');
    const ini = bruto.indexOf('[');
    lista = JSON.parse(bruto.slice(ini, bruto.lastIndexOf(']') + 1));
  } catch {
    throw new ConselhoError('O PENN não devolveu recomendações num formato legível. Tente de novo.');
  }
  if (!Array.isArray(lista)) throw new ConselhoError('O PENN não devolveu recomendações num formato legível. Tente de novo.');
  const limpas = lista
    .slice(0, 8)
    .map((r) => ({ texto: clean(r?.texto ?? r?.what, 300), porque: clean(r?.porque ?? r?.why, 600) }))
    .filter((r) => r.texto && r.porque);
  const aceitas = numerosSemOrigem ? limpas.filter((r) => !numerosSemOrigem(`${r.texto} ${r.porque}`, fontes).length) : limpas;
  return { recomendacoes: aceitas, barradas: limpas.length - aceitas.length };
}

// Decisão do dono sobre uma recomendação: aceitar vira decisão em rascunho na ata; recusar exige motivo.
export function decidirRecomendacao(rec, { aceitar, motivo = '' }) {
  if (!rec) throw Object.assign(new ConselhoError('Recomendação não encontrada.'), { status: 404 });
  if (rec.status !== 'rascunho') throw new ConselhoError('Esta recomendação já foi decidida.');
  const m = clean(motivo, 500);
  if (!aceitar && !m) throw new ConselhoError('Diga por que a recomendação foi recusada.');
  if (levadaAtiva(rec.levadaAoPlano)) throw new ConselhoError('Esta recomendação já foi levada para o plano: decida o rascunho na fila do Planejamento.');
  return { ...rec, status: aceitar ? 'aceita' : 'recusada', motivo: aceitar ? '' : m };
}

// Fontes da barreira RN-01 para as recomendações: só os valores dos dados (resultados, mês anterior, variações,
// metas e desvios) e o texto escrito pelas pessoas (análise, pauta, discussão). Nunca a instrução ao modelo, o mês,
// o rótulo do período, datas ou ids: "de 3 a 6" ou "2026-11" não podem virar origem de "6%" ou "R$ 11".
export function fontesParaRecomendar(dados = {}) {
  const nums = [];
  const add = (v) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return;
    nums.push(v, Math.round(v * 10) / 10);
  };
  for (const r of dados.resultados || []) [r.valor, r.valorAnterior, r.variacaoPercentual].forEach(add);
  for (const d of dados.desviosContraMetas || []) [d.alvo, d.valor, d.diferenca].forEach(add);
  const textos = [dados.pauta, dados.discussao, ...Object.values(dados.swot || {}), ...Object.values(dados.pestal || {})].filter((t) => typeof t === 'string' && t.trim());
  return [nums.map((n) => String(n)).join(' '), ...textos];
}

// ---------- "Levar para o plano": recomendação ou apontamento do conselho vira rascunho de ação ('acao') ----------
// Uma recomendação tem um destino só: a ata (Aceitar, vira decisão e depois tarefa ao fechar) ou o plano (Levar,
// vira rascunho de ação na fila do Planejamento). Por isso só a recomendação ainda em rascunho vai para o plano: a
// recusada não vale e a aceita já está na ata (levar de novo daria duas tarefas). Cada item vai uma vez; se o dono
// recusar o rascunho na fila, o item fica livre de novo (pode ser levado outra vez ou decidido no conselho).
// O conteúdo segue o formato do kind 'acao' (domain/planos.js lerAcaoAvulsa). O que o dono escreve ou edita aqui é
// texto dele (origem humana, como as respostas do diagnóstico): o rascunho só vale quando ele aprovar na fila.
// Itens do Conselho Fiscal falam de números do financeiro: o rascunho leva a marca origem.financeiro e um título
// neutro, para a fila esconder o conteúdo de quem não vê o financeiro.

// Marca de item levado: { draftId, em, por, estado?: { status, motivo, tarefa } } (estado vem do último rascunho do
// grupo, lido pelo servidor). Ativa enquanto o rascunho não foi recusado na fila.
export const levadaAtiva = (marca) => Boolean(marca) && marca.estado?.status !== 'recusado';

// Quem leva: só o dono, com a função 'planejamento' e vendo os números (no Fiscal). Status 403 nos três casos.
// Quem não vê o financeiro (a matriz vale também para o dono) não decide nem leva o que fala desses números.
export const SEM_NUMEROS_FISCAL = 'Este item tem números do financeiro, e o seu perfil não tem acesso ao financeiro (a EC11 define isso). Peça à EC11 para liberar.';

export function checarPodeLevar({ dono, temPlanejamento, veNumeros = true }) {
  const nega = (msg) => Object.assign(new ConselhoError(msg), { status: 403 });
  if (!dono) throw nega('Só o dono leva itens do conselho para o plano.');
  if (!temPlanejamento) throw nega('Levar para o plano pede acesso ao Planejamento.');
  if (!veNumeros) throw nega(SEM_NUMEROS_FISCAL);
}

const tituloDaAcao = (conselho, what) => (tipoConselho(conselho.kind) === 'fiscal' ? `Ação do ${conselho.label} de ${conselho.periodLabel}` : what);

function acao5w2h(corpo, { what, why, conselho, extra }) {
  if (!what || !why) throw new ConselhoError('A ação precisa do que fazer e do porquê.');
  const financeiro = tipoConselho(conselho.kind) === 'fiscal';
  return {
    titulo: tituloDaAcao(conselho, what),
    content: {
      what,
      why,
      where: clean(corpo.where, 200),
      dueDate: corpo.dueDate ? clean(corpo.dueDate, 10) : '',
      responsibleId: Number(corpo.responsibleId) || null,
      how: clean(corpo.how, 500),
      howMuch: clean(corpo.howMuch, 100),
      level: ['critico', 'importante', 'rotina'].includes(corpo.level) ? corpo.level : 'importante',
      area: corpo.area ? clean(corpo.area, 40) : null,
      objectiveId: Number(corpo.objectiveId) || null,
      goalId: Number(corpo.goalId) || null,
      origem: { tipo: 'conselho', id: Number(conselho.id), rotulo: `${conselho.label} de ${conselho.periodLabel}`, ...extra, ...(financeiro ? { financeiro: true } : {}) },
    },
  };
}

// Recomendação → ação. Devolve { titulo, content }.
export function acaoDaRecomendacao(rec, corpo = {}, { conselho }) {
  if (!rec) throw Object.assign(new ConselhoError('Recomendação não encontrada.'), { status: 404 });
  if (levadaAtiva(rec.levadaAoPlano)) throw Object.assign(new ConselhoError('Esta recomendação já foi levada para o plano.'), { status: 409 });
  if (rec.status === 'recusada') throw new ConselhoError('Recomendação recusada não vai para o plano.');
  if (rec.status === 'aceita') throw new ConselhoError('Esta recomendação já foi aceita e está nas decisões da ata.');
  return acao5w2h(corpo, { what: clean(corpo.what ?? rec.texto, 200), why: clean(corpo.why ?? rec.porque, 500), conselho, extra: { recomendacaoId: Number(rec.id) } });
}

// Apontamento do Fiscal (alerta da consolidação) pela chave estável. O neutro ("sem leitura do mês anterior") não é
// apontamento: não pede ação.
export const apontamentosDe = (consolidacao) => (consolidacao?.alertas || []).filter((a) => a.chave && a.tom !== 'neutral');
export function apontamentoPorChave(consolidacao, chave) {
  const a = apontamentosDe(consolidacao).find((x) => x.chave === String(chave || ''));
  if (!a) throw Object.assign(new ConselhoError('Apontamento não encontrado neste conselho.'), { status: 404 });
  return a;
}

// Apontamento → ação. O porquê é o texto do alerta (do sistema, com origem nos dados); o "o quê" é do dono.
// marca: a marca atual do apontamento (apontamentosLevados[chave]), se houver.
export function acaoDoApontamento(ap, corpo = {}, { conselho, marca = null }) {
  if (levadaAtiva(marca)) throw Object.assign(new ConselhoError('Este apontamento já foi levado para o plano.'), { status: 409 });
  return acao5w2h(corpo, { what: clean(corpo.what, 200), why: clean(ap.texto, 500), conselho, extra: { apontamento: ap.chave } });
}
