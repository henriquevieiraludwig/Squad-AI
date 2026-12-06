// Porta "dado nativo": ERPs (VHSYS hoje; STI3 quando a documentação chegar). Converte os registros do ERP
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
  sti3: {
    label: 'STI3',
    pronto: false,
    motivo: 'A integração com o STI3 está preparada, mas falta a documentação da API para ligar. Use a planilha padronizada por enquanto.',
    campos: [],
  },
};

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
