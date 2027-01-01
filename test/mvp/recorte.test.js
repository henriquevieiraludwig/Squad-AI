// Recorte do MVP "Financeiro executado": o que é Fase 1 não aparece nem roda (roda sem PENN_FASE1).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { FASE1_LIGADA } from '../../shared/mvp.js';
import { PROVIDERS, ACTIONS } from '../../shared/catalog.js';
import { GESTORES } from '../../shared/gestores.js';
import { MODULOS, CONSELHOS } from '../../shared/planos.js';
import { AREAS } from '../../shared/areas.js';

describe('recorte do MVP', () => {
  it('roda sem a Fase 1', () => assert.equal(FASE1_LIGADA, false));

  it('canais do MVP: Google, WhatsApp, Telegram e Instagram entre as integrações', () => {
    assert.deepEqual(PROVIDERS.filter((p) => !p.emBreve).map((p) => p.id), ['google', 'whatsapp', 'telegram', 'instagram']);
    assert.deepEqual(PROVIDERS.filter((p) => p.emBreve).map((p) => p.id), ['microsoft', 'teams'], 'Microsoft só como vitrine');
    assert.ok(ACTIONS.every((a) => ['google', 'whatsapp', 'telegram', 'instagram'].includes(a.provider)));
  });

  it('arquitetura v2: os agentes do bloco Marketing voltaram; módulos da Fase 1 continuam de fora', () => {
    const ids = GESTORES.map((g) => g.id);
    for (const volta of ['marketing', 'social', 'site', 'atendimento']) assert.ok(ids.includes(volta), volta);
    assert.deepEqual(ids, ['comercial', 'financeiro', 'projetos', 'secretaria', 'notas', 'ensino', 'marketing', 'social', 'site', 'especialista_marketing', 'pessoas', 'estoque', 'fiscal', 'juridico', 'processos', 'compliance', 'comunicacao', 'atendimento']);
    assert.deepEqual(MODULOS.map((m) => m.id), ['financeiro']);
    assert.deepEqual(CONSELHOS.map((m) => m.id), ['conselho_fiscal']);
    for (const volta of ['Atendimento', 'Marketing']) assert.ok(AREAS.includes(volta), volta);
  });
});

describe('recorte do MVP (API)', () => {
  let P;
  before(async () => {
    P = await startPlatform();
  });
  after(async () => {
    await P.stop();
  });

  it('cliente não cria gestor e não conecta canal fora do MVP', async () => {
    const cliente = P.client();
    await cliente.post('/api/auth/signup', { name: 'Ana', company: 'Loja Lua', email: 'ana@lua.com', password: 'senhaforte1' });
    assert.equal((await cliente.post('/api/agents', { name: 'Fin', area: 'Financeiro' })).status, 403, 'cliente não cria gestor: a EC11 cria');
    // O estúdio da EC11 cria (Marketing voltou com a arquitetura v2).
    const { createToken } = await import('../../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'h@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    const c = P.client();
    await c.post(`/api/invites/${raw}/accept`, { name: 'Henrique', password: 'senhaforte1' });
    await c.post('/api/platform/my-company', { name: 'EC11' });
    const mkt = await c.post('/api/agents', { name: 'Mkt', area: 'Marketing' });
    assert.equal(mkt.status, 201);
    const fin = await c.post('/api/agents', { name: 'Fin', area: 'Financeiro', tools: [{ actionId: 'outlook_send_email', mode: 'approval' }] });
    assert.equal(fin.status, 201);
    assert.deepEqual((await c.get(`/api/agents/${fin.body.agent.id}`)).body.tools, {}, 'ferramenta da Microsoft (Fase 1) descartada');
    const integ = (await c.get('/api/integrations')).body;
    const ativos = (lista) => lista.filter((p) => !p.comingSoon || p.id === 'telegram').map((p) => p.id);
    assert.deepEqual(ativos((await cliente.get('/api/integrations')).body.providers), ['google', 'whatsapp', 'telegram', 'instagram']);
    assert.deepEqual(ativos(integ.providers), ['google', 'whatsapp', 'telegram', 'instagram']);
    // Microsoft volta como vitrine "em breve": aparece, não conecta e não dá ferramenta.
    const ms = integ.providers.find((p) => p.id === 'microsoft');
    assert.equal(ms.comingSoon, true);
    assert.equal(ms.actionCount, 0);
    assert.equal((await c.post('/api/integrations/microsoft/oauth')).status, 409);
  });
});
