// Estúdio EC11. A EC11 cria, treina e evolui os gestores (instruções, skills, processos, material de treino)
// na própria empresa dela. Cada cliente só recebe os gestores que a EC11 liberar: uma cópia ligada ao modelo
// (agents.template_id), que usa sempre a versão mais nova do modelo. O cliente usa; não treina.
import { db } from './db.js';
import { audit } from './audit.js';
import { FASE1_LIGADA } from '../shared/mvp.js';

// A EC11 é só a empresa marcada com organizations.is_studio. Um administrador da plataforma entrar numa empresa
// não a transforma em estúdio.
const STUDIO_ORGS_SQL = 'SELECT id AS org_id FROM organizations WHERE is_studio';

export async function studioOrgIds() {
  return (await db.all(STUDIO_ORGS_SQL)).map((r) => r.org_id);
}

export async function isStudioOrg(orgId) {
  return (await studioOrgIds()).includes(Number(orgId));
}

// Rotas de treino (criar/editar gestor, contexto, processos, skills, memória): só o proprietário da EC11.
// Os demais perfis da EC11 usam os gestores como num cliente; não treinam nem liberam.
// Com a Fase 1 completa ligada (suíte antiga), o comportamento antigo continua.
export const TREINO_MSG = 'Os gestores são criados e treinados pela EC11. Para pedir um ajuste, fale com a EC11.';
export function requireStudio(req, res, next) {
  if (FASE1_LIGADA || req.user?.isProprietario) return next();
  return res.status(403).json({ error: TREINO_MSG, code: 'treino_ec11' });
}

// Leitura do material de treino (contexto, processos dos gestores, memória dos gestores) na EC11: só o
// proprietário. O colaborador da EC11 usa os gestores como num cliente e não lê o que os treina. No cliente nada
// muda: cada empresa lê o próprio material.
export function requireLeituraDeTreino(req, res, next) {
  if (FASE1_LIGADA || !req.user?.isStudio || req.user.isProprietario) return next();
  return res.status(403).json({ error: 'O material de treino dos gestores é dos proprietários da EC11.', code: 'treino_ec11' });
}

// Modelos que podem ser liberados: os gestores da empresa EC11 (o interlocutor PENN vai para todos).
export async function modelos() {
  const ids = await studioOrgIds();
  if (!ids.length) return [];
  return db.all(
    `SELECT a.id, a.name, a.area, a.gestor, a.status, a.org_id,
            (SELECT COUNT(*)::int FROM agent_skills s WHERE s.agent_id = a.id AND s.active) AS skills
       FROM agents a WHERE a.org_id = ANY($1::int[]) AND a.area <> 'Interlocutor' ORDER BY a.id`,
    [ids],
  );
}

export async function interlocutorModelo() {
  const ids = await studioOrgIds();
  if (!ids.length) return null;
  return db.get("SELECT id FROM agents WHERE org_id = ANY($1::int[]) AND area = 'Interlocutor' ORDER BY id LIMIT 1", [ids]);
}

// Liberados para uma empresa: as cópias ativas ligadas a um modelo.
export async function liberados(orgId) {
  return db.all("SELECT id, template_id, name, status FROM agents WHERE org_id = $1 AND template_id IS NOT NULL AND status <> 'retirado'", [orgId]);
}

// Define exatamente quais modelos a empresa tem. Novo modelo vira cópia; o que sai fica "retirado"
// (o histórico de conversas continua guardado, mas o gestor não responde mais).
export async function definirLiberados(orgId, templateIds, actor) {
  if (await isStudioOrg(orgId)) throw Object.assign(new Error('A empresa da EC11 já tem os modelos; não precisa liberar.'), { status: 400 });
  const validos = new Map((await modelos()).map((m) => [m.id, m]));
  const quer = new Set(templateIds.map(Number).filter((id) => validos.has(id)));
  const atuais = await db.all('SELECT id, template_id, status FROM agents WHERE org_id = $1 AND template_id IS NOT NULL', [orgId]);
  const add = [];
  const rem = [];
  for (const id of quer) {
    const ja = atuais.find((a) => a.template_id === id);
    const m = validos.get(id);
    if (ja) {
      if (ja.status === 'retirado') {
        await db.run("UPDATE agents SET status = 'publicado' WHERE id = $1 AND org_id = $2", [ja.id, orgId]);
        add.push(m.name);
      }
      continue;
    }
    const tpl = await db.get('SELECT name, area, avatar, gestor FROM agents WHERE id = $1', [id]);
    await db.run(
      `INSERT INTO agents (org_id, name, area, role_description, avatar, gestor, template_id, status)
       VALUES ($1, $2, $3, '', $4, $5, $6, 'publicado')`,
      [orgId, tpl.name, tpl.area, tpl.avatar, tpl.gestor, id],
    );
    add.push(m.name);
  }
  for (const a of atuais) {
    if (!quer.has(a.template_id) && a.status !== 'retirado') {
      await db.run("UPDATE agents SET status = 'retirado' WHERE id = $1 AND org_id = $2", [a.id, orgId]);
      rem.push(validos.get(a.template_id)?.name || `modelo ${a.template_id}`);
    }
  }
  if (add.length || rem.length) {
    await audit({ orgId, actorType: 'pessoa', actorId: actor?.id ?? null, actorLabel: 'EC11', action: 'mudou os gestores liberados', entity: 'agent', after: { liberados: add, retirados: rem } });
  }
  return { liberados: add, retirados: rem };
}

// O que o gestor usa para responder: instruções, contexto, processos, ferramentas e skills vêm do modelo da EC11.
export async function fonteDoGestor(agent) {
  if (!agent.template_id) return { roleAgent: agent, knowledgeOrgId: agent.org_id, knowledgeAgentId: agent.id, skillsAgentId: agent.id, toolsAgentId: agent.id };
  const tpl = await db.get('SELECT * FROM agents WHERE id = $1 AND org_id = ANY($2::int[])', [agent.template_id, await studioOrgIds()]);
  if (!tpl) return { roleAgent: agent, knowledgeOrgId: agent.org_id, knowledgeAgentId: agent.id, skillsAgentId: agent.id, toolsAgentId: agent.id };
  return { roleAgent: { ...agent, role_description: tpl.role_description }, knowledgeOrgId: tpl.org_id, knowledgeAgentId: tpl.id, skillsAgentId: tpl.id, toolsAgentId: tpl.id };
}

export async function skillsDe(agentId) {
  return db.all('SELECT id, name, description, instructions, version FROM agent_skills WHERE agent_id = $1 AND active ORDER BY name', [agentId]);
}

// MVP: empresa nova (cadastro pelo site) já começa com os três gerentes da EC11 liberados, se a EC11 existe.
// Não mexe em quem já tem gestores liberados (a EC11 decidiu).
export async function liberarGestoresMvp(orgId) {
  const { GESTORES_MVP } = await import('../shared/mvp.js');
  if (!GESTORES_MVP || (await liberados(orgId)).length) return null;
  const ids = await studioOrgIds();
  if (!ids.length) return null;
  const { garantirGestores } = await import('./agent/gestoresProntos.js');
  await garantirGestores(ids[0]);
  const tpls = await db.all("SELECT id FROM agents WHERE org_id = ANY($1::int[]) AND gestor = ANY($2::text[]) AND status <> 'retirado' ORDER BY id", [ids, GESTORES_MVP]);
  if (!tpls.length) return null;
  return definirLiberados(orgId, tpls.map((t) => t.id), null);
}
