// Relatórios do pré-diagnóstico PENN, conforme o prompt "Pré-diagnóstico PENN" da EC11 (27/12/2026), no layout escuro
// do modelo da Zadok. Ordem de produção: primeiro o do CONSULTOR (8 páginas, com códigos), depois o do CLIENTE (6
// páginas), derivado do consultor: mesma densidade de dados, na linguagem do cliente, sem código, um achado só.
// Por fim, a LINHA DE APRENDIZADO, sem dado pessoal. Tudo determinístico (código testado, sem modelo): cada citação é a
// resposta do cliente, sem paráfrase; o texto em volta é fixo por área. Nenhum valor em reais é estimado.
//
// Consultor: 1 capa · 2 divergência registrada · 3 matriz de dores · 4 leitura de funil e números ausentes ·
//            5 achado silencioso · 6 degustação de 7 dias · 7 o que o instrumento errou · 8 linha de aprendizado.
// Cliente:   1 capa com indicadores · 2 leitura executiva e inventário · 3 diagnóstico em tabela · 4 o que foi
//            declarado e o que ficou sem número · 5 o achado e as quatro áreas · 6 sete dias de acesso ao Penn App.
import { semAcento } from './bancoCriticas.js';
import { PERGUNTAS_AREA, FATURAMENTO, PENN_APP_TEXTO, DEGUSTACAO, ACEITE, areaPorId, quantificada, areaDaDor } from './preDiagnostico.js';

export const RODAPE = {
  lgpd: 'Documento Confidencial — Uso Restrito. Informações protegidas pela Lei nº 13.709/2018 (LGPD).',
  contato: 'ec11@ec11consultoria.com.br · (51) 99242-2707 · www.ec11consultoria.com.br',
  site: 'ec11consultoria.com.br',
};

// ——— Textos fixos por área ———
const FALTA = {
  financeiro: 'Falta saber quanto custa manter a empresa funcionando e quanto sobra no fim do mês.',
  comercial: 'Falta saber quantos orçamentos viram venda e quem retoma as negociações paradas.',
  marketing: 'Falta saber o que se publica, com que frequência e que resultado isso traz.',
  estrategia: 'Falta uma direção por escrito: o tamanho do mercado, os concorrentes com preço e a meta de 12 meses.',
};
const EXPLICA = {
  financeiro: 'O contador fecha o mês que já passou, mas não diz quanto você precisa faturar para não ter prejuízo. Sem esse número, não há como saber quanto dinheiro falta.',
  comercial: 'Quando a venda depende da memória, o cliente que não volta por conta própria se perde. Sem saber quantos orçamentos viram venda, não dá para ver em que etapa o cliente desiste.',
  marketing: 'Quem não aparece com regularidade é esquecido na região. Sem medir o que cada canal traz, não há como saber onde vale a pena investir.',
  estrategia: 'Sem conhecer o tamanho do mercado e o preço dos concorrentes, a direção é decidida no palpite. Sem uma meta de 12 meses, não há como saber se o ano foi bom.',
};
const MUDA = {
  financeiro: 'É saber quanto custa manter a empresa funcionando e quanto vai entrar nos próximos 90 dias.',
  comercial: 'É registrar o próximo passo de cada contato e retomar os orçamentos parados.',
  marketing: 'É aparecer com regularidade e saber o que cada canal traz.',
  estrategia: 'É ter a direção por escrito, com o mercado, os concorrentes e a meta de 12 meses.',
};
// Card de uma frase por área (cliente). A descrição das frentes aparece uma vez só no documento.
const CARD = {
  financeiro: 'Fecha o mês com as despesas separadas por tipo e mostra o caixa dos próximos 90 dias, o custo de cada item e quanto vender para não ter prejuízo.',
  comercial: 'Busca clientes novos por ramo e região, prepara as mensagens, acompanha cada contato, etapa por etapa, até o fechamento e retoma as propostas paradas.',
  marketing: 'Analisa o mercado e os concorrentes, monta a pauta e as postagens, responde às avaliações e mede o que cada publicação traz.',
  estrategia: 'Mede o mercado com fonte, compara os preços dos concorrentes, define a meta de 12 meses e deixa claro o que justifica o seu preço.',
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
// Degustação de 7 dias: uma área, um KPI. Dia 1 registro, dias 2 a 5 execução, dia 7 o número e a decisão.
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
    executa: 'Capítulo 1 do PENN: mercado endereçável com fonte, 3 concorrentes com preço, meta dos 12 meses, mapa de atributos e prêmio de preço sustentado. Sem críticas operacionais',
    kpi: 'Mercado em R$ e prêmio sustentado em proposta',
    momentos: [
      'Acesso liberado: começa o Capítulo 1 do PENN, sobre o mercado da sua região.',
      'Uso livre: você levanta o mercado com fonte, 3 concorrentes com preço, a meta dos próximos 12 meses e o mapa do que o cliente valoriza.',
      'Conversa sobre o que foi usado: o tamanho do mercado e o preço que você consegue sustentar. A decisão de continuar é sua.',
    ],
  },
};

