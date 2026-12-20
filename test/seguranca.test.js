// MVP Onda 1: verificação em duas etapas (RNF-04) e pedidos LGPD. Exportação sem segredos e isolada por empresa.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { base32, codigo, confere } from '../server/totp.js';

describe('TOTP', () => {
  it('bate com o vetor da RFC 6238 e tolera um passo de relógio', () => {
    const s = base32(Buffer.from('12345678901234567890'));
    assert.equal(codigo(s, 59_000), '287082');
    assert.equal(confere(s, '287082', 59_000 + 30_000), true, 'um passo depois ainda vale');
    assert.equal(confere(s, '287082', 59_000 + 90_000), false, 'três passos depois não vale');
    assert.equal(confere(s, 'abc'), false);
  });
});

describe('Duas etapas e LGPD (API)', () => {
  let P;
  before(async () => {
    P = await startPlatform();
  });
  after(async () => {
    delete process.env.EXIGIR_2FA;
    await P.stop();
  });

  it('ativa as duas etapas e passa a pedir o código no login', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Ana', company: 'Empresa A', email: 'ana@a.com', password: 'senhaforte1' });
    assert.equal((await a.get('/api/auth/me')).body.user.twoFactor.required, true, 'dono precisa');

    process.env.EXIGIR_2FA = '1';
    const bloq = await a.put('/api/business-hours', { hours: { dias: { 1: { abre: '08:00', fecha: '18:00' } } } });
    assert.equal(bloq.status, 403);
    assert.equal(bloq.body.code, '2fa_obrigatorio');

    const { secret, otpauth } = (await a.post('/api/auth/2fa/setup')).body;
    assert.match(otpauth, /^otpauth:\/\/totp\//);
    assert.equal((await a.post('/api/auth/2fa/enable', { code: '000000' })).status, 400);
    // Cada código vale uma vez só: ativa com o do passo anterior, entra com o de agora, desativa com o próximo.
    // Começa no início de um passo de 30 s: a sequência não pode atravessar a virada (o teste falhava ao acaso).
    const noPasso = Date.now() % 30_000;
    if (noPasso > 15_000) await new Promise((ok) => setTimeout(ok, 30_000 - noPasso + 200));
    const antes = codigo(secret, Date.now() - 30_000);
    assert.equal((await a.post('/api/auth/2fa/enable', { code: antes })).status, 200);
    assert.equal((await a.get('/api/auth/me')).body.user.twoFactor.enabled, true);
    assert.equal((await a.put('/api/business-hours', { hours: { dias: { 1: { abre: '08:00', fecha: '18:00' } } } })).status, 200, 'liberado depois de ativar');
    delete process.env.EXIGIR_2FA;

    const c = P.client();
    const semCodigo = await c.post('/api/auth/login', { email: 'ana@a.com', password: 'senhaforte1' });
    assert.equal(semCodigo.status, 401);
    assert.equal(semCodigo.body.needsCode, true);
    assert.equal((await c.post('/api/auth/login', { email: 'ana@a.com', password: 'senhaforte1', code: '123456' })).status, 401);
    assert.equal((await c.post('/api/auth/login', { email: 'ana@a.com', password: 'senhaforte1', code: antes })).status, 401, 'código já usado não vale de novo');
    assert.equal((await c.post('/api/auth/login', { email: 'ana@a.com', password: 'senhaforte1', code: codigo(secret) })).status, 200);
    assert.equal((await P.client().post('/api/auth/login', { email: 'ana@a.com', password: 'senhaforte1', code: codigo(secret) })).status, 401, 'nem em outro login');

    const depois = codigo(secret, Date.now() + 30_000);
    assert.equal((await a.post('/api/auth/2fa/disable', { password: 'errada', code: depois })).status, 400);
    assert.equal((await a.post('/api/auth/2fa/disable', { password: 'senhaforte1', code: depois })).status, 200);
    assert.equal((await P.client().post('/api/auth/login', { email: 'ana@a.com', password: 'senhaforte1' })).status, 200);
  });

  it('exporta sem segredos, isola entre empresas, anonimiza e registra o pedido de exclusão', async () => {
    const m = P.client();
    await m.post('/api/auth/signup', { name: 'Marina', company: 'Cantina', email: 'marina@c.com', password: 'senhaforte1' });
    await m.post('/api/team/invites', { email: 'rafael@c.com', role: 'member' });
    await P.drainJobs();
    const r = P.client();
    await r.post(`/api/invites/${P.lastLink('rafael@c.com', '/convite')}/accept`, { name: 'Rafael', password: 'senhaforte1' });
    const b = P.client();
    await b.post('/api/auth/signup', { name: 'Beto', company: 'Outra', email: 'beto@b.com', password: 'senhaforte1' });

    const ex = await m.get('/api/lgpd/export');
    assert.equal(ex.status, 200);
    const txt = JSON.stringify(ex.body);
    assert.ok(!/password_hash|totp_secret_enc|credentials_enc/.test(txt), 'sem segredos');
    assert.ok(!txt.includes('beto@b.com'), 'só a própria empresa');
    assert.deepEqual(ex.body.pessoas.map((p) => p.name).sort(), ['Marina', 'Rafael']);
    assert.equal((await r.get('/api/lgpd/export')).status, 403, 'membro não exporta a empresa');

    const meus = await r.get('/api/lgpd/me');
    assert.equal(meus.body.titular.email, 'rafael@c.com');

    const rafaelId = ex.body.pessoas.find((p) => p.name === 'Rafael').id;
    assert.equal((await b.post(`/api/lgpd/anonymize/${rafaelId}`, { confirm: 'ANONIMIZAR' })).status, 404, 'outra empresa não mexe');
    assert.equal((await m.post(`/api/lgpd/anonymize/${rafaelId}`, {})).status, 400, 'pede confirmação');
    assert.equal((await m.post(`/api/lgpd/anonymize/${rafaelId}`, { confirm: 'ANONIMIZAR' })).status, 200);
    assert.equal((await r.get('/api/auth/me')).body.user, null, 'a sessão caiu');
    const pessoas = (await m.get('/api/people')).body.people;
    assert.ok(pessoas.some((p) => p.name === 'Pessoa removida'));
    assert.ok(!JSON.stringify(pessoas).includes('rafael@c.com'));

    assert.equal((await m.post('/api/lgpd/deletion', {})).status, 400);
    const del = await m.post('/api/lgpd/deletion', { confirm: 'EXCLUIR', reason: 'Encerramos a empresa' });
    assert.equal(del.status, 201);
    assert.ok(new Date(del.body.request.dueAt) > new Date());
    assert.equal((await m.post('/api/lgpd/deletion', { confirm: 'EXCLUIR' })).status, 400, 'um pedido por vez');
    const reqs = (await m.get('/api/lgpd/requests')).body.requests;
    assert.deepEqual(reqs.map((x) => x.kind).sort(), ['anonimizacao', 'exclusao_empresa']);
    assert.deepEqual((await b.get('/api/lgpd/requests')).body.requests, []);
    const audit = JSON.stringify((await m.get('/api/audit')).body);
    assert.ok(audit.includes('pediu a exclusão dos dados da empresa'));
    assert.ok(audit.includes('anonimizou uma pessoa'));
  });
});
