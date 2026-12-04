// Trilha de auditoria imutável (RNF-06). Grava quem fez o quê, quando, com o antes e o depois.
// O banco nega alteração e exclusão desta tabela (gatilho audit_log_no_change).
import { db, json } from './db.js';

export async function audit({ orgId, actorType = 'pessoa', actorId = null, actorLabel = '', action, entity, entityId = null, before = null, after = null }) {
  try {
    await db.run(
      `INSERT INTO audit_log (org_id, actor_type, actor_id, actor_label, action, entity, entity_id, before, after)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [orgId, actorType, actorId, actorLabel, action, entity, entityId === null ? null : String(entityId), before === null ? null : json(before), after === null ? null : json(after)],
    );
  } catch (err) {
    // A auditoria nunca derruba a operação principal, mas a falha fica visível no log do servidor.
    console.error('[auditoria] falha ao registrar', action, entity, err.message);
  }
}
