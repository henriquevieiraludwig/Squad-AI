// Porta "dado nativo": ERPs (VHSYS e Omie; STI3 quando a documentação chegar). Converte os registros do ERP
// nos lançamentos do PENN (data, conta, centro de custo, valor) para passarem pela mesma auditoria e
// pelo mesmo de-para da planilha. Nada é somado aqui: o financeiro continua em domain/financeiro.js.
// Sem dependência de server/.

export const ERPS = {
  vhsys: {
    label: 'VHSYS',
    pronto: true,
    // Documentação: developers.vhsys.com.br/api (API v2). Tokens gerados no próprio VHSYS, por empresa.
    campos: [
      { id: 'accessToken', label: 'Access token' },
      { id: 'secretToken', label: 'Secret access token' },
    ],
  },
  omie: {
    label: 'Omie',
    // Preparada e testada com servidor simulado; liga por empresa depois do teste com token real
    // (variável PENN_ERPS_LIBERADOS=omie no Render).
    pronto: false,
    motivo: 'A integração com o Omie está preparada e entra no ar depois do teste com uma empresa real. Use a planilha padronizada por enquanto.',
    // Documentação: api.omie.com.br/docs. Integração criada em "Meus aplicativos" do Omie: token (24 h) e
    // refresh token, renovados pelo código do aplicativo (app_hash).
    campos: [
      { id: 'appHash', label: 'Código do aplicativo (app_hash)', secreto: false },
      { id: 'token', label: 'Token da integração' },
      { id: 'refreshToken', label: 'Refresh token' },
    ],
  },
  sti3: {
    label: 'STI3',
    pronto: false,
    motivo: 'A integração com o STI3 está preparada, mas falta a documentação da API para ligar. Use a planilha padronizada por enquanto.',
    campos: [],
  },
  sap: { label: 'SAP S/4HANA', pronto: false, motivo: 'Integração com o SAP S/4HANA em breve. Use a planilha padronizada por enquanto.', campos: [] },
  netsuite: { label: 'Oracle NetSuite', pronto: false, motivo: 'Integração com o Oracle NetSuite em breve. Use a planilha padronizada por enquanto.', campos: [] },
  totvs: { label: 'TOTVS Protheus', pronto: false, motivo: 'Integração com o TOTVS Protheus em breve. Use a planilha padronizada por enquanto.', campos: [] },
};

// ERP preparado (pronto: false) pode ser ligado pela lista liberada (ex.: "omie,sti3"), sem mudar o código.
export const erpLiberado = (id, liberados = '') =>
  Boolean(ERPS[id]?.pronto || (ERPS[id]?.campos?.length && String(liberados).split(',').map((x) => x.trim().toLowerCase()).includes(id)));

// Regime da leitura: competência (vencimento, valor do título) ou caixa (data e valor pagos, só o que foi liquidado).
export const REGIMES = {
  competencia: 'Competência (vencimento)',
  caixa: 'Caixa (pagamentos liquidados)',
};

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

// A conta do de-para identifica o ERP, o lado (receita/despesa) e a categoria financeira do VHSYS.
export const contaVhsys = (lado, categoria) => `VHSYS · ${lado === 'R' ? 'Receita' : 'Despesa'} · ${String(categoria || 'Sem categoria').trim().slice(0, 40)}`;

// receitas: GET /contas-receber · despesas: GET /contas-pagar (campos da API v2 do VHSYS).
export function vhsysParaLancamentos({ receitas = [], despesas = [], regime = 'competencia' }) {
  if (!(regime in REGIMES)) throw new Error('Regime inválido.');
  const lancamentos = [];
  const ignorados = [];
  let linha = 0;
  const lado = (lista, L) => {
    for (const r of lista) {
      linha += 1;
      const s = L === 'R' ? 'rec' : 'pag';
      const id = r[`id_conta_${s}`] ?? r.id_registro ?? linha;
      if (sim(r.lixeira)) {
        ignorados.push({ linha, id, motivo: 'na lixeira' });
        continue;
      }
      const liquidado = sim(r[`liquidado_${s}`]);
      if (regime === 'caixa' && !liquidado) {
        ignorados.push({ linha, id, motivo: 'não liquidado' });
        continue;
      }
      const data = regime === 'caixa' ? dia(r.data_pagamento) : dia(r[`vencimento_${s}`]);
      const valor = regime === 'caixa' ? num(r.valor_pago) : num(r[`valor_${s}`]);
      if (!data) {
        ignorados.push({ linha, id, motivo: 'sem data' });
        continue;
      }
      if (valor === null) {
        ignorados.push({ linha, id, motivo: 'sem valor' });
        continue;
      }
      lancamentos.push({
        linha,
        data,
        conta: contaVhsys(L, r[`categoria_${s}`]),
        centroCusto: String(r[`centro_custos_${s}`] || 'Geral').trim().slice(0, 80) || 'Geral',
        valor: round2(Math.abs(valor)),
        descricao: `${String(r.nome_conta || '').slice(0, 120)}${L === 'R' ? (r.nome_cliente ? ` · ${r.nome_cliente}` : '') : r.nome_fornecedor ? ` · ${r.nome_fornecedor}` : ''} (VHSYS #${id})`.slice(0, 200),
      });
    }
  };
  lado(receitas, 'R');
  lado(despesas, 'D');
  return { lancamentos, ignorados };
}

