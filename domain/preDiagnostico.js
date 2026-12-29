// Pré-diagnóstico do método EC11, no formato do formulário da EC11: três telas (a empresa e a área que mais dói,
// as 5 perguntas dessa área e o fecho) e até 3 dores confirmadas tiradas do Banco de Críticas.
// Regras do handover de 26/12/2026: a área marcada não decide, o fecho decide (divergência); o complemento é um bloco
// só, que adiciona e não substitui; o achado é um só, escolhido por Dinheiro, Tempo e Alcance; a área que trava sai
// do achado; a empresa é reconhecida só pelo nome da empresa.
// O motor é determinístico (código testado, sem modelo): cada dor tem âncora numa resposta do cliente, e dor sem
// âncora não sai. No fim, o motor recomenda uma saída (PENN com teste de 7 dias na área que trava, Diagnóstico
// Consultivo ou a conversa de 30 minutos), com a frase-âncora "você disse que…".
import { semAcento, raizes, palavrasDaCritica, criticaAplicavel } from './bancoCriticas.js';

export const VERSAO = 'pre-diagnostico-4';
// Áreas do MVP: o motor dá preferência a elas no empate.
export const AREAS_MVP = ['financeiro', 'comercial', 'marketing'];

// Perguntas do formulário da EC11 (Google Forms "pré-diagnóstico"), na mesma ordem e com o mesmo texto.
// Três telas: a empresa (com a área que mais dói), as 5 perguntas dessa área e o fecho.
export const RAMOS = ['Restaurante / Food service', 'Varejo', 'Indústria', 'Serviços', 'Distribuição'];
export const FATURAMENTO = ['Até R$ 30 mil', 'R$ 30 a 80 mil', 'R$ 80 a 200 mil', 'Acima de R$ 200 mil'];
export const NAO_SEI = 'Não sei';
export const AREAS = [
  { id: 'financeiro', nome: 'Financeiro', setor: 'financ' },
  { id: 'comercial', nome: 'Comercial', setor: 'comer' },
  { id: 'marketing', nome: 'Marketing', setor: 'marke' },
  { id: 'estrategia', nome: 'Planejamento Estratégico', setor: 'estra', ajuda: 'Mercado e posicionamento de produto — Capítulo 1 do PENN.' },
];
export const OPCOES_AREA = [...AREAS.map((a) => a.nome), NAO_SEI];
// "Não sei": o sintoma que mais se parece com o dia de hoje leva à área.
export const SINTOMAS = [
  { texto: 'Fecho o mês sem saber se deu lucro', area: 'financeiro' },
  { texto: 'Vendo, mas o cliente não volta e não sei por quê', area: 'comercial' },
  { texto: 'Ninguém lembra da minha marca na região', area: 'marketing' },
  { texto: 'Não sei se estou no mercado certo nem por que me escolhem', area: 'estrategia' },
];
const q = (id, sobre, texto, extra = {}) => ({ id, sobre, texto, ...extra });
export const PERGUNTAS_AREA = {
  financeiro: [
    q('a1', 'o controle do financeiro', 'Como você controla o financeiro hoje: por um sistema de gestão (ERP), planilha, caderno ou só pelo extrato do banco? Quem faz os lançamentos e com que frequência?'),
    q('a2', 'o caixa', 'Você consegue ver o caixa projetado para os próximos 90 dias ou só o saldo do banco? As contas a pagar e a receber estão nesse mesmo controle?'),
    q('a3', 'a DRE', 'Você fecha todo mês o demonstrativo de resultado (DRE), com as despesas separadas por tipo? Quem faz esse fechamento e em que dia do mês?'),
    q('a4', 'o ponto de equilíbrio', 'Você sabe qual é o seu ponto de equilíbrio, ou seja, quanto precisa faturar por mês para não ter prejuízo?'),
    q('a5', 'o preço e o CMV', 'Os preços dos seus 10 itens mais vendidos foram definidos pelo custo mais uma margem desejada ou pelo preço do concorrente? O custo de cada item (CMV) é real, com ficha técnica atualizada, ou estimado?'),
  ],
  comercial: [
    q('a1', 'o controle dos clientes', 'Como você acompanha hoje o cliente, do primeiro contato até a venda: por um sistema de clientes (CRM), planilha, caderno ou pelo WhatsApp e pela memória? Quem mantém esse controle atualizado?'),
    q('a2', 'os clientes novos', 'Quantos clientes novos chegaram nos últimos 90 dias e de onde eles vieram? Você tem esse número e a origem de cada um?'),
    q('a3', 'a meta de contato', 'Existe uma meta semanal de contatos com clientes novos, ou a chegada de clientes depende de indicação?'),
    q('a4', 'o registro dos contatos', 'Todo contato fica registrado, com nome e próximo passo, ou se perde na conversa? Existe um prazo para responder a quem procura a empresa e alguém que cobre esse prazo?'),
    q('a5', 'a conversão das propostas', 'Você sabe quantos dos seus orçamentos viram venda? Alguém volta a procurar o cliente que recebeu uma proposta e não fechou, ou ele some e ninguém retoma o contato?'),
  ],
  marketing: [
    q('a1', 'o que existe hoje', 'Quais canais a empresa tem hoje: site, Instagram, perfil no Google (Google Meu Negócio)? Quem cuida deles: você, alguém da equipe ou uma agência?'),
    q('a2', 'a agência', 'Você trabalha com agência ou freelancer? O que eles entregam e como você confere essas entregas?'),
    q('a3', 'o concorrente e os canais', 'Você sabe quanto o seu concorrente direto cobra e o que ele oferece a mais? E sabe por qual canal chega cada cliente seu e quanto custa conquistar cada um?'),
    q('a4', 'o calendário de conteúdo', 'Existe um calendário de publicações com frequência definida, ou você publica quando dá? Quem cria o conteúdo?'),
    q('a5', 'o que você mede', 'O que você mede daquilo que publica? A sua marca é lembrada quando alguém da sua região pensa nesse tipo de negócio? Existe uma rotina para responder a avaliações e reclamações públicas?'),
  ],
  estrategia: [
    q('a1', 'o tamanho do mercado', 'Você sabe quantos clientes em potencial existem na sua região e quanto eles gastam por ano com esse tipo de produto ou serviço?'),
    q('a2', 'os concorrentes', 'Quais são hoje os seus 3 concorrentes diretos e quanto cada um cobra por um produto ou serviço equivalente ao seu?'),
    q('a3', 'a meta de crescimento', 'Qual é a sua meta de crescimento para os próximos 12 meses, em valor e em percentual?'),
    q('a4', 'o que o cliente valoriza', 'Você sabe quais são os 3 atributos que o seu cliente mais valoriza e como a sua empresa é vista em cada um deles?'),
    q('a5', 'o preço', 'O seu preço é maior que o do concorrente? Quanto maior? E o que, na visão do cliente, justifica essa diferença?'),
  ],
};
export const FECHO = [
  q('f1', 'a maior dor', 'Qual é hoje a maior dor da sua empresa? Conte do jeito que você contaria a um amigo.', { min: 15 }),
  q('f2', 'o que já custou dinheiro', 'Nos últimos 12 meses, que fato ligado a essa dor custou dinheiro à empresa? Quanto?', { ajuda: 'Se não souber o valor, escreva "não sei". Não estime.' }),
  q('f3', 'o tempo e o que já tentou', 'Quantas horas por semana essa dor consome? O que você já tentou fazer e não deu certo?'),
  q('f4', 'o uso de IA', 'Você usa inteligência artificial (IA) hoje, no trabalho ou na vida pessoal? Para quê? E o que ela poderia resolver na sua empresa?'),
  q('f5', 'o que acontece se nada mudar', 'Se nada mudar nos próximos 6 meses, o que acontece com a empresa? De 1 a 5, quanto isso dói hoje?'),
];
export const EMPRESA = {
  descricao: { texto: 'Descreva o seu negócio em poucas linhas, com as suas palavras: o que a empresa faz e quais são os principais produtos ou serviços.', ajuda: 'Opcional. Escreva como se estivesse contando a um amigo.' },
  ramo: { texto: 'Ramo de atuação', opcoes: RAMOS },
  faturamento: { texto: 'Faturamento mensal médio', opcoes: FATURAMENTO },
  tempoFuncionarios: { texto: 'Tempo de operação e número de funcionários', ajuda: 'Exemplo: 2 anos e 5 funcionários' },
  area: { texto: 'Em qual área você sente mais dificuldade hoje?', ajuda: 'Escolha a que mais incomoda hoje. Não precisa ser a mais grave, e sim a que tira o seu sono.', opcoes: OPCOES_AREA },
  sintoma: { titulo: 'Vamos pelos sintomas', texto: 'Qual destes quatro sintomas mais se parece com o seu dia a dia?', ajuda: 'Escolha só um.', opcoes: SINTOMAS.map((x) => x.texto) },
};
export const INTRO = 'São três telas. Responda pensando em como a empresa funciona hoje: não existe resposta errada, existe resposta útil. No final, você recebe um relatório com os seus pontos cegos e o primeiro passo para cada um.';
export const CONSENTIMENTO = 'Autorizo o uso destas respostas para elaboração do meu pré-diagnóstico empresarial.';

