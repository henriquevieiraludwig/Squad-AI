// Relatórios do pré-diagnóstico PENN, conforme o prompt "Pré-diagnóstico PENN" da EC11 (27/12/2026) e a análise crítica
// do relatório do cliente (28/12/2026). O do CONSULTOR (8 páginas, com códigos) é interno. O do CLIENTE tem 4 páginas e
// um anexo com todas as respostas. Os dois saem da mesma leitura (leituraPreDiagnostico.js), em que cada resposta tem um
// estado só. Por fim, a LINHA DE APRENDIZADO, sem dado pessoal. Tudo determinístico (código testado, sem modelo): cada
// citação é um trecho literal da resposta. Nenhum valor em reais é estimado.
//
// Consultor: 1 capa · 2 divergência registrada · 3 matriz de dores · 4 leitura de funil e números ausentes ·
//            5 achado silencioso · 6 degustação de 7 dias · 7 o que o instrumento errou · 8 linha de aprendizado.
// Cliente:   1 capa, com a leitura principal e os pontos cegos · 2 pontos cegos em detalhe · 3 caminho recomendado, com
//            uma área só · 4 próximo passo com a EC11 e o PENN · anexo com todas as respostas.
import { semAcento } from './bancoCriticas.js';
import { FATURAMENTO, ACEITE, AREAS_PENN, areaPorId, quantificada, areaDaDor } from './preDiagnostico.js';
import { lerPreDiagnostico, cita, ESTADOS } from './leituraPreDiagnostico.js';

export const RODAPE = {
  lgpd: 'Documento Confidencial — Uso Restrito. Informações protegidas pela Lei nº 13.709/2018 (LGPD).',
  contato: 'ec11@ec11consultoria.com.br · (51) 99242-2707 · www.ec11consultoria.com.br',
  site: 'ec11consultoria.com.br',
};
// No relatório do cliente, o rodapé diz para que os dados servem e como pedir a exclusão.
const RODAPE_CLIENTE = {
  ...RODAPE,
  lgpd: 'Usamos as suas respostas para elaborar este pré-diagnóstico. Para corrigir ou excluir os seus dados, escreva para ec11@ec11consultoria.com.br.',
};

