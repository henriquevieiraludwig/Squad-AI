// Pré-diagnóstico do método EC11, no formato do formulário da EC11: três telas (a empresa e a área que mais dói,
// as 5 perguntas dessa área e o fecho) e até 3 dores confirmadas tiradas do Banco de Críticas.
// O motor é determinístico (código testado, sem modelo): cada dor tem âncora numa resposta do cliente, e dor sem
// âncora não sai. No fim, o motor recomenda uma saída (PENN com teste de 7 dias na área que trava, Diagnóstico
// Consultivo ou a conversa de 30 minutos), com a frase-âncora "você disse que…".
import { semAcento, raizes, palavrasDaCritica } from './bancoCriticas.js';

export const VERSAO = 'pre-diagnostico-3';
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
    q('a1', 'o controle do financeiro', 'Como você controla o financeiro hoje — ERP, planilha, caderno ou só o extrato do banco? Quem lança e com que frequência?'),
    q('a2', 'o caixa', 'Você enxerga o caixa projetado dos próximos 90 dias ou só o saldo do banco? Contas a pagar e a receber estão nesse mesmo controle?'),
    q('a3', 'a DRE', 'Você fecha DRE mensal com as despesas separadas por natureza? Quem fecha e em que dia do mês?'),
    q('a4', 'o ponto de equilíbrio', 'Você sabe seu ponto de equilíbrio — quanto precisa faturar por mês para não ter prejuízo?'),
    q('a5', 'o preço e o CMV', 'Os preços dos 10 itens mais vendidos vieram de custo + margem alvo ou de referência do concorrente? O CMV é real por item (ficha técnica com custo atualizado) ou estimado?'),
  ],
  comercial: [
    q('a1', 'o controle dos clientes', 'Como você controla a jornada do cliente hoje — CRM, planilha, caderno ou WhatsApp e memória? Quem alimenta isso?'),
    q('a2', 'os clientes novos', 'Quantos clientes novos entraram nos últimos 90 dias e de onde vieram? Você tem o número e a origem?'),
    q('a3', 'a meta de contato', 'Existe meta semanal de contato a cliente novo, ou a entrada depende de indicação?'),
    q('a4', 'o registro dos contatos', 'Todo contato fica registrado com nome e próximo passo, ou se perde na conversa? Existe prazo para responder um lead e alguém que cobre esse prazo?'),
    q('a5', 'a conversão das propostas', 'Você sabe sua taxa de conversão de orçamento em venda? Existe follow-up de proposta não fechada, ou o cliente desaparece e ninguém retoma?'),
  ],
  marketing: [
    q('a1', 'o que existe hoje', 'O que existe hoje — site, Instagram, Google Meu Negócio? Quem cuida: você, alguém da equipe ou agência?'),
    q('a2', 'a agência', 'Você tem agência ou freelancer? O que eles entregam e como você confere o que foi entregue?'),
    q('a3', 'o concorrente e os canais', 'Você sabe o que o concorrente direto cobra e o que oferece a mais? E de que canal vem cada cliente seu, com o custo por cliente?'),
    q('a4', 'o calendário de conteúdo', 'Existe calendário de conteúdo com frequência definida, ou publica quando dá? Quem cria?'),
    q('a5', 'o que você mede', 'O que você mede do que publica? Seu nome é lembrado quando alguém pensa nesse tipo de negócio na sua região? Existe rotina de resposta a avaliação e reclamação pública?'),
  ],
  estrategia: [
    q('a1', 'o tamanho do mercado', 'Você sabe quantos clientes potenciais existem na sua região e quanto eles gastam por ano nesse tipo de produto?'),
    q('a2', 'os concorrentes', 'Quais são seus 3 concorrentes diretos hoje e quanto cada um cobra pelo item equivalente?'),
    q('a3', 'a meta de crescimento', 'Qual sua meta de crescimento para os próximos 12 meses, em número e em %?'),
    q('a4', 'o que o cliente valoriza', 'Você sabe quais 3 atributos o seu cliente mais valoriza e como sua empresa é percebida em cada um?'),
    q('a5', 'o preço', 'Seu preço é maior que o do concorrente? Quanto? E o que justifica essa diferença na percepção do cliente?'),
  ],
};
export const FECHO = [
  q('f1', 'a maior dor', 'Qual é a maior dor que você sente hoje aqui dentro? Fale do jeito que você diria para um amigo.', { min: 15 }),
  q('f2', 'o que já custou dinheiro', 'Nos últimos 12 meses, qual fato ligado a isso custou dinheiro? Quanto?', { ajuda: 'Se não souber o número, escreva "não sei". Não estime.' }),
  q('f3', 'o tempo e o que já tentou', 'Quantas horas por semana isso consome? O que você já tentou e não deu certo?'),
  q('f4', 'o uso de IA', 'Você usa IA hoje, no trabalho ou na vida pessoal? Onde? E o que ela resolveria aqui dentro, se resolvesse?'),
  q('f5', 'o que acontece se nada mudar', 'Se nada mudar em 6 meses, o que acontece com a empresa? De 1 a 5, quanto isso dói hoje?', { escala: true }),
];
export const EMPRESA = {
  descricao: { texto: 'Descreva o seu negócio. Com suas palavras, em poucas linhas: o que a sua empresa faz e quais são os principais produtos ou serviços.', ajuda: 'Opcional. Responda do jeito que você falaria com um amigo.' },
  ramo: { texto: 'Ramo de atuação', opcoes: RAMOS },
  faturamento: { texto: 'Faturamento mensal médio', opcoes: FATURAMENTO },
  tempoFuncionarios: { texto: 'Tempo de operação e número de funcionários', ajuda: 'Exemplo: 2 anos e 1 funcionário' },
  area: { texto: 'Em qual área você sente mais dificuldade hoje?', ajuda: 'Escolha a que mais dói. Não precisa ser a mais grave — a que tira seu sono.', opcoes: OPCOES_AREA },
  sintoma: { titulo: 'Vamos pelos sintomas', texto: 'Qual desses quatro sintomas mais dói hoje?', ajuda: 'Escolha o sintoma que mais se parece com o seu dia hoje.', opcoes: SINTOMAS.map((x) => x.texto) },
};
export const INTRO = 'Três telas. Responda do jeito que é hoje — não existe resposta errada, existe resposta útil. Ao final você recebe um relatório com as dores confirmadas e o teste de 7 dias na área que trava.';
export const CONSENTIMENTO = 'Autorizo o uso destas respostas para elaboração do meu pré-diagnóstico empresarial.';

