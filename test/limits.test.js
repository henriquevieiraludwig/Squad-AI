// Plano do PENN: base + módulos por área + conselhos. Não há limite por número de gestores.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';

let P;
before(async () => {
  P = await startPlatform();
});
after(async () => {
  await P.stop();
});

describe('limites', () => {
  it('o plano é por módulo, não por número de gestores', async () => {
    const c = P.client();
    await c.post('/api/auth/signup', { name: 'Cli', company: 'Cliente', email: 'cli@x.com', password: 'senhaforte1' });
    for (let i = 0; i < 7; i++) assert.equal((await c.post('/api/agents', { name: `A${i}`, area: 'Atendimento' })).status, 201);
    await P.db.run(`UPDATE organizations SET limits = '{"modules": ["financeiro"]}' WHERE name = 'Cliente'`);
    assert.equal((await c.post('/api/agents', { name: 'Sec', area: 'Agendamento' })).status, 201, 'base');
    assert.equal((await c.post('/api/agents', { name: 'Fin', area: 'Financeiro' })).status, 201, 'módulo contratado');
    assert.equal((await c.post('/api/agents', { name: 'Mkt', area: 'Marketing' })).status, 402, 'módulo fora do plano');
    const mods = (await c.get('/api/usage')).body.limits.modules;
    assert.deepEqual(mods, ['financeiro']);
  });

  it('a empresa do dono da plataforma tem todos os módulos', async () => {
    const { createToken } = await import('../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'dono@zadok.com', role: 'partner_admin', ttlMs: 60_000 });
    const dono = P.client();
    assert.equal((await dono.post(`/api/invites/${raw}/accept`, { name: 'Dono', password: 'senhaforte1' })).status, 201);
    assert.equal((await dono.post('/api/platform/my-company', { name: 'Zadok' })).status, 201);
    for (let i = 0; i < 7; i++) assert.equal((await dono.post('/api/agents', { name: `Z${i}`, area: 'Atendimento' })).status, 201);
    const usage = (await dono.get('/api/usage')).body;
    const limits = usage.limits || usage.usage?.limits;
    assert.equal(limits.unlimited, true);
  });
});

describe('acesso pelo endereço da empresa', () => {
  it('endereço próprio, login restrito à empresa e link no convite', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Ana', company: 'Padaria São João', email: 'ana@pao.com', password: 'senhaforte1' });
    const me = (await a.get('/api/auth/me')).body.user;
    assert.equal(me.orgSlug, 'padaria-sao-joao');
    const info = await P.client().get('/api/access/padaria-sao-joao');
    assert.equal(info.body.org.name, 'Padaria São João');
    assert.equal((await P.client().get('/api/access/nao-existe')).status, 404);

    const b = P.client();
    const rep = await b.post('/api/auth/signup', { name: 'Bia', company: 'Padaria Sao Joao', email: 'bia@pao2.com', password: 'senhaforte1' });
    assert.equal(rep.status, 409, 'empresa com o mesmo nome (sem acento) não é cadastrada de novo');
    await b.post('/api/auth/signup', { name: 'Bia', company: 'Mercado Boa Vista', email: 'bia@pao2.com', password: 'senhaforte1' });
    assert.equal((await b.get('/api/auth/me')).body.user.orgSlug, 'mercado-boa-vista');

    const fresh = P.client();
    assert.equal((await fresh.post('/api/auth/login', { email: 'ana@pao.com', password: 'senhaforte1', slug: 'mercado-boa-vista' })).status, 403);
    assert.equal((await fresh.post('/api/auth/login', { email: 'ana@pao.com', password: 'senhaforte1', slug: 'padaria-sao-joao' })).status, 200);

    await a.post('/api/team/invites', { email: 'carlos@pao.com', role: 'member' });
    await P.drainJobs();
    const { outbox } = await import('../server/email.js');
    const mail = outbox.find((m) => m.to === 'carlos@pao.com');
    assert.match(mail.text, /\/acesso\/padaria-sao-joao/);
  });
});

describe('contato pelo site da Zadok', () => {
  it('grava o contato e avisa os administradores da plataforma', async () => {
    assert.equal((await P.client().post('/api/contact', { name: '', email: 'x' })).status, 400);
    const r = await P.client().post('/api/contact', { name: 'Marina', email: 'marina@loja.com', company: 'Loja M', message: 'Quero automatizar o WhatsApp', interest: 'Zadok ERP' });
    assert.equal(r.status, 201);
    await P.drainJobs();
    const { outbox } = await import('../server/email.js');
    const mail = outbox.find((m) => /Novo contato pelo site: Marina/.test(m.subject));
    assert.ok(mail, 'e-mail para a equipe');
    assert.match(mail.text, /marina@loja\.com/);
    assert.match(mail.subject, /Zadok ERP/);
  });
});
