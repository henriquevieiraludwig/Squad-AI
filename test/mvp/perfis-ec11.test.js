// Perfis na EC11 x proprietários. Só o proprietário (perfil 'owner' da EC11) mantém a plataforma: console,
// clientes, pessoas, matriz, criar e treinar gestores, curadoria. Superior, responsável e colaborador da EC11 se
// comportam exatamente como o mesmo perfil num cliente: recorte por área, sem "configurar", sem Sala do Dono.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { AREA_BY_ID, AREA_IDS } from '../../shared/catalogoAreas.js';
import { PADRAO } from '../../shared/permissoes.js';

describe('perfis da EC11: proprietário mantém a plataforma; os demais são perfis comuns', () => {
  let P;
  let dono; // proprietário da EC11
  let ec11Org;
  const ec11 = {}; // superior, responsavel, colaborador da EC11 (clientes HTTP)
  const ids = {};
  let cliente;
  let clienteResp;
  let clienteOrg;
  let fin;

  async function pessoa(admin, { name, email, role, area }) {
    const r = await admin.post('/api/team/members', { name, email, role, password: 'senhaforte1' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    if (area) assert.equal((await admin.put(`/api/people/${r.body.id}`, { area, jobTitle: 'Analista' })).status, 200);
    const c = P.client();
    assert.equal((await c.post('/api/auth/login', { email, password: 'senhaforte1' })).status, 200);
    return { c, id: r.body.id };
  }

  before(async () => {
    P = await startPlatform();
    const { createToken } = await import('../../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'henrique@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    dono = P.client();
    await dono.post(`/api/invites/${raw}/accept`, { name: 'Henrique', password: 'senhaforte1' });
    await dono.post('/api/platform/my-company', { name: 'EC11' });
    ec11Org = (await dono.get('/api/auth/me')).body.user.orgId;
    fin = (await dono.get('/api/agents')).body.agents.find((a) => a.gestor === 'financeiro');
    for (const role of ['superior', 'responsavel', 'colaborador']) {
      const p = await pessoa(dono, { name: `EC11 ${role}`, email: `${role}@ec11.com`, role, area: 'Financeiro' });
      ec11[role] = p.c;
      ids[role] = p.id;
    }
    cliente = P.client();
    await cliente.post('/api/auth/signup', { name: 'Ana', company: 'Cantina Perfis', email: 'ana@perfis.com', password: 'senhaforte1' });
    clienteOrg = (await cliente.get('/api/auth/me')).body.user.orgId;
    clienteResp = (await pessoa(cliente, { name: 'Rui', email: 'rui@perfis.com', role: 'responsavel', area: 'Financeiro' })).c;
  });
  after(async () => {
    await P.stop();
  });

  it('o proprietário da EC11 é marcado e mantém a plataforma (treino, console, matriz, Sala do Dono)', async () => {
    const me = (await dono.get('/api/auth/me')).body.user;
    assert.equal(me.isStudio, true);
    assert.equal(me.isProprietario, true);
    assert.equal(me.isPlatformAdmin, true);
    assert.equal(me.roleLabel, 'Proprietário');
    assert.ok(me.permissions.includes('configurar'));

    const sk = await dono.post(`/api/agents/${fin.id}/skills`, { name: 'Leitura de margem', description: 'Quando pedirem a margem do mês.', instructions: 'Leia o mês com ler_financeiro e compare com o anterior, sempre com a fonte.' });
    assert.equal(sk.status, 201);
    assert.equal((await dono.get(`/api/agents/${fin.id}/skills`)).status, 200);
    assert.equal((await dono.post('/api/knowledge', { title: 'Contexto', text: 'Material de treino do gestor financeiro.' })).status, 201);
    assert.equal((await dono.get('/api/platform/gestores')).status, 200);
    assert.equal((await dono.get('/api/platform/clientes')).status, 200);
    assert.equal((await dono.get('/api/platform/users?q=ec11')).status, 200);
    assert.equal((await dono.get(`/api/platform/orgs/${clienteOrg}/acessos`)).status, 200);
    assert.equal((await dono.get('/api/dono/painel')).status, 200);
    assert.equal((await dono.get('/api/departamentos')).status, 200);
    assert.equal((await dono.get('/api/estrategia')).body.podeEmpresa, true);
    assert.equal((await dono.get('/api/usage/report')).status, 200);
    const det = (await dono.get(`/api/agents/${fin.id}`)).body.agent;
    assert.equal(det.managedByEc11, false, 'o proprietário treina');
    assert.ok(det.roleDescription.length > 0);
  });

  for (const role of ['superior', 'responsavel', 'colaborador']) {
    it(`${role} da EC11: perfil comum, sem "configurar" e sem manutenção da plataforma`, async () => {
      const c = ec11[role];
      const me = (await c.get('/api/auth/me')).body.user;
      assert.equal(me.isStudio, true, 'continua no portal da EC11');
      assert.equal(me.isProprietario, false);
      assert.equal(me.isPlatformAdmin, false);
      assert.equal(me.isPartnerAdmin, false);
      assert.ok(!me.permissions.includes('configurar'), 'não configura a plataforma');
      assert.deepEqual([...me.permissions].sort(), [...PADRAO[role]].sort(), 'exatamente o padrão do perfil, como num cliente sem matriz');

      // Treino dos gestores (estúdio).
      assert.equal((await c.post('/api/agents', { name: 'Meu', area: 'Financeiro', roleDescription: 'x'.repeat(30) })).status, 403);
      assert.equal((await c.put(`/api/agents/${fin.id}`, { roleDescription: 'y'.repeat(40) })).status, 403);
      assert.equal((await c.get(`/api/agents/${fin.id}/skills`)).status, 403);
      assert.equal((await c.post(`/api/agents/${fin.id}/skills`, { name: 'X skill', description: 'quando pedirem algo', instructions: 'z'.repeat(30) })).status, 403);
      assert.equal((await c.post(`/api/agents/${fin.id}/memories`, { content: 'lembrança de treino' })).status, 403);
      assert.equal((await c.put(`/api/agents/${fin.id}/tools`, { tools: {} })).status, 403);
      assert.equal((await c.post('/api/knowledge', { title: 'Doc', text: 'conteúdo do documento' })).status, 403);
      assert.equal((await c.post('/api/processes', { title: 'Proc', steps: ['a'] })).status, 403);
      assert.equal((await c.post('/api/base', { kind: 'constituicao', title: 'X', content: 'x'.repeat(30) })).status, 403);
      const det = (await c.get(`/api/agents/${fin.id}`)).body.agent;
      assert.equal(det.managedByEc11, true);
      assert.equal(det.roleDescription, '', 'instruções de treino não aparecem');

      // Console, Clientes, Pessoas, matriz, consumo.
      assert.equal((await c.get('/api/platform/gestores')).status, 403);
      assert.equal((await c.put(`/api/platform/orgs/${clienteOrg}/gestores`, { modelos: [] })).status, 403);
      assert.equal((await c.get(`/api/platform/orgs/${clienteOrg}/acessos`)).status, 403);
      assert.equal((await c.put(`/api/platform/orgs/${clienteOrg}/acessos`, { padrao: true })).status, 403);
      assert.equal((await c.get('/api/platform/clientes')).status, 403);
      assert.equal((await c.get('/api/platform/users?q=a')).status, 403);
      assert.equal((await c.post(`/api/platform/users/${ids.colaborador}/move`, { orgId: clienteOrg })).status, 403);
      assert.equal((await c.get('/api/platform/orgs')).status, 403);
      assert.equal((await c.get('/api/partner/me/clients')).status, 403);
      assert.equal((await c.get('/api/usage/report')).status, 403);

      // Sala do Dono: painel, departamentos e objetivo da empresa.
      assert.equal((await c.get('/api/dono/painel')).status, 403);
      assert.equal((await c.get('/api/departamentos')).status, 403);
      assert.equal((await c.put('/api/departamentos/financeiro', { active: true })).status, 403);
      assert.equal((await c.get('/api/estrategia')).body.podeEmpresa, false);
      assert.equal((await c.post('/api/estrategia/objetivos', { title: 'Crescer', why: 'x', start: '2026-01-01', end: '2026-12-31' })).status, 403);

      // A equipe: não convida proprietário.
      assert.equal((await c.get('/api/team')).body.inviteRoles.includes('owner'), false);
    });
  }

  it('responsável do Financeiro na EC11: age no Financeiro; só indicadores das áreas que o afetam; nada nas outras', async () => {
    const r = (await ec11.responsavel.get('/api/areas')).body;
    assert.equal(r.posicao, 'responsavel');
    const nivel = Object.fromEntries(r.areas.map((a) => [a.id, a.acesso]));
    assert.equal(nivel.financeiro, 'agir');
    const afeta = AREA_BY_ID.financeiro.afeta;
    for (const id of AREA_IDS) {
      if (id === 'financeiro') continue;
      assert.equal(nivel[id], afeta.includes(id) ? 'indicadores' : 'nada', `área ${id}`);
    }
    // Registros de outra área: não revela que existem.
    const outra = AREA_IDS.find((id) => id !== 'financeiro' && !afeta.includes(id));
    assert.equal((await ec11.responsavel.get(`/api/areas/${outra}/acoes`)).status, 404);
    // Colaborador da EC11: só registros da própria área.
    const col = (await ec11.colaborador.get('/api/areas')).body;
    assert.equal(col.posicao, 'colaborador');
    assert.equal(col.areas.find((a) => a.id === 'financeiro').acesso, 'registros');
    assert.ok(col.areas.filter((a) => a.id !== 'financeiro').every((a) => a.acesso === 'nada'));
    // O proprietário vê tudo da EC11.
    assert.equal((await dono.get('/api/areas')).body.posicao, 'dono');
  });

  it('o colaborador da EC11 conversando com um gestor não propõe habilidade (treino é do proprietário)', async () => {
    await ec11.colaborador.post(`/api/agents/${fin.id}/chat`, { message: 'oi' });
    const nomes = (P.fakes.claude.requests.at(-1).tools || []).map((t) => t.name);
    assert.ok(!nomes.includes('propor_habilidade'));
    await dono.post(`/api/agents/${fin.id}/chat`, { message: 'oi' });
    assert.ok((P.fakes.claude.requests.at(-1).tools || []).map((t) => t.name).includes('propor_habilidade'));
  });

  it('proprietário remove e promove; o superior da EC11 não', async () => {
    assert.equal((await ec11.superior.put(`/api/team/members/${ids.colaborador}`, { role: 'owner' })).status, 403);
    const donoId = (await dono.get('/api/auth/me')).body.user.id;
    assert.notEqual((await ec11.superior.del(`/api/team/members/${donoId}`)).status, 200);
  });

  it('no cliente: o dono entra na Sala do Dono; o responsável recebe 403', async () => {
    const me = (await cliente.get('/api/auth/me')).body.user;
    assert.equal(me.isProprietario, false, 'dono de cliente não é proprietário da plataforma');
    assert.equal(me.roleLabel, 'Dono');
    assert.equal((await cliente.get('/api/dono/painel')).status, 200);
    assert.equal((await cliente.get('/api/departamentos')).status, 200);
    assert.equal((await cliente.get('/api/estrategia')).body.podeEmpresa, true);
    assert.equal((await cliente.get('/api/platform/clientes')).status, 403);
    assert.equal((await clienteResp.get('/api/dono/painel')).status, 403);
    assert.equal((await clienteResp.get('/api/departamentos')).status, 403);
    assert.equal((await clienteResp.put('/api/departamentos/financeiro', { active: true })).status, 403);
    assert.equal((await clienteResp.post('/api/estrategia/objetivos', { title: 'Crescer', why: 'x', start: '2026-01-01', end: '2026-12-31' })).status, 403);
    // E nada cruza empresas: o dono do cliente não lê a EC11.
    assert.notEqual(clienteOrg, ec11Org);
  });
});
