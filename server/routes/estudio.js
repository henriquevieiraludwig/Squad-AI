// Estúdio EC11: skills dos gestores (só na empresa da EC11), liberação de gestores por empresa e
// mudança de pessoa entre empresas (só para quem administra a plataforma).
import { db } from '../db.js';
import { requireOrg, destroyUserSessions } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { requireStudio, modelos, liberados, definirLiberados, isStudioOrg, studioOrgIds } from '../estudio.js';
import { separarSkills, gerentesDe, DESTINOS } from '../../domain/importarSkills.js';
import { garantirGestores } from '../agent/gestoresProntos.js';
import { partnerBaseUrl } from '../brand.js';
import { estadoDaConfiguracao } from '../billing/stripe.js';
import { CAPACIDADES, PERFIS_CLIENTE, matrizEfetiva, limparMatriz, normalizarPerfil } from '../../shared/permissoes.js';

const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const ROLES_OK = ['owner', 'superior', 'responsavel', 'colaborador'];

function requirePlatform(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sua sessão expirou. Entre novamente.' });
  if (!req.user.isPlatformAdmin) return res.status(403).json({ error: 'Esta área é da equipe da EC11.' });
  next();
}

const skillView = (k) => ({ id: k.id, name: k.name, description: k.description, instructions: k.instructions, active: k.active, version: k.version, updatedAt: k.updated_at });

function lerSkill(body) {
  const name = clean(body?.name, 60);
  const description = clean(body?.description, 300);
  const instructions = String(body?.instructions ?? '').trim().slice(0, 20000);
  const fields = {};
  if (name.length < 3) fields.name = 'Dê um nome curto à skill, como "Análise de margem".';
  if (description.length < 10) fields.description = 'Diga em uma frase quando o gestor deve usar a skill.';
  if (instructions.length < 20) fields.instructions = 'Escreva as instruções: passo a passo, regras e o formato da resposta.';
  return { name, description, instructions, fields };
}