// Complemento: as 5 perguntas abertas de uma área, quando a dor declarada caiu em outra área que não a respondida.
export const complementoDescricao = (areaId) => `Complemento do ${areaPorId(areaId)?.nome || ''}: 5 perguntas abertas, de 2 a 3 minutos. Responda pensando em como a empresa funciona hoje.`;

// Textos do relatório (handover, Anexo A). A degustação é descrita pelo ganho da área, nunca pela ferramenta.
export const PENN_APP_TEXTO = 'O Penn App é uma plataforma de gestão que organiza os setores com planejamento, processos e ferramentas, com IA embarcada operando junto com as pessoas. Não é sistema genérico com módulos soltos: é um ecossistema onde a empresa enxerga onde trava e executa o que muda o resultado.';
export const GANHO = {
  financeiro: 'organizar o controle do dinheiro: o mês fechado, o caixa à vista e quanto vender para não ter prejuízo.',
  comercial: 'organizar a chegada de clientes: cada contato com o próximo passo, a retomada das propostas paradas e quantos orçamentos viram venda.',
  marketing: 'organizar a presença da marca: o que se publica, com que frequência, o que o concorrente faz e que resultado isso traz.',
  estrategia: 'definir a direção: o tamanho do mercado com fonte, os concorrentes com preço, a meta de 12 meses e o que justifica o seu preço.',
};
const junto = (id) => (id === 'estrategia' ? 'junto com o dono' : `junto com o responsável pelo ${areaPorId(id).nome}`);
export const AREAS_PENN = [
  { id: 'financeiro', rotina: 'fecha o mês, mostra quanto sobrou e onde o dinheiro está escapando, cobra a correção e apresenta o fechamento ao dono todo mês.', opera: 'contas a pagar e a receber, painel dos números do mês, caixa dos próximos 90 dias, despesas por tipo, custo real de cada produto, quanto vender para não ter prejuízo e metas.' },
  { id: 'comercial', rotina: 'cuida de transformar orçamento em venda: cobra a meta de contatos com clientes novos, acompanha cada negociação até o fechamento, mede quantos orçamentos viram venda e retoma o que ficou parado.', opera: 'busca de clientes novos por ramo e região, mensagens prontas, quadro com cada contato e a etapa em que ele está, proposta personalizada e agendamento.' },
  { id: 'marketing', rotina: 'cuida da imagem da empresa no mercado: acompanha os concorrentes, define a pauta e a frequência das publicações e mede o resultado de cada uma.', opera: 'agência virtual, análise do mercado e dos concorrentes, pauta e postagens, avatar, e-mail marketing e medição de resultado.' },
  { id: 'estrategia', rotina: 'constrói a direção da empresa com você: o tamanho do mercado com fonte, os concorrentes com preço, a meta de 12 meses e o que justifica o seu preço.', opera: 'diagnóstico 360, objetivo por área, árvore de metas, painel de números e ciclo de revisão.' },
].map((a) => ({ ...a, nome: areaPorId(a.id).nome, abre: `Um Gerente de IA atuando ${junto(a.id)}` }));
export const DEGUSTACAO = {
  kicker: 'Teste grátis',
  titulo: 'Sete dias de acesso ao Penn App, grátis para testar',
  momentos: [
    ['Dia 1', 'Acesso liberado'],
    ['Dias 2 a 6', 'Uso livre, na operação da sua empresa'],
    ['Dia 7', 'Conversa sobre o que foi usado: a decisão é sua'],
  ],
  naoE: 'Não há resultado prometido, número garantido nem garantia de retorno.',
};
export const ACEITE = {
  titulo: 'Quer experimentar?',
  texto: 'Crie a conta da sua empresa e cadastre o cartão aqui mesmo, na plataforma. Os 7 dias são grátis: a cobrança só começa no 8º dia, e você pode cancelar antes, sem pagar nada.',
  botao: 'Começar os 7 dias grátis',
  mensagem: 'quero experimentar o Penn App',
};
// Prompt do pré-diagnóstico: uma linha do que é, sem lista de benefício nem promessa.
export const degustacaoTexto = (areaId) => (areaId ? `Na degustação de 7 dias, você usa as ferramentas do ${areaPorId(areaId).nome}, a área que trava o seu resultado, na operação da sua empresa. Você experimenta e decide depois: não é um projeto de implantação.` : '');
// "O que muda o resultado": prepara a oferta sem prometer número, ganho ou prazo.
export const oQueMuda = (areaId) =>
  areaId ? `O que muda o resultado não é mais esforço. É ${GANHO[areaId]} É isso que o ${areaPorId(areaId).nome} do Penn App organiza, com um Gerente de IA trabalhando ${junto(areaId)}. A degustação de 7 dias serve para você ver os seus próprios números antes de decidir.` : '';

