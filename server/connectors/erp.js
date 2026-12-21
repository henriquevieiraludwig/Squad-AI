// Adaptadores da porta "dado nativo": cada ERP sabe testar as credenciais e ler o mês como lançamentos
// do PENN (a conversão fica em domain/erp.js). As rotas de server/routes/dados.js usam só esta interface.
import { ERPS, vhsysParaLancamentos, omieParaLancamentos, doPeriodo, mesOmie, caixaDosSaldos, inadimplenciaVhsys } from '../../domain/erp.js';
import { comercialVhsys, estoqueVhsys, kpisComercial } from '../../domain/erpVendas.js';
import * as vhsys from './vhsys.js';
import * as omie from './omie.js';

export const ERRO_ERP = [vhsys.VhsysError, omie.OmieError];
export const ehErroErp = (err) => ERRO_ERP.some((C) => err instanceof C);

// onRenovar(cred): grava as credenciais novas na hora (o Omie descarta o refresh token antigo).
export const ADAPTADORES = {
  vhsys: {
    async testar(cred) {
      await vhsys.testarConexao(cred);
      return cred;
    },
    async ler(cred, { period, regime }) {
      const lido = await vhsys.lerFinanceiro(cred);
      const { lancamentos, ignorados } = vhsysParaLancamentos({ receitas: lido.receitas, despesas: lido.despesas, regime });
      return { lancamentos: doPeriodo(lancamentos, period), ignorados, completo: lido.completo };
    },
    // O VHSYS devolve todos os títulos de uma vez: uma leitura serve para todos os meses.
    async lerTudo(cred, { regime }) {
      const lido = await vhsys.lerFinanceiro(cred);
      const { lancamentos, ignorados } = vhsysParaLancamentos({ receitas: lido.receitas, despesas: lido.despesas, regime });
      return { lancamentos, ignorados, completo: lido.completo, receitas: lido.receitas };
    },
    // Fotos do dia: caixa (saldo das contas) e inadimplência (dos títulos a receber já lidos).
    async fotos(cred, { receitas, hoje }) {
      const fotos = {};
      const inad = receitas ? inadimplenciaVhsys(receitas, hoje) : null;
      if (inad) fotos.inadimplencia = { valor: inad.valor, percentual: inad.percentual, detalhe: inad };
      try {
        const caixa = caixaDosSaldos(await vhsys.lerSaldos(cred));
        if (caixa.contas.length) fotos.caixa = { valor: caixa.valor, percentual: null, detalhe: caixa };
      } catch (err) {
        fotos.erroCaixa = err.message; // o saldo falhar não derruba a leitura dos títulos
      }
      // Vendas (pedidos e orçamentos) e estoque (produtos): cada um falha sozinho, sem derrubar o resto.
      try {
        const desde = new Date(Date.UTC(hoje.getUTCFullYear() - 1, hoje.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
        const v = await vhsys.lerVendas(cred, { desde });
        const foto = comercialVhsys({ pedidos: v.pedidos, orcamentos: v.orcamentos, hoje });
        const mes = foto.janela.at(-1);
        const k = kpisComercial(foto, mes);
        fotos.comercial = { valor: k.vendas, percentual: k.conversao, detalhe: { ...foto, completo: v.completo } };
      } catch (err) {
        fotos.erroComercial = err.message;
      }
      try {
        const p = await vhsys.lerProdutos(cred);
        const foto = estoqueVhsys(p.produtos);
        if (foto.ativos) fotos.estoque = { valor: foto.valorCusto, percentual: foto.ruptura, detalhe: { ...foto, completo: p.completo } };
      } catch (err) {
        fotos.erroEstoque = err.message;
      }
      return fotos;
    },
  },
  omie: {
    async testar(cred, onRenovar) {
      const s = omie.sessaoOmie(cred, onRenovar);
      await omie.testarConexao(s);
      return s.credenciais();
    },
    async ler(cred, { period, regime }, onRenovar) {
      const s = omie.sessaoOmie(cred, onRenovar);
      const lido = await omie.lerFinanceiro(s, { ...mesOmie(period), regime });
      const { lancamentos, ignorados } = omieParaLancamentos({ ...lido, regime });
      return { lancamentos: doPeriodo(lancamentos, period), ignorados, completo: lido.completo };
    },
  },
};

// A fonte guarda o nome do ERP em data_sources.system.
export const erpDaFonte = (s) => Object.keys(ERPS).find((k) => ERPS[k].label === s.system) || null;
