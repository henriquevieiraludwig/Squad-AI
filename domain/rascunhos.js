// Fila de rascunhos da IA (Planejamento Estratégico, planos em cascata e recomendações dos conselhos).
// Princípio inegociável: tudo o que a IA propõe nasce rascunho e só vale depois da aprovação explícita do dono.
// Rascunho tem versão: um ajuste gera versão nova no mesmo grupo e a anterior fica "substituido".
// Recusa exige motivo. Aprovado e recusado não mudam mais. Sem dependência de server/.

export class RascunhoError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const TIPOS_RASCUNHO = {
  diagnostico: { id: 'diagnostico', label: 'Diagnóstico' },
  planejamento: { id: 'planejamento', label: 'Planejamento estratégico' },
  plano_geral: { id: 'plano_geral', label: 'Plano de ação geral' },
  plano_setor: { id: 'plano_setor', label: 'Plano de ação do setor' },
  acao: { id: 'acao', label: 'Ação para o plano' },
};
export const STATUS_RASCUNHO = {
  rascunho: 'Rascunho da IA · aguarda sua aprovação',
  aprovado: 'Aprovado',
  recusado: 'Recusado',
  substituido: 'Substituído por versão nova',
};
export const ORIGENS = ['ia', 'conselho', 'dono'];

const texto = (v, max) => String(v ?? '').trim().slice(0, max);

export function checarTipo(kind) {
  if (!TIPOS_RASCUNHO[kind]) throw new RascunhoError('Tipo de rascunho desconhecido.');
  return kind;
}

// Decisão do dono: só o dono decide, só rascunho em aberto, recusa com motivo.
export function checarDecisao(draft, { aprovar, motivo = '', ehDono }) {
  if (!ehDono) throw new RascunhoError('Só o dono da empresa aprova ou recusa o que a IA propõe.', 403);
  if (!draft) throw new RascunhoError('Rascunho não encontrado.', 404);
  if (draft.status !== 'rascunho') throw new RascunhoError(`Este rascunho já está ${STATUS_RASCUNHO[draft.status]?.toLowerCase() || draft.status} e não muda mais.`, 409);
  const m = texto(motivo, 600);
  if (!aprovar && !m) throw new RascunhoError('Diga por que recusou. O motivo volta para a IA na próxima proposta.');
  return { status: aprovar ? 'aprovado' : 'recusado', reason: aprovar ? null : m };
}

// Ajuste: só o dono pede, só sobre a versão em aberto, com o pedido escrito.
export function checarAjuste(draft, { pedido, ehDono }) {
  if (!ehDono) throw new RascunhoError('Só o dono da empresa pede ajuste nos rascunhos da IA.', 403);
  if (!draft) throw new RascunhoError('Rascunho não encontrado.', 404);
  if (draft.status !== 'rascunho') throw new RascunhoError('Só a versão em aberto do rascunho pode ser ajustada.', 409);
  const p = texto(pedido, 2000);
  if (!p) throw new RascunhoError('Escreva o que a IA deve ajustar.');
  return p;
}

export const proximaVersao = (draft) => ({ version: Number(draft.version || 1) + 1, groupId: draft.group_id || draft.id });

// Texto do modelo -> objeto JSON (aceita cerca de código e texto em volta).
export function extrairJson(textoModelo) {
  const s = String(textoModelo || '');
  const ini = s.indexOf('{');
  const fim = s.lastIndexOf('}');
  if (ini < 0 || fim <= ini) throw new RascunhoError('A IA não devolveu a proposta num formato legível. Tente de novo.', 502);
  try {
    return JSON.parse(s.slice(ini, fim + 1));
  } catch {
    throw new RascunhoError('A IA não devolveu a proposta num formato legível. Tente de novo.', 502);
  }
}