// ——— Frentes do bloco (uma por pergunta da Tela 2) ———
// tile: rótulo do indicador na capa; numero: o número que a pergunta pede (null = a pergunta não pede número).
const LACUNA = /\b(nao|nunca|nenhum|nenhuma|nada|sem|so|apenas|somente|olho|chute|estimad\w*|achismo|memoria|cabeca|depende|ninguem|as vezes|mais ou menos|acho|talvez|quando da)\b/;
const f = (frente, tile, numero, custa, mudar, extra) => ({ frente, tile, numero, custa, mudar, extra });
const FRENTES = {
  financeiro: [
    f('Controle do dinheiro', 'Controle', null, 'o resultado do mês depende de quem faz os lançamentos e de quando os faz.', 'todos os lançamentos registrados com data e valor.', /planilha|caderno|extrato|excel/),
    f('Caixa', 'Caixa', 'Caixa dos próximos 90 dias', 'só se vê o saldo de hoje, não os próximos 90 dias.', 'a previsão do que entra e sai nas próximas semanas.', /saldo/),
    f('Fechamento do mês', 'Fechamento', 'Dia do fechamento do mês', 'o resultado só é conhecido depois que o mês termina.', 'acompanhar o resultado durante o mês, com as despesas separadas por tipo.', /contador|dia 30|fim do mes|final do mes/),
    f('Quanto custa operar', 'Ponto de equilíbrio', 'Ponto de equilíbrio', 'não se sabe quanto é preciso faturar para não ter prejuízo.', 'o ponto de equilíbrio calculado.'),
    f('Preço e custo', 'Preço e custo', 'Custo real de cada item', 'a venda pode estar dando prejuízo sem que ninguém perceba.', 'o custo e o preço de cada item.', /concorrente|mercado|estima/),
  ],
  comercial: [
    f('Controle dos clientes', 'Controle', null, 'o histórico de cada cliente fica na cabeça de alguém.', 'todos os contatos registrados num lugar só.', /whatsapp|caderno|planilha/),
    f('Cliente novo', 'Clientes novos', 'Clientes novos em 90 dias e a origem', 'não se sabe de onde vêm os clientes nem quantos chegam.', 'o número de clientes novos e a origem de cada um.'),
    f('Busca de cliente', 'Meta de contato', 'Meta semanal de contato', 'a chegada de clientes depende da sorte da semana.', 'uma meta semanal de contatos com clientes novos.', /indicacao/),
    f('Registro e prazo', 'Registro', 'Prazo de resposta ao contato', 'o contato sem próximo passo esfria e se perde.', 'nome, próximo passo e prazo em cada contato.', /perde/),
    f('Orçamento em venda', 'Orçamento em venda', 'Quantos orçamentos viram venda', 'a proposta parada é esquecida e ninguém a retoma.', 'quantos orçamentos viram venda e a retomada dos que ficaram parados.', /desaparece|some/),
  ],
  marketing: [
    f('Presença', 'Presença', null, 'a empresa só aparece quando alguém se lembra de postar.', 'um responsável por cada canal, com rotina definida.'),
    f('Quem entrega', 'Agência', null, 'paga-se pelo serviço sem conferir o que foi entregue.', 'as entregas conferidas todo mês.'),
    f('Concorrente e canais', 'Concorrente', 'Preço do concorrente e custo por cliente', 'não se sabe quanto custa conquistar cada cliente.', 'o canal de origem de cada cliente e o que o concorrente faz.'),
    f('Calendário', 'Calendário', 'Frequência de publicação', 'publicar só quando dá deixa a marca semanas sem aparecer.', 'uma pauta com frequência definida.'),
    f('O que se mede', 'O que mede', 'O que cada publicação traz', 'não se sabe o que traz resultado e o que não traz.', 'o resultado de cada publicação e a resposta às avaliações.'),
  ],
  estrategia: [
    f('Tamanho do mercado', 'Mercado', 'Clientes potenciais e gasto por ano', 'não se sabe até onde a empresa pode crescer.', 'quantos clientes existem na região, com fonte.'),
    f('Concorrentes', 'Concorrentes', 'Preço dos 3 concorrentes', 'o preço é definido sem saber quanto cobram os concorrentes.', 'os 3 concorrentes diretos e os preços de cada um.'),
    f('Meta de 12 meses', 'Meta de 12 meses', 'Meta de 12 meses em valor e em percentual', 'sem uma meta por escrito, não há como saber se o ano foi bom.', 'a meta de 12 meses em valor e em percentual.'),
    f('O que o cliente valoriza', 'Atributos', null, 'investe-se no que o cliente talvez não valorize.', 'os 3 atributos que o cliente mais valoriza.'),
    f('Preço e diferença', 'Preço', 'Diferença de preço para o concorrente', 'o cliente não vê o que justifica a diferença de preço.', 'o que justifica o seu preço, por escrito.'),
  ],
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
const cita = (t) => `«${String(t || '').trim().replace(/[.;]+$/, '')}»`;
const curta = (t, max = 28) => {
  const s = String(t || '').trim().split(/(?<=[.;!?])\s|\s—\s|\n/)[0].replace(/[.;]+$/, '');
  return s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, '')}…` : s;
};
const temNumero = (t) => /\d/.test(String(t || '')) && !/^\s*(nao|não)\b/i.test(String(t || ''));
export const temLacuna = (texto, extra) => {
  const t = semAcento(String(texto || '')).toLowerCase();
  if (!t) return false;
  return LACUNA.test(t) || Boolean(extra && extra.test(t));
};
// Como cada frente é nomeada numa frase ("sobre o caixa, …").
const SOBRE = {
  'Controle do dinheiro': 'o controle do dinheiro', Caixa: 'o caixa', 'Fechamento do mês': 'o fechamento do mês', 'Quanto custa operar': 'o ponto de equilíbrio', 'Preço e custo': 'o preço e o custo',
  'Controle dos clientes': 'o controle dos clientes', 'Cliente novo': 'os clientes novos', 'Busca de cliente': 'a busca de clientes', 'Registro e prazo': 'o registro dos contatos', 'Orçamento em venda': 'os orçamentos que viram venda',
  Presença: 'a presença da marca', 'Quem entrega': 'quem entrega o marketing', 'Concorrente e canais': 'o concorrente e os canais', Calendário: 'o calendário de publicações', 'O que se mede': 'o que você mede',
  'Tamanho do mercado': 'o tamanho do mercado', Concorrentes: 'os concorrentes', 'Meta de 12 meses': 'a meta de 12 meses', 'O que o cliente valoriza': 'o que o cliente valoriza', 'Preço e diferença': 'o preço',
};
// Primeira letra minúscula no meio da frase, sem mexer em nome próprio nem sigla (Instagram, CMV, DRE…).
const minuscula = (t) => {
  const x = String(t || '').trim().replace(/\.$/, '');
  return /^(Instagram|Google|WhatsApp|Facebook|LinkedIn|TikTok|YouTube|[A-ZÀ-Ú]{2,}\b)/.test(x) ? x : x.replace(/^./, (c) => c.toLowerCase());
};
const artigo = (id) => (id === 'estrategia' ? 'o Planejamento Estratégico' : `o ${areaPorId(id).nome}`);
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
  const blocos = [[respostas.areaId, respostas, null]];
  for (const [id, lista] of Object.entries(respostas.complementos || {})) for (const c of lista || []) blocos.push([id, c, c.respondente || null]);
  const lacunas = [];
  const funciona = [];
  const numeros = [];
  for (const [areaId, fonte, quem] of blocos) {
    (FRENTES[areaId] || []).forEach((fr, i) => {
      const pergunta = PERGUNTAS_AREA[areaId][i];
      const resp = fonte[pergunta.id];
      if (!resp) return;
      const forte = LACUNA.test(semAcento(String(resp)).toLowerCase());
      const item = { area: areaId, pergunta: pergunta.id, frente: fr.frente, declarou: cita(resp), custa: fr.custa, mudar: fr.mudar, quem, forte };
      (temLacuna(resp, fr.extra) ? lacunas : funciona).push(item);
      if (fr.numero) numeros.push({ area: areaId, pergunta: pergunta.id, pedido: fr.numero, resposta: cita(resp), comNumero: temNumero(resp) });
    });
  }
  numeros.push({ area: null, pergunta: 'f2', pedido: 'Custo do problema nos últimos 12 meses', resposta: cita(respostas.f2), comNumero: quantificada(respostas.f2) });
  numeros.push({ area: null, pergunta: 'f3', pedido: 'Horas por semana que isso consome', resposta: cita(respostas.f3), comNumero: /\d+\s*(h\b|hora)/i.test(respostas.f3 || '') });
  lacunas.sort((a, b) => (b.area === trava) - (a.area === trava));
  const fortes = [...lacunas].sort((a, b) => (b.area === trava) - (a.area === trava) || b.forte - a.forte);
  const ultimo = (res.complementos || []).slice(-1)[0];
  return { trava, areaTrava: areaPorId(trava), empresa, oe, achado, lacunas, fortes, funciona, numeros, ultimo, versao: res.relatorio || 1, est: estagio(respostas, trava), dorArea: res.areaDaDor || areaDaDor(respostas) || null };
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
      frentes: a.lacunas.map((x) => [x.frente, x.declarou, `Custa hoje: ${x.custa} Teria de mudar: ${x.mudar}`]),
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
      momentos: ['Dia 1', 'Dias 2 a 5', 'Dia 7'].map((q, i) => [q, deg.momentos[i]]),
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
        'Enviar o relatório do cliente (6 páginas).',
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

// ——— Relatório do CLIENTE (6 páginas), derivado do consultor ———
export function relatorioCliente(respostas, res, ctx = {}) {
  const consultor = relatorioConsultor(respostas, res, ctx);
  const a = consultor._base;
  const { trava, areaTrava, empresa, oe, achado } = a;
  const marcada = areaPorId(respostas.areaId);
  const dorA = areaPorId(a.dorArea);
  const bloco = FRENTES[respostas.areaId] || [];
  const tiles = [
    ['Operação', oe.operacao || curta(oe.bruto, 24)],
    ['Equipe', oe.equipe || '—'],
    ['Faturamento', respostas.faturamento ? `${respostas.faturamento.replace(/^Até/, 'até').replace(/^Acima/, 'acima')} por mês` : '—'],
    ['Onde trava', areaTrava?.nome || '—'],
    ...bloco.slice(0, 4).map((fr, i) => [fr.tile, curta(respostas[PERGUNTAS_AREA[respostas.areaId][i].id]) || '—']),
  ];
  const manchete = achado ? achado.critica.replace(/\.?$/, '.') : FALTA[trava];
  const selo = a.versao > 1 && a.ultimo ? `${ordinal(a.versao)} versão, com o complemento do ${areaPorId(a.ultimo.area)?.nome}` : '';

  const p1 = [
    oe.operacao ? `A empresa ${empresa} tem ${oe.operacao} de operação.` : oe.bruto ? `Sobre o tempo de operação e a equipe, você respondeu: ${cita(oe.bruto)}.` : '',
    oe.equipe === 'só você' ? 'Hoje, você toca o negócio sem equipe.' : oe.equipe ? `A equipe tem ${oe.equipe}.` : '',
    respostas.descricao ? `Nas suas palavras, a empresa faz o seguinte: ${cita(respostas.descricao)}.` : '',
    respostas.dor ? `Você deu nota ${respostas.dor} de 5 para a urgência do problema.` : '',
    a.est.cliente,
  ].filter(Boolean).join(' ');
  const p2 = [
    `O ponto central é a dor, descrita por você com estas palavras: ${cita(respostas.f1)}.`,
    a.fortes.length ? `Nas perguntas da área, você respondeu: ${a.fortes.slice(0, 3).map((x) => `sobre ${SOBRE[x.frente] || x.frente.toLowerCase()}, ${x.declarou}`).join('; ')}.` : '',
    FALTA[trava],
  ].filter(Boolean).join(' ');
  // Inventário de ativo: a pergunta 1 do bloco (o que existe hoje) e o que já funciona.
  const inv = [];
  const a1 = respostas.a1;
  if (a1) inv.push([bloco[0]?.frente || 'Como controla hoje', cita(a1)]);
  for (const x of a.funciona) if (!(x.pergunta === 'a1' && x.area === respostas.areaId)) inv.push([x.frente, x.declarou]);

  const linhaDor = { frente: 'A maior dor', declarou: cita(respostas.f1), custa: 'o tempo e o dinheiro que essa dor consome não estão medidos em lugar nenhum.', mudar: MUDA[trava].replace(/^É /, '').replace(/^./, (c) => c.toLowerCase()) };
  const linhas = [linhaDor, ...a.lacunas.map(({ frente, declarou, custa, mudar, quem }) => ({ frente, declarou, custa, mudar, quem }))].slice(0, 6);

  const declarados = [
    ['Faturamento por mês', respostas.faturamento || '—'],
    ['Tempo de operação', oe.operacao || curta(oe.bruto, 24) || '—'],
    ['Equipe', oe.equipe || '—'],
    ...(respostas.dor ? [['Quanto dói hoje', `${respostas.dor} de 5`]] : []),
    ...a.numeros.filter((x) => x.comNumero).map((x) => [x.pedido, x.resposta]),
  ];
  const semNumero = a.numeros.filter((x) => !x.comNumero).map((x) => [x.pedido, x.resposta]);

  // O achado não repete a dor nem as respostas já citadas na leitura: cita a âncora e explica a consequência.
  const ancora = achado?.ancora?.trecho && String(achado.ancora.trecho).trim() !== String(respostas.f1 || '').trim() ? achado.ancora : null;
  const p5 = [
    achado ? `O que mais pesa no seu resultado, e não aparece na dor que você descreveu, é este ponto: ${minuscula(achado.critica)}.` : '',
    ancora ? `Ele aparece na sua resposta sobre ${ancora.sobre}: ${cita(ancora.trecho)}.` : '',
    EXPLICA[trava],
  ].filter(Boolean).join(' ');
  const oQueMuda = res.faltaUmPasso ? '' : `O que muda o resultado não é mais esforço. ${MUDA[trava]} É isso que o ${areaTrava.nome} do Penn App organiza, com um Gerente de IA trabalhando ${trava === 'estrategia' ? 'junto com o dono' : `junto com o responsável pelo ${areaTrava.nome}`}.`;
  const deg = DEGUSTACAO_AREA[trava];

  return {
    tipo: 'cliente',
    paginas: 6,
    arquivo: nomeDeArquivo(empresa, ctx.coletaEm, 'cliente'),
    capa: { kicker: 'Pré-diagnóstico empresarial', empresa, subtitulo: [respostas.ramo, `coleta em ${dataBR(ctx.coletaEm)}`, a.ultimo ? `complemento do ${areaPorId(a.ultimo.area)?.nome} em ${dataBR(a.ultimo.em)}` : ''].filter(Boolean).join(' · '), selo, manchete, tiles, preparadoPara: ctx.nome || '' },
    leitura: {
      nota: selo ? `${ordinal(a.versao)} versão: o primeiro relatório pediu o complemento do ${areaPorId(a.ultimo.area)?.nome}. As respostas chegaram em ${dataBR(a.ultimo.em)} e já estão incluídas aqui.` : '',
      paragrafos: [p1, p2],
      inventario: inv.slice(0, 5),
    },
    diagnostico: { colunas: ['Frente', 'O que você declarou', 'O que isso custa hoje e o que teria de mudar'], linhas, nota: 'As citações reproduzem as palavras do respondente exatamente como foram escritas.' },
    declarado: { titulo: 'O que foi declarado e o que ficou sem número', declarados, semNumero, nota: 'Sem número, não dá para saber o tamanho do problema. A degustação serve para trazer esse número.' },
    achado: { titulo: manchete, paragrafos: [p5], oQueMuda },
    areas: {
      texto: PENN_APP_TEXTO,
      cards: ['financeiro', 'comercial', 'marketing', 'estrategia'].map((id) => ({ id, titulo: areaPorId(id).nome, texto: CARD[id], trava: id === trava })),
      fecho: `Hoje, a área que trava o seu resultado é ${artigo(trava)}.`,
      faltaUmPasso: res.faltaUmPasso ? { area: res.faltaUmPasso.area, nome: areaPorId(res.faltaUmPasso.area)?.nome, texto: `Você respondeu às perguntas de ${marcada?.nome}, mas a dor que você declarou é do ${areaPorId(res.faltaUmPasso.area)?.nome}. Faltam as 5 perguntas do ${areaPorId(res.faltaUmPasso.area)?.nome}, que levam de 2 a 3 minutos.` } : null,
    },
    bonus: {
      kicker: DEGUSTACAO.kicker,
      titulo: DEGUSTACAO.titulo,
      texto: `Durante 7 dias, você usa as ferramentas do ${areaTrava.nome}, a área que trava o seu resultado, na operação da empresa ${empresa}. Você experimenta e decide depois: não é um projeto de implantação.`,
      divergencia: res.divergencia && marcada && dorA ? `Você marcou a área de ${marcada.nome}, mas a dor que você declarou é do ${dorA.nome}. A degustação de 7 dias mostra, com números, se é isso mesmo; só então vale a pena investir.` : '',
      momentos: ['Dia 1', 'Dias 2 a 5', 'Dia 7'].map((q, i) => [q, deg.momentos[i]]),
      naoE: 'Não há resultado prometido, número garantido nem garantia de retorno.',
      aceite: { ...ACEITE, link: ctx.whatsapp || '', numero: ctx.whatsapp ? formatarZap(ctx.whatsapp) : '' },
    },
    rodape: RODAPE,
  };
}

// O consultor sem a base interna (para a API).
export function consultorParaApi(respostas, res, ctx) {
  const { _base, ...doc } = relatorioConsultor(respostas, res, ctx);
  return doc;
}

function formatarZap(link) {
  const d = (String(link).match(/wa\.me\/(\d+)/) || [])[1] || '';
  const n = d.replace(/^55/, '');
  return n.length >= 10 ? `(${n.slice(0, 2)}) ${n.slice(2, n.length - 4)}-${n.slice(-4)}` : '';
}
