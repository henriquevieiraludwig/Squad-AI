// Registro das integrações: guarda e renova credenciais e executa ações do catálogo.
import { randomBytes } from 'node:crypto';
import { db } from '../db.js';
import { encrypt, decrypt } from '../crypto.js';
import { oauthConfig, partnerById } from '../brand.js';
import { ACTION_BY_ID, connectionFor, aceitaPessoa } from '../../shared/catalog.js';
import { ConnectorError } from './http.js';
import * as microsoft from './microsoft.js';
import * as google from './google.js';
import * as slack from './slack.js';
import * as telegram from './telegram.js';
import * as whatsapp from './whatsapp.js';
import * as instagram from './instagram.js';

export const connectors = { microsoft, google, slack, telegram, whatsapp, instagram };
export { ConnectorError };

// O provedor está pronto para conectar? OAuth exige um app cadastrado (do parceiro ou da plataforma).
export function platformReady(providerId, partner) {
  const c = connectors[providerId];
  if (!c) return { ready: false, missing: [] };
  if (c.plataforma) {
    const missing = c.plataforma.env.filter((k) => !process.env[k]);
    return { ready: !missing.length, missing };
  }
  if (c.oauth) {
    const cfg = oauthConfig(partner, providerId);
    const ready = Boolean(cfg.clientId && cfg.clientSecret);
    return { ready, missing: ready ? [] : c.oauth.env, source: cfg.source };
  }
  return { ready: true, missing: [] };
}

// Recursos opcionais liberados para a empresa (hoje: escopos restritos do Google).
export function featuresFor(partner) {
  return { google_restricted: Boolean(oauthConfig(partner, 'google').restricted) };
}

// Escopo de uma conexão: { pessoaId } = conta da pessoa; sem pessoaId = conta da empresa.
const filtro = (pessoaId) => (pessoaId ? ['user_id = $3', [Number(pessoaId)]] : ['user_id IS NULL', []]);

// Atualiza só as credenciais guardadas (ex.: dados do modelo de abertura do WhatsApp).
export async function updateCredentials(orgId, providerId, creds, { pessoaId = null } = {}) {
  const row = await getIntegration(orgId, providerId, { pessoaId });
  if (row) await db.run('UPDATE integrations SET credentials_enc = $2 WHERE id = $1', [row.id, encrypt(creds)]);
}

export function getIntegration(orgId, providerId, { pessoaId = null } = {}) {
  const [cond, extra] = filtro(pessoaId);
  return db.get(`SELECT * FROM integrations WHERE org_id = $1 AND provider = $2 AND ${cond}`, [orgId, providerId, ...extra]);
}

// userId: quem conectou (connected_by). pessoaId: dono da conexão pessoal (nulo = da empresa).
export async function saveIntegration(orgId, providerId, { creds, accountLabel, userId, pessoaId = null, webhookKey = null, webhookSecret = null }) {
  if (pessoaId && !aceitaPessoa(providerId)) throw new ConnectorError('Esta integração é só da empresa.', { status: 400 });
  const alvo = pessoaId ? '(org_id, provider, user_id) WHERE user_id IS NOT NULL' : '(org_id, provider) WHERE user_id IS NULL';
  await db.run(
    `INSERT INTO integrations (org_id, provider, account_label, credentials_enc, webhook_key, webhook_secret, connected_by, user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT ${alvo} DO UPDATE SET
       account_label = EXCLUDED.account_label,
       credentials_enc = EXCLUDED.credentials_enc,
       webhook_key = EXCLUDED.webhook_key,
       webhook_secret = EXCLUDED.webhook_secret,
       connected_by = EXCLUDED.connected_by,
       created_at = now()`,
    [orgId, providerId, accountLabel || '', encrypt(creds), webhookKey, webhookSecret, userId ?? null, pessoaId ? Number(pessoaId) : null],
  );
}

export const newWebhookIds = () => ({
  webhookKey: randomBytes(12).toString('base64url'),
  webhookSecret: randomBytes(24).toString('base64url'),
});

export async function disconnect(orgId, providerId, { pessoaId = null } = {}) {
  const row = await getIntegration(orgId, providerId, { pessoaId });
  if (!row) return null;
  await disconnectRow(row);
  return row;
}

export async function disconnectRow(row) {
  const c = connectors[row.provider];
  if (c?.token?.disconnect) await c.token.disconnect(decrypt(row.credentials_enc)).catch(() => {});
  await db.run('DELETE FROM integrations WHERE id = $1', [row.id]);
  // A rota do canal é da conta da empresa.
  if (!row.user_id) await db.run('DELETE FROM channel_routes WHERE org_id = $1 AND provider = $2', [row.org_id, row.provider]);
}