// ——— Textos fixos por área ———
const FALTA = {
  financeiro: 'Falta saber quanto custa manter a empresa funcionando e quanto sobra no fim do mês.',
  comercial: 'Falta saber quantos orçamentos viram venda e quem retoma as negociações paradas.',
  marketing: 'Falta saber o que se publica, com que frequência e que resultado isso traz.',
  estrategia: 'Falta uma direção por escrito: o tamanho do mercado, os concorrentes com preço e a meta de 12 meses.',
};
const EXPLICA = {
  financeiro: 'Sem saber quanto é preciso faturar para não ter prejuízo, não há como saber quanto dinheiro falta.',
  comercial: 'Quando a venda depende da memória, o cliente que não volta por conta própria se perde. Sem saber quantos orçamentos viram venda, não dá para ver em que etapa o cliente desiste.',
  marketing: 'Quem não aparece com regularidade é esquecido na região. Sem medir o que cada canal traz, não há como saber onde vale a pena investir.',
  estrategia: 'Sem conhecer o tamanho do mercado e o preço dos concorrentes, a direção é decidida no palpite. Sem uma meta de 12 meses, não há como saber se o ano foi bom.',
};
// Definição fechada das frentes (consultor), com as descrições que não podem sair erradas.
export const FRENTES_PENN = {
  financeiro: ['ERP com lançamentos e conciliação', 'Dashboard e KPIs', 'Fluxo de caixa futuro', 'DRE por natureza', 'Margem por item', 'CMV por ficha técnica', 'Ponto de equilíbrio', 'Metas'],
  comercial: [
    'Prospecção ativa: BUSCA de clientes por ramo e região; o sistema levanta empresas com nome, telefone e e-mail e busca os decisores no LinkedIn',
    'Atendimento ativo: script pronto em WhatsApp e e-mail; a IA redige, o consultor aprova e envia',
    'CRM com funil ativo: 5 etapas (abordado, interessado, orçamento enviado, negociação, fechado) em tela única',
    'Proposta personalizada: escopo, prazo e valor do histórico da conversa, retomada em 48h e 7 dias, motivo de perda classificado',
    'Agendamento',
  ],
  marketing: ['Agência virtual', 'Análise de mercado e concorrência', 'Pauta e postagens', 'Avatar', 'E-mail marketing', 'Medição de resultado'],
  estrategia: ['Cap 1 (mercado) e Cap 2 (proposta de valor)', 'Diagnóstico 360', 'Objetivo por área', 'Árvore de metas', 'Painel de KPI', 'Ciclo de revisão'],
};
// Degustação de 7 dias: uma área, um KPI. Dia 1 registro, dias 2 a 6 execução, dia 7 o número e a decisão.
export const DEGUSTACAO_AREA = {
  financeiro: {
    executa: 'Fluxo de 90 dias, DRE do mês e ponto de equilíbrio',
    kpi: 'Saldo projetado e ponto de equilíbrio conhecidos',
    momentos: [
      'Acesso liberado: as contas a pagar e a receber em aberto entram no controle, com data e valor.',
      'Uso livre: você monta o caixa dos próximos 90 dias, fecha o mês com as despesas separadas por tipo e calcula o ponto de equilíbrio.',
      'Conversa sobre o que foi usado, com o saldo projetado e o ponto de equilíbrio na tela. A decisão de continuar é sua.',
    ],
  },
  comercial: {
    executa: 'Funil, prospecção fora da indicação, retomada em 48h e em 7 dias',
    kpi: 'Win rate e número de abordados',
    momentos: [
      'Acesso liberado: os contatos e os orçamentos em aberto entram no quadro de etapas.',
      'Uso livre: você define o perfil de cliente, recebe a lista de contatos, faz a abordagem, registra cada etapa, envia as propostas e retoma as que ficaram paradas.',
      'Conversa sobre o que foi usado: quantos clientes foram abordados e quantos orçamentos viraram venda. A decisão de continuar é sua.',
    ],
  },
  marketing: {
    executa: 'Inventário, calendário de 30 dias, 3 concorrentes, resposta a avaliação',
    kpi: 'Publicações no calendário e nota respondida',
    momentos: [
      'Acesso liberado: o que a empresa já tem (site, Instagram, perfil no Google) entra no inventário.',
      'Uso livre: você monta o calendário de 30 dias, analisa 3 concorrentes e responde às avaliações.',
      'Conversa sobre o que foi usado: as publicações do calendário e as avaliações respondidas. A decisão de continuar é sua.',
    ],
  },
  estrategia: {
    executa: 'Capítulo 1 do PENN Diagnóstico: mercado endereçável com fonte, 3 concorrentes com preço, meta dos 12 meses, mapa de atributos e prêmio de preço sustentado. Sem críticas operacionais',
    kpi: 'Mercado em R$ e prêmio sustentado em proposta',
    momentos: [
      'Acesso liberado: começa o Capítulo 1 do PENN Diagnóstico, sobre o mercado da sua região.',
      'Uso livre: você levanta o mercado com fonte, 3 concorrentes com preço, a meta dos próximos 12 meses e o mapa do que o cliente valoriza.',
      'Conversa sobre o que foi usado: o tamanho do mercado e o preço que você consegue sustentar. A decisão de continuar é sua.',
    ],
  },
};

// A dor reescrita em linguagem de ramo (aprendizado): nunca a frase literal do cliente.
const DOR_PADRAO = {
  financeiro: 'não sabe quanto sobra nem quanto custa operar',
  comercial: 'entrada de cliente depende de indicação e orçamento não vira venda',
  marketing: 'marca pouco lembrada na região, presença sem rotina',
  estrategia: 'sem clareza de mercado, concorrência e posicionamento de preço',
};
// Objeção (o que já tentou e não deu certo), em categoria: nunca o texto do cliente.
const OBJECOES = [
  ['já tentou sistema ou ferramenta', /sistema|erp|software|aplicativo|app\b|ferramenta|planilha/],
  ['já tentou contratar alguém', /contrat|funcionari|terceiriz|contador|consultor|agencia/],
  ['falta de tempo', /tempo|correria|nao da|sem tempo/],
  ['custo da solução', /caro|preco|custo|dinheiro|investir/],
  ['nunca tentou', /nada|nunca|nenhum|ainda nao/],
];

