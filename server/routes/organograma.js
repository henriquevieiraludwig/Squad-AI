// Organograma da empresa: quadro livre como o fluxograma (blocos em qualquer lugar, ligados por setas).
// É outra forma de preencher o mapa de responsáveis: salvar o organograma grava cargo, área e superiores
// das pessoas ligadas aos blocos (pelas setas "responde a"); mudar a tabela do mapa atualiza o organograma
// (domain/organograma.js).
// Ver: todos da empresa. Editar: quem tem a função Equipe; mudar área e superiores de alguém, só o dono.
// Toda gravação vai para a auditoria.
import { db, json } from '../db.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { superioresDa } from '../superiores.js';
import { escopoDe, ehDonoDoEscopo, pessoaEditavel } from '../escopo.js';
import { normalizar, doMapa, mapaDoOrganograma, aplicarPessoa, OrganogramaError } from '../../domain/organograma.js';

async function pessoasDa(orgId) {
  const [rows, sups] = await Promise.all([
    db.all('SELECT id, name, role, job_title, area, superior_id FROM users WHERE org_id = $1 ORDER BY id', [orgId]),
    superioresDa(orgId),
  ]);
  return rows.map((r) => ({ id: r.id, name: r.name, role: r.role, jobTitle: r.job_title || '', area: r.area || '', superiorIds: sups.get(r.id) || (r.superior_id ? [r.superior_id] : []) }));
}

// O que o organograma muda no mapa de cada pessoa (só quem mudou).
async function mudancasDoMapa(orgId, doc) {
  const atuais = new Map((await pessoasDa(orgId)).map((p) => [p.id, p]));
  const out = [];
  for (const [id, m] of mapaDoOrganograma(doc)) {
    const antes = atuais.get(id);
    if (!antes) continue;
    let superiorIds = m.superiorIds.filter((s) => atuais.has(s));
    // Mesmos superiores em outra ordem: mantém a ordem do mapa (o principal não muda só porque uma seta foi refeita).
    if (superiorIds.length === antes.superiorIds.length && superiorIds.every((s) => antes.superiorIds.includes(s))) superiorIds = antes.superiorIds;
    const depois = { jobTitle: (m.titulo || antes.jobTitle).slice(0, 80), area: (m.area ?? '').slice(0, 60), superiorIds };
    if (depois.jobTitle === antes.jobTitle && depois.area === antes.area && JSON.stringify(depois.superiorIds) === JSON.stringify(antes.superiorIds)) continue;
    out.push({ id, antes, depois });
  }
  return out;
}

// Mesma regra do mapa (PUT /api/people/:id): área e superiores só o dono muda; quem tem Equipe muda o cargo de quem é
// de uma área em que age (ou está abaixo dele), nunca o próprio. O cargo que o desenho gerado preenche num cargo vazio
// ("Dono") não conta como mudança de quem não é dono: o organograma nunca salvo volta igual e não grava esse cargo.
// Devolve { recusa } (mensagem do 403) ou { mudancas } (o que gravar).
async function conferirMapa(req, mudancas) {
  const esc = await escopoDe(req.user);
  if (ehDonoDoEscopo(esc)) return { mudancas };
  const gerado = new Map(doMapa(await pessoasDa(req.user.orgId)).nodes.map((n) => [n.pessoaId, n.titulo]));
  const out = [];
  for (const m of mudancas) {
    const { antes, depois } = m;
    if (depois.area !== antes.area || JSON.stringify(depois.superiorIds) !== JSON.stringify(antes.superiorIds)) return { recusa: 'Só o dono muda área e superiores. Peça ao dono ou desenhe sem mudar quem responde a quem.' };
    if (!antes.jobTitle && depois.jobTitle === gerado.get(m.id)) continue;
    if (!pessoaEditavel(esc, antes)) return { recusa: 'Você só muda o cargo de quem é de uma área em que você age (e não o seu).' };
    out.push(m);
  }
  return { mudancas: out };
}

