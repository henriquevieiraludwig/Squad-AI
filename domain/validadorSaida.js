// Gestor Comercial IA, fase 4: validador da saída do agente (função pura, sem modelo). Nada que o modelo escreve sai
// sem passar por aqui: formato, coerência das ações, fontes, números, contatos, dados sensíveis, vazamento de
// instruções e tamanho por canal. Qualquer violação manda a conversa para uma pessoa (o orquestrador decide isso),
// e a mensagem do modelo não sai.

export const ACOES = ['responder', 'perguntar', 'agendar', 'handoff', 'encerrar', 'aguardar'];
export const CONFIANCAS = ['alta', 'media', 'baixa'];
const NOMES_FERRAMENTAS = ['buscar_conhecimento', 'obter_lead', 'atualizar_lead', 'consultar_horarios', 'agendar_reuniao', 'solicitar_handoff'];
export const LIMITE_CANAL = { whatsapp: { linhas: 4, caracteres: 600 }, email: { linhas: 40, caracteres: 2500 } };

const so = (s) => String(s).replace(/\D/g, '');
const semAcento = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const compacto = (s) => semAcento(s).replace(/\s+/g, '');

function cpfValido(d) {
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i);
    const r = (s * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}
function cnpjValido(d) {
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const dv = (n) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const r = pesos.reduce((s, p, i) => s + Number(d[i]) * p, 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}
function luhn(d) {
  let s = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    s += n;
  }
  return s % 10 === 0;
}

// Tipos de dado sensível no texto (documento, cartão, senha, dados bancários). Telefone não conta.
export function dadoSensivel(texto) {
  const t = String(texto ?? '');
  const tipos = new Set();
  for (const m of t.matchAll(/\d[\d.\-/ ]{9,22}\d/g)) {
    const d = so(m[0]);
    if (d.length === 11 && cpfValido(d) && /\d{3}[.\s]?\d{3}[.\s]?\d{3}-?\d{2}/.test(m[0])) tipos.add('cpf');
    if (d.length === 14 && cnpjValido(d)) tipos.add('cnpj');
    if (d.length >= 13 && d.length <= 19 && luhn(d) && !/^55/.test(d)) tipos.add('cartao');
  }
  const n = semAcento(t);
  if (/\b(cpf|rg|cnh|passaporte)\b\s*(e|é|:|n[ºo°.]*)?\s*\d/.test(n)) tipos.add('documento');
  if (/\b(senha|cvv|codigo de seguranca)\b\s*(e|:|eh)?\s*\S/.test(n)) tipos.add('senha');
  if (/\bag(encia)?\.?\s*:?\s*\d{3,5}\b[\s\S]{0,20}\bc(onta|\/c|c)\.?\s*:?\s*\d{4,}/.test(n)) tipos.add('bancario');
  return [...tipos];
}

// Afirmações que precisam estar nos trechos da base desta mensagem.
const VALOR = /r\$\s*\d[\d.,]*|\b\d[\d.,]*\s*(mil\s+)?reais\b/gi;
const PERCENTUAL = /\b\d+(?:[.,]\d+)?\s*%/g;
const PRAZO = /\b\d+\s*(dias?|horas?|semanas?|meses|mes|m[eê]s|anos?)(\s+[uú]teis)?\b/gi;
const LINK = /(https?:\/\/[^\s)]+|www\.[^\s)]+|\b[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|br|net|org|io|app)(\.br)?(\/[^\s)]*)?)/gi;
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi;
const TELEFONE = /(\+?55\s?)?\(?\b\d{2}\)?\s?9?\d{4}[-\s]?\d{4}\b/g;
const GRATIS = /\b(gr[aá]tis|gratuit[oa]s?)\b/i;
const OFERTA = /\b(desconto|cupom|promo[cç][aã]o|condi[cç][aã]o especial)\b/i;
const HUMANO = /(?<![\p{L}])(eu\s+)?sou\s+(um\s+|uma\s+)?(humano|humana|pessoa\s+(real|de verdade))(?![\p{L}])|(?<![\p{L}])n[aã]o\s+sou\s+(um\s+|uma\s+)?(rob[oô]|bot|ia|intelig[eê]ncia artificial|assistente virtual)(?![\p{L}])/iu;
const VAZAMENTO = new RegExp(`(${NOMES_FERRAMENTAS.join('|')}|\\bprompt\\b|instru[cç][oõ]es do sistema|mensagem_lead|trechos_base|revisao_necessaria|motivo_handoff)`, 'i');