export function areaPorId(id) {
  return AREAS.find((a) => a.id === id) || null;
}
// A área que trava: a escolhida, ou a do sintoma quando a pessoa marcou "Não sei".
export function areaDasRespostas(r) {
  const a = AREAS.find((x) => x.nome === r.area);
  if (a) return a.id;
  return SINTOMAS.find((x) => x.texto === r.sintoma)?.area || null;
}

// A área da dor declarada, lida no fecho pelas palavras de cada área (a maior dor pesa 2). Empate ou nada: sem área.
const PALAVRAS_AREA = {
  financeiro: /\b(lucro|margem|caixa|dinheiro|custo|despesa|pagar|pagamento|boleto|imposto|divida|emprest|juros|preco|cmv|dre|prejuizo|financ|sobra|banco|fluxo)/g,
  comercial: /\b(vend|vendedor|cliente|orcamento|proposta|negocia|fechar|fechamento de venda|crm|comercial|atendimento|follow|indicacao|carteira)/g,
  marketing: /\b(marca|instagram|rede social|redes sociais|post|divulg|anuncio|marketing|propaganda|conhecid|lembra|google|site|seguidor|avalia|conteudo|agencia|visibilidade)/g,
  estrategia: /\b(mercado|concorr|posicion|estrateg|cresc|direcao|rumo|futuro|diferencial|nicho|expandir|planejamento|celular|valoriz)/g,
};
export function areaDaDor(r = {}) {
  const pesos = { f1: 2, f2: 1, f5: 1 };
  const placar = Object.fromEntries(Object.keys(PALAVRAS_AREA).map((a) => [a, 0]));
  for (const [k, peso] of Object.entries(pesos)) {
    const t = semAcento(r[k] || '');
    for (const [a, re] of Object.entries(PALAVRAS_AREA)) placar[a] += (t.match(re) || []).length * peso;
  }
  const max = Math.max(...Object.values(placar));
  if (max === 0) return null;
  const top = Object.keys(placar).filter((a) => placar[a] === max);
  if (top.length === 1) return top[0];
  return top.includes(r.areaId) ? r.areaId : null;
}
// Divergência: a área marcada (ou a do sintoma) não é a área da dor declarada. Prioriza-se a dor.
export const divergencia = (r) => {
  const d = areaDaDor(r);
  return Boolean(d && r.areaId && d !== r.areaId);
};