// Só o que cai no mês pedido entra na carga (o resto o ERP devolve, mas não é deste período).
export const doPeriodo = (lancamentos, periodo) => lancamentos.filter((x) => x.data.startsWith(periodo));

// ---------- Omie ----------
// Datas do Omie vêm como dd/mm/aaaa.
export const diaOmie = (v) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(v || '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : dia(v);
};
export const dataOmie = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// Primeiro e último dia do mês, no formato do Omie.
export function mesOmie(periodo) {
  const [y, m] = periodo.split('-').map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { de: `01/${String(m).padStart(2, '0')}/${y}`, ate: `${String(ultimo).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}` };
}

// Reparte um valor pelas fatias (percentuais); a sobra do arredondamento fica na última, para a soma bater.
export function repartir(valor, fatias) {
  const validas = fatias.filter((f) => Number(f.percentual) > 0);
  const soma = validas.reduce((t, f) => t + Number(f.percentual), 0);
  if (!validas.length || soma <= 0) return [{ chave: null, valor: round2(valor) }];
  let acum = 0;
  return validas.map((f, i) => {
    const v = i === validas.length - 1 ? round2(valor - acum) : round2((valor * Number(f.percentual)) / soma);
    acum = round2(acum + v);
    return { chave: f.chave, valor: v };
  });
}

export const contaOmie = (lado, codigo, descricao) =>
  `Omie · ${lado === 'R' ? 'Receita' : 'Despesa'} · ${[codigo, descricao].filter(Boolean).join(' ').trim().slice(0, 50) || 'Sem categoria'}`;

// movimentos: ListarMovimentos (/financas/mf/) com cExibirDepartamentos = S.
// categorias: { codigo: descricao } · departamentos: { codigo: descricao }.
// Competência: vencimento e valor do título. Caixa: data de pagamento e valor pago.
// Título rateado é repartido por categoria e por departamento (percentuais do próprio Omie).
export function omieParaLancamentos({ movimentos = [], categorias = {}, departamentos = {}, regime = 'competencia' }) {
  if (!(regime in REGIMES)) throw new Error('Regime inválido.');
  const lancamentos = [];
  const ignorados = [];
  let linha = 0;
  for (const m of movimentos) {
    linha += 1;
    const d = m.detalhes || {};
    const r = m.resumo || {};
    const id = d.nCodTitulo ?? linha;
    const L = d.cNatureza === 'R' ? 'R' : d.cNatureza === 'P' ? 'D' : null;
    if (!L) {
      ignorados.push({ linha, id, motivo: 'sem natureza (não é título a pagar ou a receber)' });
      continue;
    }
    if (String(d.cStatus || '').toUpperCase() === 'CANCELADO') {
      ignorados.push({ linha, id, motivo: 'cancelado' });
      continue;
    }
    const data = regime === 'caixa' ? diaOmie(d.dDtPagamento) : diaOmie(d.dDtVenc);
    const valor = regime === 'caixa' ? num(r.nValPago) : num(d.nValorTitulo);
    if (!data) {
      ignorados.push({ linha, id, motivo: regime === 'caixa' ? 'sem pagamento' : 'sem data' });
      continue;
    }
    if (valor === null || valor === 0) {
      ignorados.push({ linha, id, motivo: 'sem valor' });
      continue;
    }
    const cats = Array.isArray(m.categorias) && m.categorias.length > 1 ? m.categorias.map((c) => ({ chave: c.cCodCateg, percentual: c.nDistrPercentual })) : [{ chave: d.cCodCateg || m.categorias?.[0]?.cCodCateg || '', percentual: 100 }];
    const deps = Array.isArray(m.departamentos) && m.departamentos.length ? m.departamentos.map((x) => ({ chave: x.cCodDepartamento, percentual: x.nDistrPercentual })) : [{ chave: null, percentual: 100 }];
    const desc = `${String(d.cNumTitulo || d.cNumDocFiscal || '').slice(0, 40)}${d.cNumParcela ? ` ${d.cNumParcela}` : ''}`.trim();
    for (const c of repartir(Math.abs(valor), cats)) {
      for (const p of repartir(c.valor, deps)) {
        if (!p.valor) continue;
        lancamentos.push({
          linha,
          data,
          conta: contaOmie(L, c.chave, categorias[c.chave]),
          centroCusto: String((p.chave && (departamentos[p.chave] || p.chave)) || 'Geral').trim().slice(0, 80),
          valor: p.valor,
          descricao: `${desc ? `Título ${desc} ` : ''}(Omie #${id})`.slice(0, 200),
        });
      }
    }
  }
  return { lancamentos, ignorados };
}