const dataBR = (d) => (d ? new Date(d) : new Date()).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const horaBR = (d) => (d ? new Date(d) : new Date()).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
const curta = (t, max = 28) => {
  const x = String(t || '').trim().split(/(?<=[.;!?])\s|\s—\s|\n/)[0].replace(/[.;]+$/, '');
  return x.length > max ? `${x.slice(0, max).replace(/\s+\S*$/, '')}…` : x;
};
const temNumero = (t) => /\d/.test(String(t || '')) && !/^\s*(nao|não)\b/i.test(String(t || ''));
// Primeira letra minúscula no meio da frase, sem mexer em nome próprio nem sigla (Instagram, CMV, DRE…).
const minuscula = (t) => {
  const x = String(t || '').trim().replace(/\.$/, '');
  return /^(Instagram|Google|WhatsApp|Facebook|LinkedIn|TikTok|YouTube|[A-ZÀ-Ú]{2,}\b)/.test(x) ? x : x.replace(/^./, (c) => c.toLowerCase());
};
const ordinal = (n) => `${n}ª`;
export const nomeDeArquivo = (empresa, data, tipo) =>
  `pre-diagnostico_${semAcento(String(empresa || '')).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'empresa'}_${dataBR(data).replace(/\//g, '-')}_${tipo}`;

// Tempo de operação e equipe a partir de "6 anos e 14 funcionários".
export function operacaoEquipe(texto) {
  const t = semAcento(String(texto || '')).toLowerCase();
  const tempo = t.match(/(\d+[.,]?\d*)\s*(anos?|mes(es)?)\b/);
  const pessoas = t.match(/(\d+)\s*(funcionari\w*|colaborador\w*|pessoas?)/);
  const sozinho = /sozinh|so eu|eu mesmo|\b0\s*funcion|nenhum funcion|sem funcion/.test(t);
  const meses = tempo && /^mes/.test(tempo[2]);
  const operacao = tempo ? `${tempo[1]} ${meses ? (tempo[1] === '1' ? 'mês' : 'meses') : tempo[1] === '1' ? 'ano' : 'anos'}` : '';
  const n = pessoas ? Number(pessoas[1]) : null;
  const equipe = sozinho || n === 0 ? 'só você' : n ? `${n} ${n === 1 ? 'funcionário' : 'funcionários'}` : '';
  const anos = tempo ? Number(tempo[1].replace(',', '.')) / (meses ? 12 : 1) : null;
  return { operacao, equipe, anos, bruto: String(texto || '').trim() };
}

// Estágio: calibra a linguagem; nunca desqualifica nem encerra (sem corte comercial).
export function estagio(r, trava) {
  const oe = operacaoEquipe(r.tempoFuncionarios);
  const faixa = FATURAMENTO.indexOf(r.faturamento);
  if (oe.anos !== null && oe.anos < 2) return { id: 'inicio', texto: 'Início: rotina e estrutura mínima, não governança.', cliente: 'Nesta fase inicial, o que conta é ter rotina e uma estrutura mínima.' };
  if (faixa === 0) return { id: 'faturamento_baixo', texto: 'Faturamento baixo: priorizar caixa e margem.', cliente: 'Nesta faixa de faturamento, o caixa e a margem vêm em primeiro lugar.' };
  if (faixa >= 2 && trava === 'financeiro') return { id: 'controle', texto: 'Faturamento alto com dor de controle: processo antes de ferramenta.', cliente: 'Com este porte, o processo vem antes da ferramenta.' };
  return { id: 'padrao', texto: 'Sem ajuste de linguagem pelo estágio.', cliente: '' };
}

