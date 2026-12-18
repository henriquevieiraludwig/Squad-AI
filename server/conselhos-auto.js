// Abertura automática dos conselhos: no início do mês, o Fiscal do mês anterior (dados fechados) e o Consultivo
// Menor do mês; no início do trimestre, o Consultivo Maior. Idempotente: um conselho por tipo e período.
// Só empresas clientes (o estúdio da EC11 não tem conselhos). A ata continua com as pessoas: participantes,
// discussão e decisões são registrados por elas.
import { db, json } from './db.js';
import { audit } from './audit.js';
import { conselhosDevidos, mesesDoPeriodo, TIPOS_CONSELHO, rotuloPeriodo, diaEmBrasilia } from '../domain/conselho.js';

export const hojeBrasil = () => diaEmBrasilia();

export async function abrirConselhosDevidos(hoje = hojeBrasil()) {
  const devidos = conselhosDevidos(hoje);
  const orgs = await db.all('SELECT id FROM organizations WHERE NOT is_studio ORDER BY id');
  const abertos = [];
  for (const { id: orgId } of orgs) {
    for (const { kind, month } of devidos) {
      const meses = mesesDoPeriodo(kind, month);
      const r = await db.get(
        `INSERT INTO councils (org_id, month, participants, kind)
         SELECT $1, $2, $3, $4
          WHERE NOT EXISTS (SELECT 1 FROM councils WHERE org_id = $1 AND kind = $4 AND month BETWEEN $5 AND $6)
         ON CONFLICT (org_id, kind, month) DO NOTHING RETURNING id`,
        [orgId, month, json([]), kind, meses[0], meses[meses.length - 1]],
      );
      if (!r) continue;
      abertos.push({ orgId, kind, month, id: r.id });
      await audit({ orgId, actorType: 'sistema', actorLabel: 'PENN (abertura automática)', action: `abriu ${TIPOS_CONSELHO[kind].label}`, entity: 'conselho', entityId: r.id, after: { month, kind, periodo: rotuloPeriodo(kind, month), automatico: true } });
    }
  }
  return abertos;
}

let timer = null;
export function startConselhosAuto(intervalMs = 6 * 60 * 60_000) {
  const tick = () => abrirConselhosDevidos().catch((err) => console.error('[conselhos] erro na abertura automática:', err.message));
  timer = setInterval(tick, intervalMs);
  timer.unref();
  tick();
}
