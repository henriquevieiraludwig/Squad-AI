// Integrações por pessoa (20/12/2026). Cada pessoa da equipe (colaborador, responsável de área, superior, dono)
// conecta as próprias contas de WhatsApp, Google Workspace e Microsoft 365 e vincula o próprio Telegram ao bot da
// empresa. As ações dos gestores saem da conta de quem pediu. Quem administra as integrações vê que a conexão existe
// (conta mascarada) e pode revogar, mas nunca vê credenciais. Remover a pessoa da equipe apaga as conexões dela.
import { randomBytes, createHash } from 'node:crypto';
import { db } from '../db.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { PROVIDER_BY_ID, PESSOAIS } from '../../shared/catalog.js';
import { connectors, platformReady, getIntegration, saveIntegration, newWebhookIds, disconnect, disconnectRow } from '../connectors/index.js';
import { oauthConfig } from '../brand.js';
import { PUBLIC_URL } from '../connectors/http.js';

const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const CODIGO_TTL_MIN = 15;
const OAUTH_STATE_TTL_MIN = 10;
const emBreve = (id) => Boolean(PROVIDER_BY_ID[id]?.emBreve) || (Boolean(PROVIDER_BY_ID[id]?.comingSoon) && process.env.ENABLE_ALL_INTEGRATIONS !== '1');

// Conta mascarada para quem administra: e-mail vira f***@dominio, números longos mostram só os 4 últimos.
export function mascararConta(label) {
  return String(label || '')
    .replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, '$1***@$2')
    .replace(/\+?\d[\d\s().-]{5,}\d/g, (m) => {
      const d = m.replace(/\D/g, '');
      return `${'*'.repeat(Math.max(0, d.length - 4))}${d.slice(-4)}`;
    });
}

const hashCodigo = (c) => createHash('sha256').update(String(c)).digest('hex');

