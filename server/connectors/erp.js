// Adaptadores da porta "dado nativo": cada ERP sabe testar as credenciais e ler o mês como lançamentos
// do PENN (a conversão fica em domain/erp.js). As rotas de server/routes/dados.js usam só esta interface.
import { ERPS, vhsysParaLancamentos, omieParaLancamentos, doPeriodo, mesOmie } from '../../domain/erp.js';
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
