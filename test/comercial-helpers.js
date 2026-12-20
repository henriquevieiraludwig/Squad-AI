// Auxiliares dos testes do Comercial IA (não é um arquivo de teste).
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

export const SEGREDO = 'segredo-do-app';
export const assinar = (body) => ({ 'X-Hub-Signature-256': `sha256=${createHmac('sha256', SEGREDO).update(JSON.stringify(body)).digest('hex')}` });
export const payload = (id, from, texto, { nome = 'Marina', ts = Math.floor(Date.now() / 1000) } = {}) => ({
  entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name: nome } }], messages: [{ id, from, timestamp: String(ts), type: 'text', text: { body: texto } }] } }] }],
});

export async function prepararEmpresa(P, { email, empresa, ativo = true, assinatura = true }) {
  const { saveIntegration } = await import('../server/connectors/index.js');
  const { comOrg, configDe } = await import('../server/comercial/banco.js');
  const c = P.client();
  assert.equal((await c.post('/api/auth/signup', { name: 'Dona', company: empresa, email, password: 'senhaforte1' })).status, 201);
  const orgId = (await P.db.get('SELECT org_id FROM users WHERE email = $1', [email])).org_id;
  const key = `chave${orgId}`;
  await saveIntegration(orgId, 'whatsapp', {
    creds: { phoneNumberId: '5511000', accessToken: 'EAAteste', appSecret: assinatura ? SEGREDO : null, apiBase: `${P.fakes.url}/wa` },
    accountLabel: 'Comercial (+55 11 0000)',
    webhookKey: key,
    webhookSecret: 'verifica',
  });
  await comOrg(orgId, async (t) => {
    await configDe(t, orgId);
    await t.run('UPDATE com_config SET whatsapp_ativo = $1', [ativo]);
  });
  return { c, orgId, key };
}