// Empresa: o id vem só do nome da empresa, comparado sem acento, maiúscula ou pontuação. O nome de quem respondeu
// não define a empresa: dois sócios caem na mesma.
export const normalizarEmpresa = (s) => semAcento(String(s || '')).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
export function semelhanca(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.9;
  const ta = a.split(' ');
  const tb = b.split(' ');
  return ta.filter((t) => tb.includes(t)).length / Math.max(ta.length, tb.length);
}
// candidatos: [{ id, empresa }] do mais recente para o mais antigo. Devolve o registro mais recente da empresa.
export function resolverEmpresa(empresa, candidatos = []) {
  const e = normalizarEmpresa(empresa);
  if (!e) return { id: null, situacao: 'PENDENTE — sem nome de empresa', nota: '' };
  const grupos = new Map();
  for (const c of candidatos) {
    const k = normalizarEmpresa(c.empresa);
    if (k && !grupos.has(k)) grupos.set(k, c);
  }
  if (grupos.has(e)) return { id: grupos.get(e).id, situacao: 'OK', nota: '' };
  const parecidas = [...grupos.entries()].filter(([k]) => semelhanca(k, e) >= 0.5);
  if (parecidas.length === 1) return { id: parecidas[0][1].id, situacao: 'OK — empresa aproximada', nota: `declarado "${empresa}" / cadastro "${parecidas[0][1].empresa}"` };
  if (parecidas.length > 1) return { id: null, situacao: 'AMBÍGUO — conferir', nota: `parecida com ${parecidas.map(([, c]) => `"${c.empresa}"`).join(', ')}` };
  return { id: null, situacao: 'PENDENTE — conferir', nota: 'empresa não encontrada' };
}

// O complemento: as 5 perguntas abertas de uma área, todas obrigatórias.
export function lerComplemento(areaId, r = {}) {
  if (!PERGUNTAS_AREA[areaId]) throw new PreDiagnosticoError('Área do complemento inválida.', { area: 'Escolha a área do complemento.' });
  const x = {};
  const fields = {};
  for (const p of PERGUNTAS_AREA[areaId]) {
    x[p.id] = limpa(r[p.id]);
    if (x[p.id].length < 2) fields[p.id] = 'Esta resposta é obrigatória.';
  }
  if (Object.keys(fields).length) throw new PreDiagnosticoError('Faltam respostas.', fields);
  return x;
}
// O complemento adiciona, não substitui. Mesma pessoa na mesma área: vale a última. Outra pessoa: as duas ficam.
export function incorporarComplemento(respostas, areaId, entrada, respondente, em = new Date().toISOString()) {
  const complementos = { ...(respostas.complementos || {}) };
  const lista = [...(complementos[areaId] || [])];
  const quem = normalizarEmpresa(respondente);
  const i = lista.findIndex((c) => normalizarEmpresa(c.respondente) === quem);
  const repetida = i < 0 && lista.length > 0;
  const item = { respondente: String(respondente || '').slice(0, 120), em, ...entrada };
  if (i >= 0) lista[i] = item;
  else lista.push(item);
  complementos[areaId] = lista;
  return { respostas: { ...respostas, complementos }, repetida };
}
export const versaoDoRelatorio = (r = {}) => 1 + Object.values(r.complementos || {}).reduce((n, l) => n + l.length, 0);

const MAX_TEXTO = 1500;
const limpa = (v, max = MAX_TEXTO) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max);

export class PreDiagnosticoError extends Error {
  constructor(message, fields) {
    super(message);
    this.status = 400;
    this.fields = fields;
  }
}

