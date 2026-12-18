// Fila de rascunhos da IA: criar, aprovar, recusar e ajustar (nova versão). As regras ficam em domain/rascunhos.js.
// Cada tipo registra o seu aplicador (o que a aprovação cria de verdade, dentro da mesma transação) e, se aceitar
// ajuste pela IA, o seu ajustador (gera o conteúdo da versão nova). Nada vale antes da aprovação do dono.
import { db, json } from './db.js';
import { audit } from './audit.js';
import { RascunhoError, TIPOS_RASCUNHO, ORIGENS, checarTipo, checarDecisao, checarAjuste, proximaVersao } from '../domain/rascunhos.js';

const aplicadores = new Map();
const ajustadores = new Map();
const conferencias = new Map();

// aplicador: async (t, draft, ctx) => resultado (JSON). t = transação (get/all/run); ctx = { user, auditar }.
// ctx.auditar({ action, entity, entityId, before, after }) grava na auditoria depois do commit (o log é de fora da
// transação). Erro lançado pelo aplicador desfaz a aprovação inteira. Tipo sem aplicador não pode ser aprovado.
export function registrarAplicador(kind, fn) {
  aplicadores.set(checarTipo(kind), fn);
}
// conferência: async (draft, { user }) => void. Roda ANTES da transação da aprovação, para conferências que leem o
// banco fora dela (ex.: RN-01 contra os dados do sistema). Erro impede a aprovação e nada muda.
export function registrarConferencia(kind, fn) {
  conferencias.set(checarTipo(kind), fn);
}
// ajustador: async ({ draft, pedido, user }) => { title?, content }. Roda fora da transação (chama a IA).
export function registrarAjustador(kind, fn) {
  ajustadores.set(checarTipo(kind), fn);
}
export const aceitaAjuste = (kind) => ajustadores.has(kind);

// Trava por empresa, tipo e área (liberada no fim da transação): criar e ajustar não correm em paralelo.
const travarGrupo = (t, orgId, kind, area) => t.get('SELECT pg_advisory_xact_lock(hashtext($1))', [`ai_drafts:${orgId}:${kind}:${area ?? ''}`]);

const ator = (user) => (user ? { actorType: 'pessoa', actorId: user.id, actorLabel: user.name } : { actorType: 'agente', actorId: null, actorLabel: 'PENN' });

export const draftView = (r) => ({
  id: r.id,
  kind: r.kind,
  kindLabel: TIPOS_RASCUNHO[r.kind]?.label || r.kind,
  area: r.area,
  title: r.title,
  content: r.content,
  version: r.version,
  groupId: r.group_id || r.id,
  status: r.status,
  reason: r.reason,
  request: r.request,
  origin: r.origin,
  originId: r.origin_id,
  result: r.result,
  createdBy: r.created_by,
  decidedBy: r.decided_by,
  decidedAt: r.decided_at,
  createdAt: r.created_at,
  aceitaAjuste: ajustadores.has(r.kind),
});

