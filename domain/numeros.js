// Barreira de números (RN-01): antes de sair, a resposta é conferida. Todo valor em reais, percentual
// ou número a partir de 1.000 (fora anos) precisa ter aparecido numa fonte desta conversa (resultado de ferramenta,
// documento, mensagem da pessoa). Se não apareceu, a resposta é barrada e refeita.

import { indicadorFinanceiro } from '../shared/catalogoAreas.js';

const round2 = (n) => Math.round(n * 100) / 100;

// Valores candidatos de um texto numérico: aceita formato brasileiro e o de JSON.
function leituras(raw) {
  const s = raw.replace(/\s/g, '');
  const out = new Set();
  const br = s.replace(/\./g, '').replace(',', '.');
  if (/^-?\d+(\.\d+)?$/.test(br)) out.add(round2(Number(br)));
  if (/^-?\d+(\.\d+)?$/.test(s)) out.add(round2(Number(s)));
  const en = s.replace(/,/g, '');
  if (/^-?\d+(\.\d+)?$/.test(en)) out.add(round2(Number(en)));
  return [...out];
}

const NUM = /(R\$\s*)?-?\d+(?:[.,]\d+)*(\s*%)?/g;

// Números que a barreira confere numa resposta: reais, percentuais e valores a partir de 1.000.
export function numerosConferidos(texto) {
  const out = [];
  for (const m of String(texto || '').matchAll(NUM)) {
    const raw = m[0];
    const dinheiro = Boolean(m[1]);
    const pct = Boolean(m[2]);
    const corpo = raw.replace(/R\$|%/g, '').trim();
    // Datas (05/11/2026) e horas não entram: o regex não junta "/" nem ":".
    const vals = leituras(corpo);
    if (!vals.length) continue;
    const v = vals[0];
    // Ano solto (1900 a 2100, sem separador) não é valor.
    const ano = !dinheiro && !pct && /^\d{4}$/.test(corpo) && v >= 1900 && v <= 2100;
    if (ano) continue;
    if (dinheiro || pct || Math.abs(v) >= 1000) out.push({ texto: raw.trim(), valores: vals });
  }
  return out;
}

// Todos os valores numéricos que aparecem nas fontes.
export function valoresDasFontes(fontes) {
  const set = new Set();
  for (const f of fontes) {
    for (const m of String(f || '').matchAll(/-?\d+(?:[.,]\d+)*/g)) for (const v of leituras(m[0])) set.add(v);
  }
  return set;
}

// Devolve os números da resposta que não vieram de nenhuma fonte.
export function numerosSemOrigem(resposta, fontes) {
  const conhecidos = valoresDasFontes(fontes);
  return numerosConferidos(resposta).filter((n) => !n.valores.some((v) => conhecidos.has(v) || conhecidos.has(-v)));
}

