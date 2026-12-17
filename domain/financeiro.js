// Leitura financeira do mês a partir dos lançamentos efetivos e do de-para (Onda 3).
// Usa só as fórmulas oficiais de domain/formulas.js; cada número sai com fonte, período e filtro (RN-01).
import { margemContribuicao, margemBruta, pontoEquilibrio, FormulaError } from './formulas.js';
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
    if (cat.faturamento > 0) {
      const mb = margemBruta({ faturamento: cat.faturamento, cmv: cat.cmv });
      kpis.margemBruta = tag(mb.valor, 'Margem bruta = (Faturamento − CMV) ÷ Faturamento', { percentual: mb.percentual });
    }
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
