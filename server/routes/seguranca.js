// Segurança e LGPD (MVP Onda 1).
// - Verificação em duas etapas (RNF-04): cada pessoa ativa no próprio aplicativo autenticador.
// - LGPD: exportar os próprios dados, exportar os dados da empresa, anonimizar uma pessoa e pedir a exclusão da empresa.
// Segredos nunca saem: senha, segredo do autenticador, credenciais de integração e tokens ficam fora da exportação.
import { db } from '../db.js';
import { requireAuth, requireOrg, verifyPassword, destroyUserSessions, usarCodigoTotp, rateLimit } from '../auth.js';
import { eventoSeguranca, hashCurto } from '../security.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { encrypt, decrypt } from '../crypto.js';
import { novoSegredo, otpauth } from '../totp.js';

const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const PRAZO_DIAS = 15; // LGPD, art. 19, II: resposta em até 15 dias.

// Tabelas da empresa na exportação, com as colunas sigilosas retiradas.
const TABELAS = {
  agents: [],
  knowledge_docs: [],
  processes: [],
  integrations: ['credentials_enc', 'webhook_key', 'webhook_secret'],
  conversations: [],
  action_runs: [],
  agent_memories: [],
  agent_schedules: [],
  tasks: [],
  directives: [],
  penn_fragments: [],
  data_sources: [],
  account_map: [],
  data_loads: [],
  entries: [],
  data_pending: [],
  councils: [],
  audit_log: [],
  lgpd_requests: [],
  legal_acceptances: [],
  consent_records: [],
};
const PESSOA = 'id, name, email, role, job_title, area, superior_id, created_at, email_verified_at, anonymized_at';
const sem = (rows, cols) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !cols.includes(k))));

async function colunasDe(tabela) {
  const rows = await db.all('SELECT column_name FROM information_schema.columns WHERE table_name = $1', [tabela]);
  return new Set(rows.map((r) => r.column_name));
}

