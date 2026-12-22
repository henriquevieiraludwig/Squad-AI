// Processos da empresa (Agente de Processos EC11): o processo com os nove campos, o ciclo que gera as tarefas no
// ToDo pela cadência, e as travas do método:
// - processo descrito não é processo bom: nasce "falado" e só roda depois que o responsável confirma o desenho;
// - a evidência é proporcional ao risco (nível crítico, importante ou rotina, como no ToDo);
// - autonomia A (erro barato e reversível), B (caro mas detectável: o humano confere no dia) e C (irreversível ou
//   assinatura de alguém): passo C nunca fica com um gerente de IA;
// - quem executa não valida: a tarefa do passo passa pela validação de outra pessoa (domain/tasks.js, RN-05);
// - tarefa é o "D" do processo: não tem PDCA próprio.
// Catálogo inicial (modelos) escrito para o app, nas três áreas do MVP. Sem dependência de server/.
import { LEVELS } from './tasks.js';

export class ProcessoError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const AREAS = [
  { id: 'financeiro', titulo: 'Financeiro' },
  { id: 'comercial', titulo: 'Comercial' },
  { id: 'marketing', titulo: 'Marketing' },
];
export const AREA_IDS = AREAS.map((a) => a.id);

export const AUTONOMIA = {
  A: { titulo: 'A · Pode fazer sozinho', regra: 'Erro barato e reversível: ler, levantar, montar lista, avisar.' },
  B: { titulo: 'B · Faz e alguém confere no dia', regra: 'Erro caro, mas detectável: lança e o humano confere.' },
  C: { titulo: 'C · Só com autorização', regra: 'Irreversível, sensível ou é a assinatura de alguém: só uma pessoa faz.' },
};

export const GERENTES = { financeiro: 'Gerente Financeiro', comercial: 'Gerente Comercial', marketing: 'Gerente de Marketing' };

export const CADENCIAS = {
  diaria: 'Todo dia útil',
  semanal: 'Toda semana',
  quinzenal: 'A cada duas semanas',
  mensal: 'Todo mês',
};
export const DIAS_SEMANA = ['', 'segunda', 'terça', 'quarta', 'quinta', 'sexta'];

// As 7 perguntas para nascer "por necessidade". A 4 pede um caso real: a pergunta genérica recebe o
// procedimento oficial; o caso real traz o processo de verdade.
export const ENTREVISTA = [
  { id: 'objetivo', pergunta: 'O que este processo precisa resolver?', ajuda: 'Ex.: "não perder orçamento sem resposta" ou "fechar o mês até o dia 10".' },
  { id: 'kpi', pergunta: 'Como você sabe que resolveu? Que número mostra isso?', ajuda: 'O número, de onde ele vem (ERP, planilha, CRM) e a meta.' },
  { id: 'pessoas', pergunta: 'Quem responde pelo processo e quem participa?', ajuda: 'Você escolhe o responsável abaixo; aqui conte quem ajuda.' },
  { id: 'caso', pergunta: 'Me conta um caso real da semana passada, do começo ao fim.', ajuda: 'Inclua a planilha paralela, o telefonema e o "jeitinho". Cada linha vira um passo para você ajustar.' },
  { id: 'riscos', pergunta: 'O que pode dar errado em cada passo?', ajuda: 'O que já deu errado e quanto custou.' },
  { id: 'prova', pergunta: 'Como se prova que cada passo foi feito?', ajuda: 'Palavra da pessoa, anexo, número no ERP.' },
  { id: 'cadencia', pergunta: 'Quando começa e com que frequência roda?', ajuda: 'Todo dia, toda segunda, todo dia 5…' },
];

const limpa = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max);

// Passos sugeridos a partir do caso real: uma linha (ou frase) por passo. O responsável ajusta antes de confirmar.
export function passosDoCaso(texto) {
  const linhas = String(texto || '')
    .split(/\n+|(?<=[.;])\s+(?=[A-ZÀ-Ú])|\s+(?:depois|então|aí)\s+/i)
    .map((l) => l.replace(/^[-•\d.)\s]+/, '').trim())
    .filter((l) => l.length >= 6);
  return linhas.slice(0, 12).map((l) => ({ titulo: l.slice(0, 200) }));
}