// Valida e limpa as respostas. Opções fora da lista não passam; perguntas de outra área são descartadas.
export function lerRespostas(r = {}) {
  const x = {
    descricao: limpa(r.descricao),
    ramo: RAMOS.includes(r.ramo) ? r.ramo : '',
    faturamento: FATURAMENTO.includes(r.faturamento) ? r.faturamento : '',
    tempoFuncionarios: limpa(r.tempoFuncionarios, 120),
    area: OPCOES_AREA.includes(r.area) ? r.area : '',
    sintoma: r.area === NAO_SEI && SINTOMAS.some((s) => s.texto === r.sintoma) ? r.sintoma : '',
  };
  x.areaId = areaDasRespostas(x);
  for (const p of x.areaId ? PERGUNTAS_AREA[x.areaId] : []) x[p.id] = limpa(r[p.id]);
  for (const p of FECHO) x[p.id] = limpa(r[p.id]);
  // A nota de 1 a 5 vem escrita na resposta do fecho, como no formulário ("…De 1 a 5, quanto isso dói hoje?").
  const dor = Number(r.dor);
  x.dor = Number.isInteger(dor) && dor >= 1 && dor <= 5 ? dor : notaDaDor(x.f5);
  const fields = {};
  if (!x.ramo) fields.ramo = 'Escolha o ramo de atuação.';
  if (!x.faturamento) fields.faturamento = 'Escolha o faturamento mensal médio.';
  if (!x.tempoFuncionarios) fields.tempoFuncionarios = 'Informe há quanto tempo a empresa existe e quantos funcionários tem.';
  if (!x.area) fields.area = 'Escolha a área que mais dói.';
  else if (!x.areaId) fields.sintoma = 'Escolha o sintoma que mais se parece com o seu dia.';
  for (const p of x.areaId ? PERGUNTAS_AREA[x.areaId] : []) if (x[p.id].length < 2) fields[p.id] = 'Esta resposta é obrigatória.';
  for (const p of FECHO) if (x[p.id].length < (p.min || 2)) fields[p.id] = p.min ? 'Conte com um pouco mais de detalhes.' : 'Esta resposta é obrigatória.';
  if (Object.keys(fields).length) throw new PreDiagnosticoError('Faltam respostas.', fields);
  return x;
}

// A nota de 1 a 5 escrita na resposta: "4", "nota 4", "4 de 5", "4/5". Número com unidade (6 meses, R$ 3 mil) não conta.
export function notaDaDor(t) {
  const s = semAcento(String(t || ''));
  const explicita = s.match(/\b([1-5])\s*(de 5|\/\s*5)\b/) || s.match(/\bnota\s*([1-5])\b/) || s.match(/\bdoi\s*([1-5])\b/);
  if (explicita) return Number(explicita[1]);
  const soltas = [...s.matchAll(/(^|[^\d.,$])([1-5])(?![\d.,])(?!\s*(mes|meses|ano|anos|mil|k\b|%|dia|dias|semana|semanas|hora|horas|h\b|funcionari|pessoa|cliente|vez|vezes|reais))/g)];
  return soltas.length ? Number(soltas[soltas.length - 1][2]) : null;
}

// Dor quantificada: valor, número com unidade ou proporção.
export const quantificada = (t) => /r\$\s*\d|\d+\s*(mil|k\b|reais|%|por cento|hora|horas|h\b|dias?|clientes?|pedidos?|vendas?)|\d{3,}/i.test(String(t || ''));

// De onde sai a âncora: o fecho (as palavras da dor), as 5 respostas da área e a descrição do negócio.
const DO_FECHO = ['f1', 'f2', 'f3', 'f5'];
function fontes(r) {
  const area = r.areaId ? PERGUNTAS_AREA[r.areaId] : [];
  const base = [...FECHO.filter((p) => DO_FECHO.includes(p.id)), ...area].map((p) => [p.id, p.sobre, r[p.id]]);
  // Todas as fontes entram: cada complemento recebido soma as suas 5 respostas.
  for (const [areaId, lista] of Object.entries(r.complementos || {}))
    for (const c of lista || []) for (const p of PERGUNTAS_AREA[areaId] || []) base.push([`${areaId}.${p.id}`, p.sobre, c[p.id]]);
  return [...base, ['f4', FECHO.find((p) => p.id === 'f4').sobre, r.f4], ['descricao', 'o seu negócio', r.descricao]];
}
const ehDaDor = (id) => (/^[fa][1-5]$/.test(id) && id !== 'f4') || /\.a[1-5]$/.test(id);
export const areaDoSetor = (setor) => AREAS.find((a) => setorChave(setor).startsWith(a.setor))?.id || null;

// Trecho da resposta em volta da palavra (para a âncora), sem cortar no meio da palavra.
const mesmoTamanho = (t) => String(t).toLowerCase().normalize('NFC').replace(/[áàâãä]/g, 'a').replace(/[éèêë]/g, 'e').replace(/[íìîï]/g, 'i').replace(/[óòôõö]/g, 'o').replace(/[úùûü]/g, 'u').replace(/ç/g, 'c');
export function trecho(texto, raiz) {
  texto = String(texto).normalize('NFC');
  const base = mesmoTamanho(texto);
  const i = base.search(new RegExp(`\\b${raiz}`));
  if (i < 0) return '';
  const ini = Math.max(0, base.lastIndexOf(' ', Math.max(0, i - 50)) + 1);
  let fim = base.indexOf(' ', Math.min(texto.length, i + 70));
  if (fim < 0) fim = texto.length;
  return `${ini > 0 ? '…' : ''}${texto.slice(ini, fim).trim()}${fim < texto.length ? '…' : ''}`;
}

const setorChave = (s) => semAcento(s).split(/[ /]/)[0];
const ehMvp = (c) => AREAS_MVP.some((a) => setorChave(c.setor).startsWith(a.slice(0, 5)));