// Grava o rascunho numa transação já aberta (t), sem auditoria: quem chama audita depois do commit. Serve para quem
// precisa criar o rascunho junto com outra gravação atômica (ex.: recomendação de conselho levada ao plano).
export async function inserirRascunho(t, { orgId, kind, area = null, title = '', content = {}, origin = 'ia', originId = null, userId = null, request = null, grupoUnico = false }) {
  checarTipo(kind);
  if (!ORIGENS.includes(origin)) throw new RascunhoError('Origem de rascunho desconhecida.');
  let version = 1;
  let groupId = null;
  if (grupoUnico) {
    // Uma proposta em aberto por tipo e área: a trava serializa pedidos simultâneos (liberada no fim da transação).
    await travarGrupo(t, orgId, kind, area);
    const aberto = await t.get(
      "SELECT * FROM ai_drafts WHERE org_id = $1 AND kind = $2 AND area IS NOT DISTINCT FROM $3 AND status = 'rascunho' ORDER BY id DESC LIMIT 1",
      [orgId, kind, area],
    );
    if (aberto) {
      ({ version, groupId } = proximaVersao(aberto));
      await t.run("UPDATE ai_drafts SET status = 'substituido' WHERE org_id = $1 AND group_id = $2 AND status = 'rascunho'", [orgId, groupId]);
    }
  }
  const r = await t.get(
    `INSERT INTO ai_drafts (org_id, kind, area, title, content, version, group_id, origin, origin_id, created_by, request)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
    [orgId, kind, area, String(title || TIPOS_RASCUNHO[kind].label).slice(0, 200), json(content), version, groupId, origin, originId, userId, request],
  );
  if (!r.group_id) return t.get('UPDATE ai_drafts SET group_id = id WHERE id = $1 AND org_id = $2 RETURNING *', [r.id, orgId]);
  return r;
}

export async function auditarCriacao(row, { userId = null, userName = '' } = {}) {
  const porIa = row.origin === 'ia';
  await audit({ orgId: row.org_id, actorType: porIa ? 'agente' : 'pessoa', actorId: porIa ? null : userId, actorLabel: porIa ? 'PENN' : userName, action: `propôs rascunho: ${TIPOS_RASCUNHO[row.kind].label}`, entity: 'rascunho', entityId: row.id, after: { kind: row.kind, area: row.area, version: row.version, grupo: row.group_id, origem: row.origin } });
}

// Cria um rascunho (versão 1 de um grupo novo). grupoUnico: se já houver rascunho em aberto do mesmo tipo e área,
// a proposta nova vira versão seguinte desse grupo (a anterior fica 'substituido'), para não haver duas propostas
// do mesmo plano em aberto. userId/userName: quem pediu. Na auditoria, origem 'ia' aparece como o PENN (autor do
// conteúdo); 'conselho' e 'dono' aparecem como a pessoa que levou o item para a fila.
export async function criarRascunho({ orgId, kind, area = null, title = '', content = {}, origin = 'ia', originId = null, userId = null, userName = '', request = null, grupoUnico = false }) {
  checarTipo(kind);
  if (!ORIGENS.includes(origin)) throw new RascunhoError('Origem de rascunho desconhecida.');
  const row = await db.tx((t) => inserirRascunho(t, { orgId, kind, area, title, content, origin, originId, userId, request, grupoUnico }));
  await auditarCriacao(row, { userId, userName });
  return row;
}

export async function carregarRascunho(orgId, id) {
  const r = await db.get('SELECT * FROM ai_drafts WHERE id = $1 AND org_id = $2', [Number(id), orgId]);
  if (!r) throw new RascunhoError('Rascunho não encontrado.', 404);
  return r;
}

export async function versoesDoGrupo(orgId, groupId) {
  return db.all('SELECT * FROM ai_drafts WHERE org_id = $1 AND group_id = $2 ORDER BY version DESC', [orgId, groupId]);
}

// Aprovar: só o dono, só a versão em aberto; o aplicador cria os registros oficiais na mesma transação.
export async function aprovarRascunho({ user, id, ehDono }) {
  const d = await carregarRascunho(user.orgId, id);
  checarDecisao(d, { aprovar: true, ehDono });
  const fn = aplicadores.get(d.kind);
  if (!fn) throw new RascunhoError('Este tipo de rascunho ainda não pode ser aplicado.', 409);
  const conferir = conferencias.get(d.kind);
  if (conferir) await conferir(d, { user });
  const pendentes = [];
  const auditar = (e) => pendentes.push(e);
  const row = await db.tx(async (t) => {
    const marcado = await t.get("UPDATE ai_drafts SET status = 'aprovado', decided_by = $3, decided_at = now() WHERE id = $1 AND org_id = $2 AND status = 'rascunho' RETURNING *", [d.id, user.orgId, user.id]);
    if (!marcado) throw new RascunhoError('Este rascunho acabou de ser decidido por outra pessoa.', 409);
    const result = await fn(t, marcado, { user, auditar });
    return t.get('UPDATE ai_drafts SET result = $3 WHERE id = $1 AND org_id = $2 RETURNING *', [d.id, user.orgId, json(result)]);
  });
  for (const e of pendentes) await audit({ orgId: user.orgId, ...ator(user), ...e });
  await audit({ orgId: user.orgId, ...ator(user), action: `aprovou rascunho da IA: ${TIPOS_RASCUNHO[d.kind].label}`, entity: 'rascunho', entityId: d.id, before: { status: 'rascunho' }, after: { status: 'aprovado', version: d.version, resultado: row.result } });
  return row;
}

export async function recusarRascunho({ user, id, motivo, ehDono }) {
  const d = await carregarRascunho(user.orgId, id);
  const { reason } = checarDecisao(d, { aprovar: false, motivo, ehDono });
  const row = await db.get("UPDATE ai_drafts SET status = 'recusado', reason = $3, decided_by = $4, decided_at = now() WHERE id = $1 AND org_id = $2 AND status = 'rascunho' RETURNING *", [d.id, user.orgId, reason, user.id]);
  if (!row) throw new RascunhoError('Este rascunho acabou de ser decidido por outra pessoa.', 409);
  await audit({ orgId: user.orgId, ...ator(user), action: `recusou rascunho da IA: ${TIPOS_RASCUNHO[d.kind].label}`, entity: 'rascunho', entityId: d.id, before: { status: 'rascunho' }, after: { status: 'recusado', motivo: reason, version: d.version } });
  return row;
}

// Ajustar: o ajustador do tipo gera o conteúdo novo (a IA, com o pedido do dono); grava versão nova no grupo e
// marca a anterior como 'substituido'. Se o ajustador falhar, nada muda.
export async function ajustarRascunho({ user, id, pedido, ehDono }) {
  const d = await carregarRascunho(user.orgId, id);
  const p = checarAjuste(d, { pedido, ehDono });
  const fn = ajustadores.get(d.kind);
  if (!fn) throw new RascunhoError('Este tipo de rascunho não aceita ajuste pela IA.');
  const novo = await fn({ draft: d, pedido: p, user });
  const { version, groupId } = proximaVersao(d);
  const row = await db.tx(async (t) => {
    await travarGrupo(t, user.orgId, d.kind, d.area);
    const ok = await t.get("UPDATE ai_drafts SET status = 'substituido' WHERE id = $1 AND org_id = $2 AND status = 'rascunho' RETURNING id", [d.id, user.orgId]);
    if (!ok) throw new RascunhoError('Este rascunho mudou enquanto a IA ajustava. Abra a versão mais nova.', 409);
    return t.get(
      `INSERT INTO ai_drafts (org_id, kind, area, title, content, version, group_id, origin, origin_id, created_by, request)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
      [user.orgId, d.kind, d.area, String(novo.title || d.title).slice(0, 200), json(novo.content), version, groupId, d.origin, d.origin_id, user.id, p],
    );
  });
  await audit({ orgId: user.orgId, ...ator(user), action: `pediu ajuste no rascunho: ${TIPOS_RASCUNHO[d.kind].label}`, entity: 'rascunho', entityId: row.id, before: { id: d.id, version: d.version }, after: { version: row.version, pedido: p } });
  return row;
}

// Último aprovado de um tipo (vigente): diagnóstico e planejamento.
export async function vigente(orgId, kind, area = null) {
  return db.get("SELECT * FROM ai_drafts WHERE org_id = $1 AND kind = $2 AND area IS NOT DISTINCT FROM $3 AND status = 'aprovado' ORDER BY decided_at DESC, id DESC LIMIT 1", [orgId, kind, area]);
}

// Motivos das recusas recentes de um tipo: voltam para a IA na próxima proposta.
export async function recusasRecentes(orgId, kind, area = null, limite = 3) {
  const rows = await db.all("SELECT reason FROM ai_drafts WHERE org_id = $1 AND kind = $2 AND area IS NOT DISTINCT FROM $3 AND status = 'recusado' AND reason IS NOT NULL ORDER BY decided_at DESC LIMIT $4", [orgId, kind, area, limite]);
  return rows.map((r) => r.reason);
}