// Semanas desde a segunda-feira 05/01/1970; a quinzena roda nas semanas com a paridade escolhida.
const semanaAbs = (d) => Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(1970, 0, 5)) / (7 * 86_400_000));

export function limparCadencia(c = {}, agora = new Date()) {
  const tipo = CADENCIAS[c.tipo] ? c.tipo : null;
  if (!tipo) throw new ProcessoError('Escolha a frequência do processo (todo dia útil, toda semana, a cada duas semanas ou todo mês).');
  const out = { tipo };
  if (tipo === 'semanal' || tipo === 'quinzenal') {
    const d = Number(c.diaSemana);
    out.diaSemana = Number.isInteger(d) && d >= 1 && d <= 5 ? d : 1;
  }
  if (tipo === 'quinzenal') {
    // Sem paridade gravada, a primeira quinzena é a desta semana; se o dia já passou nesta semana, a da próxima.
    const p = Number(c.paridade);
    const br = new Date(agora.getTime() - 3 * 3600_000);
    const passou = (br.getUTCDay() || 7) > out.diaSemana;
    out.paridade = p === 0 || p === 1 ? p : (semanaAbs(br) + (passou ? 1 : 0)) % 2;
  }
  if (tipo === 'mensal') {
    const d = Number(c.diaMes);
    out.diaMes = Number.isInteger(d) && d >= 1 && d <= 28 ? d : 5;
  }
  const prazo = Number(c.prazoDias);
  out.prazoDias = Number.isInteger(prazo) && prazo >= 0 && prazo <= 20 ? prazo : tipo === 'diaria' ? 0 : 2;
  return out;
}

export function descreverCadencia(c) {
  if (!c) return 'sem frequência';
  const prazo = c.prazoDias ? `, prazo de ${c.prazoDias} dia(s)` : ', prazo no mesmo dia';
  if (c.tipo === 'semanal') return `Toda ${DIAS_SEMANA[c.diaSemana]}${prazo}`;
  if (c.tipo === 'quinzenal') return `A cada duas semanas, na ${DIAS_SEMANA[c.diaSemana]}${prazo}`;
  if (c.tipo === 'mensal') return `Todo dia ${c.diaMes} do mês${prazo}`;
  return `Todo dia útil${prazo}`;
}

// Um passo: executor pessoa (id da equipe) ou gerente de IA da área; nível; autonomia; prova; risco.
export function limparPasso(p = {}, equipeIds = []) {
  const titulo = limpa(p.titulo, 200);
  if (titulo.length < 3) throw new ProcessoError('Todo passo precisa dizer o que se faz.');
  const nivel = LEVELS[p.nivel] ? p.nivel : 'importante';
  const autonomia = AUTONOMIA[p.autonomia] ? p.autonomia : 'A';
  let executor;
  if (p.executor?.tipo === 'gerente') {
    if (!GERENTES[p.executor.gerente]) throw new ProcessoError(`Passo "${titulo}": escolha um gerente de IA válido.`);
    if (autonomia === 'C') throw new ProcessoError(`Passo "${titulo}": autonomia C (irreversível ou assinatura) nunca fica com um gerente de IA. Passe para uma pessoa.`);
    executor = { tipo: 'gerente', gerente: p.executor.gerente };
  } else {
    const id = Number(p.executor?.id);
    if (!id || (equipeIds.length && !equipeIds.includes(id))) throw new ProcessoError(`Passo "${titulo}": escolha quem executa.`);
    executor = { tipo: 'pessoa', id };
  }
  return { titulo, executor, nivel, autonomia, prova: limpa(p.prova, 300) || LEVELS[nivel].evidence, risco: limpa(p.risco, 300), instrucao: limpa(p.instrucao, 1500) };
}

export function limparKpi(k = {}) {
  const nome = limpa(k.nome, 120);
  if (!nome) return null;
  return { nome, formula: limpa(k.formula, 200), fonte: limpa(k.fonte, 120), meta: limpa(k.meta, 60), frequencia: limpa(k.frequencia, 40) };
}

