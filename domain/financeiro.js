// Leitura financeira do mês a partir dos lançamentos efetivos e do de-para (Onda 3).
// Usa só as fórmulas oficiais de domain/formulas.js; cada número sai com fonte, período e filtro (RN-01).
import { margemContribuicao, pontoEquilibrio, FormulaError } from './formulas.js';
import { CATEGORIAS } from './cargas.js';

const round2 = (n) => Math.round(n * 100) / 100;

// Soma por categoria. Categoria sem nenhum lançamento fica null (não é zero: é "sem dado").
export function somarPorCategoria(lancamentos, dePara) {
  const out = Object.fromEntries(Object.keys(CATEGORIAS).map((k) => [k, null]));
  for (const x of lancamentos) {
    const cat = dePara[x.conta];
    if (!cat || !(cat in out)) continue;
    out[cat] = round2((out[cat] || 0) + Number(x.valor));
  }
  return out;
}

// KPIs e DRE do período. "fonte" é a proveniência comum (porta, sistema, carga, arquivo, data da carga).
export function leituraDoMes({ lancamentos, dePara, periodo, fonte, filtro = 'empresa toda' }) {
  const cat = somarPorCategoria(lancamentos, dePara);
  const origem = { ...fonte, periodo, filtro };
  const tag = (valor, formula, extra = {}) => ({ valor, formula, origem, ...extra });
  const kpis = {};
  const avisos = [];

  if (cat.faturamento === null) avisos.push('Sem lançamento de faturamento no período: margem, ponto de equilíbrio e resultado não são calculados.');
  else kpis.faturamento = tag(cat.faturamento, 'soma das contas de faturamento');
  if (cat.cmv === null && cat.faturamento !== null) avisos.push('Sem lançamento de CMV no período: a margem não é calculada.');
  if (cat.custo_fixo !== null) kpis.custoFixo = tag(cat.custo_fixo, 'soma das contas de custo fixo');

  let mc = null;
  if (cat.faturamento !== null && cat.cmv !== null) {
    mc = margemContribuicao({ faturamento: cat.faturamento, cmv: cat.cmv, impostos: cat.impostos, taxasCartao: cat.taxas_cartao });
    kpis.cmv = tag(cat.cmv, 'soma das contas de CMV');
    kpis.margemContribuicao = tag(mc.valor, 'MC = Faturamento − (CMV + Impostos + Taxas de cartão)', { percentual: mc.percentual, reservas: mc.reservas });
    if (cat.custo_fixo !== null) {
      try {
        kpis.pontoEquilibrio = tag(pontoEquilibrio({ custoFixo: cat.custo_fixo, mcPercentual: mc.percentual }).valor, 'PE = Custo fixo ÷ (MC% ÷ 100)');
      } catch (e) {
        if (!(e instanceof FormulaError)) throw e;
        avisos.push(e.message);
      }
      kpis.resultado = tag(round2(mc.valor - cat.custo_fixo), 'Resultado = MC − Custo fixo');
    }
  }

  const dre = mc
    ? [
        { linha: 'Faturamento', valor: cat.faturamento },
        { linha: '(−) Impostos sobre vendas', valor: -mc.impostos, reserva: cat.impostos === null },
        { linha: '(−) Taxas de cartão', valor: -mc.taxasCartao, reserva: cat.taxas_cartao === null },
        { linha: '(−) CMV', valor: -cat.cmv },
        { linha: '= Margem de contribuição', valor: mc.valor, total: true },
        ...(cat.custo_fixo !== null ? [{ linha: '(−) Custo fixo', valor: -cat.custo_fixo }, { linha: '= Resultado', valor: round2(mc.valor - cat.custo_fixo), total: true }] : []),
      ]
    : [];
  return { periodo, categorias: cat, kpis, dre, avisos, origem };
}

// Margem bruta = (Faturamento − CMV) ÷ Faturamento. Sem CMV ou sem faturamento, não sai número.
export function margemBruta(categorias) {
  const fat = categorias?.faturamento;
  const cmv = categorias?.cmv;
  if (fat === null || fat === undefined || !(fat > 0) || cmv === null || cmv === undefined) return null;
  const valor = round2(fat - cmv);
  return { valor, percentual: round2((valor / fat) * 100) };
}

// Despesas do mês agrupadas pela categoria de origem (no ERP, a categoria financeira dele; na planilha, a conta).
// Despesa = conta classificada no de-para como CMV, impostos, taxas de cartão ou custo fixo. "Outras"
// (transferência, empréstimo, retirada) não é despesa da operação e fica fora, como no resultado.
const CATS_DESPESA = new Set(['cmv', 'impostos', 'taxas_cartao', 'custo_fixo']);
const ehDespesa = (conta, cat) => CATS_DESPESA.has(cat);
const rotuloConta = (conta) => {
  const p = String(conta).split(' · ');
  return p.length >= 3 && /^(Receita|Despesa)$/.test(p[1]) ? p.slice(2).join(' · ') : String(conta);
};
export function despesasPorCategoria(lancamentos, dePara = {}, { maximo = 5 } = {}) {
  const soma = {};
  for (const x of lancamentos) {
    if (!ehDespesa(x.conta, dePara[x.conta])) continue;
    const k = rotuloConta(x.conta);
    soma[k] = round2((soma[k] || 0) + Number(x.valor));
  }
  const total = round2(Object.values(soma).reduce((t, v) => t + v, 0));
  if (!total) return { total: 0, linhas: [] };
  const ord = Object.entries(soma).sort((a, b) => b[1] - a[1]);
  const top = ord.slice(0, maximo);
  const resto = round2(ord.slice(maximo).reduce((t, [, v]) => t + v, 0));
  if (resto) top.push(['Outros', resto]);
  return { total, linhas: top.map(([categoria, valor]) => ({ categoria, valor, percentual: Math.round((valor / total) * 1000) / 10 })) };
}

// Faturamento do mês até um dia (comparação justa de um mês ainda aberto com o mesmo trecho do mês anterior).
export function faturamentoAteDia(lancamentos, dePara, dia) {
  const ate = lancamentos.filter((x) => Number(String(x.data).slice(8, 10)) <= dia);
  return somarPorCategoria(ate, dePara).faturamento;
}

// Meta do mês: a meta de indicador "faturamento" de um objetivo ativo cujo período cobre o mês. A meta é lida
// contra o número do mês, como em Metas. Mais de uma: vale a do objetivo de período mais curto (a mais específica).
export function metaDoMes(metas, periodo) {
  const ini = `${periodo}-01`;
  const fim = `${periodo}-31`;
  const dia = (d) => String(d instanceof Date ? d.toISOString() : d).slice(0, 10);
  const cobre = metas.filter((m) => m.target !== null && m.target !== undefined && m.status !== 'cancelado' && dia(m.period_start) <= fim && dia(m.period_end) >= ini);
  if (!cobre.length) return null;
  const dur = (m) => new Date(dia(m.period_end)) - new Date(dia(m.period_start));
  const m = [...cobre].sort((a, b) => dur(a) - dur(b) || a.id - b.id)[0];
  return { valor: Number(m.target), metaId: m.id, titulo: m.title };
}

// Variação percentual de um valor sobre a base (uma casa). Sem base positiva, não há variação.
export function variacaoPercentual(valor, base) {
  if (valor === null || valor === undefined || base === null || base === undefined || !(base > 0)) return null;
  return Math.round(((valor - base) / base) * 1000) / 10;
}