export const areaPorId = (id) => AREAS.find((a) => a.id === id) || null;
// A área que trava: a escolhida, ou a do sintoma quando a pessoa marcou "Não sei".
export function areaDasRespostas(r) {
  const a = AREAS.find((x) => x.nome === r.area);
  if (a) return a.id;
  return SINTOMAS.find((x) => x.texto === r.sintoma)?.area || null;
}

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
  const dor = Number(r.dor);
  x.dor = Number.isInteger(dor) && dor >= 1 && dor <= 5 ? dor : null;
  const fields = {};
  if (!x.ramo) fields.ramo = 'Escolha o ramo de atuação.';
  if (!x.faturamento) fields.faturamento = 'Escolha o faturamento mensal médio.';
  if (!x.tempoFuncionarios) fields.tempoFuncionarios = 'Diga há quanto tempo a empresa opera e quantos funcionários tem.';
  if (!x.area) fields.area = 'Escolha a área que mais dói.';
  else if (!x.areaId) fields.sintoma = 'Escolha o sintoma que mais se parece com o seu dia.';
  for (const p of x.areaId ? PERGUNTAS_AREA[x.areaId] : []) if (x[p.id].length < 2) fields[p.id] = 'Responda do jeito que é hoje.';
  for (const p of FECHO) if (x[p.id].length < (p.min || 2)) fields[p.id] = p.min ? 'Conte com um pouco mais de detalhe.' : 'Responda do jeito que é hoje.';
  if (!x.dor) fields.dor = 'Escolha de 1 a 5 quanto isso dói hoje.';
  if (Object.keys(fields).length) throw new PreDiagnosticoError('Faltam respostas.', fields);
  return x;
}

// Dor quantificada: valor, número com unidade ou proporção.
export const quantificada = (t) => /r\$\s*\d|\d+\s*(mil|k\b|reais|%|por cento|hora|horas|h\b|dias?|clientes?|pedidos?|vendas?)|\d{3,}/i.test(String(t || ''));