// ——— Análise comum (base dos dois relatórios) ———
function analisar(respostas, res, ctx = {}) {
  const trava = res.area || respostas.areaId || 'financeiro';
  const empresa = String(ctx.empresa || 'Sua empresa').trim();
  const oe = operacaoEquipe(respostas.tempoFuncionarios);
  const achado = res.pontos.find((p) => p.achado) || null;
  const leitura = lerPreDiagnostico(respostas, { area: trava });
  const lacunas = leitura.itens
    .filter((x) => x.estado === 'falta' || x.estado === 'parcial')
    .map((x) => ({ area: x.area, pergunta: x.pergunta, frente: x.fr.frente, declarou: cita(x.resposta), custa: x.fr.provoca, mudar: x.fr.passo }))
    .sort((x, y) => (y.area === trava) - (x.area === trava));
  const numeros = leitura.itens.filter((x) => x.fr.numero).map((x) => ({ area: x.area, pergunta: x.pergunta, pedido: x.fr.numero, resposta: cita(x.resposta), comNumero: temNumero(x.resposta) }));
  numeros.push({ area: null, pergunta: 'f2', pedido: 'Custo do problema nos últimos 12 meses', resposta: cita(respostas.f2), comNumero: quantificada(respostas.f2) });
  numeros.push({ area: null, pergunta: 'f3', pedido: 'Horas por semana que isso consome', resposta: cita(respostas.f3), comNumero: /\d+\s*(h\b|hora)/i.test(respostas.f3 || '') });
  const ultimo = (res.complementos || []).slice(-1)[0];
  return { trava, areaTrava: areaPorId(trava), empresa, oe, achado, leitura, lacunas, numeros, ultimo, versao: res.relatorio || 1, est: estagio(respostas, trava), dorArea: res.areaDaDor || areaDaDor(respostas) || null };
}

// Encaminhamento depois da degustação (quem decide a profundidade é o consultivo).
export function encaminhamento(res) {
  const n = res.pontos.length;
  const operacionais = res.pontos.filter((p) => !/^(CAP1|CAP2)/.test(p.codigo || '')).length;
  if (res.area === 'estrategia') return 'Cap 1 e Cap 2 vazios: encaminhar ao PENN.';
  if (operacionais >= 3) return '3 ou mais críticas operacionais: encaminhar ao consultivo.';
  if (n >= 1) return `${n} crítica${n > 1 ? 's' : ''} confirmada${n > 1 ? 's' : ''}: a execução fica na área de ${areaPorId(res.area)?.nome || ''}.`;
  return 'Nenhuma crítica confirmada: a degustação traz o número, e a profundidade é decidida no consultivo.';
}

// O que o instrumento errou (consultor e aprendizado).
function errosDoInstrumento(respostas, res, a) {
  const erros = [];
  if (res.divergencia && res.areaDeclarada && res.areaDaDor)
    erros.push(`A área marcada (${areaPorId(res.areaDeclarada).nome}) não era a causa: a dor declarada é do ${areaPorId(res.areaDaDor).nome}.`);
  if (respostas.sintoma && res.areaDaDor && res.areaDaDor !== respostas.areaId)
    erros.push(`O sintoma escolhido na Tela 1-B levou ao bloco de ${areaPorId(respostas.areaId).nome}, mas o fecho apontou para o ${areaPorId(res.areaDaDor).nome}.`);
  const sem = a.numeros.filter((x) => !x.comNumero);
  if (sem.length) erros.push(`${sem.length} das ${a.numeros.length} perguntas que pedem número foram respondidas sem número.`);
  if (!res.pontos.length) erros.push('Nenhuma crítica do ramo teve âncora nas respostas: rever palavras-chave ou o ramo_aplicavel.');
  if (!respostas.dor) erros.push('A nota de 1 a 5 não foi informada no fecho.');
  return erros;
}

// Linha de aprendizado (aba "Insights e Aprendizado"). Nunca nome, empresa, contato, valor em reais ou texto livre.
// candidatas: códigos das críticas aplicáveis ao ramo, na área que trava (para "não confirmadas").
export function linhaAprendizado(respostas, res, { candidatas = [], coletaEm } = {}) {
  const confirmadas = res.pontos.map((p) => p.codigo).filter(Boolean);
  const t = semAcento(respostas.f3 || '').toLowerCase();
  const objecao = /tent|tentei|tentamos|ja /.test(t) ? (OBJECOES.find(([, re]) => re.test(t)) || [''])[0] : '';
  const dor = res.areaDaDor || res.area;
  return {
    ramo: respostas.ramo || '',
    faturamentoFaixa: respostas.faturamento || '',
    areaDeclarada: areaPorId(respostas.areaId)?.nome || '',
    dorDeclaradaPadrao: dor ? `${respostas.ramo}: ${DOR_PADRAO[dor]}` : '',
    criticasConfirmadas: confirmadas.join('; '),
    criticasNaoConfirmadas: candidatas.filter((c) => !confirmadas.includes(c)).join('; '),
    objecaoRecorrente: objecao,
    acaoExecutada: '',
    resultado7Dias: 'não medido',
    oQueODiagnosticoErrou: res.divergencia && res.areaDeclarada && res.areaDaDor ? `área marcada ${areaPorId(res.areaDeclarada).nome} não era a causa; dor de ${areaPorId(res.areaDaDor).nome}` : '',
    data: dataBR(coletaEm),
  };
}
export const RESULTADOS_7_DIAS = ['subiu', 'ficou igual', 'caiu', 'não medido'];