// Ocultação para quem não vê números (podeVerNumeros falso). Regra invertida, para não vazar: todo número sai ("•••"),
// menos ano, data e hora, e menos o que é claramente contagem ou percentual não monetário: o número vem com uma
// unidade da lista PERMITIDOS (pessoas, mesas, clientes, pizzas, pedidos, entregas...) ou é percentual num texto
// com termo permitido (conversão, retrabalho, no prazo...), e nem o texto nem o contexto (objetivo, item) falam de
// dinheiro. Moeda (R$, US$, reais, dólares, euros, mil, mi, k) sai sempre.
export const NUMERO_OCULTO = '•••';
const MOEDA_ANTES = String.raw`(?:R\$|US\$|U\$|€|\$)`;
const UNIDADE = String.raw`(?:mil|mi|milh(?:ão|ões|oes|ao)|bi|bilh(?:ão|ões|oes|ao)|k|reais|real|d[óo]lar(?:es)?|euros?)`;
const NUM_COM_UNIDADE = new RegExp(String.raw`(${MOEDA_ANTES}\s*)?-?\d+(?:[.,]\d+)*(\s*%)?(\s*${UNIDADE}(?![\p{L}\d]))?`, 'giu');
// Datas e horas ficam inteiras (05/11/2026, 2027-03-15, 18:30).
const DATA = /\d{1,4}[/-]\d{1,2}[/-]\d{1,4}|\b\d{1,2}:\d{2}\b|\b\d{4}-\d{2}\b/g;
// Contagens que podem aparecer (unidade logo depois do número, até duas palavras de qualificação no meio não).
const PERMITIDOS = /^\s*(?:(?:nov[oa]s|mais|outr[oa]s|a mais)\s+)?(?:pessoas?|mesas?|clientes?|pizzas?|pedidos?|vendas?|entregas?|interessad[oa]s?|leads?|visitas?|funcion[áa]ri[oa]s?|colaborador(?:es|as?)?|gar[çc]o(?:ns|m)|gar[çc]onetes?|cozinheir[oa]s?|vendedor(?:es|as?)?|atendentes?|entregador(?:es|as?)?|pontos?|lojas?|unidades?|filiais|filial|faltas?|reclama[çc](?:ão|ões|oes|ao)|avalia[çc](?:ão|ões|oes|ao)|atendimentos?|liga[çc](?:ão|ões|oes|ao)|reuni(?:ão|ões|oes|ao)|dias?|anos?|semanas?|meses|m[êe]s|horas?|h|minutos?|min|vezes|itens|item|produtos?|pratos?|card[áa]pios?|refei[çc](?:ão|ões|oes|ao)|lugares|lugar|turnos?|treinamentos?|cursos?|vagas?|contrata[çc](?:ão|ões|oes|ao)|estrelas?|postagens|posts?|publica[çc](?:ão|ões|oes|ao)|seguidores|campanhas?|processos?|tarefas?)(?![\p{L}])/iu;
const ANTES_PERMITIDO = /(?:\bdia|\bn[ºo°.]|\bnúmero|\bnumero|\bsemana|\bm[êe]s|\bnota|\bat[ée] o dia)\s*$/iu;
const PCT_PERMITIDO = /convers|retrabalho|falta|desperd|no prazo|pontualidade|satisfa[çc]|presen[çc]a|ocupa[çc]|ades[ãa]o|absente|rotatividade|turnover|reclama[çc]|engajamento|abertura|resposta|nps\b|acerto|qualidade/i;
const TERMOS_FINANCEIROS = /fatur|cresc|receita|margem|lucr|custo|despes|caixa|pre[çc]o|ticket|resultado|financ|dinheiro|reais|d[óo]lar|euro|R\$|US\$|cmv|imposto|juros|d[íi]vida|sal[áa]rio|or[çc]amento|investi|gast|pag[ao]|pagar|pagamento|frete|rentab|ebitda|\bdre\b|equil[íi]brio|valor|cobr|mensalidade|aluguel|compr|econom|receb|capital|bonifica|comiss|desconto|tarifa|inadimpl|estoque parado|folha|fornecedor|boleto|cart[ãa]o|pix|verba|pre[çc]os|cust|renda|cr[ée]dito|d[ée]bito|multa|tribut|contas? a/i;
// Número por extenso em texto sobre dinheiro ("nove mil reais", "meio milhão"): sai também. "um"/"uma" só antes
// de mil/milhão (senão é artigo).
const EXT = String.raw`(?:dois|duas|tr[êe]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|qu?atorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzentos|trezentos|quatrocentos|quinhentos|seiscentos|setecentos|oitocentos|novecentos|mil|meio|milh(?:ão|ões|ao|oes)|bilh(?:ão|ões|ao|oes))`;
const EXTENSO = new RegExp(String.raw`(?<![\p{L}]|\d\s*)(?:(?:uma?|meio)\s+(?=(?:mil|milh|bilh)))?${EXT}(?:\s+(?:e\s+)?${EXT})*(?![\p{L}])`, 'giu');
const ehAno = (corpo, v) => /^\d{4}$/.test(corpo) && v >= 1900 && v <= 2100;

export const falaDeDinheiro = (texto) => TERMOS_FINANCEIROS.test(String(texto || ''));

function mascararTrecho(s0, dinheiro, pctPermitido) {
  const s = dinheiro ? s0.replace(EXTENSO, NUMERO_OCULTO) : s0;
  return s.replace(NUM_COM_UNIDADE, (raw, moeda, pct, unidade, offset) => {
    const corpo = raw.replace(/R\$|US\$|U\$|€|\$|%/g, '').replace(/[\p{L}\s]+$/u, '').trim();
    const v = leituras(corpo)[0];
    if (v === undefined) return raw;
    if (moeda || unidade) return NUMERO_OCULTO;
    if (ehAno(corpo, v) && !pct) return raw;
    if (dinheiro) return NUMERO_OCULTO;
    if (pct) return pctPermitido ? raw : NUMERO_OCULTO;
    const depois = s.slice(offset + raw.length);
    const antes = s.slice(0, offset);
    if (Math.abs(v) < 1000 && (PERMITIDOS.test(depois) || ANTES_PERMITIDO.test(antes))) return raw;
    return NUMERO_OCULTO;
  });
}

