// Gestor Comercial IA, fase 5.4: consumo do plano e privacidade por contato. Regras puras, testadas.

// Retenção configurável pela empresa: dias sem atividade do contato até a anonimização automática.
// null = enquanto o contrato durar (sai com a exclusão da empresa). Os prazos são opções técnicas; qual usar é
// decisão da empresa com o jurídico dela (o PENN não afirma conformidade).
export const RETENCAO_OPCOES = [null, 90, 180, 365, 730, 1825];

export function limparRetencao(v) {
  if (v === null || v === '' || v === undefined) return { ok: true, dias: null };
  const n = Number(v);
  return RETENCAO_OPCOES.includes(n) ? { ok: true, dias: n } : { ok: false, erro: `Retenção: escolha ${RETENCAO_OPCOES.filter(Boolean).join(', ')} dias ou "enquanto o contrato durar".` };
}

// O contato passou do prazo? retencaoAte (data por contato) vale sobre o prazo da empresa.
export function contatoVencido({ ultimaAtividade, retencaoDias, retencaoAte, anonimizadoEm, agora = new Date() }) {
  if (anonimizadoEm) return false;
  if (retencaoAte) return new Date(`${String(retencaoAte).slice(0, 10)}T23:59:59Z`) < agora;
  if (!retencaoDias || !ultimaAtividade) return false;
  return new Date(ultimaAtividade).getTime() + retencaoDias * 86400000 < agora.getTime();
}

// Consumo de uma cota do mês. estado: ok, perto (80% ou mais), esgotado. limite null = sem limite.
export function cota(usado, limite) {
  const u = Number(usado || 0);
  if (limite === null || limite === undefined || limite >= 1e9) return { usado: u, limite: null, percentual: null, estado: 'ok', resta: null };
  const l = Number(limite);
  const percentual = l > 0 ? Math.round((u / l) * 1000) / 10 : 100;
  return { usado: u, limite: l, percentual, estado: u >= l ? 'esgotado' : percentual >= 80 ? 'perto' : 'ok', resta: Math.max(0, l - u) };
}

export const cotaPermite = (usado, limite) => cota(usado, limite).estado !== 'esgotado';

// Texto que substitui o conteúdo apagado a pedido do titular ou por retenção.
export const REMOVIDO = '[conteúdo removido: exclusão de dados do contato]';