// Uso do histórico: 8 de 10 linhas recentes de um ramo com a mesma crítica sobe a prioridade da pergunta; mais de 80%
// do ramo (com pelo menos 10 linhas) propõe torná-la pergunta fixa; objeção que se repete alimenta o script de
// atendimento ativo. O histórico nunca substitui a evidência do cliente atual.
export function historicoPorRamo(linhas = []) {
  const porRamo = {};
  for (const l of linhas) (porRamo[l.ramo || '—'] ||= []).push(l);
  return Object.entries(porRamo).map(([ramo, ls]) => {
    const ordenadas = [...ls].sort((x, y) => String(y.data).localeCompare(String(x.data)));
    const conta = (lista) => {
      const c = {};
      for (const l of lista) for (const cod of String(l.criticasConfirmadas || '').split(';').map((x) => x.trim()).filter(Boolean)) c[cod] = (c[cod] || 0) + 1;
      return c;
    };
    const ultimas = ordenadas.slice(0, 10);
    const recentes = conta(ultimas);
    const todas = conta(ls);
    const objecoes = {};
    for (const l of ls) if (l.objecaoRecorrente) objecoes[l.objecaoRecorrente] = (objecoes[l.objecaoRecorrente] || 0) + 1;
    return {
      ramo,
      total: ls.length,
      subirPrioridade: ultimas.length >= 10 ? Object.keys(recentes).filter((k) => recentes[k] >= 8) : [],
      perguntaFixa: ls.length >= 10 ? Object.keys(todas).filter((k) => todas[k] / ls.length > 0.8) : [],
      objecoes: Object.entries(objecoes).filter(([, n]) => n >= 3).map(([o, n]) => ({ objecao: o, vezes: n })),
      criticas: Object.entries(todas).sort((x, y) => y[1] - x[1]).map(([codigo, vezes]) => ({ codigo, vezes, pct: Math.round((vezes / ls.length) * 100) })),
    };
  });
}

