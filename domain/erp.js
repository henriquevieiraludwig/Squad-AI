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
