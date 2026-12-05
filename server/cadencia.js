// Horário comercial que vale para a empresa: o cadastrado, fechado nos dias que as diretrizes mandam.
import { db } from './db.js';
import { horarioEfetivo } from '../domain/cadencia.js';

export async function horarioDaEmpresa(orgId) {
  const [org, dirs] = await Promise.all([
    db.get('SELECT business_hours FROM organizations WHERE id = $1', [orgId]),
    db.all('SELECT text FROM directives WHERE org_id = $1 AND revoked_at IS NULL', [orgId]),
  ]);
  return { cadastrado: org?.business_hours || null, ...horarioEfetivo(org?.business_hours || null, dirs.map((d) => d.text)) };
}