// ——— Relatório do CONSULTOR (8 páginas) ———
export function relatorioConsultor(respostas, res, ctx = {}) {
  const a = analisar(respostas, res, ctx);
  const marcada = areaPorId(respostas.areaId);
  const dorA = areaPorId(a.dorArea);
  const deg = DEGUSTACAO_AREA[a.trava];
  const aprendizado = linhaAprendizado(respostas, res, { candidatas: ctx.candidatas || [], coletaEm: ctx.coletaEm });
  const achado = a.achado;
  const custoDeclarado = quantificada(respostas.f2) ? cita(respostas.f2) : '';
  return {
    tipo: 'consultor',
    paginas: 8,
    arquivo: nomeDeArquivo(a.empresa, ctx.coletaEm, 'consultor'),
    capa: {
      kicker: 'Pré-diagnóstico · relatório do consultor',
      empresa: a.empresa,
      subtitulo: [respostas.ramo, `coleta em ${dataBR(ctx.coletaEm)} às ${horaBR(ctx.coletaEm)}`, a.versao > 1 ? `${ordinal(a.versao)} versão` : ''].filter(Boolean).join(' · '),
      manchete: achado ? `${achado.codigo} — ${achado.critica}` : FALTA[a.trava],
      tiles: [
        ['Ramo', respostas.ramo || '—'],
        ['Faturamento', respostas.faturamento || '—'],
        ['Operação', a.oe.operacao || curta(a.oe.bruto, 24) || '—'],
        ['Equipe', a.oe.equipe || '—'],
        ['Área declarada', marcada?.nome || '—'],
        ['Dor declarada', dorA?.nome || 'sem área clara'],
        ['Divergência', res.divergencia ? 'SIM' : 'NÃO'],
        ['Urgência', respostas.dor ? `${respostas.dor} de 5` : 'sem nota'],
      ],
      alerta: res.divergencia ? 'divergencia' : '',
      preparadoPara: `Respondente: ${ctx.nome || '—'} · uso interno da EC11`,
    },
    divergencia: {
      linhas: [
        ...(respostas.descricao ? [['O que a empresa faz', cita(respostas.descricao)]] : []),
        ['Área declarada (Tela 1)', marcada?.nome || '—'],
        ...(respostas.sintoma ? [['Sintoma da Tela 1-B', cita(respostas.sintoma)]] : []),
        ['Dor declarada (fecho)', dorA?.nome || 'sem área clara no fecho'],
        ['Evidência da dor', cita(respostas.f1)],
        ['Divergência', res.divergencia ? 'SIM — prioriza-se a dor' : 'NÃO'],
        ['Produto (área que trava)', a.areaTrava?.nome || '—'],
        ['Complemento', res.faltaUmPasso ? `pendente: ${areaPorId(res.faltaUmPasso.area).nome}` : a.ultimo ? `recebido: ${areaPorId(a.ultimo.area).nome} em ${dataBR(a.ultimo.em)}` : 'não se aplica'],
      ],
      fecho: res.divergencia && marcada && dorA ? `Você marcou a área de ${marcada.nome}, mas a dor que você declarou é do ${dorA.nome}. A degustação de 7 dias mostra, com números, se é isso mesmo; só então vale a pena investir.` : 'Sem divergência: a área marcada e a dor declarada coincidem.',
    },
    matriz: {
      colunas: ['Código', 'Crítica', 'Evidência declarada', 'Consequência hoje', 'Indicador de conserto', 'Custo declarado'],
      linhas: res.pontos.map((p) => [
        p.codigo,
        p.critica,
        `${cita(p.ancora?.trecho)} (${p.ancora?.sobre})`,
        p.implicacao || '—',
        p.metrica || '—',
        custoDeclarado && /^f[1-5]$/.test(p.ancora?.pergunta || '') && /financ/i.test(semAcento(p.setor)) ? custoDeclarado : '—',
      ]),
      vazio: 'Nenhuma crítica do ramo teve âncora nas respostas.',
      frentes: a.lacunas.map((x) => [x.frente, x.declarou, `${x.custa} Primeiro passo: ${x.mudar}`]),
    },
    numeros: {
      titulo: a.trava === 'comercial' ? 'Leitura de funil e números ausentes' : 'Números declarados e números ausentes',
      linhas: a.numeros.map((x) => [x.pedido, x.resposta, x.comNumero ? 'com número' : 'sem número']),
      ausentes: a.numeros.filter((x) => !x.comNumero).length,
      estagio: a.est.texto,
    },
    achado: achado
      ? {
          titulo: `${achado.codigo} — ${achado.critica}`,
          notas: [['Dinheiro', achado.notas?.dinheiro], ['Tempo', achado.notas?.tempo], ['Alcance', achado.notas?.alcance], ['Soma', achado.notas?.soma]],
          paragrafos: [
            `Âncora: ${cita(achado.ancora?.trecho)}, na resposta sobre ${achado.ancora?.sobre}. Gravidade ${({ media: 'média', alta: 'alta', baixa: 'baixa' })[achado.gravidade] || achado.gravidade}${achado.estrutural ? '; crítica estrutural' : ''}.`,
            `A dor declarada foi ${cita(respostas.f1)}. O achado é o fato de maior consequência que o cliente não mencionou: ${minuscula(achado.critica)}. ${EXPLICA[a.trava]}`,
            achado.proximaPergunta ? `Próxima pergunta (implicação): ${achado.proximaPergunta}` : '',
          ].filter(Boolean),
        }
      : { titulo: 'Sem achado', notas: [], paragrafos: ['Nenhuma crítica do ramo foi confirmada com âncora. Valem a fala do cliente e a área que trava.'] },
    degustacao: {
      area: a.areaTrava?.nome || '—',
      executa: deg.executa,
      kpi: deg.kpi,
      momentos: ['Dia 1', 'Dias 2 a 6', 'Dia 7'].map((q, i) => [q, deg.momentos[i]]),
      frentes: FRENTES_PENN[a.trava],
      naoE: 'Não há resultado prometido, número garantido nem garantia de retorno.',
      encaminhamento: encaminhamento(res),
    },
    erros: errosDoInstrumento(respostas, res, a),
    aprendizado: {
      campos: [
        ['id_insight', ctx.idInsight || '(gerado ao gravar)'],
        ['ramo', aprendizado.ramo],
        ['faturamento_faixa', aprendizado.faturamentoFaixa],
        ['area_declarada', aprendizado.areaDeclarada],
        ['dor_declarada_padrao', aprendizado.dorDeclaradaPadrao],
        ['criticas_confirmadas', aprendizado.criticasConfirmadas || '—'],
        ['criticas_nao_confirmadas', aprendizado.criticasNaoConfirmadas || '—'],
        ['objecao_recorrente', aprendizado.objecaoRecorrente || '—'],
        ['acao_executada', aprendizado.acaoExecutada || '—'],
        ['resultado_7_dias', aprendizado.resultado7Dias],
        ['o_que_o_diagnostico_errou', aprendizado.oQueODiagnosticoErrou || '—'],
        ['data', aprendizado.data],
      ],
      proximos: [
        'Enviar o relatório do cliente (4 páginas e o anexo com as respostas).',
        ...(a.leitura.perguntas.length ? [`Perguntar na conversa: ${a.leitura.perguntas.join(' ')}`] : []),
        'Na conversa de convite, registrar quem decide sobre investimentos (isso nunca é perguntado no formulário).',
        `Degustação de 7 dias em ${a.areaTrava?.nome}: ${deg.kpi.toLowerCase()}.`,
        'Dia 7: conversa sobre o que foi usado; a decisão de continuar é do cliente.',
        encaminhamento(res),
      ],
    },
    _base: a,
    rodape: RODAPE,
  };
}