// O processo com os nove campos. Sem passos, sem responsável ou sem cadência, não existe.
export function limparProcesso(e = {}, { equipeIds = [], agora = new Date() } = {}) {
  const titulo = limpa(e.titulo, 120);
  if (titulo.length < 3) throw new ProcessoError('Dê um nome ao processo.');
  const area = AREA_IDS.includes(e.area) ? e.area : null;
  if (!area) throw new ProcessoError('Escolha a área do processo.');
  const objetivo = limpa(e.objetivo, 1000);
  if (objetivo.length < 5) throw new ProcessoError('Diga o que o processo precisa resolver (objetivo).');
  const responsavelId = Number(e.responsavelId);
  if (!responsavelId || (equipeIds.length && !equipeIds.includes(responsavelId))) throw new ProcessoError('Escolha a pessoa responsável pelo processo.');
  const passos = (Array.isArray(e.passos) ? e.passos : []).map((p) => limparPasso(p, equipeIds));
  if (!passos.length) throw new ProcessoError('O processo precisa de pelo menos um passo.');
  if (passos.length > 20) throw new ProcessoError('No máximo 20 passos por processo: divida em dois.');
  return {
    titulo,
    area,
    objetivo,
    responsavelId,
    passos,
    kpis: (Array.isArray(e.kpis) ? e.kpis : []).map(limparKpi).filter(Boolean).slice(0, 6),
    gatilhos: limpa(e.gatilhos, 600),
    cadencia: limparCadencia(e.cadencia, agora),
    correcoes: limpa(e.correcoes, 3000),
    aprendizados: limpa(e.aprendizados, 3000),
  };
}

// ---------- A rodada (ciclo) ----------
const MS_DIA = 86_400_000;
const brasil = (d) => new Date(d.getTime() - 3 * 3600_000); // Brasília, UTC-3
const iso = (d) => d.toISOString().slice(0, 10);
function semanaIso(d) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dia = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() + 4 - dia);
  const ini = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
  return `${x.getUTCFullYear()}-S${String(Math.ceil(((x - ini) / MS_DIA + 1) / 7)).padStart(2, '0')}`;
}
function maisDiasUteis(d, n) {
  const x = new Date(d);
  let falta = n;
  while (falta > 0) {
    x.setUTCDate(x.getUTCDate() + 1);
    if (x.getUTCDay() !== 0 && x.getUTCDay() !== 6) falta--;
  }
  return x;
}

// A rodada que vale hoje: { codigo, rotulo, prazo } ou null (hoje não é dia de rodar). O código é único por
// período, para a rodada nunca ser gerada duas vezes.
export function rodadaDeHoje(cadencia, agora = new Date()) {
  const d = brasil(agora);
  const dow = d.getUTCDay();
  const util = dow !== 0 && dow !== 6;
  const prazo = (base) => iso(maisDiasUteis(base, cadencia.prazoDias || 0));
  if (cadencia.tipo === 'diaria') return util ? { codigo: iso(d), rotulo: `Dia ${iso(d).split('-').reverse().join('/')}`, prazo: prazo(d) } : null;
  if (cadencia.tipo === 'semanal') return dow === cadencia.diaSemana ? { codigo: semanaIso(d), rotulo: `Semana ${semanaIso(d).split('-S')[1]}`, prazo: prazo(d) } : null;
  if (cadencia.tipo === 'quinzenal') {
    const w = semanaAbs(d);
    return dow === cadencia.diaSemana && w % 2 === cadencia.paridade ? { codigo: `Q${Math.floor(w / 2)}`, rotulo: `Quinzena de ${iso(d).split('-').reverse().join('/')}`, prazo: prazo(d) } : null;
  }
  if (cadencia.tipo === 'mensal') {
    // Dia do mês caindo no fim de semana: roda no dia útil seguinte (até 2 dias depois).
    const alvo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), cadencia.diaMes));
    while (alvo.getUTCDay() === 0 || alvo.getUTCDay() === 6) alvo.setUTCDate(alvo.getUTCDate() + 1);
    return iso(alvo) === iso(d) ? { codigo: iso(d).slice(0, 7), rotulo: `Mês ${iso(d).slice(5, 7)}/${iso(d).slice(0, 4)}`, prazo: prazo(d) } : null;
  }
  return null;
}