// Grava no mapa o que o organograma diz de cada pessoa (só quem mudou), com auditoria.
async function gravarMapa(req, mudancas) {
  const orgId = req.user.orgId;
  let mudou = 0;
  const registros = [];
  await db.tx(async (t) => {
    for (const { id, antes, depois } of mudancas) {
      const { superiorIds } = depois;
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
  const row = await db.get('SELECT nodes, edges FROM org_charts WHERE org_id = $1', [orgId]);
  if (!row?.nodes?.length || !row.nodes.some((n) => n.pessoaId === pessoa.pessoaId)) return;
  let doc;
  try {
    doc = normalizar({ nodes: row.nodes, edges: row.edges || [] });
  } catch {
    return;
  }
  const novo = aplicarPessoa(doc, pessoa);
  if (JSON.stringify(novo) !== JSON.stringify(doc)) await db.run('UPDATE org_charts SET nodes = $2, edges = $3, updated_at = now() WHERE org_id = $1', [orgId, json(novo.nodes), json(novo.edges)]);
}

export function registerOrganogramaRoutes(app) {
  app.get('/api/organograma', requireOrg(), h(async (req, res) => {
    const row = await db.get(
      `SELECT c.nodes, c.edges, c.updated_at, u.name AS updated_by_name FROM org_charts c LEFT JOIN users u ON u.id = c.updated_by WHERE c.org_id = $1`,
      [req.user.orgId],
    );
    const pessoas = await pessoasDa(req.user.orgId);
    // Sem desenho salvo, o organograma nasce do mapa de responsáveis (ainda não gravado).
    if (!row?.nodes?.length) return res.json({ ...doMapa(pessoas), salvo: false, updatedAt: null, updatedByName: null });
    let doc;
    try {
      doc = normalizar({ nodes: row.nodes, edges: row.edges || [] });
    } catch {
      doc = { nodes: [], edges: [] };
    }
    // Nome sempre o atual; pessoa que saiu da empresa solta o bloco.
    const nome = new Map(pessoas.map((p) => [p.id, p.name]));
    const nodes = doc.nodes.map((n) => (n.pessoaId && nome.has(n.pessoaId) ? { ...n, nome: nome.get(n.pessoaId) } : n.pessoaId ? { ...n, pessoaId: null } : n));
    res.json({ nodes, edges: doc.edges, salvo: true, updatedAt: row.updated_at, updatedByName: row.updated_by_name });
  }));

  app.put('/api/organograma', requireOrg('equipe'), h(async (req, res) => {
    let doc;
    try {
      doc = normalizar(Array.isArray(req.body?.nodes) && !Array.isArray(req.body?.edges) ? req.body.nodes : { nodes: req.body?.nodes, edges: req.body?.edges });
      const { nodes } = doc;
      // Pessoa ligada a uma caixa precisa ser da empresa.
      const pessoas = [...new Set(nodes.map((n) => n.pessoaId).filter(Boolean))];
      if (pessoas.length) {
        const ok = new Set((await db.all('SELECT id FROM users WHERE org_id = $1 AND id = ANY($2::int[])', [req.user.orgId, pessoas])).map((r) => r.id));
        for (const n of nodes) if (n.pessoaId && !ok.has(n.pessoaId)) n.pessoaId = null;
      }
      mapaDoOrganograma(doc);
    } catch (e) {
      if (e instanceof OrganogramaError) return res.status(400).json({ error: e.message });
      throw e;
    }
    const { recusa, mudancas } = await conferirMapa(req, await mudancasDoMapa(req.user.orgId, doc));
    if (recusa) return res.status(403).json({ error: recusa });
    const antes = await db.get('SELECT nodes FROM org_charts WHERE org_id = $1', [req.user.orgId]);
    await db.run(
      `INSERT INTO org_charts (org_id, nodes, edges, updated_by, updated_at) VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (org_id) DO UPDATE SET nodes = EXCLUDED.nodes, edges = EXCLUDED.edges, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [req.user.orgId, json(doc.nodes), json(doc.edges), req.user.id],
    );
    const pessoasAtualizadas = await gravarMapa(req, mudancas);
    await audit({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name, action: 'desenhou o organograma', entity: 'organograma', entityId: req.user.orgId, before: { caixas: antes?.nodes?.length || 0 }, after: { caixas: doc.nodes.length, setas: doc.edges.length, pessoasAtualizadas } });
    res.json({ ok: true, nodes: doc.nodes, edges: doc.edges, pessoasAtualizadas });
  }));
}
