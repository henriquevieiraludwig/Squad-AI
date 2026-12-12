import { db } from './db.js';

// Superiores de cada pessoa da empresa, na ordem (o primeiro é o principal): Map(userId -> [superiorIds]).
export async function superioresDa(orgId) {
  const rows = await db.all('SELECT user_id, superior_id FROM user_superiors WHERE org_id = $1 ORDER BY user_id, position, superior_id', [orgId]);
  const m = new Map();
  for (const r of rows) {
    if (!m.has(r.user_id)) m.set(r.user_id, []);
    m.get(r.user_id).push(r.superior_id);
  }
  return m;
}