export function registerConexoesRoutes(app) {
  // Minhas conexões.
  app.get('/api/conexoes', requireOrg(), h(async (req, res) => {
    const { orgId, id: userId } = req.user;
    const rows = await db.all('SELECT provider, account_label, created_at FROM integrations WHERE org_id = $1 AND user_id = $2', [orgId, userId]);
    const mine = Object.fromEntries(rows.map((r) => [r.provider, r]));
    const providers = PESSOAIS.filter((id) => PROVIDER_BY_ID[id]).map((id) => {
      const p = PROVIDER_BY_ID[id];
      return {
        id,
        name: p.name,
        auth: p.auth,
        summary: p.summary,
        fields: p.auth === 'token' ? p.fields : undefined,
        steps: p.auth === 'token' ? p.steps : undefined,
        comingSoon: emBreve(id),
        platformReady: platformReady(id, req.partner).ready,
        connected: Boolean(mine[id]),
        accountLabel: mine[id]?.account_label || '',
        connectedAt: mine[id]?.created_at || null,
      };
    });
    const bot = await getIntegration(orgId, 'telegram');
    const v = await db.get('SELECT vinculado_em FROM telegram_vinculos WHERE org_id = $1 AND user_id = $2 AND chat_id IS NOT NULL', [orgId, userId]);
    res.json({ providers, telegram: { botDaEmpresa: bot ? bot.account_label : null, vinculado: Boolean(v), vinculadoEm: v?.vinculado_em || null } });
  }));

  // Conectar a própria conta por login (Google Workspace, Microsoft 365).
  app.post('/api/conexoes/:provider/oauth', requireOrg(), h(async (req, res) => {
    const { provider } = req.params;
    if (!PESSOAIS.includes(provider)) return res.status(404).json({ error: 'Esta integração não é pessoal.' });
    if (emBreve(provider)) return res.status(409).json({ error: `A integração com ${PROVIDER_BY_ID[provider].name} está em andamento.` });
    const oauth = connectors[provider]?.oauth;
    if (!oauth) return res.status(404).json({ error: 'Esta integração não usa login externo.' });
    const cfg = oauthConfig(req.partner, provider);
    if (!cfg.clientId || !cfg.clientSecret) return res.status(409).json({ error: `O app de ${PROVIDER_BY_ID[provider].name} ainda não foi cadastrado na plataforma. Fale com o suporte.` });
    const state = randomBytes(24).toString('base64url');
    await db.run(`DELETE FROM oauth_states WHERE created_at < now() - interval '${OAUTH_STATE_TTL_MIN} minutes'`);
    await db.run("INSERT INTO oauth_states (state, org_id, user_id, provider, return_origin, escopo) VALUES ($1, $2, $3, $4, $5, 'pessoa')", [state, req.user.orgId, req.user.id, provider, `${req.protocol}://${req.get('host')}`]);
    res.json({ url: oauth.authorizeUrl(cfg, state, `${PUBLIC_URL}/api/oauth/callback/${provider}`) });
  }));

  // Conectar a própria conta por token (WhatsApp, API oficial da Meta).
  app.post('/api/conexoes/:provider', requireOrg(), h(async (req, res) => {
    const { provider } = req.params;
    if (!PESSOAIS.includes(provider)) return res.status(404).json({ error: 'Esta integração não é pessoal.' });
    if (emBreve(provider)) return res.status(409).json({ error: `A integração com ${PROVIDER_BY_ID[provider].name} está em andamento.` });
    const tokenImpl = connectors[provider]?.token;
    if (!tokenImpl) return res.status(404).json({ error: 'Esta integração não aceita conexão por token.' });
    const fields = {};
    for (const f of PROVIDER_BY_ID[provider].fields) {
      const v = String(req.body?.[f.key] ?? '').trim();
      if (!v && !f.optional) return res.status(400).json({ error: `Preencha o campo ${f.label}.`, fields: { [f.key]: 'Campo obrigatório.' } });
      fields[f.key] = v;
    }
    const ids = newWebhookIds();
    const { creds, accountLabel, warning } = await tokenImpl.connect(fields, { integrationKey: ids.webhookKey, webhookSecret: ids.webhookSecret });
    await saveIntegration(req.user.orgId, provider, { creds, accountLabel, userId: req.user.id, pessoaId: req.user.id, ...ids });
    await audit({ ...actor(req), action: `conectou a própria conta de ${PROVIDER_BY_ID[provider].name}`, entity: 'integracao', after: { provider, escopo: 'pessoa' } });
    res.status(201).json({ ok: true, accountLabel, warning: warning || null, webhookUrl: `${PUBLIC_URL}/api/webhooks/${provider}/${ids.webhookKey}` });
  }));

  // Telegram: gera um código de uso único para vincular o chat da pessoa ao bot da empresa.
  app.post('/api/conexoes/telegram/codigo', requireOrg(), h(async (req, res) => {
    const bot = await getIntegration(req.user.orgId, 'telegram');
    if (!bot) return res.status(409).json({ error: 'A empresa ainda não conectou o bot do Telegram. Peça para quem administra as integrações.' });
    const codigo = randomBytes(12).toString('base64url');
    await db.run(
      `INSERT INTO telegram_vinculos (org_id, user_id, codigo_hash, codigo_expira) VALUES ($1, $2, $3, now() + interval '${CODIGO_TTL_MIN} minutes')
       ON CONFLICT (org_id, user_id) DO UPDATE SET codigo_hash = EXCLUDED.codigo_hash, codigo_expira = EXCLUDED.codigo_expira`,
      [req.user.orgId, req.user.id, hashCodigo(codigo)],
    );
    const usuario = String(bot.account_label || '').replace(/^@/, '');
    res.json({ codigo, comando: `/start ${codigo}`, link: usuario ? `https://t.me/${usuario}?start=${codigo}` : null, validoMinutos: CODIGO_TTL_MIN });
  }));

  app.delete('/api/conexoes/telegram', requireOrg(), h(async (req, res) => {
    const r = await db.run('DELETE FROM telegram_vinculos WHERE org_id = $1 AND user_id = $2', [req.user.orgId, req.user.id]);
    if (r.count) await audit({ ...actor(req), action: 'desvinculou o próprio Telegram', entity: 'telegram_vinculo' });
    res.json({ ok: true });
  }));

  app.delete('/api/conexoes/:provider', requireOrg(), h(async (req, res) => {
    const { provider } = req.params;
    if (!PESSOAIS.includes(provider)) return res.status(404).json({ error: 'Esta integração não é pessoal.' });
    const row = await disconnect(req.user.orgId, provider, { pessoaId: req.user.id });
    if (row) await audit({ ...actor(req), action: `desconectou a própria conta de ${PROVIDER_BY_ID[provider]?.name || provider}`, entity: 'integracao', entityId: row.id, before: { provider, escopo: 'pessoa' } });
    res.json({ ok: true });
  }));

  // ---------- Quem administra as integrações: vê que existe (mascarado) e pode revogar ----------

  app.get('/api/integrations/pessoais', requireOrg('integracoes'), h(async (req, res) => {
    const [rows, vinculos] = await Promise.all([
      db.all(
        `SELECT i.id, i.provider, i.account_label, i.created_at, u.id AS user_id, u.name
           FROM integrations i JOIN users u ON u.id = i.user_id AND u.org_id = i.org_id
          WHERE i.org_id = $1 ORDER BY u.name, i.provider`,
        [req.user.orgId],
      ),
      db.all(
        `SELECT v.id, v.vinculado_em, u.id AS user_id, u.name FROM telegram_vinculos v JOIN users u ON u.id = v.user_id AND u.org_id = v.org_id
          WHERE v.org_id = $1 AND v.chat_id IS NOT NULL ORDER BY u.name`,
        [req.user.orgId],
      ),
    ]);
    res.json({
      conexoes: rows.map((r) => ({ id: r.id, provider: r.provider, providerName: PROVIDER_BY_ID[r.provider]?.name || r.provider, conta: mascararConta(r.account_label), desde: r.created_at, pessoa: { id: r.user_id, nome: r.name } })),
      telegram: vinculos.map((v) => ({ id: v.id, desde: v.vinculado_em, pessoa: { id: v.user_id, nome: v.name } })),
    });
  }));

  app.delete('/api/integrations/pessoais/:id', requireOrg('integracoes'), h(async (req, res) => {
    const row = await db.get('SELECT * FROM integrations WHERE id = $1 AND org_id = $2 AND user_id IS NOT NULL', [Number(req.params.id), req.user.orgId]);
    if (!row) return res.status(404).json({ error: 'Conexão não encontrada.' });
    await disconnectRow(row);
    await audit({ ...actor(req), action: `revogou a conexão de ${PROVIDER_BY_ID[row.provider]?.name || row.provider} de uma pessoa`, entity: 'integracao', entityId: row.id, before: { provider: row.provider, pessoa: row.user_id } });
    res.json({ ok: true });
  }));

  app.delete('/api/integrations/telegram-vinculos/:id', requireOrg('integracoes'), h(async (req, res) => {
    const v = await db.get('DELETE FROM telegram_vinculos WHERE id = $1 AND org_id = $2 RETURNING user_id', [Number(req.params.id), req.user.orgId]);
    if (!v) return res.status(404).json({ error: 'Vínculo não encontrado.' });
    await audit({ ...actor(req), action: 'revogou o vínculo do Telegram de uma pessoa', entity: 'telegram_vinculo', entityId: req.params.id, before: { pessoa: v.user_id } });
    res.json({ ok: true });
  }));
}