// tudo: esconde todo número (fora anos e datas). contexto: textos do item ou do objetivo a que este pertence.
export function mascararNumeros(texto, { tudo = false, contexto = '' } = {}) {
  if (texto === null || texto === undefined) return texto;
  const s = String(texto);
  const dinheiro = tudo || falaDeDinheiro(s) || falaDeDinheiro(contexto);
  const pctPermitido = PCT_PERMITIDO.test(s);
  let out = '';
  let ult = 0;
  for (const m of s.matchAll(DATA)) {
    out += mascararTrecho(s.slice(ult, m.index), dinheiro, pctPermitido) + m[0];
    ult = m.index + m[0].length;
  }
  return out + mascararTrecho(s.slice(ult), dinheiro, pctPermitido);
}

// O texto traz algo que mascararNumeros esconderia?
export const temNumeroFinanceiro = (texto, opts) => texto !== null && texto !== undefined && mascararNumeros(texto, opts) !== String(texto);

// Meta financeira: indicador com número do financeiro (todo o Financeiro e os monetários de outras áreas, como ticket
// médio, custo por interessado, gasto com pessoal e carga tributária; shared/catalogoAreas.js).
export const metaFinanceira = (m) => Boolean(m) && indicadorFinanceiro(m.kpiArea ?? m.kpi_area, m.kpiId ?? m.kpi_id);

// Conteúdo estruturado (rascunho, respostas) com algo financeiro: cada objeto é conferido com os seus textos juntos
// como contexto; meta do Financeiro e número no "quanto" contam sempre.
export function conteudoFinanceiro(v, contexto = '') {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') return temNumeroFinanceiro(v, { contexto });
  if (typeof v !== 'object') return false;
  if (Array.isArray(v)) return v.some((x) => conteudoFinanceiro(x, contexto));
  if (metaFinanceira(v)) return true;
  if (/\d/.test(String(v.howMuch ?? ''))) return true;
  const textos = Object.values(v).filter((x) => typeof x === 'string');
  const ctx = `${contexto} ${textos.join(' ')}`;
  if (textos.some((t) => temNumeroFinanceiro(t, { contexto: ctx }))) return true;
  return Object.values(v).some((x) => x && typeof x === 'object' && conteudoFinanceiro(x, ctx));
}

// Objetivo (com metas e, se houver, ações) para quem não vê números (regras acima). O contexto do objetivo vale para
// as metas e ações dele. O "quanto" das ações é custo: sai qualquer número. A meta por indicador de outra área
// mantém o alvo (número estruturado do indicador, para quem vê os indicadores da área); a do Financeiro sai sem ele.
export function objetivoSemNumeros(o) {
  const ctxObj = `${o.title || ''} ${o.why || ''}`;
  const m = (t, contexto = ctxObj) => mascararNumeros(t, { contexto });
  const out = { ...o, title: m(o.title), why: m(o.why) };
  if ('parentTitulo' in o) out.parentTitulo = mascararNumeros(o.parentTitulo);
  if (Array.isArray(o.metas)) {
    out.metas = o.metas.map((x) => {
      if (!metaFinanceira(x)) return { ...x, title: m(x.title) };
      const av = x.avaliacao && x.avaliacao.estado === 'ok' ? { estado: 'aguardando_fonte', texto: 'Aguardando fonte', esperado: x.avaliacao.esperado } : x.avaliacao;
      return { ...x, title: mascararNumeros(x.title, { tudo: true }), target: null, baseline: null, alvoOculto: true, ...(x.avaliacao ? { avaliacao: av } : {}) };
    });
  }
  if (Array.isArray(o.acoes)) {
    out.acoes = o.acoes.map((a) => {
      const ctx = [ctxObj, a.what, a.why, a.how, a.howMuch].filter(Boolean).join(' ');
      return { ...a, what: m(a.what, ctx), ...('why' in a ? { why: m(a.why, ctx) } : {}), ...('how' in a ? { how: m(a.how, ctx) } : {}), ...('howMuch' in a ? { howMuch: mascararNumeros(a.howMuch, { tudo: true }) } : {}) };
    });
  }
  return out;
}
