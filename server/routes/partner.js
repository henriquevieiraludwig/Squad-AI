import { uniqueSlug, accessUrlFor } from '../orgs.js';
import { nomeEmUso, MSG_NOME_REPETIDO } from '../empresas.js';
// Console do parceiro (white label) e console da plataforma (PENN App).
import { db, json } from '../db.js';
import { ROLES, falta2faAdmin } from '../auth.js';
import { mergeBrand, mergeSettings, publicBrand, invalidatePartnerCache, partnerOAuth, DEFAULT_LIMITS } from '../brand.js';
import { usageSummary } from '../usage.js';
import { createToken, sendTemplate } from './auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { cleanModules } from '../../shared/planos.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|localhost)$/;
const SLUG_RE = /^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/;
const DAY = 86_400_000;
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);

// Parceiro alvo: "me" (o do usuário) ou um id (só a plataforma acessa outros parceiros).
async function targetPartner(req, res) {
  if (!req.user) {
    res.status(401).json({ error: 'Sua sessão expirou. Entre novamente.' });
    return null;
  }
  if (!req.user.isPartnerAdmin) {
    res.status(403).json({ error: 'Esta área é da equipe do parceiro.' });
    return null;
  }
  if (falta2faAdmin(req, res)) return null;
  const pid = req.params.pid === 'me' ? req.user.partnerId : Number(req.params.pid);
  if (pid !== req.user.partnerId && !req.user.isPlatformAdmin) {
    res.status(403).json({ error: 'Você não tem acesso a este parceiro.' });
    return null;
  }
  const p = await db.get('SELECT * FROM partners WHERE id = $1', [pid]);
  if (!p) res.status(404).json({ error: 'Parceiro não encontrado.' });
  return p;
}

// Ação do console: no log do cliente aparece só "EC11" (ou o parceiro), sem a pessoa, como na matriz de acessos;
// no log da própria empresa de quem fez fica o espelho com o nome, para a EC11 saber quem mudou ou excluiu um cliente.
async function auditConsole(req, p, org, { action, before = null, after = null }) {
  await audit({ orgId: org.id, actorId: null, actorLabel: p.is_default ? 'EC11' : p.name, action, entity: 'organizacao', entityId: org.id, before, after });
  await audit({ orgId: req.user.orgId ?? null, actorId: req.user.id, actorLabel: req.user.name, action: `${action}: ${org.name}`, entity: 'organizacao', entityId: org.id, before, after });
}

function requirePlatform(req, res, next) {
  if (!req.user?.isPlatformAdmin) return res.status(403).json({ error: 'Esta área é da equipe da plataforma.' });
  if (falta2faAdmin(req, res)) return;
  next();
}

function cleanLimits(input = {}) {
  const out = {};
  if (input.modules !== undefined) {
    const mods = cleanModules(input.modules);
    if (!mods) throw Object.assign(new Error('Módulos inválidos.'), { status: 400 });
    out.modules = mods;
  }
  for (const k of Object.keys(DEFAULT_LIMITS)) {
    if (k === 'modules') continue;
    if (input[k] === undefined || input[k] === '' || input[k] === null) continue;
    const n = Math.floor(Number(input[k]));
    if (!Number.isFinite(n) || n < 0 || n > 100_000_000) throw Object.assign(new Error(`Limite inválido: ${k}.`), { status: 400 });
    out[k] = n;
  }
  return out;
}

async function partnerView(p) {
  const domains = await db.all('SELECT domain, created_at FROM partner_domains WHERE partner_id = $1 ORDER BY created_at', [p.id]);
  const oauth = partnerOAuth(p);
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    status: p.status,
    isPlatform: p.is_default,
    brand: mergeBrand(p.brand),
    settings: mergeSettings(p.settings),
    domains: domains.map((d) => d.domain),
    // Nunca devolve segredos: só se cada app próprio está configurado.
    oauth: Object.fromEntries(
      ['microsoft', 'google', 'slack'].map((k) => [k, { configured: Boolean(oauth[k]?.clientId), clientId: oauth[k]?.clientId || '', tenant: oauth[k]?.tenant || '', restricted: Boolean(oauth[k]?.restricted) }]),
    ),
    platformHost: (process.env.PUBLIC_URL || '').replace(/^https?:\/\//, '').replace(/\/$/, ''),
  };
}