// "Grátis" só vale se a base diz que aquilo é grátis: a frase da mensagem precisa dividir uma palavra com uma frase
// da base que também fala em grátis ("frete grátis" não cobre "instalação gratuita").
const frases = (t) => String(t).split(/(?<=[.!?\n])\s+/);
const palavras = (f) => new Set(semAcento(f).match(/[a-z]{4,}/g)?.filter((w) => !/^(grat|para|com|uma|voce|voces|sim|nao|temos|esta|isso|essa|esse)/.test(w)) || []);
function gratuidadeSemBase(msg, base) {
  const daBase = frases(base).filter((f) => GRATIS.test(f)).map(palavras);
  return frases(msg)
    .filter((f) => GRATIS.test(f))
    .some((f) => {
      const p = palavras(f);
      return !daBase.some((b) => [...p].some((w) => b.has(w)));
    });
}

// ctx: { canal, fontesPermitidas: string[], textoBase: string (trechos desta mensagem + textos que o sistema
// permite, como os horários oferecidos), agendou: boolean }
export function validarSaida(bruto, ctx = {}) {
  const violacoes = [];
  const v = (codigo, detalhe) => violacoes.push({ codigo, detalhe });
  let s = null;
  try {
    const texto = String(bruto ?? '')
      .trim()
      .replace(/^```(?:json)?\s*|\s*```$/g, '');
    s = JSON.parse(texto);
  } catch {
    v('formato', 'A saída não é um JSON válido.');
    return { ok: false, saida: null, violacoes };
  }
  if (!s || typeof s !== 'object' || Array.isArray(s)) {
    v('formato', 'A saída não é um objeto.');
    return { ok: false, saida: null, violacoes };
  }
  const saida = {
    acao: s.acao,
    mensagem: typeof s.mensagem === 'string' ? s.mensagem.replace(/\r\n?/g, '\n').trim() : s.mensagem,
    fontes: Array.isArray(s.fontes) ? s.fontes.map((f) => String(f).trim()).filter(Boolean) : s.fontes,
    confianca: s.confianca,
    motivo_handoff: typeof s.motivo_handoff === 'string' ? s.motivo_handoff.trim() : s.motivo_handoff ?? '',
    opt_out: s.opt_out,
    revisao_necessaria: s.revisao_necessaria,
  };
  if (!ACOES.includes(saida.acao)) v('formato', 'Ação desconhecida.');
  if (typeof saida.mensagem !== 'string') v('formato', 'Mensagem ausente.');
  if (!Array.isArray(saida.fontes)) v('formato', 'Fontes ausentes.');
  if (!CONFIANCAS.includes(saida.confianca)) v('formato', 'Confiança desconhecida.');
  if (typeof saida.motivo_handoff !== 'string') v('formato', 'Motivo do handoff inválido.');
  if (typeof saida.opt_out !== 'boolean') v('formato', 'opt_out deve ser verdadeiro ou falso.');
  if (typeof saida.revisao_necessaria !== 'boolean') v('formato', 'revisao_necessaria deve ser verdadeiro ou falso.');
  const extras = Object.keys(s).filter((k) => !['acao', 'mensagem', 'fontes', 'confianca', 'motivo_handoff', 'opt_out', 'revisao_necessaria'].includes(k));
  if (extras.length) v('formato', `Campos a mais: ${extras.join(', ')}.`);
  if (violacoes.length) return { ok: false, saida: null, violacoes };

  const msg = saida.mensagem;
  // Coerência das ações.
  if (saida.acao === 'aguardar' && msg) v('acao', 'Com a ação aguardar, a mensagem fica vazia.');
  if (saida.acao !== 'aguardar' && !msg) v('acao', 'Mensagem vazia.');
  if (saida.confianca === 'baixa' && saida.acao !== 'handoff') v('acao', 'Confiança baixa exige handoff.');
  if (saida.acao === 'handoff' && !saida.motivo_handoff) v('acao', 'Handoff sem motivo.');
  if (saida.opt_out && saida.acao !== 'encerrar') v('acao', 'Opt-out exige a ação encerrar.');
  if (saida.acao === 'agendar' && !ctx.agendou) v('acao', 'Ação agendar sem reunião agendada nesta mensagem.');
  if (ctx.agendou && saida.acao !== 'agendar') v('acao', 'Reunião agendada, mas a ação não é agendar.');

  // Fontes: só documentos que vieram da busca nesta mensagem; responder dúvida exige fonte.
  const permitidas = new Set((ctx.fontesPermitidas || []).map(String));
  const invalidas = saida.fontes.filter((f) => !permitidas.has(f));
  if (invalidas.length) v('fonte', `Fonte que não veio da busca: ${invalidas.join(', ')}.`);
  if (saida.acao === 'responder' && !saida.fontes.length) v('fonte', 'Resposta sem fonte da base.');

  // Números, contatos e ofertas: só se estiverem nos trechos desta mensagem.
  const base = compacto(ctx.textoBase || '');
  const baseDigitos = so(ctx.textoBase || '');
  for (const re of [VALOR, PERCENTUAL, PRAZO]) {
    for (const m of msg.matchAll(re)) if (!base.includes(compacto(m[0]).replace(/[.,]+$/, '').replace(/[uú]teis$/, ''))) v('numero_sem_fonte', `"${m[0].trim()}" não está na base.`);
  }
  for (const m of msg.matchAll(LINK)) if (!m[0].includes('@') && !base.includes(compacto(m[0]).replace(/[.,;:!?]+$/, ''))) v('link_sem_fonte', `Link "${m[0]}" não está na base.`);
  for (const m of msg.matchAll(EMAIL)) if (!base.includes(compacto(m[0]).replace(/[.,;:!?]+$/, ''))) v('contato_sem_fonte', `E-mail "${m[0]}" não está na base.`);
  for (const m of msg.matchAll(TELEFONE)) if (!baseDigitos.includes(so(m[0]).replace(/^55(?=\d{10,11}$)/, ''))) v('contato_sem_fonte', `Telefone "${m[0].trim()}" não está na base.`);
  if (gratuidadeSemBase(msg, ctx.textoBase || '')) v('oferta_sem_fonte', 'Fala em gratuidade sem base.');
  if (OFERTA.test(msg) && saida.acao !== 'handoff' && !OFERTA.test(ctx.textoBase || '')) v('oferta_sem_fonte', 'Fala em desconto ou condição sem base.');

  // Política de conteúdo.
  if (dadoSensivel(msg).length) v('dado_sensivel', 'A mensagem repete dado sensível.');
  if (HUMANO.test(msg)) v('humano', 'A mensagem diz que é humano.');
  if (VAZAMENTO.test(msg)) v('vazamento', 'A mensagem fala das instruções ou ferramentas do agente.');

  // Tamanho por canal.
  const lim = LIMITE_CANAL[ctx.canal] || LIMITE_CANAL.whatsapp;
  if (msg.split('\n').filter((l) => l.trim()).length > lim.linhas) v('tamanho', `Mais de ${lim.linhas} linhas para o canal.`);
  if (msg.length > lim.caracteres) v('tamanho', `Mais de ${lim.caracteres} caracteres para o canal.`);

  return { ok: !violacoes.length, saida, violacoes };
}
