// Organograma da empresa: a equipe desenha livremente (caixas, cores, hierarquia, assessoria).
// É outra forma de preencher o mapa de responsáveis: salvar o organograma grava cargo, área e superiores
// das pessoas ligadas às caixas; mudar a tabela do mapa atualiza o organograma (domain/organograma.js).
// Ver: todos da empresa. Editar: quem tem a função Equipe. Toda gravação vai para a auditoria.
import { db, json } from '../db.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { superioresDa } from '../superiores.js';
import { normalizar, doMapa, mapaDoOrganograma, aplicarPessoa, OrganogramaError } from '../../domain/organograma.js';

async function pessoasDa(orgId) {
  const [rows, sups] = await Promise.all([
    db.all('SELECT id, name, role, job_title, area, superior_id FROM users WHERE org_id = $1 ORDER BY id', [orgId]),
    superioresDa(orgId),
  ]);
  return rows.map((r) => ({ id: r.id, name: r.name, role: r.role, jobTitle: r.job_title || '', area: r.area || '', superiorIds: sups.get(r.id) || (r.superior_id ? [r.superior_id] : []) }));
}

// Grava no mapa o que o organograma diz de cada pessoa (só quem mudou), com auditoria.
async function gravarMapa(req, nodes) {
  const orgId = req.user.orgId;
  const atuais = new Map((await pessoasDa(orgId)).map((p) => [p.id, p]));
  const doOrg = mapaDoOrganograma(nodes);
  let mudou = 0;
  const registros = [];
  await db.tx(async (t) => {
    for (const [id, m] of doOrg) {
      const antes = atuais.get(id);
      if (!antes) continue;
      const superiorIds = m.superiorIds.filter((s) => atuais.has(s));
      const depois = { jobTitle: (m.titulo || antes.jobTitle).slice(0, 80), area: (m.area ?? '').slice(0, 60), superiorIds };
      if (depois.jobTitle === antes.jobTitle && depois.area === antes.area && JSON.stringify(depois.superiorIds) === JSON.stringify(antes.superiorIds)) continue;
      mudou += 1;
      await t.run('UPDATE users SET job_title = $2, area = $3, superior_id = $4 WHERE id = $1 AND org_id = $5', [id, depois.jobTitle, depois.area, superiorIds[0] || null, orgId]);
      await t.run('DELETE FROM user_superiors WHERE user_id = $1', [id]);
      for (const [i, s] of superiorIds.entries()) await t.run('INSERT INTO user_superiors (org_id, user_id, superior_id, position) VALUES ($1, $2, $3, $4)', [orgId, id, s, i]);
      registros.push({ orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name, action: 'mapa_responsaveis_alterado', entity: 'user', entityId: id, before: { job_title: antes.jobTitle, area: antes.area, superior_ids: antes.superiorIds }, after: { job_title: depois.jobTitle, area: depois.area, superior_ids: superiorIds, origem: 'organograma' } });
    }
  });
  // Auditoria fora da transação (a mesma conexão não pode esperar por ela mesma).
  for (const r of registros) await audit(r);
  return mudou;
}

// Mudança na tabela do mapa chega ao organograma salvo (cargo, área e superior principal).
export async function sincronizarOrganograma(orgId, pessoa) {
  const row = await db.get('SELECT nodes FROM org_charts WHERE org_id = $1', [orgId]);
  if (!row?.nodes?.length || !row.nodes.some((n) => n.pessoaId === pessoa.pessoaId)) return;
  const novo = aplicarPessoa(row.nodes, pessoa);
  if (JSON.stringify(novo) !== JSON.stringify(row.nodes)) await db.run('UPDATE org_charts SET nodes = $2, updated_at = now() WHERE org_id = $1', [orgId, json(novo)]);
}

export function registerOrganogramaRoutes(app) {
  app.get('/api/organograma', requireOrg(), h(async (req, res) => {
    const row = await db.get(
      `SELECT c.nodes, c.updated_at, u.name AS updated_by_name FROM org_charts c LEFT JOIN users u ON u.id = c.updated_by WHERE c.org_id = $1`,
      [req.user.orgId],
    );
    const pessoas = await pessoasDa(req.user.orgId);
    // Sem desenho salvo, o organograma nasce do mapa de responsáveis (ainda não gravado).
    if (!row?.nodes?.length) return res.json({ nodes: doMapa(pessoas), salvo: false, updatedAt: null, updatedByName: null });
    const nome = new Map(pessoas.map((p) => [p.id, p.name]));
    const nodes = row.nodes.map((n) => (n.pessoaId && nome.has(n.pessoaId) ? { ...n, nome: nome.get(n.pessoaId) } : n.pessoaId ? { ...n, pessoaId: null } : n));
    res.json({ nodes, salvo: true, updatedAt: row.updated_at, updatedByName: row.updated_by_name });
  }));

  app.put('/api/organograma', requireOrg('equipe'), h(async (req, res) => {
    let nodes;
    try {
      nodes = normalizar(req.body?.nodes);
      // Pessoa ligada a uma caixa precisa ser da empresa.
      const pessoas = [...new Set(nodes.map((n) => n.pessoaId).filter(Boolean))];
      if (pessoas.length) {
        const ok = new Set((await db.all('SELECT id FROM users WHERE org_id = $1 AND id = ANY($2::int[])', [req.user.orgId, pessoas])).map((r) => r.id));
        for (const n of nodes) if (n.pessoaId && !ok.has(n.pessoaId)) n.pessoaId = null;
      }
      mapaDoOrganograma(nodes);
    } catch (e) {
      if (e instanceof OrganogramaError) return res.status(400).json({ error: e.message });
      throw e;
    }
    const antes = await db.get('SELECT nodes FROM org_charts WHERE org_id = $1', [req.user.orgId]);
    await db.run(
      `INSERT INTO org_charts (org_id, nodes, updated_by, updated_at) VALUES ($1, $2, $3, now())
       ON CONFLICT (org_id) DO UPDATE SET nodes = EXCLUDED.nodes, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [req.user.orgId, json(nodes), req.user.id],
    );
    const pessoasAtualizadas = await gravarMapa(req, nodes);
    await audit({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name, action: 'desenhou o organograma', entity: 'organograma', entityId: req.user.orgId, before: { caixas: antes?.nodes?.length || 0 }, after: { caixas: nodes.length, pessoasAtualizadas } });
    res.json({ ok: true, nodes, pessoasAtualizadas });
  }));
}
