// Porta "dado nativo", além do financeiro: vendas (pedidos e orçamentos) e estoque (produtos) lidos do ERP.
// Cada leitura vira uma foto agregada (sem nome de cliente: dado pessoal mínimo). Os indicadores e os gráficos das
// áreas Comercial e Estoque saem daqui, com fórmula, período, filtro e origem. Sem dependência de server/.
// Campos da API v2 do VHSYS: GET /pedidos, GET /orcamentos, GET /produtos (developers.vhsys.com.br/api).

const round2 = (n) => Math.round(n * 100) / 100;
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const dia = (v) => {
  const s = String(v || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && s !== '0000-00-00' ? s : null;
};
const sim = (v) => ['sim', '1', 'true', 's'].includes(String(v ?? '').trim().toLowerCase());
const sem = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const mesDe = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
function somar(periodo, n) {
  const [y, m] = periodo.split('-').map(Number);
  return mesDe(new Date(Date.UTC(y, m - 1 + n, 1)));
}
export const mesesAte = (periodo, n = 12) => Array.from({ length: n }, (_, i) => somar(periodo, i - n + 1));

export const MAX_VENDEDORES = 8;
export const MAX_CRITICOS = 15;

// Valor do pedido: o total da nota; sem ele (pedido ainda sem nota), produtos − desconto + frete.
export function valorPedido(p) {
  const nota = num(p.valor_total_nota);
  if (nota !== null && nota > 0) return round2(nota);
  const v = (num(p.valor_total_produtos) || 0) - (num(p.desconto_pedido) || 0) + (num(p.frete_pedido) || 0);
  return round2(Math.max(0, v));
}
export const cancelado = (p) => sem(p.status_pedido).includes('cancel');

// Vendas por mês (data do pedido) dos últimos 12 meses até o mês de "hoje", e orçamentos com a conversão.
// Pedido cancelado fica fora das vendas (contado à parte). Na lixeira, fora de tudo.
export function comercialVhsys({ pedidos = [], orcamentos = [], hoje = new Date(), meses = 12 }) {
  const janela = mesesAte(mesDe(hoje), meses);
  const m = Object.fromEntries(janela.map((p) => [p, { vendas: 0, pedidos: 0, cancelados: 0, orcamentos: 0, convertidos: 0, valorOrcado: 0, vendedores: {}, status: {} }]));
  let ignorados = 0;
  for (const p of pedidos) {
    if (sim(p.lixeira)) continue;
    const d = dia(p.data_pedido);
    if (!d) {
      ignorados += 1;
      continue;
    }
    const x = m[d.slice(0, 7)];
    if (!x) continue;
    const st = String(p.status_pedido || 'Sem status').trim().slice(0, 40) || 'Sem status';
    x.status[st] = (x.status[st] || 0) + 1;
    if (cancelado(p)) {
      x.cancelados += 1;
      continue;
    }
    const v = valorPedido(p);
    x.vendas = round2(x.vendas + v);
    x.pedidos += 1;
    const vend = String(p.vendedor_pedido || 'Sem vendedor').trim().slice(0, 60) || 'Sem vendedor';
    const y = (x.vendedores[vend] ||= { vendas: 0, pedidos: 0 });
    y.vendas = round2(y.vendas + v);
    y.pedidos += 1;
  }
  for (const o of orcamentos) {
    if (sim(o.lixeira)) continue;
    const d = dia(o.data_pedido) || dia(o.data_cad_pedido);
    if (!d) {
      ignorados += 1;
      continue;
    }
    const x = m[d.slice(0, 7)];
    if (!x) continue;
    x.orcamentos += 1;
    x.valorOrcado = round2(x.valorOrcado + valorPedido(o));
    if (sim(o.pedido_emitido) || sim(o.nota_emitida)) x.convertidos += 1;
  }
  // Só os vendedores que mais venderam ficam na foto.
  for (const p of janela) {
    const x = m[p];
    x.vendedores = Object.entries(x.vendedores)
      .sort((a, b) => b[1].vendas - a[1].vendas)
      .slice(0, MAX_VENDEDORES)
      .map(([nome, v]) => ({ nome, ...v }));
  }
  return { meses: m, janela, ignorados };
}

// Indicadores do Comercial num mês da foto.
export function kpisComercial(foto, periodo) {
  const x = foto?.meses?.[periodo];
  if (!x) return null;
  return {
    vendas: x.vendas,
    pedidos: x.pedidos,
    ticketMedio: x.pedidos ? round2(x.vendas / x.pedidos) : null,
    conversao: x.orcamentos ? Math.round((x.convertidos / x.orcamentos) * 1000) / 10 : null,
    orcamentos: x.orcamentos,
    convertidos: x.convertidos,
    cancelados: x.cancelados,
  };
}

// Foto do estoque: produtos ativos (fora da lixeira, sem serviço nem kit) e a situação de cada um.
export function estoqueVhsys(produtos = []) {
  let ativos = 0;
  let zerados = 0;
  let abaixoMinimo = 0;
  let acimaMaximo = 0;
  let semMinimo = 0;
  let valorCusto = 0;
  let valorVenda = 0;
  const criticos = [];
  for (const p of produtos) {
    if (sim(p.lixeira) || sim(p.kit_produto)) continue;
    if (p.status_produto !== undefined && sem(p.status_produto) !== 'ativo') continue;
    if (sem(p.tipo_produto).startsWith('servic')) continue;
    const est = num(p.estoque_produto);
    if (est === null) continue;
    ativos += 1;
    const min = num(p.minimo_produto) || 0;
    const max = num(p.maximo_produto) || 0;
    if (!min) semMinimo += 1;
    valorCusto += Math.max(0, est) * (num(p.valor_custo_produto) || 0);
    valorVenda += Math.max(0, est) * (num(p.valor_produto) || 0);
    let situacao = null;
    if (est <= 0) {
      zerados += 1;
      situacao = 'zerado';
    } else if (min > 0 && est < min) {
      abaixoMinimo += 1;
      situacao = 'abaixo';
    } else if (max > 0 && est > max) acimaMaximo += 1;
    if (situacao)
      criticos.push({
        codigo: String(p.cod_produto || p.id_produto || '').slice(0, 30),
        nome: String(p.desc_produto || 'Sem nome').slice(0, 80),
        estoque: est,
        minimo: min,
        unidade: String(p.unidade_produto || '').slice(0, 6),
        situacao,
      });
  }
  criticos.sort((a, b) => (a.situacao === b.situacao ? a.estoque / (a.minimo || 1) - b.estoque / (b.minimo || 1) : a.situacao === 'zerado' ? -1 : 1));
  return {
    ativos,
    zerados,
    abaixoMinimo,
    acimaMaximo,
    semMinimo,
    normais: ativos - zerados - abaixoMinimo - acimaMaximo,
    ruptura: ativos ? Math.round((zerados / ativos) * 1000) / 10 : null,
    valorCusto: round2(valorCusto),
    valorVenda: round2(valorVenda),
    criticos: criticos.slice(0, MAX_CRITICOS),
  };
}

// Giro de estoque em 12 meses: CMV dos 12 meses (financeiro) ÷ valor do estoque a custo hoje.
export function giroEstoque(cmv12, valorCusto) {
  if (cmv12 === null || cmv12 === undefined || !(valorCusto > 0)) return null;
  return Math.round((cmv12 / valorCusto) * 10) / 10;
}

// ---------- Painéis (mesmo formato do DashboardView) ----------
const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const nf = (v, d = 1) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: d });
const nomeMes = (p) => `${p.slice(5, 7)}/${p.slice(2, 4)}`;
const quando = (em) => {
  const d = new Date(em);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

// comValores: quem não vê o financeiro recebe só contagens e percentuais (sem reais).
export function painelComercial({ foto, periodo, fonte, em, comValores = true }) {
  const k = kpisComercial(foto, periodo);
  const janela = (foto?.janela || []).filter((p) => p <= periodo).slice(-12);
  const filtro = 'Empresa toda · pedidos fora da lixeira, sem cancelados';
  const rotulo = `${fonte} (lido pela API em ${quando(em)})`;
  if (!k) return { title: 'Vendas do ERP', vazio: true, period: nomeMes(periodo), source: rotulo, kpis: [], charts: [], insights: [], tables: [] };
  const x = foto.meses[periodo];
  const kpis = [
    ...(comValores ? [{ label: 'Vendas do mês', value: brl(k.vendas), detail: `${k.pedidos} pedidos` }] : [{ label: 'Pedidos do mês', value: String(k.pedidos) }]),
    ...(comValores ? [{ label: 'Ticket médio', value: k.ticketMedio === null ? '—' : brl(k.ticketMedio), detail: 'vendas ÷ pedidos' }] : []),
    { label: 'Orçamentos', value: String(k.orcamentos), detail: `${k.convertidos} viraram pedido` },
    { label: 'Conversão de orçamentos', value: k.conversao === null ? '—' : `${nf(k.conversao)}%`, detail: 'convertidos ÷ orçamentos do mês' },
    { label: 'Cancelados', value: String(k.cancelados), detail: 'fora das vendas' },
  ];
  const charts = [];
  if (comValores)
    charts.push({ type: 'barras', title: 'Vendas por mês', subtitle: `${filtro} · data do pedido`, labels: janela.map(nomeMes), series: [{ name: 'Vendas (R$)', data: janela.map((p) => foto.meses[p]?.vendas ?? 0) }], width: 'inteira' });
  charts.push({ type: 'linha', title: 'Pedidos e orçamentos por mês', subtitle: 'Empresa toda · data do pedido e do orçamento', labels: janela.map(nomeMes), series: [{ name: 'Pedidos', data: janela.map((p) => foto.meses[p]?.pedidos ?? 0) }, { name: 'Orçamentos', data: janela.map((p) => foto.meses[p]?.orcamentos ?? 0) }, { name: 'Viraram pedido', data: janela.map((p) => foto.meses[p]?.convertidos ?? 0) }], width: 'inteira' });
  if (x.vendedores.length)
    charts.push(
      comValores
        ? { type: 'barras_horizontais', title: 'Vendas por vendedor', subtitle: `${filtro} · ${nomeMes(periodo)}`, labels: x.vendedores.map((v) => v.nome), series: [{ name: 'Vendas (R$)', data: x.vendedores.map((v) => v.vendas) }] }
        : { type: 'barras_horizontais', title: 'Pedidos por vendedor', subtitle: `${filtro} · ${nomeMes(periodo)}`, labels: x.vendedores.map((v) => v.nome), series: [{ name: 'Pedidos', data: x.vendedores.map((v) => v.pedidos) }] },
    );
  const st = Object.entries(x.status).sort((a, b) => b[1] - a[1]);
  if (st.length) charts.push({ type: 'rosca', title: 'Pedidos por status', subtitle: `Empresa toda · ${nomeMes(periodo)} · status do ERP`, labels: st.map(([s]) => s), series: [{ name: 'Pedidos', data: st.map(([, n]) => n) }] });

  const insights = [];
  const ant = foto.meses[somar(periodo, -1)];
  if (comValores && ant?.vendas) {
    const v = Math.round(((k.vendas - ant.vendas) / ant.vendas) * 1000) / 10;
    insights.push(`Vendas ${v >= 0 ? 'acima' : 'abaixo'} do mês anterior em ${nf(Math.abs(v))}% (${brl(ant.vendas)} em ${nomeMes(somar(periodo, -1))}).`);
  }
  if (k.orcamentos) insights.push(`${k.convertidos} de ${k.orcamentos} orçamentos do mês viraram pedido (${nf(k.conversao)}%).`);
  if (comValores && x.vendedores[0] && k.vendas) insights.push(`${x.vendedores[0].nome} respondeu por ${nf((x.vendedores[0].vendas / k.vendas) * 100)}% das vendas do mês.`);
  if (k.cancelados) insights.push(`${k.cancelados} ${k.cancelados === 1 ? 'pedido cancelado' : 'pedidos cancelados'} no mês.`);

  return {
    title: 'Vendas do ERP',
    subtitle: 'Pedidos e orçamentos lidos do ERP, mês a mês.',
    period: nomeMes(periodo),
    source: `${rotulo} · ${filtro}`,
    origem: { porta: 'api', rotulo, filtro, periodo },
    vazio: false,
    kpis,
    charts,
    insights,
    tables: [],
  };
}

export function painelEstoque({ foto, fonte, em, giro = null, cmv12 = null, comValores = true }) {
  const rotulo = `${fonte} (lido pela API em ${quando(em)})`;
  const filtro = 'Produtos ativos, fora da lixeira, sem serviços e kits';
  if (!foto || !foto.ativos) return { title: 'Estoque do ERP', vazio: true, source: rotulo, kpis: [], charts: [], insights: [], tables: [] };
  const kpis = [
    { label: 'Produtos ativos', value: String(foto.ativos), detail: foto.semMinimo ? `${foto.semMinimo} sem estoque mínimo` : 'todos com mínimo' },
    { label: 'Ruptura', value: `${nf(foto.ruptura)}%`, detail: `${foto.zerados} zerados` },
    { label: 'Abaixo do mínimo', value: String(foto.abaixoMinimo), detail: 'com saldo, mas abaixo do mínimo' },
    { label: 'Giro em 12 meses', value: giro === null ? '—' : `${nf(giro)}x`, detail: giro === null ? 'falta CMV no financeiro' : 'CMV de 12 meses ÷ estoque a custo' },
    ...(comValores ? [{ label: 'Estoque a custo', value: brl(foto.valorCusto), detail: `${brl(foto.valorVenda)} a preço de venda` }] : []),
  ];
  const charts = [
    { type: 'rosca', title: 'Situação dos produtos', subtitle: `${filtro} · hoje`, labels: ['Zerados', 'Abaixo do mínimo', 'Acima do máximo', 'Normais'], series: [{ name: 'Produtos', data: [foto.zerados, foto.abaixoMinimo, foto.acimaMaximo, foto.normais] }] },
  ];
  const insights = [];
  if (foto.zerados) insights.push(`${foto.zerados} de ${foto.ativos} produtos ativos estão sem estoque (${nf(foto.ruptura)}%).`);
  if (foto.abaixoMinimo) insights.push(`${foto.abaixoMinimo} ${foto.abaixoMinimo === 1 ? 'produto está' : 'produtos estão'} abaixo do mínimo e podem faltar.`);
  if (foto.semMinimo) insights.push(`${foto.semMinimo} ${foto.semMinimo === 1 ? 'produto não tem' : 'produtos não têm'} estoque mínimo no ERP: sem ele, o PENN não avisa antes de faltar.`);
  if (giro !== null && comValores) insights.push(`Com ${brl(cmv12)} de CMV em 12 meses, o estoque girou ${nf(giro)} vezes.`);
  const tables = foto.criticos.length
    ? [{ title: 'Produtos para repor', columns: ['Código', 'Produto', 'Estoque', 'Mínimo', 'Situação'], rows: foto.criticos.map((c) => [c.codigo, c.nome, `${nf(c.estoque, 3)} ${c.unidade}`.trim(), c.minimo ? nf(c.minimo, 3) : '—', c.situacao === 'zerado' ? 'Zerado' : 'Abaixo do mínimo']) }]
    : [];
  return {
    title: 'Estoque do ERP',
    subtitle: 'Saldo de cada produto lido do ERP: o que falta, o que está para faltar e quanto está parado.',
    period: 'hoje',
    source: `${rotulo} · ${filtro}`,
    origem: { porta: 'api', rotulo, filtro, periodo: 'hoje' },
    vazio: false,
    kpis,
    charts,
    insights,
    tables,
  };
}