// ——— Relatório do CLIENTE (4 páginas e o anexo) ———
// O próximo passo sai da rota calculada em recomendar(): uma oferta só, dita com a dor do cliente.
function proximoPasso(res, area) {
  const a = AREAS_PENN.find((x) => x.id === area.id);
  const penn = area.id === 'estrategia' ? `O PENN Diagnóstico é a metodologia da EC11 para organizar a empresa e montar o planejamento. Nele, um Gerente de IA ${a.rotina}` : `O PENN App é o ecossistema da EC11 para planejar, executar e auditar o resultado. No ${area.nome}, um Gerente de IA ${a.rotina}`;
  if (res.recomendado === 'penn') return { oferta: 'PENN App', titulo: `PENN App, começando ${area.id === 'estrategia' ? 'pelo PENN Diagnóstico' : `pelo ${area.nome}`}`, texto: penn };
  if (res.recomendado === 'consultivo')
    return { oferta: 'Diagnóstico Consultivo', titulo: 'Diagnóstico Consultivo da EC11', texto: 'A EC11 entrevista as pessoas de cada área, encontra a causa e o custo de cada dor e entrega um plano de ação com responsáveis e prazos.' };
  if (res.rota === 'erp_primeiro')
    return { oferta: 'Conversa de 30 minutos', titulo: 'Uma conversa de 30 minutos com a EC11', texto: `O primeiro passo é ter os números da empresa num sistema de gestão, e na conversa a EC11 mostra por onde começar. Com os números registrados, entra ${penn.replace('O PENN', 'o PENN').replace(' é ', ', ')}` };
  return { oferta: 'Conversa de 30 minutos', titulo: 'Uma conversa de 30 minutos com a EC11', texto: `Presencial ou virtual, para olhar estes pontos com você e mostrar por onde começar. ${penn}` };
}