async function partnerOfOrg(orgId) {
  const o = await db.get('SELECT partner_id FROM organizations WHERE id = $1', [orgId]);
  return o ? partnerById(o.partner_id) : null;
}

// Devolve credenciais válidas, renovando o token OAuth quando estiver perto de expirar.
// pessoaId: a conta da pessoa (sem cair para a da empresa); sem pessoaId: a conta da empresa.
export async function credentialsFor(orgId, providerId, { pessoaId = null } = {}) {
  const row = await getIntegration(orgId, providerId, { pessoaId });
  if (!row) {
    const nome = PROVIDER_NOMES[providerId] || providerId;
    throw new ConnectorError(
      pessoaId
        ? `Você ainda não conectou sua conta de ${nome}. Conecte em Minha conta > Conexões e peça de novo.`
        : `A empresa ainda não conectou ${nome}. Peça para um administrador conectar em Integrações.`,
      { semConexao: true },
    );
  }
  return credentialsOfRow(row);
}

export async function credentialsOfRow(row) {
  let creds = decrypt(row.credentials_enc);
  const oauth = connectors[row.provider]?.oauth;
  if (oauth?.refresh && creds.expires_at && creds.expires_at - 60_000 < Date.now()) {
    if (!creds.refresh_token) throw new ConnectorError('A conexão expirou. Conecte a conta de novo.', { reconnect: true });
    const cfg = oauthConfig(await partnerOfOrg(row.org_id), row.provider);
    creds = await oauth.refresh(cfg, creds);
    await db.run('UPDATE integrations SET credentials_enc = $1 WHERE id = $2', [encrypt(creds), row.id]);
  }
  return creds;
}

const PROVIDER_NOMES = { instagram: 'Instagram', google: 'Google Workspace', microsoft: 'Microsoft 365', whatsapp: 'WhatsApp', telegram: 'Telegram', slack: 'Slack' };

// Conta usada por uma ação: provedor que aceita conta pessoal e há uma pessoa por trás do pedido = conta dela
// (decisão de 20/12/2026, sem cair para a da empresa). Sem pessoa (ex.: lead no canal da empresa) = conta da empresa.
export const pessoaDaAcao = (providerId, pessoaId) => (pessoaId && aceitaPessoa(providerId) ? Number(pessoaId) : null);

// Confere os campos obrigatórios e os tipos antes de chamar a plataforma.
export function validateInput(action, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'A entrada precisa ser um objeto.';
  const { properties = {}, required = [] } = action.input_schema;
  for (const key of required) {
    if (!(key in input)) return `Campo obrigatório ausente: ${key}.`;
  }
  for (const [key, value] of Object.entries(input)) {
    if (!(key in properties)) return `Campo desconhecido: ${key}.`;
    if (properties[key].type === 'string' && typeof value !== 'string') return `O campo ${key} precisa ser texto.`;
    if (properties[key].type === 'boolean' && typeof value !== 'boolean') return `O campo ${key} precisa ser verdadeiro ou falso.`;
  }
  return null;
}

export async function executeAction(orgId, actionId, input, { pessoaId = null } = {}) {
  const action = ACTION_BY_ID[actionId];
  if (!action) throw new ConnectorError(`Ação desconhecida: ${actionId}`);
  const providerId = connectionFor(action.provider);
  const impl = connectors[providerId]?.actions?.[actionId];
  if (!impl) throw new ConnectorError(`A ação ${actionId} ainda não tem implementação.`);
  const dono = pessoaDaAcao(providerId, pessoaId);
  const row = await getIntegration(orgId, providerId, { pessoaId: dono });
  const creds = await credentialsFor(orgId, providerId, { pessoaId: dono });
  // integracao: a conta usada (a janela de 24h do WhatsApp é do número que manda, não da empresa inteira).
  return impl({ creds, token: creds.access_token, orgId, integracao: row ? { id: row.id, pessoal: Boolean(row.user_id) } : null }, input);
}

// Credenciais para responder numa conversa: a conexão por onde ela chegou; conversas antigas, a da empresa.
export async function credenciaisDaConversa(orgId, conv) {
  if (conv.integration_id) {
    const row = await db.get('SELECT * FROM integrations WHERE id = $1 AND org_id = $2', [conv.integration_id, orgId]);
    if (!row) throw new ConnectorError('A conexão por onde esta conversa chegou foi desconectada.');
    return credentialsOfRow(row);
  }
  return credentialsFor(orgId, conv.channel);
}