export function registerEstudioRoutes(app) {
  // ---------- Importar skills de um documento (.docx) para os três gerentes ----------
  // Prévia: lista as skills achadas, com a sugestão de gerente. Confirmar: grava (cria ou atualiza pelo nome).
  app.post('/api/estudio/skills/importar', requireOrg('configurar'), requireStudio, h(async (req, res) => {
    const nome = clean(req.body?.fileName, 200);
    if (!/\.docx$/i.test(nome)) return res.status(400).json({ error: 'Envie o documento em .docx.' });
    const buf = Buffer.from(String(req.body?.data || ''), 'base64');
    if (!buf.length || buf.length > 10 * 1024 * 1024) return res.status(400).json({ error: 'Arquivo vazio ou maior que 10 MB.' });
    let texto;
    try {
      const mammoth = await import('mammoth');
      texto = (await (mammoth.default || mammoth).extractRawText({ buffer: buf })).value;
    } catch {
      return res.status(400).json({ error: 'Não consegui ler o documento. Confira se é um .docx válido.' });
    }
    const skills = separarSkills(texto);
    if (!skills.length) return res.status(400).json({ error: 'Nenhuma skill encontrada. Cada skill precisa começar com um título como "1. #Nome da skill".' });
    if (req.body?.previa !== false) {
      return res.json({ previa: true, skills: skills.map(({ indice, nome, descricao, tamanho, cortada, sugestao }) => ({ indice, nome, descricao, tamanho, cortada, sugestao })) });
    }
    const destinos = req.body?.destinos && typeof req.body.destinos === 'object' ? req.body.destinos : {};
    await garantirGestores(req.user.orgId, req.user.id);
    const gerentes = new Map((await db.all('SELECT id, name, gestor FROM agents WHERE org_id = $1 AND gestor = ANY($2::text[])', [req.user.orgId, ['financeiro', 'comercial', 'marketing']])).map((a) => [a.gestor, a]));
    const feito = { criadas: 0, atualizadas: 0, puladas: 0, porGerente: {} };
    await db.tx(async (t) => {
      for (const k of skills) {
        const destino = DESTINOS.includes(destinos[k.indice]) ? destinos[k.indice] : k.sugestao;
        const alvo = gerentesDe(destino).map((g) => gerentes.get(g)).filter(Boolean);
        if (!alvo.length) {
          feito.puladas += 1;
          continue;
        }
        for (const a of alvo) {
          const ja = await t.get('SELECT id FROM agent_skills WHERE agent_id = $1 AND lower(name) = lower($2)', [a.id, k.nome]);
          if (ja) {
            await t.run('UPDATE agent_skills SET description = $2, instructions = $3, version = version + 1, active = true, updated_at = now() WHERE id = $1', [ja.id, k.descricao, k.instrucoes]);
            feito.atualizadas += 1;
          } else {
            await t.run('INSERT INTO agent_skills (org_id, agent_id, name, description, instructions, created_by) VALUES ($1, $2, $3, $4, $5, $6)', [req.user.orgId, a.id, k.nome, k.descricao, k.instrucoes, req.user.id]);
            feito.criadas += 1;
          }
          feito.porGerente[a.name] = (feito.porGerente[a.name] || 0) + 1;
        }
      }
    });
    await audit({ ...actor(req), action: 'importou skills de um documento', entity: 'agent', after: { arquivo: nome, ...feito } });
    res.json({ previa: false, ...feito });
  }));

  // ---------- Skills de um gestor (estúdio) ----------
  const gestorDoEstudio = async (req, res) => {
    const a = await db.get('SELECT id, name FROM agents WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!a) res.status(404).json({ error: 'Gestor não encontrado.' });
    return a;
  };

  app.get('/api/agents/:id/skills', requireOrg('configurar'), requireStudio, h(async (req, res) => {
    const a = await gestorDoEstudio(req, res);
    if (!a) return;
    const rows = await db.all('SELECT * FROM agent_skills WHERE agent_id = $1 AND org_id = $2 ORDER BY name', [a.id, req.user.orgId]);
    res.json({ skills: rows.map(skillView) });
  }));

  app.post('/api/agents/:id/skills', requireOrg('configurar'), requireStudio, h(async (req, res) => {
    const a = await gestorDoEstudio(req, res);
    if (!a) return;
    const k = lerSkill(req.body);
    if (Object.keys(k.fields).length) return res.status(400).json({ error: 'Revise os campos destacados.', fields: k.fields });
    if (await db.get('SELECT 1 FROM agent_skills WHERE agent_id = $1 AND lower(name) = lower($2)', [a.id, k.name])) return res.status(409).json({ error: 'Este gestor já tem uma skill com esse nome.', fields: { name: 'Nome já usado.' } });
    const r = await db.get(
      'INSERT INTO agent_skills (org_id, agent_id, name, description, instructions, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
      [req.user.orgId, a.id, k.name, k.description, k.instructions, req.user.id],
    );
    await audit({ ...actor(req), action: `criou a skill "${k.name}" do gestor ${a.name}`, entity: 'agent', entityId: a.id });
    res.status(201).json({ skill: skillView(r) });
  }));

  app.put('/api/agents/:id/skills/:sid', requireOrg('configurar'), requireStudio, h(async (req, res) => {
    const a = await gestorDoEstudio(req, res);
    if (!a) return;
    const atual = await db.get('SELECT * FROM agent_skills WHERE id = $1 AND agent_id = $2 AND org_id = $3', [Number(req.params.sid), a.id, req.user.orgId]);
    if (!atual) return res.status(404).json({ error: 'Skill não encontrada.' });
    if (req.body && Object.keys(req.body).length === 1 && typeof req.body.active === 'boolean') {
      const r = await db.get('UPDATE agent_skills SET active = $2, updated_at = now() WHERE id = $1 RETURNING *', [atual.id, req.body.active]);
      await audit({ ...actor(req), action: `${req.body.active ? 'ativou' : 'pausou'} a skill "${atual.name}" do gestor ${a.name}`, entity: 'agent', entityId: a.id });
      return res.json({ skill: skillView(r) });
    }
    const k = lerSkill({ ...atual, ...req.body });
    if (Object.keys(k.fields).length) return res.status(400).json({ error: 'Revise os campos destacados.', fields: k.fields });
    const r = await db.get(
      'UPDATE agent_skills SET name = $2, description = $3, instructions = $4, version = version + 1, updated_at = now() WHERE id = $1 RETURNING *',
      [atual.id, k.name, k.description, k.instructions],
    );
    await audit({ ...actor(req), action: `atualizou a skill "${k.name}" do gestor ${a.name} (versão ${r.version})`, entity: 'agent', entityId: a.id, before: { version: atual.version }, after: { version: r.version } });
    res.json({ skill: skillView(r) });
  }));

  app.delete('/api/agents/:id/skills/:sid', requireOrg('configurar'), requireStudio, h(async (req, res) => {
    const a = await gestorDoEstudio(req, res);
    if (!a) return;
    const r = await db.get('DELETE FROM agent_skills WHERE id = $1 AND agent_id = $2 AND org_id = $3 RETURNING name', [Number(req.params.sid), a.id, req.user.orgId]);
    if (!r) return res.status(404).json({ error: 'Skill não encontrada.' });
    await audit({ ...actor(req), action: `apagou a skill "${r.name}" do gestor ${a.name}`, entity: 'agent', entityId: a.id });
    res.json({ ok: true });
  }));

  // ---------- Liberação de gestores por empresa (console da EC11) ----------
  app.get('/api/platform/gestores', requirePlatform, h(async (req, res) => {
    res.json({ modelos: (await modelos()).map((m) => ({ id: m.id, name: m.name, area: m.area, gestor: m.gestor, skills: m.skills })) });
  }));

  app.get('/api/platform/orgs/:orgId/gestores', requirePlatform, h(async (req, res) => {
    const org = await db.get('SELECT id, name FROM organizations WHERE id = $1', [Number(req.params.orgId)]);
    if (!org) return res.status(404).json({ error: 'Empresa não encontrada.' });
    res.json({ org, liberados: (await liberados(org.id)).map((a) => a.template_id) });
  }));

  app.put('/api/platform/orgs/:orgId/gestores', requirePlatform, h(async (req, res) => {
    const org = await db.get('SELECT id FROM organizations WHERE id = $1', [Number(req.params.orgId)]);
    if (!org) return res.status(404).json({ error: 'Empresa não encontrada.' });
    if (!Array.isArray(req.body?.modelos)) return res.status(400).json({ error: 'Envie a lista de gestores.' });
    try {
      const r = await definirLiberados(org.id, req.body.modelos, req.user);
      res.json({ ...r, liberados: (await liberados(org.id)).map((a) => a.template_id) });
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      throw err;
    }
  }));

  // ---------- Matriz de permissões do cliente (console da EC11) ----------
  // O cliente não vê esta matriz nem quem da EC11 mexeu nela: no log dele aparece só "EC11".
  app.get('/api/platform/orgs/:orgId/acessos', requirePlatform, h(async (req, res) => {
    const org = await db.get('SELECT id, name, permissions FROM organizations WHERE id = $1', [Number(req.params.orgId)]);
    if (!org) return res.status(404).json({ error: 'Empresa não encontrada.' });
    const adm = await db.get("SELECT name, email FROM users WHERE org_id = $1 AND role = 'owner' ORDER BY id LIMIT 1", [org.id]);
    res.json({
      org: { id: org.id, name: org.name },
      administrador: adm || null,
      studio: await isStudioOrg(org.id),
      capacidades: CAPACIDADES,
      perfis: PERFIS_CLIENTE,
      matriz: matrizEfetiva(org.permissions),
      personalizada: Boolean(org.permissions),
    });
  }));

  app.put('/api/platform/orgs/:orgId/acessos', requirePlatform, h(async (req, res) => {
    const org = await db.get('SELECT id, permissions FROM organizations WHERE id = $1', [Number(req.params.orgId)]);
    if (!org) return res.status(404).json({ error: 'Empresa não encontrada.' });
    if (await isStudioOrg(org.id)) return res.status(400).json({ error: 'A EC11 usa o padrão de cada perfil; a matriz é só para clientes.' });
    const nova = req.body?.padrao ? null : limparMatriz(req.body?.matriz);
    await db.run('UPDATE organizations SET permissions = $2 WHERE id = $1', [org.id, nova ? JSON.stringify(nova) : null]);
    await audit({ orgId: org.id, actorType: 'pessoa', actorId: null, actorLabel: 'EC11', action: nova ? 'ajustou as permissões dos perfis' : 'voltou as permissões ao padrão', entity: 'organizacao', entityId: org.id, before: { matriz: matrizEfetiva(org.permissions) }, after: { matriz: matrizEfetiva(nova) } });
    res.json({ matriz: matrizEfetiva(nova), personalizada: Boolean(nova) });
  }));

  // ---------- Stripe: o que está ligado (nunca o valor das chaves) ----------
  app.get('/api/platform/stripe', requirePlatform, h(async (req, res) => {
    const eventos = await db.get('SELECT COUNT(*)::int AS n, MAX(recebido_em) AS ultimo FROM stripe_eventos');
    res.json({ ...estadoDaConfiguracao(), webhookUrl: `${await partnerBaseUrl(req.partner)}/api/webhooks/stripe`, eventos: eventos.n, ultimoEvento: eventos.ultimo });
  }));

  // ---------- Plano do cliente (PENN ou Diagnóstico Consultivo) ----------
  // A assinatura pelo site grava o plano sozinha; aqui a EC11 define à mão (venda direta, troca de plano).
  app.put('/api/platform/orgs/:orgId/plano', requirePlatform, h(async (req, res) => {
    const org = await db.get('SELECT id, plano FROM organizations WHERE id = $1 AND partner_id = $2', [Number(req.params.orgId), req.user.partnerId]);
    if (!org || (await isStudioOrg(org.id))) return res.status(404).json({ error: 'Empresa não encontrada.' });
    const plano = req.body?.plano === null || req.body?.plano === '' ? null : req.body?.plano;
    if (plano !== null && !['penn', 'consultivo'].includes(plano)) return res.status(400).json({ error: 'Escolha PENN ou Diagnóstico Consultivo.' });
    await db.run('UPDATE organizations SET plano = $2 WHERE id = $1', [org.id, plano]);
    await audit({ orgId: org.id, actorType: 'pessoa', actorId: null, actorLabel: 'EC11', action: 'definiu o plano da empresa', entity: 'organizacao', entityId: org.id, before: { plano: org.plano }, after: { plano } });
    res.json({ plano });
  }));

  // ---------- Gestão de clientes (menu Clientes no app da EC11) ----------
  app.get('/api/platform/clientes', requirePlatform, h(async (req, res) => {
    const st = await studioOrgIds();
    const rows = await db.all(
      `SELECT o.id, o.name, o.status, o.plano, o.created_at, o.permissions IS NOT NULL AS personalizada,
              (SELECT u.name FROM users u WHERE u.org_id = o.id AND u.role = 'owner' ORDER BY u.id LIMIT 1) AS adm_nome,
              (SELECT u.email FROM users u WHERE u.org_id = o.id AND u.role = 'owner' ORDER BY u.id LIMIT 1) AS adm_email,
              (SELECT t.email FROM tokens t WHERE t.org_id = o.id AND t.kind = 'convite' AND t.role = 'owner' AND t.used_at IS NULL LIMIT 1) AS adm_convite,
              (SELECT COUNT(*)::int FROM users u WHERE u.org_id = o.id) AS pessoas,
              (SELECT string_agg(a.name, ', ' ORDER BY a.name) FROM agents a WHERE a.org_id = o.id AND a.template_id IS NOT NULL AND a.status <> 'retirado') AS gestores
         FROM organizations o WHERE o.partner_id = $1 ORDER BY o.created_at DESC`,
      [req.user.partnerId],
    );
    res.json({
      clientes: rows
        .filter((r) => !st.includes(r.id))
        .map((r) => ({ id: r.id, name: r.name, status: r.status, plano: r.plano || null, createdAt: r.created_at, personalizada: r.personalizada, ownerName: r.adm_nome || '', ownerEmail: r.adm_email || r.adm_convite || '', ownerPending: !r.adm_email && Boolean(r.adm_convite), pessoas: r.pessoas, gestores: r.gestores || '' })),
    });
  }));

  // ---------- Pessoas: procurar e mudar de empresa (console da EC11) ----------
  app.get('/api/platform/users', requirePlatform, h(async (req, res) => {
    const q = `%${clean(req.query.q, 80).toLowerCase()}%`;
    const rows = await db.all(
      `SELECT u.id, u.name, u.email, u.role, u.org_id, o.name AS org_name,
              (SELECT COUNT(*)::int FROM users x WHERE x.org_id = u.org_id) AS org_members
         FROM users u LEFT JOIN organizations o ON o.id = u.org_id
        WHERE u.partner_id = $1 AND u.anonymized_at IS NULL AND (lower(u.name) LIKE $2 OR lower(u.email) LIKE $2)
        ORDER BY u.name LIMIT 30`,
      [req.user.partnerId, q],
    );
    res.json({ users: rows.map((r) => ({ id: r.id, name: r.name, email: r.email, role: r.role, orgId: r.org_id, orgName: r.org_name, orgMembers: r.org_members })) });
  }));

  app.post('/api/platform/users/:id/move', requirePlatform, h(async (req, res) => {
    const u = await db.get('SELECT id, name, email, role, org_id, is_partner_admin FROM users WHERE id = $1 AND partner_id = $2', [Number(req.params.id), req.user.partnerId]);
    if (!u) return res.status(404).json({ error: 'Pessoa não encontrada.' });
    const dest = await db.get('SELECT id, name FROM organizations WHERE id = $1 AND partner_id = $2', [Number(req.body?.orgId), req.user.partnerId]);
    if (!dest) return res.status(400).json({ error: 'Escolha a empresa de destino.' });
    if (u.org_id === dest.id) return res.status(400).json({ error: `${u.name} já está na ${dest.name}.` });
    const destStudio = await isStudioOrg(dest.id);
    // Quem administra a plataforma fica na EC11: numa empresa cliente, ela passaria a ser tratada como estúdio.
    if (u.is_partner_admin && !destStudio) return res.status(400).json({ error: `${u.name} administra a plataforma e fica na EC11.` });
    // Perfil escolhido; sem escolha, colaborador na EC11 (proprietário só quando pedido de forma explícita: é quem
    // mantém a plataforma) e superior no cliente.
    const pedido = normalizarPerfil(req.body?.role);
    const role = ROLES_OK.includes(pedido) ? pedido : destStudio ? 'colaborador' : 'superior';
    const origem = u.org_id ? await db.get('SELECT id, name FROM organizations WHERE id = $1', [u.org_id]) : null;
    // A empresa de origem não pode ficar sem dono se ainda tiver outras pessoas.
    if (origem && u.role === 'owner') {
      const resto = await db.get('SELECT COUNT(*)::int AS n FROM users WHERE org_id = $1 AND id <> $2', [origem.id, u.id]);
      const outroDono = await db.get("SELECT 1 FROM users WHERE org_id = $1 AND id <> $2 AND role = 'owner'", [origem.id, u.id]);
      if (resto.n > 0 && !outroDono) return res.status(400).json({ error: `${u.name} é dono da ${origem.name}, que tem outras pessoas. Passe a propriedade para alguém antes.` });
    }
    await db.run('UPDATE users SET org_id = $2, role = $3, superior_id = NULL WHERE id = $1', [u.id, dest.id, role]);
    // Sai do mapa de responsáveis da empresa de origem (como subordinado e como superior).
    await db.run('DELETE FROM user_superiors WHERE user_id = $1 OR superior_id = $1', [u.id]);
    if (origem) await db.run('UPDATE users SET superior_id = (SELECT s.superior_id FROM user_superiors s WHERE s.user_id = users.id ORDER BY s.position LIMIT 1) WHERE org_id = $1 AND superior_id = $2', [origem.id, u.id]);
    await destroyUserSessions(u.id);
    await audit({ orgId: dest.id, actorType: 'pessoa', actorId: req.user.id, actorLabel: destStudio ? `${req.user.name} (EC11)` : 'EC11', action: `trouxe ${u.name} de outra empresa`, entity: 'pessoa', entityId: u.id, after: { de: origem?.name || null, papel: role } });
    if (origem) await audit({ orgId: origem.id, actorType: 'pessoa', actorId: req.user.id, actorLabel: (await isStudioOrg(origem.id)) ? `${req.user.name} (EC11)` : 'EC11', action: `levou ${u.name} para outra empresa`, entity: 'pessoa', entityId: u.id });
    const vazia = origem ? (await db.get('SELECT COUNT(*)::int AS n FROM users WHERE org_id = $1', [origem.id])).n === 0 : false;
    res.json({ ok: true, origemVazia: vazia ? { id: origem.id, name: origem.name } : null });
  }));

  // Empresas para o destino da mudança.
  app.get('/api/platform/orgs', requirePlatform, h(async (req, res) => {
    const rows = await db.all('SELECT id, name FROM organizations WHERE partner_id = $1 ORDER BY name', [req.user.partnerId]);
    const st = await studioOrgIds();
    res.json({ orgs: rows.map((o) => ({ ...o, isStudio: st.includes(o.id) })) });
  }));
}
