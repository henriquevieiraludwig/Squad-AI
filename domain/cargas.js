// Entrada de dados pelas três portas (Documentação técnica do MVP, "Entrada de dados").
// Uma carga vira lançamentos pelo de-para da Fundação, é auditada (período e totais) e o que não bate
// vira pendência com o valor anterior preservado (RN-08). Sem dependência de server/.

export class CargaError extends Error {}

export const PORTAS = {
  api: { label: 'Dado nativo', confirmaExecucao: 'automático' },
  planilha: { label: 'Dado importado', confirmaExecucao: 'só em parte' },
  pdf: { label: 'Dado extraído, sujeito a conferência', confirmaExecucao: 'nunca' },
};

// Categorias do de-para usadas pelas fórmulas do financeiro. "outras" fica fora das fórmulas, mas soma no total.
export const CATEGORIAS = {
  faturamento: 'Faturamento',
  cmv: 'CMV',
  impostos: 'Impostos sobre vendas',
  taxas_cartao: 'Taxas de cartão',
  custo_fixo: 'Custo fixo',
  outras: 'Outras (fora das fórmulas)',
};

// Modelo de planilha do MVP: lançamentos. Dicionário de colunas (a validar com a EC11 na trilha de conteúdo).
export const MODELO_LANCAMENTOS = {
  colunas: [
    { id: 'data', label: 'data', exemplo: '2026-11-05', obrigatoria: true, texto: 'Data do lançamento (AAAA-MM-DD ou DD/MM/AAAA).' },
    { id: 'conta', label: 'conta', exemplo: '3.1.01', obrigatoria: true, texto: 'Conta do plano de contas da empresa.' },
    { id: 'centro_custo', label: 'centro_custo', exemplo: 'Loja Centro', obrigatoria: true, texto: 'Centro de custo.' },
    { id: 'valor', label: 'valor', exemplo: '1.234,56', obrigatoria: true, texto: 'Valor positivo em reais.' },
    { id: 'descricao', label: 'descricao', exemplo: 'Vendas do dia', obrigatoria: false, texto: 'Descrição livre.' },
  ],
};

const round2 = (n) => Math.round(n * 100) / 100;
const PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;

export function checarPeriodo(periodo) {
  if (!PERIODO.test(String(periodo || ''))) throw new CargaError('Informe o período no formato AAAA-MM.');
  return periodo;
}

// "1.234,56" | "1234.56" | "1234,5" | "R$ 10" → número. null quando não é número.
export function lerValor(texto) {
  let s = String(texto ?? '').replace(/R\$|\s/g, '');
  if (!s) return null;
  // Vírgula é decimal; ponto seguido de grupos de 3 dígitos é milhar ("3.000" = 3000).
  if (s.includes(',') || /^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return round2(Number(s));
}

// "05/11/2026" | "2026-11-05" → "2026-11-05". null quando não é data válida.
export function lerData(texto) {
  const s = String(texto ?? '').trim();
  let y, m, d;
  let r = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (r) [, y, m, d] = r;
  else if ((r = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/))) [, d, m, y] = r;
  else return null;
  const dt = new Date(Date.UTC(+y, +m - 1, +d));
  if (dt.getUTCFullYear() !== +y || dt.getUTCMonth() !== +m - 1 || dt.getUTCDate() !== +d) return null;
  return `${y}-${m}-${d}`;
}

// CSV com ";" ou "," e aspas. Devolve linhas como listas de texto.
export function lerCsv(texto) {
  const src = String(texto ?? '').replace(/^﻿/, '');
  const primeira = src.split(/\r?\n/, 1)[0] || '';
  const sep = (primeira.match(/;/g) || []).length >= (primeira.match(/,/g) || []).length ? ';' : ',';
  const linhas = [];
  let campo = '';
  let linha = [];
  let aspas = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (aspas) {
      if (c === '"' && src[i + 1] === '"') (campo += '"'), i++;
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) linha.push(campo), (campo = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      linha.push(campo);
      if (linha.some((x) => x.trim())) linhas.push(linha);
      linha = [];
      campo = '';
    } else campo += c;
  }
  linha.push(campo);
  if (linha.some((x) => x.trim())) linhas.push(linha);
  return linhas;
}

// Planilha padronizada → lançamentos. Erros de linha não derrubam a carga: voltam listados para a pessoa corrigir.
export function lerPlanilhaLancamentos(texto, { maxLinhas = 20000 } = {}) {
  const linhas = lerCsv(texto);
  if (!linhas.length) throw new CargaError('A planilha está vazia.');
  const cab = linhas[0].map((h) => h.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '_'));
  const idx = Object.fromEntries(MODELO_LANCAMENTOS.colunas.map((c) => [c.id, cab.indexOf(c.id)]));
  const faltam = MODELO_LANCAMENTOS.colunas.filter((c) => c.obrigatoria && idx[c.id] < 0).map((c) => c.label);
  if (faltam.length) throw new CargaError(`Faltam colunas no cabeçalho: ${faltam.join(', ')}. Use o modelo de planilha do PENN.`);
  if (linhas.length - 1 > maxLinhas) throw new CargaError(`A planilha passa de ${maxLinhas} linhas. Divida por período.`);
  const lancamentos = [];
  const erros = [];
  linhas.slice(1).forEach((l, i) => {
    const n = i + 2;
    const get = (id) => (idx[id] >= 0 ? String(l[idx[id]] ?? '').trim() : '');
    const data = lerData(get('data'));
    const valor = lerValor(get('valor'));
    const conta = get('conta').slice(0, 60);
    const centro = get('centro_custo').slice(0, 80);
    if (!data) return erros.push({ linha: n, erro: 'data inválida' });
    if (valor === null) return erros.push({ linha: n, erro: 'valor inválido' });
    if (!conta) return erros.push({ linha: n, erro: 'conta vazia' });
    if (!centro) return erros.push({ linha: n, erro: 'centro de custo vazio' });
    lancamentos.push({ linha: n, data, conta, centroCusto: centro, valor, descricao: get('descricao').slice(0, 200) });
  });
  return { lancamentos, erros };
}