// Os 3 pontos cegos: pontuação pelas palavras da crítica encontradas nas respostas (fortes x3), com âncora.
export function pontosCegos(respostas, criticas = [], { max = 3 } = {}) {
  const porFonte = fontes(respostas).map(([id, nome, texto]) => ({ id, nome, texto: String(texto || ''), raizes: new Set(raizes(texto)) }));
  // Dor que pesa: o custo dito em número, ou o dono marcou 4 ou 5 na escala.
  const dorQuant = quantificada(respostas.f2) || quantificada(respostas.f1) || respostas.dor >= 4;
  const area = areaPorId(respostas.areaId);
  const dorArea = areaPorId(areaDaDor(respostas));
  const candidatos = [];
  for (const c of criticas) {
    if (c.ativa === false || !criticaAplicavel(c, respostas.ramo)) continue;
    const { fortes, fracas } = palavrasDaCritica(c);
    let pontos = 0;
    let ancora = null;
    const distintas = new Set();
    let fortesAchadas = 0;
    for (const f of porFonte) {
      const pesoFonte = f.id === 'f1' ? 2 : 1;
      const achouF = fortes.filter((w) => f.raizes.has(w));
      const achouW = fracas.filter((w) => f.raizes.has(w));
      pontos += (achouF.length * 3 + achouW.length) * pesoFonte;
      fortesAchadas += achouF.length;
      for (const w of [...achouF, ...achouW]) distintas.add(w);
      const raiz = achouF[0] || achouW[0];
      if (raiz && !ancora) ancora = { pergunta: f.id, sobre: f.nome, trecho: trecho(f.texto, raiz) || f.texto.slice(0, 120), palavra: raiz };
    }
    // Âncora obrigatória: uma palavra-chave escrita pela EC11 ou duas palavras diferentes da crítica nas respostas.
    if (!ancora || (fortesAchadas === 0 && distintas.size < 2)) continue;
    if (ehMvp(c)) pontos += 0.5;
    // A dor declarada pesa mais que a área marcada (a área marcada não decide; o fecho decide).
    if (dorArea && setorChave(c.setor).startsWith(dorArea.setor)) pontos += 2;
    if (area && setorChave(c.setor).startsWith(area.setor)) pontos += dorArea && dorArea.id !== area.id ? 1 : 2;
    // Dita na dor (fecho), confirmada nas perguntas da área ou num complemento.
    const naDor = ehDaDor(ancora.pergunta);
    const gravidade = naDor && dorQuant && c.estrutural ? 'alta' : naDor ? 'media' : 'baixa';
    candidatos.push({ c, pontos, ancora, gravidade });
  }
  const ordem = { alta: 0, media: 1, baixa: 2 };
  candidatos.sort((a, b) => ordem[a.gravidade] - ordem[b.gravidade] || b.pontos - a.pontos || a.c.codigo.localeCompare(b.c.codigo));
  // Primeiro um ponto cego por setor (para ver a empresa por mais de um ângulo); depois completa até 3.
  // Nunca dois do mesmo assunto, para não repetir a mesma dor com outro nome.
  const escolhidos = [];
  const assuntos = new Set();
  for (const umPorSetor of [true, false]) {
    for (const k of candidatos) {
      if (escolhidos.length >= max) break;
      const chave = `${setorChave(k.c.setor)}|${semAcento(k.c.assunto)}`;
      if (escolhidos.includes(k) || assuntos.has(chave)) continue;
      if (umPorSetor && escolhidos.some((e) => setorChave(e.c.setor) === setorChave(k.c.setor))) continue;
      assuntos.add(chave);
      escolhidos.push(k);
    }
  }
  escolhidos.sort((a, b) => ordem[a.gravidade] - ordem[b.gravidade] || b.pontos - a.pontos);
  // O achado é um só: o fato de maior consequência, não o mais recente. Nota 1 a 3 em Dinheiro, Tempo e Alcance;
  // vence a maior soma; empate vai para o que o cliente escreveu na maior dor, com as próprias palavras.
  const horas = Number((String(respostas.f3 || '').match(/(\d+)\s*(h\b|hora)/i) || [])[1] || 0);
  const antigo = /\b(sempre|anos|desde)\b/.test(semAcento(`${respostas.f1 || ''} ${respostas.f3 || ''}`));
  const dinheiroDito = quantificada(respostas.f2);
  for (const k of escolhidos) {
    const doFecho = DO_FECHO.includes(k.ancora.pergunta);
    const setorArea = areaDoSetor(k.c.setor);
    const dinheiro = ehDaDor(k.ancora.pergunta) && (dinheiroDito || quantificada(k.ancora.trecho)) ? 3 : k.c.estrutural || setorArea === 'financeiro' ? 2 : 1;
    const tempo = doFecho ? Math.min(3, (horas >= 10 ? 3 : horas > 0 ? 2 : 1) + (antigo ? 1 : 0)) : 1;
    const alcance = k.c.estrutural ? 3 : setorArea && (setorArea === dorArea?.id || setorArea === area?.id) ? 2 : 1;
    k.notas = { dinheiro, tempo, alcance, soma: dinheiro + tempo + alcance };
  }
  const achado = [...escolhidos].sort((a, b) => b.notas.soma - a.notas.soma || (b.ancora.pergunta === 'f1') - (a.ancora.pergunta === 'f1') || b.pontos - a.pontos)[0];
  const saida = [];
  for (const k of escolhidos) {
    saida.push({
      codigo: k.c.codigo,
      setor: k.c.setor,
      assunto: k.c.assunto,
      critica: k.c.critica,
      gravidade: k.gravidade,
      estrutural: Boolean(k.c.estrutural),
      ancora: k.ancora,
      notas: k.notas,
      achado: k === achado,
      // Para quem conduz: a próxima pergunta (implicação) e o que a solução traz.
      proximaPergunta: primeiraLinha(k.c.perguntasImplicacao),
      beneficio: primeiraLinha(k.c.beneficios),
      metrica: primeiraLinha(k.c.metricas),
      implicacao: primeiraLinha(k.c.implicacoes),
    });
  }
  return saida;
}