export function registerSegurancaRoutes(app) {
  // ---------- Duas etapas ----------
  // Limite de tentativas por pessoa: 6 dígitos não resistem a tentativa e erro sem limite.
  app.use('/api/auth/2fa', (req, res, next) => {
    if (req.method !== 'POST') return next();
    const quem = req.cookies?.penn_session || req.cookies?.squadai_session || req.ip;
    if (!rateLimit({ key: `2fa:${hashCurto(quem)}`, max: 10, windowMs: 15 * 60_000 })) return res.status(429).json({ error: 'Muitas tentativas seguidas. Aguarde 15 minutos.' });
    next();
  });
  app.post('/api/auth/2fa/setup', requireAuth, h(async (req, res) => {
    const u = await db.get('SELECT totp_enabled_at FROM users WHERE id = $1', [req.user.id]);
    if (u.totp_enabled_at) return res.status(400).json({ error: 'A verificação em duas etapas já está ativa.' });
    const segredo = novoSegredo();
    await db.run('UPDATE users SET totp_secret_enc = $2 WHERE id = $1', [req.user.id, encrypt(segredo)]);
    // O segredo vai só para a tela da própria pessoa, para ela cadastrar no aplicativo.
    res.json({ secret: segredo, otpauth: otpauth(segredo, req.user.email) });
  }));

  app.post('/api/auth/2fa/enable', requireAuth, h(async (req, res) => {
    const u = await db.get('SELECT totp_secret_enc, totp_enabled_at FROM users WHERE id = $1', [req.user.id]);
    if (u.totp_enabled_at) return res.status(400).json({ error: 'A verificação em duas etapas já está ativa.' });
    if (!u.totp_secret_enc) return res.status(400).json({ error: 'Comece pelo passo de cadastrar o aplicativo.' });
    if (!(await usarCodigoTotp(req.user.id, decrypt(u.totp_secret_enc), req.body?.code))) return res.status(400).json({ error: 'Código incorreto. Confira o aplicativo e digite os 6 dígitos de agora.' });
    await db.run('UPDATE users SET totp_enabled_at = now() WHERE id = $1', [req.user.id]);
    if (req.user.orgId) await audit({ ...actor(req), action: 'ativou a verificação em duas etapas', entity: 'pessoa', entityId: req.user.id });
    res.json({ ok: true });
  }));

  app.post('/api/auth/2fa/disable', requireAuth, h(async (req, res) => {
    const u = await db.get('SELECT password_hash, totp_secret_enc, totp_enabled_at FROM users WHERE id = $1', [req.user.id]);
    if (!u.totp_enabled_at) return res.status(400).json({ error: 'A verificação em duas etapas não está ativa.' });
    if (!(await verifyPassword(String(req.body?.password || ''), u.password_hash))) return res.status(400).json({ error: 'Senha incorreta.' });
    if (!(await usarCodigoTotp(req.user.id, decrypt(u.totp_secret_enc), req.body?.code))) {
      eventoSeguranca(req, '2fa_falhou', { usuario: hashCurto(req.user.id) });
      return res.status(400).json({ error: 'Código incorreto.' });
    }
    await db.run('UPDATE users SET totp_enabled_at = NULL, totp_secret_enc = NULL, totp_last_step = NULL WHERE id = $1', [req.user.id]);
    if (req.user.orgId) await audit({ ...actor(req), action: 'desativou a verificação em duas etapas', entity: 'pessoa', entityId: req.user.id });
    res.json({ ok: true });
  }));

  // ---------- LGPD: titular ----------
  app.get('/api/lgpd/me', requireOrg(), h(async (req, res) => {
    const id = req.user.id;
    const org = req.user.orgId;
    const [perfil, tarefas, diretrizes, auditoria, aceites, consentimentos, pedidos] = await Promise.all([
      db.get(`SELECT ${PESSOA} FROM users WHERE id = $1 AND org_id = $2`, [id, org]),
      db.all('SELECT * FROM tasks WHERE org_id = $1 AND (responsible_id = $2 OR created_by = $2) ORDER BY id', [org, id]),
      db.all('SELECT * FROM directives WHERE org_id = $1 AND created_by = $2 ORDER BY id', [org, id]),
      db.all("SELECT * FROM audit_log WHERE org_id = $1 AND actor_type = 'pessoa' AND actor_id = $2 ORDER BY id", [org, id]),
      db.all('SELECT document, version, context, accepted_at FROM legal_acceptances WHERE user_id = $1 ORDER BY id', [id]),
      db.all('SELECT version, choices, created_at FROM consent_records WHERE user_id = $1 ORDER BY id', [id]),
      db.all('SELECT id, kind, status, detail, response, due_at, created_at, done_at FROM lgpd_requests WHERE org_id = $1 AND subject_user_id = $2 ORDER BY id', [org, id]),
    ]);
    await audit({ ...actor(req), action: 'exportou os próprios dados (LGPD)', entity: 'pessoa', entityId: id });
    res.setHeader('Content-Disposition', 'attachment; filename="meus-dados-penn.json"');
    res.json({ geradoEm: new Date().toISOString(), titular: perfil, tarefas, diretrizes, auditoria, aceites, consentimentos, pedidos });
  }));

  // ---------- LGPD: empresa (dono e administrador) ----------
  app.get('/api/lgpd/export', requireOrg('auditoria'), h(async (req, res) => {
    const org = req.user.orgId;
    const out = {
      geradoEm: new Date().toISOString(),
      empresa: await db.get('SELECT id, name, slug, status, created_at, business_hours FROM organizations WHERE id = $1', [org]),
      pessoas: await db.all(`SELECT ${PESSOA} FROM users WHERE org_id = $1 ORDER BY id`, [org]),
    };
    for (const [t, ocultas] of Object.entries(TABELAS)) {
      const cols = await colunasDe(t);
      if (!cols.has('org_id')) continue;
      out[t] = sem(await db.all(`SELECT * FROM ${t} WHERE org_id = $1 ORDER BY 1`, [org]), ocultas);
    }
    out.messages = await db.all('SELECT m.* FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.org_id = $1 ORDER BY m.id', [org]);
    await audit({ ...actor(req), action: 'exportou os dados da empresa (LGPD)', entity: 'empresa', entityId: org });
    res.setHeader('Content-Disposition', 'attachment; filename="dados-da-empresa-penn.json"');
    res.json(out);
  }));

  // Anonimizar uma pessoa que saiu: some nome e e-mail, a sessão cai, o histórico (tarefas, auditoria) fica sem identificar.
  app.post('/api/lgpd/anonymize/:id', requireOrg('equipe'), h(async (req, res) => {
    const id = Number(req.params.id);
    const p = await db.get('SELECT id, name, role, anonymized_at FROM users WHERE id = $1 AND org_id = $2', [id, req.user.orgId]);
    if (!p) return res.status(404).json({ error: 'Pessoa não encontrada.' });
    if (p.id === req.user.id) return res.status(400).json({ error: 'Você não pode anonimizar a si mesmo. Peça a exclusão da conta da empresa.' });
    if (p.role === 'owner') return res.status(400).json({ error: 'O dono da conta não pode ser anonimizado. Transfira a propriedade antes.' });
    if (p.anonymized_at) return res.status(400).json({ error: 'Esta pessoa já foi anonimizada.' });
    if (String(req.body?.confirm || '') !== 'ANONIMIZAR') return res.status(400).json({ error: 'Para confirmar, digite ANONIMIZAR.' });
    await db.run(
      `UPDATE users SET name = 'Pessoa removida', email = $3, password_hash = '!', totp_secret_enc = NULL, totp_enabled_at = NULL, anonymized_at = now()
       WHERE id = $1 AND org_id = $2`,
      [id, req.user.orgId, `removida-${id}@anonimo.invalid`],
    );
    await destroyUserSessions(id);
    await db.run("INSERT INTO lgpd_requests (org_id, kind, subject_user_id, status, requested_by, done_at) VALUES ($1, 'anonimizacao', $2, 'concluida', $3, now())", [req.user.orgId, id, req.user.id]);
    await audit({ ...actor(req), action: 'anonimizou uma pessoa (LGPD)', entity: 'pessoa', entityId: id });
    res.json({ ok: true });
  }));

  // Exclusão da empresa: o pedido fica registrado e a EC11 executa no prazo legal (o log de auditoria não se apaga).
  app.post('/api/lgpd/deletion', requireOrg('auditoria'), h(async (req, res) => {
    if (req.user.role !== 'owner') return res.status(403).json({ error: 'Só o dono da conta pode pedir a exclusão da empresa.' });
    if (String(req.body?.confirm || '') !== 'EXCLUIR') return res.status(400).json({ error: 'Para confirmar, digite EXCLUIR.' });
    const aberto = await db.get("SELECT id FROM lgpd_requests WHERE org_id = $1 AND kind = 'exclusao_empresa' AND status = 'pendente'", [req.user.orgId]);
    if (aberto) return res.status(400).json({ error: 'Já existe um pedido de exclusão em andamento.' });
    const due = new Date(Date.now() + PRAZO_DIAS * 86_400_000);
    const r = await db.get(
      "INSERT INTO lgpd_requests (org_id, kind, reason, due_at, requested_by) VALUES ($1, 'exclusao_empresa', $2, $3, $4) RETURNING id, due_at",
      [req.user.orgId, String(req.body?.reason || '').slice(0, 500), due, req.user.id],
    );
    await audit({ ...actor(req), action: 'pediu a exclusão dos dados da empresa (LGPD)', entity: 'empresa', entityId: req.user.orgId, after: { pedido: r.id, prazo: r.due_at } });
    res.status(201).json({ request: { id: r.id, dueAt: r.due_at, status: 'pendente' } });
  }));

  app.get('/api/lgpd/requests', requireOrg('auditoria'), h(async (req, res) => {
    const rows = await db.all(
      `SELECT r.id, r.kind, r.status, r.detail, r.response, r.due_at, r.created_at, r.done_at, u.name AS subject_name
         FROM lgpd_requests r LEFT JOIN users u ON u.id = r.subject_user_id AND u.org_id = r.org_id
        WHERE r.org_id = $1 ORDER BY (r.status = 'pendente') DESC, r.id DESC`,
      [req.user.orgId],
    );
    res.json({ requests: rows.map((r) => ({ id: r.id, kind: r.kind, status: r.status, detail: r.detail, response: r.response, subjectName: r.subject_name, dueAt: r.due_at, createdAt: r.created_at, doneAt: r.done_at })) });
  }));

  app.post('/api/lgpd/deletion/:id/cancel', requireOrg('auditoria'), h(async (req, res) => {
    if (req.user.role !== 'owner') return res.status(403).json({ error: 'Só o dono da conta pode cancelar o pedido.' });
    const r = await db.get("UPDATE lgpd_requests SET status = 'cancelada', done_at = now() WHERE id = $1 AND org_id = $2 AND kind = 'exclusao_empresa' AND status = 'pendente' RETURNING id", [Number(req.params.id), req.user.orgId]);
    if (!r) return res.status(404).json({ error: 'Pedido não encontrado.' });
    await audit({ ...actor(req), action: 'cancelou o pedido de exclusão (LGPD)', entity: 'empresa', entityId: req.user.orgId });
    res.json({ ok: true });
  }));
}