// Rodada manual ("rodar agora"): o período de hoje, mesmo fora do dia da cadência.
export function rodadaManual(cadencia, agora = new Date()) {
  const d = brasil(agora);
  const codigo = cadencia.tipo === 'quinzenal' ? `Q${Math.floor(semanaAbs(d) / 2)}` : cadencia.tipo === 'semanal' ? semanaIso(d) : cadencia.tipo === 'mensal' ? iso(d).slice(0, 7) : iso(d);
  return { codigo, rotulo: `Rodada de ${iso(d).split('-').reverse().join('/')}`, prazo: iso(maisDiasUteis(d, cadencia.prazoDias || 0)) };
}

// A tarefa de cada passo na rodada. Passo de gerente de IA: a tarefa fica com o responsável do processo, que
// confere o que o gerente fez (o agente não valida a si mesmo).
export function tarefasDaRodada(proc, rodada) {
  return proc.passos.map((p, i) => ({
    passo: i,
    what: `${proc.titulo} · ${p.titulo}`.slice(0, 200),
    why: `Passo ${i + 1} de ${proc.passos.length} do processo "${proc.titulo}" (${rodada.rotulo}). Objetivo: ${proc.objetivo}`.slice(0, 500),
    how: [p.executor.tipo === 'gerente' ? `${GERENTES[p.executor.gerente]} executa (autonomia ${p.autonomia}); você confere.` : '', `Prova: ${p.prova}.`, p.risco ? `Atenção: ${p.risco}` : ''].filter(Boolean).join(' ').slice(0, 500),
    responsibleId: p.executor.tipo === 'pessoa' ? p.executor.id : proc.responsavelId,
    level: p.nivel,
    dueDate: rodada.prazo,
    gerente: p.executor.tipo === 'gerente' ? p.executor.gerente : null,
  }));
}

// Pedido ao gerente de IA para um passo. A autonomia vai escrita; escrita externa continua passando pelo gateway.
export function instrucaoDoGerente(proc, passo, rodada) {
  const limite =
    passo.autonomia === 'A'
      ? 'Autonomia A: você pode ler, levantar dados, montar listas e avisar. Não lance nada em sistema externo.'
      : 'Autonomia B: você pode preparar e lançar, e uma pessoa confere hoje. Toda ação de escrita passa pela aprovação configurada.';
  return [
    `Processo "${proc.titulo}" · ${rodada.rotulo} · passo: ${passo.titulo}.`,
    `Objetivo do processo: ${proc.objetivo}`,
    passo.instrucao ? `Como fazer: ${passo.instrucao}` : '',
    limite,
    `Prova que o responsável vai conferir: ${passo.prova}.`,
    'Se não houver dado, escreva "não medido" e diga de onde tentou ler. Não invente número. Termine com um resumo curto do que foi feito.',
  ]
    .filter(Boolean)
    .join('\n');
}

// Estado do processo no método: falado (contado), confirmado (o responsável validou o desenho), medido (uma rodada
// fechou com todas as tarefas validadas).
export function estadoDoMetodo(status, rodadasFechadas) {
  if (status !== 'confirmado') return { id: 'falado', titulo: 'Falado', texto: 'Segundo o responsável, é assim. Ainda não roda.' };
  if (rodadasFechadas > 0) return { id: 'medido', titulo: 'Medido', texto: 'Já rodou e a prova fechou. O registro mostra como é na prática.' };
  return { id: 'confirmado', titulo: 'Confirmado', texto: 'O responsável validou o desenho. Roda pela cadência.' };
}