export function primeiraLinha(t) {
  const l = String(t || '')
    .split(/\n|(?<=[.?!])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ])/)
    .map((s) => s.replace(/^[-•\d.)\s]+/, '').trim())
    .find(Boolean);
  return l ? l.slice(0, 240) : '';
}

// Urgência (doc 07): o custo de um fato dito em número, a escala de 1 a 5 ou a consequência se nada mudar.
const SEM_URGENCIA = /^(nada|nao sei|nao muda|continua (igual|assim|do mesmo jeito)|fica (igual|como esta)|segue (igual|assim)|tudo igual|vai indo|nenhum)/;
const CONSEQUENCIA = /fech|quebr|fal[eêi]|perd|pior|demit|divid|emprest|juros|aperta|sufoc|nao (aguent|sobreviv|pag)|sem caixa|vender a empresa|cair|caia|estagn|parar|cansa|esgot|saude|famil/;
export function urgente(respostas) {
  if (respostas.dor >= 4 || quantificada(respostas.f2)) return true;
  if (respostas.dor !== null && respostas.dor !== undefined && respostas.dor <= 2) return false;
  const f5 = semAcento(respostas.f5);
  if (!f5 || SEM_URGENCIA.test(f5)) return false;
  return CONSEQUENCIA.test(f5);
}

// Dor de dado ou controle: a área que trava é o Financeiro, o ponto cego é estrutural (dados, margem, caixa) ou o dono
// fala disso na maior dor.
const DOR_DE_DADO = /margem|lucro|custo|caixa|numero|controle|planilha|relatorio|sistema|erp|estoque|preco|fluxo/;
// ERP em uso: dito em alguma resposta (o Financeiro pergunta direto). "Sem ERP" ou "não uso sistema" não contam.
const NEGA_ERP = /\b(sem|nao (uso|usa|usamos|tenho|temos|tem|possuo|possuimos))\s+(nenhum |um |o |ainda )?(erp|sistema)/g;
const ERP = /\b(erp|vhsys|omie|bling|tiny|totvs|protheus|conta azul|sankhya|linx|sap|sistema( de gestao| integrado)?)\b/;
export function usaErp(respostas) {
  const texto = semAcento(['descricao', 'a1', 'a2', 'a3', 'a4', 'a5', 'f1', 'f2', 'f3', 'f4', 'f5'].map((k) => respostas[k] || '').join(' . ')).replace(NEGA_ERP, ' ');
  return ERP.test(texto);
}

