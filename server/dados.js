// Leitura dos dados da empresa usada pelas rotas e pelos gestores (ferramenta ler_financeiro).
// Sem fonte liberada não sai número (RN-14); todo valor sai com a origem (RN-01).
import { db } from './db.js';
import { PORTAS } from '../domain/cargas.js';
import { leituraDoMes } from '../domain/financeiro.js';

export async function dePara(orgId) {
  const rows = await db.all('SELECT account, category FROM account_map WHERE org_id = $1', [orgId]);
  return Object.fromEntries(rows.map((r) => [r.account, r.category]));
}

export const toLanc = (r) => ({ data: String(r.entry_date instanceof Date ? r.entry_date.toISOString() : r.entry_date).slice(0, 10), conta: r.account, centroCusto: r.cost_center, valor: Number(r.amount), descricao: r.description });

// Trava 1 (RN-14): fonte aprovada com pelo menos uma carga aprovada.
export async function fonteLiberada(orgId) {
  const r = await db.get(
    `SELECT l.id FROM data_loads l JOIN data_sources s ON s.id = l.source_id
     WHERE l.org_id = $1 AND l.status = 'aprovada' AND s.status = 'aprovada' LIMIT 1`,
    [orgId],
  );
  return Boolean(r);
}

// Trava 2 (RN-14): todas as pessoas com cargo e, exceto o dono, com superior imediato.
export async function mapaCompleto(orgId) {
  const people = await db.all(
    `SELECT u.role, u.job_title, COALESCE(u.superior_id, (SELECT s.superior_id FROM user_superiors s WHERE s.user_id = u.id ORDER BY s.position LIMIT 1)) AS superior_id
       FROM users u WHERE u.org_id = $1`,
    [orgId],
  );
  const semCargo = people.filter((p) => !p.job_title).length;
  const semSuperior = people.filter((p) => p.role !== 'owner' && !p.superior_id).length;
  return { ok: people.length > 1 && !semCargo && !semSuperior, pessoas: people.length, semCargo, semSuperior };
}

// Leitura do mês com proveniência. Sem fonte liberada não sai número (RN-14); sem lançamento, só aviso.
export async function leituraFinanceira(orgId, period) {
  if (!(await fonteLiberada(orgId))) return { status: 'sem_fonte', periodo: period, kpis: {}, dre: [], avisos: ['Sem fonte de dados aprovada: nenhum número financeiro é gerado (RN-14).'] };
  const loads = await db.all(
    `SELECT l.id, l.file_name, l.approved_at, s.name AS source_name, s.port, s.system
     FROM data_loads l JOIN data_sources s ON s.id = l.source_id
     WHERE l.org_id = $1 AND l.period = $2 AND l.status = 'aprovada' AND s.status = 'aprovada'
       AND EXISTS (SELECT 1 FROM entries e WHERE e.load_id = l.id AND e.active)
     ORDER BY l.approved_at DESC`,
    [orgId, period],
  );
  if (!loads.length) return { status: 'sem_carga', periodo: period, kpis: {}, dre: [], avisos: [`Nenhuma carga aprovada para ${period}.`] };
  const rows = await db.all(
    `SELECT e.* FROM entries e JOIN data_sources s ON s.id = e.source_id
     WHERE e.org_id = $1 AND e.period = $2 AND e.active AND s.status = 'aprovada'`,
    [orgId, period],
  );
  const fonte = {
    porta: loads[0].port,
    rotulo: PORTAS[loads[0].port]?.label,
    cargas: loads.map((l) => ({ id: l.id, arquivo: l.file_name, fonte: l.source_name, porta: l.port, rotulo: PORTAS[l.port]?.label, sistema: l.system, aprovadaEm: l.approved_at })),
  };
  const r = leituraDoMes({ lancamentos: rows.map(toLanc), dePara: await dePara(orgId), periodo: period, fonte });
  return { status: 'ok', ...r };
}