// ---------- Catálogo inicial (modelos por área) ----------
// "Por padrão": a área aceita, adapta ou recusa; o modelo nunca entra direto. Os executores ficam em branco.
const P = (titulo, nivel, autonomia, prova, extra = {}) => ({ titulo, nivel, autonomia, prova, ...extra });
export const CATALOGO = [
  {
    id: 'fin-fechamento',
    area: 'financeiro',
    titulo: 'Fechamento do mês',
    objetivo: 'Ter os números do mês fechados e conferidos até o dia 10, para decidir com dado e não com memória.',
    kpis: [{ nome: 'Pontualidade do fechamento', formula: 'dia em que o relatório saiu', fonte: 'registro do processo', meta: 'até o dia 10', frequencia: 'mensal' }],
    cadencia: { tipo: 'mensal', diaMes: 3, prazoDias: 5 },
    passos: [
      P('Conferir se todos os lançamentos do mês estão no ERP', 'importante', 'A', 'lista de pendências levantada', { gerente: true, instrucao: 'Compare os lançamentos do mês com os extratos e liste o que falta classificar.' }),
      P('Conciliar os extratos bancários com o ERP', 'critico', 'B', 'extrato conciliado, saldo batendo com o banco'),
      P('Montar o resultado do mês (faturamento, custos, margem, caixa)', 'importante', 'A', 'relatório do mês com fonte e período', { gerente: true }),
      P('Revisar o resultado e registrar as decisões do mês', 'critico', 'C', 'relatório aprovado pelo dono'),
    ],
  },
  {
    id: 'fin-caixa',
    area: 'financeiro',
    titulo: 'Caixa da semana',
    objetivo: 'Saber toda semana quantas semanas de caixa a empresa tem e o que vence, para não ser pego de surpresa.',
    kpis: [{ nome: 'Cobertura de caixa', formula: 'saldo / saída média semanal', fonte: 'ERP ou extrato', meta: '4 semanas ou mais', frequencia: 'semanal' }],
    cadencia: { tipo: 'semanal', diaSemana: 1, prazoDias: 0 },
    passos: [
      P('Levantar saldo, contas a pagar e a receber da semana', 'rotina', 'A', 'posição de caixa registrada', { gerente: true }),
      P('Avisar o que vence e o que está atrasado', 'rotina', 'A', 'aviso enviado ao responsável', { gerente: true }),
      P('Decidir o que pagar primeiro se faltar caixa', 'critico', 'C', 'decisão registrada pelo dono'),
    ],
  },
  {
    id: 'fin-recebiveis',
    area: 'financeiro',
    titulo: 'Cobrança de recebíveis',
    objetivo: 'Receber em dia e reduzir a inadimplência sem desgastar o cliente.',
    kpis: [{ nome: 'Inadimplência', formula: 'valor vencido / valor a receber', fonte: 'ERP', meta: 'abaixo de 3%', frequencia: 'mensal' }],
    cadencia: { tipo: 'semanal', diaSemana: 2, prazoDias: 2 },
    passos: [
      P('Listar títulos vencidos e a vencer em 3 dias', 'rotina', 'A', 'lista de títulos', { gerente: true }),
      P('Fazer o contato de cobrança com cada cliente', 'importante', 'C', 'registro do contato, com anexo quando houver acordo'),
      P('Dar baixa no ERP do que foi recebido', 'critico', 'B', 'baixa do título no ERP'),
    ],
  },
  {
    id: 'com-followup',
    area: 'comercial',
    titulo: 'Follow-up de orçamentos',
    objetivo: 'Nenhum orçamento sem resposta: todo orçamento enviado tem retorno em até 2 dias.',
    kpis: [{ nome: 'Conversão de orçamentos', formula: 'orçamentos fechados / enviados', fonte: 'CRM ou planilha de vendas', meta: 'definir com o dono', frequencia: 'semanal' }],
    cadencia: { tipo: 'diaria', prazoDias: 0 },
    passos: [
      P('Listar orçamentos enviados há 2, 5 e 10 dias sem resposta', 'rotina', 'A', 'lista do dia', { gerente: true }),
      P('Ligar ou mandar mensagem para cada cliente da lista', 'importante', 'C', 'registro do retorno de cada cliente'),
      P('Atualizar o status de cada orçamento', 'rotina', 'B', 'status atualizado no CRM ou planilha'),
    ],
  },
  {
    id: 'com-metas',
    area: 'comercial',
    titulo: 'Reunião semanal de metas',
    objetivo: 'A equipe comercial sabe toda semana onde está contra a meta e o que fazer para recuperar.',
    kpis: [{ nome: 'Vendas contra a meta', formula: 'vendido no mês / meta do mês', fonte: 'ERP', meta: '100%', frequencia: 'semanal' }],
    cadencia: { tipo: 'semanal', diaSemana: 1, prazoDias: 0 },
    passos: [
      P('Montar o placar da semana por vendedor', 'rotina', 'A', 'placar com fonte e período', { gerente: true }),
      P('Fazer a reunião de 20 minutos com a equipe', 'importante', 'C', 'ata curta com as ações combinadas'),
      P('Registrar as ações de cada vendedor no ToDo', 'importante', 'C', 'ações registradas com responsável e prazo'),
    ],
  },
  {
    id: 'com-carteira',
    area: 'comercial',
    titulo: 'Recuperação de clientes inativos',
    objetivo: 'Trazer de volta quem parou de comprar antes que vá de vez para o concorrente.',
    kpis: [{ nome: 'Clientes reativados', formula: 'inativos que voltaram a comprar no mês', fonte: 'ERP', meta: 'definir com o dono', frequencia: 'mensal' }],
    cadencia: { tipo: 'mensal', diaMes: 10, prazoDias: 10 },
    passos: [
      P('Listar clientes sem compra há mais de 60 dias', 'rotina', 'A', 'lista de inativos', { gerente: true }),
      P('Contatar cada cliente e perguntar o motivo', 'importante', 'C', 'motivo registrado por cliente'),
      P('Resumir os motivos e propor ação ao dono', 'importante', 'A', 'resumo entregue', { gerente: true }),
    ],
  },
  {
    id: 'mkt-calendario',
    area: 'marketing',
    titulo: 'Calendário de conteúdo',
    objetivo: 'Publicar com constância e com mensagem única em todos os canais.',
    kpis: [{ nome: 'Publicações no prazo', formula: 'publicadas / planejadas', fonte: 'calendário', meta: '90%', frequencia: 'semanal' }],
    cadencia: { tipo: 'semanal', diaSemana: 4, prazoDias: 1 },
    passos: [
      P('Propor as pautas da próxima semana', 'rotina', 'A', 'pautas propostas', { gerente: true }),
      P('Aprovar as pautas', 'importante', 'C', 'pautas aprovadas'),
      P('Preparar os textos das publicações', 'rotina', 'B', 'textos prontos para revisão', { gerente: true }),
      P('Publicar nos canais', 'importante', 'C', 'links das publicações'),
    ],
  },
  {
    id: 'mkt-resultado',
    area: 'marketing',
    titulo: 'Leitura do resultado do marketing',
    objetivo: 'Saber de onde vêm os clientes novos e quanto custa cada um, para investir no canal certo.',
    kpis: [{ nome: 'Clientes novos por canal', formula: 'clientes novos com origem registrada / total', fonte: 'CRM ou registro de vendas', meta: 'origem em 100% das vendas', frequencia: 'mensal' }],
    cadencia: { tipo: 'mensal', diaMes: 5, prazoDias: 3 },
    passos: [
      P('Levantar clientes novos do mês e a origem de cada um', 'importante', 'A', 'tabela por canal com fonte', { gerente: true }),
      P('Comparar com o investimento de cada canal', 'importante', 'A', 'custo por cliente por canal', { gerente: true }),
      P('Decidir onde aumentar ou cortar investimento', 'critico', 'C', 'decisão registrada pelo dono'),
    ],
  },
];

// O modelo vira um rascunho da empresa (falado): passos sem executor de pessoa, gerente sugerido onde cabe.
export function rascunhoDoModelo(modelo) {
  return {
    titulo: modelo.titulo,
    area: modelo.area,
    objetivo: modelo.objetivo,
    kpis: modelo.kpis,
    cadencia: modelo.cadencia,
    gatilhos: '',
    passos: modelo.passos.map((p) => ({
      titulo: p.titulo,
      nivel: p.nivel,
      autonomia: p.autonomia,
      prova: p.prova,
      instrucao: p.instrucao || '',
      risco: '',
      executor: p.gerente && p.autonomia !== 'C' ? { tipo: 'gerente', gerente: modelo.area } : { tipo: 'pessoa', id: null },
    })),
  };
}