export function relatorioCliente(respostas, res, ctx = {}) {
  const a = analisar(respostas, res, ctx);
  const { trava, areaTrava, empresa, oe, leitura } = a;
  const { pontos, caminho } = leitura;
  const n = pontos.length;
  const complemento = a.ultimo ? areaPorId(a.ultimo.area)?.nome : '';
  const falta = res.faltaUmPasso ? areaPorId(res.faltaUmPasso.area)?.nome : '';
  const proximo = proximoPasso(res, areaTrava);
  const deg = DEGUSTACAO_AREA[trava];
  const nomes = { alta: 'Alta', media: 'Média', baixa: 'Baixa' };
  return {
    tipo: 'cliente',
    modelo: 2,
    paginas: 4,
    arquivo: nomeDeArquivo(empresa, ctx.coletaEm, 'cliente'),
    capa: {
      kicker: 'Pré-diagnóstico empresarial',
      empresa,
      subtitulo: [respostas.ramo, `respostas de ${dataBR(ctx.coletaEm)}`].filter(Boolean).join(' · '),
      perfil: [oe.operacao && `${oe.operacao} de operação`, oe.equipe, respostas.faturamento && `${respostas.faturamento.replace(/^Até/, 'até').replace(/^Acima/, 'acima')} por mês`].filter(Boolean).join(' · '),
      selo: complemento ? `Atualizado com as suas respostas sobre o ${complemento}` : '',
      manchete: leitura.frases.length ? `${empresa} ${leitura.frases.join(' e ')}.` : String(respostas.f1 || '').trim() ? `A sua maior dor hoje: ${cita(respostas.f1)}.` : FALTA[trava] || FALTA.financeiro,
      resumo: n ? `Encontramos ${n} ${n === 1 ? 'ponto cego' : 'pontos cegos'} nas suas respostas. Leitura de 3 minutos.` : 'As suas respostas não apontaram um ponto cego claro. A conversa com a EC11 serve para encontrar a causa.',
      preparadoPara: ctx.nome || '',
    },
    pontos: pontos.map((p) => ({ gravidade: p.gravidade, gravidadeNome: nomes[p.gravidade], titulo: p.titulo, provas: p.provas, provoca: p.provoca, passo: p.passo })),
    tambem: leitura.tambem.map((p) => ({ titulo: p.titulo, passo: p.passo })),
    caminho: {
      titulo: `Comece ${trava === 'estrategia' ? 'pelo Planejamento Estratégico' : `pelo ${areaTrava.nome}`}`,
      ponte: caminho.ponte,
      provas: caminho.provas,
      passos: caminho.passos,
      areas: leitura.areas,
      faltaUmPasso: falta ? { area: res.faltaUmPasso.area, nome: falta, texto: `Para confirmar este caminho, faltam as suas respostas sobre o ${falta}. São 5 perguntas, de 2 a 3 minutos.` } : null,
    },
    proximo: {
      ...proximo,
      // Cada dor com a parte da EC11 / PENN que cuida dela, sem repetir a mesma solução.
      liga: pontos.reduce((l, p) => {
        const igual = l.find((x) => x.solucao === p.solucao);
        if (igual) igual.dores.push(p.titulo);
        else l.push({ dores: [p.titulo], solucao: p.solucao });
        return l;
      }, []),
      perguntas: leitura.perguntas.slice(0, 4),
      semana: res.recomendado === 'penn' ? { titulo: `Os 7 dias de teste no ${areaTrava.nome}`, momentos: ['Dia 1', 'Dias 2 a 6', 'Dia 7'].map((q, i) => [q, deg.momentos[i]]), nota: 'O teste não promete resultado nem número. Ele mostra os números da sua empresa para você decidir.' } : null,
      aceite: ACEITE,
    },
    anexo: {
      titulo: 'Anexo: o que você respondeu',
      nota: 'As citações reproduzem as suas palavras exatamente como foram escritas.',
      grupos: [
        { titulo: 'Sobre a empresa e a dor', linhas: [...(respostas.descricao ? [['O que a empresa faz', cita(respostas.descricao), ESTADOS.nota]] : []), ...leitura.fecho.map((x) => [x.frente, cita(x.resposta), ESTADOS[x.estado]]), ...(respostas.dor ? [['Quanto isso dói hoje', `${respostas.dor} de 5`, ESTADOS.nota]] : [])] },
        ...[...new Set(leitura.itens.map((x) => x.area))].map((id) => ({ titulo: areaPorId(id).nome, linhas: leitura.itens.filter((x) => x.area === id).map((x) => [x.quem ? `${x.fr.frente} (${x.quem})` : x.fr.frente, cita(x.resposta), ESTADOS[x.estado]]) })),
      ],
    },
    rodape: RODAPE_CLIENTE,
  };
}

// O consultor sem a base interna (para a API).
export function consultorParaApi(respostas, res, ctx) {
  const { _base, ...doc } = relatorioConsultor(respostas, res, ctx);
  return doc;
}
