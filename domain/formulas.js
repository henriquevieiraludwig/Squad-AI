// Fórmulas oficiais do método EC11. Cálculo é código testado, nunca texto de modelo (RN-01).
// Todo resultado devolve as premissas usadas (inclusive reservas), para a tela mostrar a origem.

const round2 = (n) => Math.round(n * 100) / 100;
const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export class FormulaError extends Error {}

// Reservas registradas quando faltam impostos ou taxas de cartão.
export const RESERVA_IMPOSTOS = 0.06;
export const RESERVA_TAXAS_CARTAO = 0.02;

// Margem de contribuição = faturamento − (CMV + impostos + taxas de cartão).
export function margemContribuicao({ faturamento, cmv, impostos, taxasCartao }) {
  const fat = num(faturamento);
  const custo = num(cmv);
  if (fat === null || custo === null) throw new FormulaError('Faturamento e CMV são obrigatórios.');
  if (fat < 0 || custo < 0) throw new FormulaError('Valores não podem ser negativos.');
  const reservas = [];
  let imp = num(impostos);
  let tax = num(taxasCartao);
  if (imp === null) {
    imp = round2(fat * RESERVA_IMPOSTOS);
    reservas.push({ item: 'impostos', percentual: RESERVA_IMPOSTOS * 100, valor: imp });
  }
  if (tax === null) {
    tax = round2(fat * RESERVA_TAXAS_CARTAO);
    reservas.push({ item: 'taxas de cartão', percentual: RESERVA_TAXAS_CARTAO * 100, valor: tax });
  }
  const valor = round2(fat - (custo + imp + tax));
  return { valor, percentual: fat ? round2((valor / fat) * 100) : 0, impostos: imp, taxasCartao: tax, reservas };
}

// Margem bruta = (faturamento − CMV) ÷ faturamento, em %.
export function margemBruta({ faturamento, cmv: custo }) {
  const fat = num(faturamento);
  const c = num(custo);
  if (fat === null || c === null) throw new FormulaError('Faturamento e CMV são obrigatórios.');
  if (fat <= 0) throw new FormulaError('Sem faturamento no período não há margem bruta.');
  if (c < 0) throw new FormulaError('Valores não podem ser negativos.');
  const valor = round2(fat - c);
  return { valor, percentual: round2((valor / fat) * 100) };
}

// Ponto de equilíbrio = custo fixo ÷ (MC% ÷ 100).
export function pontoEquilibrio({ custoFixo, mcPercentual }) {
  const cf = num(custoFixo);
  const mc = num(mcPercentual);
  if (cf === null || mc === null) throw new FormulaError('Custo fixo e margem de contribuição (%) são obrigatórios.');
  if (mc <= 0) throw new FormulaError('Com margem de contribuição zero ou negativa não há ponto de equilíbrio.');
  return { valor: round2(cf / (mc / 100)) };
}

// Cobertura do ponto de equilíbrio: quanto o faturamento passou dele (em %).
export function coberturaEquilibrio({ faturamento, pontoEquilibrio: pe }) {
  if (!pe) throw new FormulaError('Ponto de equilíbrio inválido.');
  return { percentual: round2((Number(faturamento) / pe) * 100) };
}

// CMV = estoque inicial + compras − estoque final.
export function cmv({ estoqueInicial, compras, estoqueFinal }) {
  const ei = num(estoqueInicial);
  const c = num(compras);
  const ef = num(estoqueFinal);
  if (ei === null || c === null || ef === null) throw new FormulaError('Estoque inicial, compras e estoque final são obrigatórios.');
  const valor = round2(ei + c - ef);
  if (valor < 0) throw new FormulaError('CMV negativo: confira os estoques e as compras.');
  return { valor };
}

// Priorização GUT: gravidade × urgência × tendência (cada uma de 1 a 5).
export function gut({ g, u, t }) {
  for (const [k, v] of Object.entries({ g, u, t })) {
    if (!Number.isInteger(v) || v < 1 || v > 5) throw new FormulaError(`${k.toUpperCase()} precisa ser um inteiro de 1 a 5.`);
  }
  const nota = g * u * t;
  return { nota, faixa: nota >= 60 ? 'vermelho' : nota >= 30 ? 'ambar' : 'verde' };
}

// Cor de desempenho: julga o resultado, não a direção. Verde no ritmo ou acima; âmbar até 10 pontos atrás; vermelho além disso.
export function desempenho({ realizado, esperado }) {
  const r = Number(realizado);
  const e = Number(esperado);
  const atraso = round2(e - r);
  return { faixa: atraso <= 0 ? 'verde' : atraso <= 10 ? 'ambar' : 'vermelho', pontosAtras: Math.max(0, atraso) };
}