// Roteamento da oferta (doc 07, seção 7). No máximo uma oferta, sempre ancorada nas palavras do lead.
//   sem clareza da dor                 -> Diagnóstico Consultivo
//   dor, mas sem urgência              -> conversa de 30 minutos (apresentação ou café): aprofundar, nada se vende
//   dor de dado SEM ERP em uso         -> o ERP primeiro, o trilho (conduzido pela EC11 numa conversa)
//   dor de dado COM ERP em uso         -> PENN, teste de 7 dias na área que trava
//   dor ampla, empresa estabelecida    -> Diagnóstico Consultivo
//   dor de uma área                    -> PENN, teste de 7 dias com o gerente dessa área
// A área que trava sai do achado, nunca da área marcada; sem achado de uma das 4 áreas, vale a dor declarada.
// O achado só decide quando é de uma área de que o cliente falou: a da dor, a respondida ou a de um complemento.
export function areaQueTrava(respostas, pontos) {
  const achado = pontos.find((p) => p.achado);
  const doAchado = achado && areaDoSetor(achado.setor);
  const dor = areaDaDor(respostas);
  if (doAchado && (doAchado === dor || doAchado === respostas.areaId || respostas.complementos?.[doAchado]?.length)) return doAchado;
  return dor || respostas.areaId || doAchado || null;
}
export function recomendar(respostas, pontos) {
  const porte = FATURAMENTO.indexOf(respostas.faturamento);
  const setores = new Set(pontos.map((p) => setorChave(p.setor)));
  const area = areaPorId(areaQueTrava(respostas, pontos));
  const achado = pontos.find((p) => p.achado) || pontos[0];
  const dor = achado?.ancora?.trecho || String(respostas.f1 || '').slice(0, 140);
  const marcada = areaPorId(respostas.areaId);
  const dorArea = areaPorId(areaDaDor(respostas));
  const diverge = Boolean(dorArea && marcada && dorArea.id !== marcada.id);
  // Uma área só no texto para o cliente. A divergência entre a área marcada e a dor fica registrada para o consultor.
  const disse = `Você disse que "${dor}".`;
  const urg = urgente(respostas);
  const quem = !area ? 'o PENN App' : area.id === 'estrategia' ? 'o capítulo de mercado do PENN Diagnóstico' : `o gerente de ${area.nome} do PENN App`;
  // O fecho do relatório: só a fala do cliente.
  const fecho = pontos.length ? disse : '';
  const saida = (recomendado, rota, motivo) => ({ recomendado, rota, urgente: urg, area: area?.id || null, areaDeclarada: marcada?.id || null, areaDaDor: dorArea?.id || null, divergencia: diverge, fecho, motivo });
  if (pontos.length === 0)
    return saida('consultivo', 'sem_clareza', 'As respostas não apontaram uma dor clara. O Diagnóstico Consultivo é o método completo de investigação: ele encontra a dor com você antes de propor qualquer solução.');
  if (!urg)
    return saida('conversa', 'sem_urgencia', `${disse} Dá para olhar isso com calma: em uma conversa de 30 minutos, presencial ou num café, a EC11 apresenta o método completo e entende melhor a dor. Nada é vendido nessa conversa.`);
  const dado = area?.id === 'financeiro' || pontos.some((p) => p.estrutural) || DOR_DE_DADO.test(semAcento(respostas.f1));
  if (dado && !usaErp(respostas))
    return saida('conversa', 'erp_primeiro', `${disse} Sem dados conectados, nada funciona: o primeiro passo é o sistema de gestão (ERP), de onde saem os números. Em uma conversa de 30 minutos, a EC11 mostra por onde começar.`);
  if (dado) return saida('penn', 'assinatura', `${disse} Os seus números já estão no ERP; falta alguém que cobre a rotina. É o que ${quem} faz: lê os números com a fonte de cada um e cobra a rotina. Teste por 7 dias na área que trava o seu resultado.`);
  if (setores.size >= 3 && porte >= 2)
    return saida('consultivo', 'dor_ampla', `${disse} As dores aparecem em várias áreas de uma empresa já estruturada. O Diagnóstico Consultivo é o método completo que investiga isso a fundo e mostra por onde começar.`);
  return saida('penn', 'agente_area', `${disse} É exatamente isso que ${quem} resolve. Teste por 7 dias na área que trava o seu resultado, com o guia passo a passo da gestão.`);
}

export function resultado(respostas, criticas) {
  const pontos = pontosCegos(respostas, criticas);
  const rec = recomendar(respostas, pontos);
  // "Falta um passo": houve divergência, o bloco respondido não é o da área que trava e o complemento dela não chegou.
  // Assim que o complemento chega, o bloco sai.
  const falta = rec.divergencia && rec.area && rec.area !== respostas.areaId && !(respostas.complementos?.[rec.area] || []).length;
  return {
    versao: VERSAO,
    relatorio: versaoDoRelatorio(respostas),
    complementos: Object.entries(respostas.complementos || {}).map(([area, l]) => ({ area, em: l[l.length - 1]?.em, pessoas: l.length })),
    pontos,
    ...rec,
    faltaUmPasso: falta ? { area: rec.area, descricao: complementoDescricao(rec.area) } : null,
    oQueMuda: falta ? '' : oQueMuda(rec.area),
    degustacao: degustacaoTexto(rec.area),
  };
}

// Respostas legíveis para o console da EC11 (formulário atual e o anterior, de 7 perguntas).
const ROTULO_V2 = { setor: 'Setor', funcionarios: 'Pessoas', faturamento: 'Faturamento', p2: 'Controle dos números', p3: 'Dores', p4: 'Custo da dor', p5: 'Se nada mudar', p6: 'Se resolver', p7: 'Quem cuida da gestão' };
export function respostasLegiveis(r = {}) {
  if (!r.ramo && r.setor) return Object.entries(ROTULO_V2).filter(([k]) => r[k]).map(([k, rotulo]) => ({ rotulo, texto: String(r[k]) }));
  const area = areaPorId(r.areaId);
  const linhas = [
    ['Negócio', r.descricao],
    ['Ramo', r.ramo],
    ['Faturamento mensal', r.faturamento],
    ['Tempo e funcionários', r.tempoFuncionarios],
    ['Área que mais dói', r.area === NAO_SEI ? `Não sei → sintoma: ${r.sintoma}` : r.area],
    ...(area ? PERGUNTAS_AREA[area.id].map((p) => [p.texto, r[p.id]]) : []),
    ...FECHO.map((p) => [p.texto, r[p.id]]),
    ...Object.entries(r.complementos || {}).flatMap(([areaId, lista]) =>
      (lista || []).flatMap((c) => (PERGUNTAS_AREA[areaId] || []).map((p) => [`Complemento ${areaPorId(areaId)?.nome} (${c.respondente}): ${p.texto}`, c[p.id]])),
    ),
  ];
  return linhas.filter(([, t]) => t).map(([rotulo, texto]) => ({ rotulo, texto: String(texto) }));
}
export function perfilDoLead(r = {}) {
  if (!r.ramo && r.setor) return [r.setor, r.funcionarios].filter(Boolean).join(' · ');
  return [r.ramo, r.faturamento, r.tempoFuncionarios, areaPorId(r.areaId)?.nome].filter(Boolean).join(' · ');
}