// ---------- Sincronização automática (ERP conectado) ----------
// Com o ERP conectado, o PENN lê sozinho: o histórico na conexão e depois todo dia. Mês aberto (o corrente e o
// anterior até o dia de fechamento) é atualizado direto, porque o ERP ainda está mudando. Mês fechado que mudar no
// ERP vira pendência para decisão humana, com o valor anterior valendo até lá (RN-08).
export const MESES_HISTORICO = 12;
export const DIA_FECHAMENTO = 10;

const mesDe = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
export function somarMeses(periodo, n) {
  const [y, m] = periodo.split('-').map(Number);
  return mesDe(new Date(Date.UTC(y, m - 1 + n, 1)));
}

// Do mais antigo ao corrente: os meses que a leitura cobre.
export function periodosDaJanela(hoje = new Date(), meses = MESES_HISTORICO) {
  const atual = mesDe(hoje);
  return Array.from({ length: meses + 1 }, (_, i) => somarMeses(atual, i - meses));
}

// Mês aberto: o corrente e, até o dia de fechamento, o anterior.
export function mesAberto(periodo, hoje = new Date(), diaFechamento = DIA_FECHAMENTO) {
  const atual = mesDe(hoje);
  if (periodo >= atual) return true;
  return periodo === somarMeses(atual, -1) && hoje.getUTCDate() <= diaFechamento;
}

export function agruparPorPeriodo(lancamentos) {
  const g = {};
  for (const x of lancamentos) (g[x.data.slice(0, 7)] ||= []).push(x);
  return g;
}

// Classificação inicial de uma conta do ERP no de-para, pelo lado e pelo nome da categoria. Fica marcada como
// automática: o dono revisa e muda na Fundação, e o financeiro recalcula com a categoria nova.
const sem = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const REGRAS_DESPESA = [
  ['outras', /transfer|emprestimo|financiamento|aplicac|resgate|investiment|distribuic|lucros|retirada de socio|adiantamento/],
  ['impostos', /impost|simples|\bdas\b|icms|\biss\b|pis|cofins|irpj|csll|tribut|darf|\bipi\b/],
  ['taxas_cartao', /cartao|maquin|adquir|stone|cielo|getnet|pagseguro|sumup|mercado ?pago|\brede\b|antecipac|tarifa de venda/],
  ['cmv', /mercador|\bcmv\b|custo d[ao]s? (produto|mercadoria|venda)|compra|insumo|materia.?prima|estoque|revenda|fornecedor de produto/],
];
const REGRAS_RECEITA = [['outras', /transfer|emprestimo|financiamento|rendiment|juros|resgate|aporte|reembolso|devoluc|estorno|aplicac/]];

export function classificarContaErp(conta) {
  const partes = String(conta).split(' · ');
  const lado = sem(partes[1]);
  const nome = sem(partes.slice(2).join(' '));
  if (lado.startsWith('receita')) return (REGRAS_RECEITA.find(([, re]) => re.test(nome)) || ['faturamento'])[0];
  return (REGRAS_DESPESA.find(([, re]) => re.test(nome)) || ['custo_fixo'])[0];
}

// ---------- Fotos do dia (lidas do ERP a cada leitura) ----------
// Caixa: soma do saldo de cada conta bancária fora da lixeira (VHSYS GET /saldo-bancos, campo "saldo" =
// entradas − saídas com o saldo inicial). Conta sem movimentação vem com saldo null e fica fora da soma.
export function caixaDosSaldos(contas = []) {
  const ativas = contas.filter((c) => !sim(c.lixeira));
  const comSaldo = ativas.filter((c) => num(c.saldo) !== null);
  return {
    valor: round2(comSaldo.reduce((t, c) => t + num(c.saldo), 0)),
    contas: comSaldo.map((c) => ({ nome: String(c.nome_banco_cad || '').slice(0, 80), saldo: num(c.saldo) })),
    semMovimento: ativas.length - comSaldo.length,
  };
}

// Inadimplência: dos títulos a receber que venceram nos últimos 12 meses (até ontem), quanto segue em aberto.
// Percentual = em aberto ÷ total vencido no período. Título pago em parte conta só o que falta.
export function inadimplenciaVhsys(receitas = [], hoje = new Date(), dias = 365) {
  const ate = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate())).toISOString().slice(0, 10);
  const de = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate() - dias)).toISOString().slice(0, 10);
  let total = 0;
  let aberto = 0;
  let titulos = 0;
  for (const r of receitas) {
    if (sim(r.lixeira)) continue;
    const venc = dia(r.vencimento_rec);
    const valor = num(r.valor_rec);
    if (!venc || valor === null || venc < de || venc >= ate) continue;
    total += Math.abs(valor);
    if (!sim(r.liquidado_rec)) {
      const falta = Math.max(0, Math.abs(valor) - Math.abs(num(r.valor_pago) || 0));
      if (falta > 0) {
        aberto += falta;
        titulos += 1;
      }
    }
  }
  if (!total) return null;
  return { valor: round2(aberto), percentual: Math.round((aberto / total) * 1000) / 10, titulos, totalVencido: round2(total), de, ate };
}