// Auditoria da carga: período, total informado contra a soma, soma dos centros contra o total, de-para.
// O que não bate vira pendência; nada é corrigido sozinho.
export function auditarCarga({ lancamentos, periodo, totalInformado, dePara = {} }) {
  checarPeriodo(periodo);
  const pendencias = [];
  const foraDoPeriodo = lancamentos.filter((x) => !x.data.startsWith(periodo));
  for (const x of foraDoPeriodo) {
    pendencias.push({ tipo: 'periodo', chave: `linha ${x.linha}`, valorAnterior: null, valorNovo: x.valor, diferenca: x.valor, texto: `Lançamento de ${x.data} fora do período ${periodo}.` });
  }
  const validos = lancamentos.filter((x) => x.data.startsWith(periodo));
  const total = round2(validos.reduce((s, x) => s + x.valor, 0));
  const porCentro = {};
  for (const x of validos) porCentro[x.centroCusto] = round2((porCentro[x.centroCusto] || 0) + x.valor);
  const somaCentros = round2(Object.values(porCentro).reduce((s, v) => s + v, 0));
  if (somaCentros !== total) {
    pendencias.push({ tipo: 'centros', chave: 'soma dos centros', valorAnterior: total, valorNovo: somaCentros, diferenca: round2(somaCentros - total), texto: 'A soma dos centros de custo não bate com o total.' });
  }
  const informado = totalInformado === null || totalInformado === undefined || totalInformado === '' ? null : lerValor(totalInformado);
  if (informado === null) throw new CargaError('Informe o total da planilha para a auditoria conferir.');
  if (informado !== total) {
    pendencias.push({ tipo: 'total', chave: 'total do período', valorAnterior: informado, valorNovo: total, diferenca: round2(total - informado), texto: `Total informado R$ ${informado} e soma dos lançamentos R$ ${total}.` });
  }
  const semDePara = [...new Set(validos.map((x) => x.conta))].filter((c) => !dePara[c]);
  for (const conta of semDePara) {
    const v = round2(validos.filter((x) => x.conta === conta).reduce((s, x) => s + x.valor, 0));
    pendencias.push({ tipo: 'de_para', chave: conta, valorAnterior: null, valorNovo: v, diferenca: v, texto: `A conta ${conta} não está no de-para.` });
  }
  return { total, totalInformado: informado, porCentro, lancamentosValidos: validos.length, pendencias };
}

// Soma por conta e centro: a chave da comparação entre cargas.
export function agregar(lancamentos) {
  const m = {};
  for (const x of lancamentos) {
    const k = `${x.conta}|${x.centroCusto}`;
    m[k] = round2((m[k] || 0) + Number(x.valor));
  }
  return m;
}

// Nova carga do mesmo período: o que mudou vira pendência; o valor anterior segue valendo até a decisão (RN-08).
export function compararCargas(anteriores, novos) {
  const a = agregar(anteriores);
  const b = agregar(novos);
  const chaves = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  return chaves
    .filter((k) => (a[k] || 0) !== (b[k] || 0))
    .map((k) => {
      const [conta, centro] = k.split('|');
      const ant = a[k] ?? 0;
      const nov = b[k] ?? 0;
      return { tipo: 'diferenca', chave: k, valorAnterior: ant, valorNovo: nov, diferenca: round2(nov - ant), texto: `Conta ${conta}, centro ${centro}: era R$ ${ant}, veio R$ ${nov}.` };
    });
}

// A carga só é aprovada com todas as pendências decididas. Pendência de período ou de de-para não aceita "aceitar"
// sem corrigir a origem: período fica fora, conta sem de-para precisa do de-para.
export function podeAprovar(pendencias) {
  const abertas = pendencias.filter((p) => p.status !== 'decidida');
  if (abertas.length) return { ok: false, motivo: `${abertas.length} pendência(s) aguardando decisão.` };
  return { ok: true };
}

// Lançamentos que passam a valer quando a carga é aprovada: para cada chave decidida como "manter",
// ficam os valores da carga anterior; o resto vem da carga nova.
export function lancamentosEfetivos({ novos, anteriores = [], pendencias = [] }) {
  const manter = new Set(pendencias.filter((p) => p.tipo === 'diferenca' && p.decisao === 'manter').map((p) => p.chave));
  const chave = (x) => `${x.conta}|${x.centroCusto}`;
  return [...novos.filter((x) => !manter.has(chave(x))), ...anteriores.filter((x) => manter.has(chave(x)))];
}