async function addDomain(partnerId, domain) {
  const d = clean(domain, 253).toLowerCase();
  if (!DOMAIN_RE.test(d)) throw Object.assign(new Error('Domínio inválido. Use algo como app.suaempresa.com.br.'), { status: 400 });
  const taken = await db.get('SELECT partner_id FROM partner_domains WHERE domain = $1', [d]);
  if (taken && taken.partner_id !== partnerId) throw Object.assign(new Error('Este domínio já está em uso por outro parceiro.'), { status: 409 });
  await db.run('INSERT INTO partner_domains (domain, partner_id) VALUES ($1, $2) ON CONFLICT (domain) DO NOTHING', [d, partnerId]);
  invalidatePartnerCache();
  return d;
}

const wrap = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
      throw err;
    }
  });

export function registerPartnerRoutes(app) {
  app.get('/api/brand', (req, res) => res.json({ brand: publicBrand(req.partner) }));

  app.get('/api/partner/:pid', wrap(async (req, res) => {
    const p = await targetPartner(req, res);
    if (p) res.json({ partner: await partnerView(p) });
  }));

  // Marca, domínios e apps OAuth próprios saíram do console (pedido do dono em 06/12/2026): o PENN App usa a
  // marca e as credenciais da plataforma (variáveis do Render).

  // Administrador da plataforma: cria uma empresa vinculada à própria conta, para usar o painel do cliente.
  // Só cria a EC11 (estúdio). Existe uma única EC11: depois dela, outro administrador do parceiro padrão sem
  // empresa recebe 409 e é incluído na equipe por um proprietário.
  const MSG_EC11_EXISTE = 'A EC11 já existe; peça a um proprietário para incluí-lo na equipe.';
  const ec11Existe = async (q = db) => Boolean(await q.get('SELECT 1 FROM organizations WHERE is_studio LIMIT 1'));
  app.post('/api/platform/my-company', wrap(async (req, res) => {
    if (!req.user) return res.status(401).json({ error: 'Sua sessão expirou. Entre novamente.' });
    if (req.user.orgId) {
      if (!req.user.isPlatformAdmin) return res.status(403).json({ error: 'Esta ação é da equipe da plataforma.' });
      return res.status(409).json({ error: 'Sua conta já tem uma empresa vinculada.' });
    }
    if (req.partner?.is_default && (await ec11Existe())) {
      const adm = await db.get('SELECT is_partner_admin FROM users WHERE id = $1', [req.user.id]);
      if (adm?.is_partner_admin) return res.status(409).json({ error: MSG_EC11_EXISTE, code: 'ec11_existe' });
    }
    if (!req.user.isPlatformAdmin) return res.status(403).json({ error: 'Esta ação é da equipe da plataforma.' });
    const name = clean(req.body?.name, 120);
    if (!name) return res.status(400).json({ error: 'Informe o nome da empresa.', fields: { name: 'Obrigatório.' } });
    const repetida = await nomeEmUso(req.user.partnerId, name);
    if (repetida) return res.status(409).json({ error: MSG_NOME_REPETIDO(repetida.name), fields: { name: 'Empresa já cadastrada.' } });
    const criada = await db.tx(async (t) => {
      // Duas implantações ao mesmo tempo: só a primeira cria a EC11.
      if (await ec11Existe(t)) return false;
      // A empresa criada aqui é a EC11 (estúdio): a marca é explícita, nunca deduzida de quem está nela.
      const org = await t.get('INSERT INTO organizations (partner_id, name, slug, is_studio) VALUES ($1, $2, $3, true) RETURNING id', [req.user.partnerId, name, await uniqueSlug(t, req.user.partnerId, name)]);
      await t.run(`UPDATE users SET org_id = $2, role = 'owner' WHERE id = $1`, [req.user.id, org.id]);
      return true;
    });
    if (!criada) return res.status(409).json({ error: MSG_EC11_EXISTE, code: 'ec11_existe' });
    res.status(201).json({ ok: true });
  }));

  // ---------- Clientes do parceiro ----------

  app.get('/api/partner/:pid/clients', wrap(async (req, res) => {
    const p = await targetPartner(req, res);
    if (!p) return;
    const orgs = await db.all(
      `SELECT o.id, o.name, o.slug, o.status, o.limits, o.created_at,
              (SELECT COUNT(*)::int FROM users u WHERE u.org_id = o.id) AS members,
              (SELECT COUNT(*)::int FROM agents a WHERE a.org_id = o.id) AS agents,
              (SELECT COUNT(*)::int FROM usage_events e WHERE e.org_id = o.id AND e.created_at >= date_trunc('month', now())) AS messages,
              (SELECT COALESCE(SUM(e.input_tokens + e.output_tokens), 0)::int FROM usage_events e WHERE e.org_id = o.id AND e.created_at >= date_trunc('month', now())) AS tokens,
              (SELECT u.email FROM users u WHERE u.org_id = o.id AND u.role = 'owner' LIMIT 1) AS owner_email,
              (SELECT u.name FROM users u WHERE u.org_id = o.id AND u.role = 'owner' LIMIT 1) AS owner_name,
              (SELECT t.email FROM tokens t WHERE t.org_id = o.id AND t.kind = 'convite' AND t.role = 'owner' AND t.used_at IS NULL LIMIT 1) AS pending_owner
         FROM organizations o WHERE o.partner_id = $1 ORDER BY o.created_at DESC`,
      [p.id],
    );
    const defaults = mergeSettings(p.settings).defaultLimits;
    const base = await accessUrlFor(p, '');
    res.json({
      defaults,
      clients: orgs.map((o) => ({
        id: o.id,
        name: o.name,
        slug: o.slug,
        accessUrl: o.slug ? `${base}${o.slug}` : null,
        status: o.status,
        createdAt: o.created_at,
        members: o.members,
        agents: o.agents,
        messages: o.messages,
        tokens: o.tokens,
        ownerEmail: o.owner_email || o.pending_owner || '',
        ownerName: o.owner_name || '',
        ownerPending: !o.owner_email && Boolean(o.pending_owner),
        limits: { ...defaults, ...o.limits },
        customLimits: o.limits,
      })),
    });
  }));

  app.post('/api/partner/:pid/clients', wrap(async (req, res) => {
    const p = await targetPartner(req, res);
    if (!p) return;
    const name = clean(req.body?.name, 120);
    const ownerEmail = clean(req.body?.ownerEmail).toLowerCase();
    const fields = {};
    if (!name) fields.name = 'Informe o nome da empresa.';
    if (!EMAIL_RE.test(ownerEmail)) fields.ownerEmail = 'Use um e-mail válido.';
    if (Object.keys(fields).length) return res.status(400).json({ error: 'Revise os campos destacados.', fields });
    const repetida = await nomeEmUso(p.id, name);
    if (repetida) return res.status(409).json({ error: MSG_NOME_REPETIDO(repetida.name), fields: { name: 'Empresa já cadastrada.' } });
    if (await db.get('SELECT 1 FROM users WHERE partner_id = $1 AND email = $2', [p.id, ownerEmail])) {
      return res.status(409).json({ error: 'Este e-mail já tem conta neste parceiro.', fields: { ownerEmail: 'Já tem conta.' } });
    }
    const limits = cleanLimits(req.body?.limits);
    const slug = await uniqueSlug(db, p.id, name);
    const org = await db.get('INSERT INTO organizations (partner_id, name, limits, slug) VALUES ($1, $2, $3, $4) RETURNING id', [p.id, name, json(limits), slug]);
    await auditConsole(req, p, { id: org.id, name }, { action: 'cadastrou a empresa pelo console', after: { name, ownerEmail, limits } });
    const raw = await createToken({ kind: 'convite', partnerId: p.id, orgId: org.id, email: ownerEmail, role: 'owner', createdBy: req.user.id, ttlMs: 7 * DAY });
    const accessUrl = await accessUrlFor(p, slug);
    await sendTemplate(p.id, ownerEmail, 'invite', [raw, { orgName: name, inviterName: p.name, roleLabel: ROLES.owner, accessUrl }]);
    res.status(201).json({ id: org.id, slug, accessUrl });
  }));

  app.put('/api/partner/:pid/clients/:orgId', wrap(async (req, res) => {
    const p = await targetPartner(req, res);
    if (!p) return;
    const org = await db.get('SELECT * FROM organizations WHERE id = $1 AND partner_id = $2', [Number(req.params.orgId), p.id]);
    if (!org) return res.status(404).json({ error: 'Cliente não encontrado.' });
    // A EC11 não é cliente: não se suspende nem muda de plano pelo console.
    if (org.is_studio && ((req.body?.status && req.body.status !== org.status) || req.body?.limits)) {
      return res.status(409).json({ error: 'A EC11 é a empresa proprietária da plataforma: não se suspende nem muda de plano pelo console.' });
    }
    const name = req.body?.name !== undefined ? clean(req.body.name, 120) || org.name : org.name;
    const repetida = name !== org.name ? await nomeEmUso(p.id, name, org.id) : null;
    if (repetida) return res.status(409).json({ error: MSG_NOME_REPETIDO(repetida.name), fields: { name: 'Empresa já cadastrada.' } });
    const status = ['ativa', 'suspensa'].includes(req.body?.status) ? req.body.status : org.status;
    const limits = req.body?.limits ? cleanLimits(req.body.limits) : org.limits;
    await db.run('UPDATE organizations SET name = $2, status = $3, limits = $4 WHERE id = $1', [org.id, name, status, json(limits)]);
    await auditConsole(req, p, org, { action: 'alterou a empresa pelo console', before: { name: org.name, status: org.status, limits: org.limits }, after: { name, status, limits } });
    res.json({ ok: true });
  }));

  // Exclusão definitiva (fim de contrato, pedido do cliente): apaga tudo da empresa em cascata.
  app.delete('/api/partner/:pid/clients/:orgId', wrap(async (req, res) => {
    const p = await targetPartner(req, res);
    if (!p) return;
    const org = await db.get('SELECT id, name, is_studio FROM organizations WHERE id = $1 AND partner_id = $2', [Number(req.params.orgId), p.id]);
    if (!org) return res.status(404).json({ error: 'Cliente não encontrado.' });
    if (org.is_studio) return res.status(409).json({ error: 'A EC11 é a empresa proprietária da plataforma e não pode ser excluída pelo console.' });
    if (clean(req.body?.confirm, 120) !== org.name) return res.status(400).json({ error: 'Digite o nome exato da empresa para confirmar a exclusão.', fields: { confirm: 'O nome não confere.' } });
    await db.run('DELETE FROM organizations WHERE id = $1', [org.id]);
    // O log não tem chave estrangeira de empresa: o registro da exclusão sobrevive a ela.
    await auditConsole(req, p, org, { action: 'excluiu a empresa pelo console', before: { name: org.name } });
    res.json({ ok: true });
  }));

  app.get('/api/partner/:pid/clients/:orgId/usage', wrap(async (req, res) => {
    const p = await targetPartner(req, res);
    if (!p) return;
    const org = await db.get('SELECT id FROM organizations WHERE id = $1 AND partner_id = $2', [Number(req.params.orgId), p.id]);
    if (!org) return res.status(404).json({ error: 'Cliente não encontrado.' });
    res.json(await usageSummary(org.id));
  }));

  // ---------- Equipe do parceiro ----------

  app.get('/api/partner/:pid/team', wrap(async (req, res) => {
    const p = await targetPartner(req, res);
    if (!p) return;
    // No parceiro padrão, a equipe da plataforma inclui os proprietários (perfil 'owner' da EC11), marcados.
    const members = (
      await db.all(
        `SELECT u.id, u.name, u.email, u.created_at, u.is_partner_admin,
                (u.role = 'owner' AND COALESCE(o.is_studio, false)) AS proprietario
           FROM users u LEFT JOIN organizations o ON o.id = u.org_id
          WHERE u.partner_id = $1 AND (u.is_partner_admin OR ($2 AND u.role = 'owner' AND COALESCE(o.is_studio, false)))
          ORDER BY u.created_at`,
        [p.id, Boolean(p.is_default)],
      )
    ).map((m) => ({ id: m.id, name: m.name, email: m.email, created_at: m.created_at, partnerAdmin: m.is_partner_admin, proprietario: m.proprietario }));
    const invites = await db.all(
      `SELECT id, email, created_at FROM tokens WHERE partner_id = $1 AND org_id IS NULL AND kind = 'convite' AND used_at IS NULL AND expires_at > now()`,
      [p.id],
    );
    res.json({ members, invites });
  }));

  app.post('/api/partner/:pid/team', wrap(async (req, res) => {
    const p = await targetPartner(req, res);
    if (!p) return;
    // Equipe da plataforma (parceiro padrão): só um proprietário da EC11 convida.
    if (p.is_default && !req.user.isProprietario) return res.status(403).json({ error: 'Só um proprietário da EC11 convida a equipe da plataforma.' });
    const email = clean(req.body?.email).toLowerCase();
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Use um e-mail válido.', fields: { email: 'E-mail inválido.' } });
    if (await db.get('SELECT 1 FROM users WHERE partner_id = $1 AND email = $2', [p.id, email])) return res.status(409).json({ error: 'Este e-mail já tem conta neste parceiro.' });
    const raw = await createToken({ kind: 'convite', partnerId: p.id, email, role: 'partner_admin', createdBy: req.user.id, ttlMs: 7 * DAY });
    await sendTemplate(p.id, email, 'invite', [raw, { orgName: null, inviterName: req.user.name, roleLabel: `equipe do ${p.name}` }]);
    res.status(201).json({ ok: true });
  }));

  // ---------- Plataforma: parceiros ----------

  app.get('/api/platform/partners', requirePlatform, wrap(async (_req, res) => {
    const rows = await db.all(
      `SELECT p.id, p.slug, p.name, p.status, p.is_default, p.created_at,
              (SELECT COUNT(*)::int FROM organizations o WHERE o.partner_id = p.id) AS clients,
              (SELECT COUNT(*)::int FROM usage_events e JOIN organizations o ON o.id = e.org_id WHERE o.partner_id = p.id AND e.created_at >= date_trunc('month', now())) AS messages,
              (SELECT COALESCE(SUM(e.input_tokens + e.output_tokens), 0)::int FROM usage_events e JOIN organizations o ON o.id = e.org_id WHERE o.partner_id = p.id AND e.created_at >= date_trunc('month', now())) AS tokens,
              (SELECT string_agg(d.domain, ', ') FROM partner_domains d WHERE d.partner_id = p.id) AS domains
         FROM partners p ORDER BY p.is_default DESC, p.created_at`,
    );
    res.json({
      partners: rows.map((r) => ({ id: r.id, slug: r.slug, name: r.name, status: r.status, isPlatform: r.is_default, clients: r.clients, messages: r.messages, tokens: r.tokens, domains: r.domains || '', createdAt: r.created_at })),
      subdomainBase: process.env.PARTNER_SUBDOMAIN_BASE || '',
    });
  }));

  app.post('/api/platform/partners', requirePlatform, wrap(async (req, res) => {
    const name = clean(req.body?.name, 60);
    const slug = clean(req.body?.slug, 40).toLowerCase();
    const adminEmail = clean(req.body?.adminEmail).toLowerCase();
    const fields = {};
    if (!name) fields.name = 'Informe o nome da marca.';
    if (!SLUG_RE.test(slug)) fields.slug = 'Use de 3 a 40 letras minúsculas, números ou hífen.';
    if (!EMAIL_RE.test(adminEmail)) fields.adminEmail = 'Use um e-mail válido.';
    if (Object.keys(fields).length) return res.status(400).json({ error: 'Revise os campos destacados.', fields });
    if (await db.get('SELECT 1 FROM partners WHERE slug = $1', [slug])) return res.status(409).json({ error: 'Este identificador já existe.', fields: { slug: 'Já em uso.' } });

    const p = await db.get(`INSERT INTO partners (slug, name, brand, settings) VALUES ($1, $2, '{}', $3) RETURNING *`, [
      slug,
      name,
      json({ allowSignup: false }),
    ]);
    const domains = [];
    if (process.env.PARTNER_SUBDOMAIN_BASE) domains.push(await addDomain(p.id, `${slug}.${process.env.PARTNER_SUBDOMAIN_BASE}`));
    if (req.body?.domain) domains.push(await addDomain(p.id, req.body.domain));
    const raw = await createToken({ kind: 'convite', partnerId: p.id, email: adminEmail, role: 'partner_admin', createdBy: req.user.id, ttlMs: 7 * DAY });
    await sendTemplate(p.id, adminEmail, 'invite', [raw, { orgName: null, inviterName: req.partner.name, roleLabel: `equipe do ${name}` }]);
    res.status(201).json({ id: p.id, domains, inviteSent: domains.length > 0 });
  }));

  app.put('/api/platform/partners/:id/status', requirePlatform, wrap(async (req, res) => {
    const status = req.body?.status;
    if (!['ativo', 'suspenso'].includes(status)) return res.status(400).json({ error: 'Status inválido.' });
    const p = await db.get('SELECT is_default FROM partners WHERE id = $1', [Number(req.params.id)]);
    if (!p) return res.status(404).json({ error: 'Parceiro não encontrado.' });
    if (p.is_default) return res.status(400).json({ error: 'A própria plataforma não pode ser suspensa.' });
    await db.run('UPDATE partners SET status = $2 WHERE id = $1', [Number(req.params.id), status]);
    invalidatePartnerCache();
    res.json({ ok: true });
  }));
}
