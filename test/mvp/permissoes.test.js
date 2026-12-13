// Empresa mãe x clientes: sem cadastro aberto; a EC11 está acima do cliente e define, por empresa,
// o que cada perfil pode fazer (matriz). O cliente controla a empresa dele, mas não vê o que a EC11 vê.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';

describe('permissões: EC11 acima dos clientes', () => {
  let P;
  let ec11;
  let adm;
  let aprov;
  let orgId;
  before(async () => {
    P = await startPlatform();
    const { createToken } = await import('../../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'henrique@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    ec11 = P.client();
    await ec11.post(`/api/invites/${raw}/accept`, { name: 'Henrique', password: 'senhaforte1' });
    await ec11.post('/api/platform/my-company', { name: 'EC11' });
    adm = P.client();
    await adm.post('/api/auth/signup', { name: 'Testador', company: 'Teste', email: 'testador@teste.com', password: 'senhaforte1' });
    orgId = (await adm.get('/api/auth/me')).body.user.orgId;
    await adm.post('/api/team/invites', { email: 'aprov@teste.com', role: 'approver' });
    await P.drainJobs();
    aprov = P.client();
    await aprov.post(`/api/invites/${P.lastLink('aprov@teste.com', '/convite')}/accept`, { name: 'Aprova', password: 'senhaforte1' });
  });
  after(async () => {
    await P.stop();
  });

  it('o site não aceita cadastro: a empresa nasce pelo console', async () => {
    await P.db.run(`UPDATE partners SET settings = jsonb_set(settings, '{allowSignup}', 'false'::jsonb)`);
    const { invalidatePartnerCache } = await import('../../server/brand.js');
    invalidatePartnerCache();
    const r = await P.client().post('/api/auth/signup', { name: 'X', company: 'Y', email: 'x@y.com', password: 'senhaforte1' });
    assert.equal(r.status, 403);
    // O console do parceiro não deixa religar.
    assert.equal((await ec11.put('/api/partner/me/brand', { allowSignup: true })).status, 404);
    const s = await P.db.get('SELECT settings FROM partners WHERE id = $1', [P.platform.id]);
    assert.equal(s.settings.allowSignup, false);
  });

  it('o dono do cliente é o administrador da empresa, não da EC11', async () => {
    const me = (await adm.get('/api/auth/me')).body.user;
    assert.equal(me.isStudio, false);
    assert.equal(me.isPlatformAdmin, false);
    assert.equal(me.isPartnerAdmin, false);
    assert.equal(me.roleLabel, 'Dono');
    assert.ok(me.permissions.includes('equipe'));
    // Não cria gestor, não treina, não vê o console nem a matriz.
    assert.equal((await adm.post('/api/agents', { name: 'Meu', area: 'Financeiro', roleDescription: 'x'.repeat(30) })).status, 403);
    assert.equal((await adm.get(`/api/platform/orgs/${orgId}/acessos`)).status, 403);
    assert.equal((await adm.get('/api/partner/me/clients')).status, 403);
    // Na equipe dele, os perfis do cliente e o de dono (a empresa pode ter vários sócios donos).
    const team = (await adm.get('/api/team')).body;
    assert.deepEqual(team.inviteRoles.sort(), ['colaborador', 'owner', 'responsavel', 'superior']);
    assert.equal((await adm.post('/api/team/invites', { email: 'dono2@teste.com', role: 'owner' })).status, 201);
  });

  it('a matriz da EC11 manda no que cada perfil do cliente faz, na hora', async () => {
    const ac = (await ec11.get(`/api/platform/orgs/${orgId}/acessos`)).body;
    assert.equal(ac.administrador.name, 'Testador');
    assert.equal(ac.personalizada, false);
    assert.ok(ac.matriz.responsavel.includes('financeiro'));
    // Número do financeiro: capacidade da matriz e escopo sobre a área (o aprovador é do Financeiro).
    const aprovId = (await aprov.get('/api/auth/me')).body.user.id;
    await adm.put(`/api/people/${aprovId}`, { area: 'Financeiro', jobTitle: 'Aprovador' });
    assert.equal((await aprov.get('/api/finance/periods')).status, 200);

    // A EC11 tira o financeiro do aprovador e a equipe do administrador.
    const matriz = { ...ac.matriz, responsavel: ac.matriz.responsavel.filter((c) => c !== 'financeiro'), superior: ac.matriz.superior.filter((c) => c !== 'equipe') };
    const r = await ec11.put(`/api/platform/orgs/${orgId}/acessos`, { matriz });
    assert.equal(r.status, 200);
    assert.equal(r.body.personalizada, true);
    assert.equal((await aprov.get('/api/finance/periods')).status, 403);
    assert.equal((await adm.post('/api/team/invites', { email: 'novo@teste.com', role: 'member' })).status, 403);
    assert.ok(!(await adm.get('/api/auth/me')).body.user.permissions.includes('equipe'));

    // O cliente vê no log só "EC11", nunca quem da EC11 mexeu.
    await ec11.put(`/api/platform/orgs/${orgId}/acessos`, { padrao: true });
    const audit = JSON.stringify((await adm.get('/api/audit')).body);
    assert.ok(audit.includes('ajustou as permissões dos perfis'));
    assert.ok(!audit.includes('Henrique'));
    assert.equal((await aprov.get('/api/finance/periods')).status, 200, 'voltou ao padrão');
  });

  it('a EC11 vê a lista dos clientes no app; o cliente não', async () => {
    const r = await ec11.get('/api/platform/clientes');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.clientes.map((c) => c.name), ['Teste'], 'a própria EC11 não aparece como cliente');
    assert.equal(r.body.clientes[0].ownerName, 'Testador');
    assert.equal((await adm.get('/api/platform/clientes')).status, 403);
  });

  it('cadastro direto com senha, sem convite (o convite continua)', async () => {
    // Campos obrigatórios e senha fraca.
    const ruim = await adm.post('/api/team/members', { name: '', email: 'x', role: 'colaborador', password: '123' });
    assert.equal(ruim.status, 400);
    assert.ok(ruim.body.fields.name && ruim.body.fields.email && ruim.body.fields.password);
    // Quem não é dono não cria dono; quem não administra a equipe não cadastra.
    assert.equal((await aprov.post('/api/team/members', { name: 'D', email: 'd@teste.com', role: 'owner', password: 'senhaforte1' })).status, 403);
    assert.equal((await aprov.post('/api/team/members', { name: 'Z', email: 'z@teste.com', role: 'colaborador', password: 'senhaforte1' })).status, 403);

    const r = await adm.post('/api/team/members', { name: 'Maria Manual', email: 'Maria@Teste.com', role: 'responsavel', password: 'senhaforte1' });
    assert.equal(r.status, 201);
    assert.equal((await adm.post('/api/team/members', { name: 'Maria 2', email: 'maria@teste.com', role: 'colaborador', password: 'senhaforte1' })).status, 409);
    const maria = P.client();
    assert.equal((await maria.post('/api/auth/login', { email: 'maria@teste.com', password: 'senhaforte1' })).status, 200);
    const me = (await maria.get('/api/auth/me')).body.user;
    assert.equal(me.orgId, orgId, 'entra direto na empresa de quem cadastrou');
    assert.equal(me.role, 'responsavel');
    assert.equal(me.emailVerified, true);
    // Fica na auditoria, sem a senha.
    const log = await P.db.get(`SELECT * FROM audit_log WHERE org_id = $1 AND action LIKE 'cadastrou Maria%'`, [orgId]);
    assert.ok(log);
    assert.ok(!JSON.stringify(log).includes('senhaforte1'));
    // O convite por e-mail segue funcionando.
    assert.equal((await adm.post('/api/team/invites', { email: 'conv@teste.com', role: 'colaborador' })).status, 201);
  });

  it('na EC11 o proprietário escolhe o perfil de quem convida; a matriz não se aplica', async () => {
    const team = (await ec11.get('/api/team')).body;
    assert.deepEqual(team.inviteRoles, ['owner', 'superior', 'responsavel', 'colaborador']);
    assert.equal(team.roles.owner, 'Proprietário');
    const meu = (await ec11.get('/api/auth/me')).body.user.orgId;
    assert.equal((await ec11.put(`/api/platform/orgs/${meu}/acessos`, { matriz: {} })).status, 400);

    // Colaborador na EC11: perfil comum (como num cliente). Não treina gestores, não administra clientes,
    // console nem equipe: manutenção da plataforma é só do proprietário.
    assert.equal((await ec11.post('/api/team/invites', { email: 'colab@ec11.com', role: 'colaborador' })).status, 201);
    await P.drainJobs();
    const colab = P.client();
    await colab.post(`/api/invites/${P.lastLink('colab@ec11.com', '/convite')}/accept`, { name: 'Colab EC11', password: 'senhaforte1' });
    const me = (await colab.get('/api/auth/me')).body.user;
    assert.equal(me.role, 'colaborador');
    assert.equal(me.isStudio, true);
    assert.equal(me.isPlatformAdmin, false);
    assert.equal(me.isProprietario, false);
    assert.ok(!me.permissions.includes('configurar'), 'não treina os gestores');
    assert.equal((await colab.post('/api/agents', { name: 'Meu', area: 'Financeiro', roleDescription: 'x'.repeat(30) })).status, 403);
    assert.ok(!me.permissions.includes('equipe'));
    assert.equal((await colab.get('/api/platform/clientes')).status, 403);
    assert.equal((await colab.post('/api/team/invites', { email: 'x@ec11.com', role: 'owner' })).status, 403);

    // Superior na EC11 convida, mas não convida nem remove proprietário.
    const colabId = (await ec11.get('/api/team')).body.members.find((m) => m.email === 'colab@ec11.com').id;
    assert.equal((await ec11.put(`/api/team/members/${colabId}`, { role: 'superior' })).status, 200);
    const sup = (await colab.get('/api/auth/me')).body.user;
    assert.equal(sup.role, 'superior');
    // Como o superior de um cliente: tem "configurar" (dashboards), mas treinar gestores é só do proprietário.
    assert.ok(sup.permissions.includes('configurar'));
    assert.equal((await colab.post('/api/agents', { name: 'Meu', area: 'Financeiro', roleDescription: 'x'.repeat(30) })).status, 403);
    assert.equal((await colab.post('/api/team/invites', { email: 'dono3@ec11.com', role: 'owner' })).status, 400);
    const donoId = (await ec11.get('/api/auth/me')).body.user.id;
    assert.equal((await colab.del(`/api/team/members/${donoId}`)).status, 400, 'quem administra a plataforma não sai por aqui');
    assert.equal((await colab.put(`/api/team/members/${donoId}`, { role: 'colaborador' })).status, 403);

    // Promover a proprietário na EC11 não rebaixa quem já é.
    assert.equal((await ec11.put(`/api/team/members/${colabId}`, { role: 'owner' })).status, 200);
    assert.equal((await ec11.get('/api/auth/me')).body.user.role, 'owner');
    const promovido = (await colab.get('/api/auth/me')).body.user;
    assert.equal(promovido.isPlatformAdmin, true);
    assert.equal(promovido.isProprietario, true);
    assert.ok(promovido.permissions.includes('configurar'));
  });
});