// De onde sai a âncora: o fecho (as palavras da dor), as 5 respostas da área e a descrição do negócio.
const DO_FECHO = ['f1', 'f2', 'f3', 'f5'];
function fontes(r) {
  const area = r.areaId ? PERGUNTAS_AREA[r.areaId] : [];
  return [...FECHO.filter((p) => DO_FECHO.includes(p.id)), ...area, FECHO.find((p) => p.id === 'f4'), { id: 'descricao', sobre: 'o seu negócio' }].map((p) => [p.id, p.sobre]);
}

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
  const porFonte = fontes(respostas).map(([id, nome]) => ({ id, nome, texto: String(respostas[id] || ''), raizes: new Set(raizes(respostas[id])) }));
  // Dor que pesa: o custo dito em número, ou o dono marcou 4 ou 5 na escala.
  const dorQuant = quantificada(respostas.f2) || quantificada(respostas.f1) || respostas.dor >= 4;
  const area = areaPorId(respostas.areaId);
  const candidatos = [];
  for (const c of criticas) {
    if (c.ativa === false) continue;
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
    // A área que trava vem primeiro: é nela que o teste de 7 dias acontece.
    if (area && setorChave(c.setor).startsWith(area.setor)) pontos += 2;
    // Dita na dor (fecho) ou confirmada nas perguntas da área.
    const naDor = /^[fa][1-5]$/.test(ancora.pergunta) && ancora.pergunta !== 'f4';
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
      // Para quem conduz: a próxima pergunta (implicação) e o que a solução traz.
      proximaPergunta: primeiraLinha(k.c.perguntasImplicacao),
      beneficio: primeiraLinha(k.c.beneficios),
      metrica: primeiraLinha(k.c.metricas),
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
export function recomendar(respostas, pontos) {
  const porte = FATURAMENTO.indexOf(respostas.faturamento);
  const setores = new Set(pontos.map((p) => setorChave(p.setor)));
  const area = areaPorId(respostas.areaId);
  const dor = pontos[0]?.ancora?.trecho || String(respostas.f1 || '').slice(0, 140);
  const disse = `Você disse que "${dor}".`;
  const urg = urgente(respostas);
  const quem = !area ? 'o PENN' : area.id === 'estrategia' ? 'o capítulo de mercado e posicionamento do PENN' : `o gerente de ${area.nome} do PENN`;
  const saida = (recomendado, rota, motivo) => ({ recomendado, rota, urgente: urg, area: area?.id || null, motivo });
  if (pontos.length === 0)
    return saida('consultivo', 'sem_clareza', 'As respostas não apontaram uma dor clara. O Diagnóstico Consultivo é o método investigativo completo: ele vai achar a dor com você antes de propor qualquer solução.');
  if (!urg)
    return saida('conversa', 'sem_urgencia', `${disse} Dá para olhar isso com calma: em 30 minutos, presencial ou num café, a EC11 te mostra o método completo e escuta melhor a dor. Nada se vende nessa conversa.`);
  const dado = area?.id === 'financeiro' || pontos.some((p) => p.estrutural) || DOR_DE_DADO.test(semAcento(respostas.f1));
  if (dado && !usaErp(respostas))
    return saida('conversa', 'erp_primeiro', `${disse} Sem dado conectado, nada funciona: o primeiro passo é o ERP, o trilho de onde saem os números. Numa conversa de 30 minutos a EC11 mostra por onde começar.`);
  if (dado) return saida('penn', 'assinatura', `${disse} Seus números já estão no ERP; falta quem cobre. É o que ${quem} faz: lê os números com fonte e cobra a rotina. Teste 7 dias na área que trava.`);
  if (setores.size >= 3 && porte >= 2)
    return saida('consultivo', 'dor_ampla', `${disse} As dores aparecem em várias áreas de uma empresa já estruturada: o Diagnóstico Consultivo é o método completo que investiga isso a fundo e mostra a ordem de atacar.`);
  return saida('penn', 'agente_area', `${disse} É exatamente o que ${quem} resolve. Teste 7 dias na área que trava, junto com o guia passo a passo da gestão.`);
}

export function resultado(respostas, criticas) {
  const pontos = pontosCegos(respostas, criticas);
  return { versao: VERSAO, pontos, ...recomendar(respostas, pontos) };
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
    ...FECHO.map((p) => [p.texto, p.escala && r.dor ? `${r[p.id]} (dor ${r.dor} de 5)` : r[p.id]]),
  ];
  return linhas.filter(([, t]) => t).map(([rotulo, texto]) => ({ rotulo, texto: String(texto) }));
}
export function perfilDoLead(r = {}) {
  if (!r.ramo && r.setor) return [r.setor, r.funcionarios].filter(Boolean).join(' · ');
  return [r.ramo, r.faturamento, r.tempoFuncionarios, areaPorId(r.areaId)?.nome].filter(Boolean).join(' · ');
}
