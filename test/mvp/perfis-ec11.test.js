// Perfis na EC11 x proprietários. Só o proprietário (perfil 'owner' da EC11) mantém a plataforma: console,
// clientes, pessoas, matriz, criar e treinar gestores, curadoria. Superior, responsável e colaborador da EC11 se
// comportam exatamente como o mesmo perfil num cliente: recorte por área, sem Sala do Dono, sem material de treino.
// A EC11 é só organizations.is_studio; o console do parceiro padrão é só do proprietário (exceto na implantação).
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
  let clienteSup;
  let docId; // contexto de treino da EC11
  let procId; // processo de treino da EC11
  let baseId; // rascunho da base compartilhada
  let outroDonoId; // segundo proprietário da EC11, sem ser administrador do parceiro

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
    clienteSup = (await pessoa(cliente, { name: 'Sara', email: 'sara@perfis.com', role: 'superior', area: 'Comercial' })).c;

    // Material de treino e curadoria criados pelo proprietário.
    const d = await dono.post('/api/knowledge', { title: 'Contexto', text: 'Material de treino do gestor financeiro.' });
    assert.equal(d.status, 201);
    docId = d.body.doc.id;
    const pr = await dono.post('/api/processes', { title: 'Fechamento do caixa', agentId: fin.id, trigger: 'Toda sexta', steps: ['Somar entradas', 'Conferir extrato'] });
    assert.equal(pr.status, 201, JSON.stringify(pr.body));
    procId = pr.body.process?.id ?? pr.body.id;
    const b = await dono.post('/api/base', { kind: 'constituicao', title: 'Princípio rascunho', content: 'Toda decisão relevante tem dono, prazo e evidência.' });
    assert.equal(b.status, 201);
    baseId = b.body.id;
    const o2 = await dono.post('/api/team/members', { name: 'Leonir', email: 'leonir@ec11.com', role: 'owner', password: 'senhaforte1' });
    assert.equal(o2.status, 201);
    outroDonoId = o2.body.id;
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
    assert.equal((await dono.get('/api/knowledge')).status, 200);
    assert.equal((await dono.get(`/api/knowledge/${docId}`)).status, 200);
    assert.equal((await dono.get('/api/processes')).status, 200);
    assert.equal((await dono.get(`/api/agents/${fin.id}/memories`)).status, 200);
    assert.ok((await dono.get('/api/base')).body.entradas.some((e) => e.id === baseId), 'o proprietário vê o rascunho');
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
    it(`${role} da EC11: igual ao mesmo perfil num cliente, sem manutenção da plataforma`, async () => {
      const c = ec11[role];
      const me = (await c.get('/api/auth/me')).body.user;
      assert.equal(me.isStudio, true, 'continua no portal da EC11');
      assert.equal(me.isProprietario, false);
      assert.equal(me.isPlatformAdmin, false);
      assert.equal(me.isPartnerAdmin, false);
      // Exatamente o que o mesmo perfil recebe num cliente sem matriz: o padrão e, para o superior, "configurar".
      const esperado = role === 'superior' ? [...PADRAO.superior, 'configurar'] : PADRAO[role];
      assert.deepEqual([...me.permissions].sort(), [...esperado].sort());

      // Treino dos gestores (estúdio).
      assert.equal((await c.post('/api/agents', { name: 'Meu', area: 'Financeiro', roleDescription: 'x'.repeat(30) })).status, 403);
      assert.equal((await c.put(`/api/agents/${fin.id}`, { roleDescription: 'y'.repeat(40) })).status, 403);
      assert.equal((await c.get(`/api/agents/${fin.id}/skills`)).status, 403);
      assert.equal((await c.post(`/api/agents/${fin.id}/skills`, { name: 'X skill', description: 'quando pedirem algo', instructions: 'z'.repeat(30) })).status, 403);
      assert.equal((await c.post(`/api/agents/${fin.id}/memories`, { content: 'lembrança de treino' })).status, 403);
      assert.equal((await c.put(`/api/agents/${fin.id}/tools`, { tools: {} })).status, 403);
      assert.equal((await c.post('/api/knowledge', { title: 'Doc', text: 'conteúdo do documento' })).status, 403);
      assert.equal((await c.post('/api/processes', { title: 'Proc', steps: ['a'] })).status, 403);
      assert.equal((await c.del(`/api/knowledge/${docId}`)).status, 403);
      assert.equal((await c.del(`/api/processes/${procId}`)).status, 403);
      assert.equal((await c.post(`/api/processes/${procId}/curadoria`, { decisao: 'aprovar' })).status, 403);
      assert.equal((await c.post('/api/base', { kind: 'constituicao', title: 'X', content: 'x'.repeat(30) })).status, 403);
      assert.equal((await c.post(`/api/base/${baseId}/aprovar`)).status, 403);
      const base = (await c.get('/api/base')).body;
      assert.ok(!base.entradas.some((e) => e.id === baseId), 'rascunho da curadoria não aparece');
      assert.equal(base.ec11, false);

      // Material de treino: não lê contexto, processos nem memória dos gestores.
      assert.equal((await c.get('/api/knowledge')).status, 403);
      assert.equal((await c.get(`/api/knowledge/${docId}`)).status, 403);
      assert.equal((await c.get('/api/processes')).status, 403);
      assert.equal((await c.get(`/api/agents/${fin.id}/memories`)).status, 403);
      const det = (await c.get(`/api/agents/${fin.id}`)).body.agent;
      assert.equal(det.managedByEc11, true);
      assert.equal(det.roleDescription, '', 'instruções de treino não aparecem');
      assert.deepEqual((await c.get(`/api/agents/${fin.id}`)).body.processes, []);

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
      assert.equal((await c.put(`/api/partner/me/clients/${clienteOrg}`, { status: 'suspensa' })).status, 403);
      assert.equal((await c.del(`/api/partner/me/clients/${clienteOrg}`, { confirm: 'Cantina Perfis' })).status, 403);
      assert.equal((await c.post('/api/partner/me/team', { email: 'novo@ec11.com' })).status, 403);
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

  it('responsável do Financeiro na EC11: age no Financeiro e não vê nenhuma outra área', async () => {
    const r = (await ec11.responsavel.get('/api/areas')).body;
    assert.equal(r.posicao, 'responsavel');
    const nivel = Object.fromEntries(r.areas.map((a) => [a.id, a.acesso]));
    assert.equal(nivel.financeiro, 'agir');
    const afeta = AREA_BY_ID.financeiro.afeta;
    for (const id of AREA_IDS) {
      if (id === 'financeiro') continue;
      // Área sem acesso nem aparece na lista (fica 'nada').
      assert.equal(nivel[id] ?? 'nada', 'nada', `área ${id}`);
    }
    // Registros de outra área: não revela que existem.
    const outra = AREA_IDS.find((id) => id !== 'financeiro' && !afeta.includes(id));
    assert.equal((await ec11.responsavel.get(`/api/areas/${outra}/acoes`)).status, 404);
    // Nem os indicadores das áreas que afetam a dele.
    if (afeta[0]) assert.equal((await ec11.responsavel.get(`/api/areas/${afeta[0]}/bi`)).status, 404);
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
    // Proprietário que não administra o parceiro: o superior recebe 403 (não é o caso do administrador protegido).
    assert.equal((await ec11.superior.del(`/api/team/members/${outroDonoId}`)).status, 403);
    assert.equal((await ec11.superior.put(`/api/team/members/${outroDonoId}`, { role: 'colaborador' })).status, 403);
    assert.equal((await dono.del(`/api/team/members/${outroDonoId}`)).status, 200, 'outro proprietário remove');
  });

  it('o proprietário convida a equipe da plataforma; só ele', async () => {
    assert.equal((await dono.post('/api/partner/me/team', { email: 'jose@ec11.com' })).status, 201);
    assert.equal((await cliente.post('/api/partner/me/team', { email: 'x@perfis.com' })).status, 403);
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
    // E nada cruza empresas: o dono do cliente não lê o material nem os gestores da EC11.
    assert.equal((await cliente.get(`/api/knowledge/${docId}`)).status, 404);
    assert.equal((await cliente.get(`/api/agents/${fin.id}`)).status, 404);
    assert.equal((await cliente.get(`/api/agents/${fin.id}/memories`)).status, 404);
    assert.ok(!(await cliente.get('/api/knowledge')).body.docs.some((x) => x.id === docId));
    assert.equal((await dono.get('/api/auth/me')).body.user.orgId, ec11Org);
  });

  it('superior do cliente: objetivo da empresa é do dono (403); objetivo da própria área, sim', async () => {
    const corpo = { title: 'Crescer 20%', why: 'Abrir a segunda loja', start: '2026-01-01', end: '2026-12-31' };
    const emp = await cliente.post('/api/estrategia/objetivos', corpo);
    assert.equal(emp.status, 201);
    assert.equal((await clienteSup.post('/api/estrategia/objetivos', corpo)).status, 403);
    assert.equal((await clienteSup.put(`/api/estrategia/objetivos/${emp.body.id}`, { status: 'concluido' })).status, 403);
    assert.equal((await clienteSup.get('/api/estrategia')).body.podeEmpresa, false);
    const area = await clienteSup.post('/api/estrategia/objetivos', { ...corpo, title: 'Vender mais', area: 'comercial', parentId: emp.body.id });
    assert.equal(area.status, 201, JSON.stringify(area.body));
    assert.equal((await clienteSup.post('/api/estrategia/objetivos', { ...corpo, area: 'juridico', parentId: emp.body.id })).status, 403, 'fora do escopo');
  });

  it('superior do cliente tem "configurar", mas requireStudio barra o treino', async () => {
    const me = (await clienteSup.get('/api/auth/me')).body.user;
    assert.ok(me.permissions.includes('configurar'));
    assert.equal((await clienteSup.post('/api/knowledge', { title: 'Doc', text: 'conteúdo do documento' })).status, 403);
    const r = await clienteSup.post('/api/agents', { name: 'Meu', area: 'Financeiro', roleDescription: 'x'.repeat(30) });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'treino_ec11', 'quem barrou foi requireStudio');
  });

  it('cliente com vários sócios donos: dono adiciona dono; ninguém é rebaixado; superior nunca dá o perfil de dono', async () => {
    const meAntes = (await cliente.get('/api/auth/me')).body.user;
    const socio = await pessoa(cliente, { name: 'Sócio', email: 'socio@perfis.com', role: 'owner' });
    assert.equal((await socio.c.get('/api/auth/me')).body.user.role, 'owner');
    assert.equal((await socio.c.get('/api/dono/painel')).status, 200);
    assert.equal((await cliente.get('/api/dono/painel')).status, 200);
    assert.equal((await cliente.get('/api/auth/me')).body.user.role, 'owner', 'o dono original continua dono');
    // Promover a dono pelo papel também não rebaixa ninguém.
    const resp2 = await pessoa(cliente, { name: 'Resp Dois', email: 'resp2@perfis.com', role: 'responsavel' });
    assert.equal((await socio.c.put(`/api/team/members/${resp2.id}`, { role: 'owner' })).status, 200);
    const donos = await P.db.all("SELECT id FROM users WHERE org_id = $1 AND role = 'owner' ORDER BY id", [clienteOrg]);
    assert.deepEqual(donos.map((d) => d.id).sort(), [meAntes.id, socio.id, resp2.id].sort());
    // Convite de dono pelo dono.
    assert.equal((await cliente.post('/api/team/invites', { email: 'socio3@perfis.com', role: 'owner' })).status, 201);
    // O superior (que administra a equipe) nunca dá o perfil de dono nem mexe em dono.
    const sup = (await clienteSup.get('/api/auth/me')).body.user;
    assert.ok(sup.permissions.includes('equipe'));
    assert.equal((await clienteSup.post('/api/team/members', { name: 'X', email: 'x9@perfis.com', role: 'owner', password: 'senhaforte1' })).status, 400);
    assert.equal((await clienteSup.post('/api/team/invites', { email: 'x8@perfis.com', role: 'owner' })).status, 400);
    assert.equal((await clienteSup.put(`/api/team/members/${resp2.id}`, { role: 'superior' })).status, 403);
    assert.equal((await clienteSup.del(`/api/team/members/${resp2.id}`)).status, 403);
    assert.ok(!(await clienteSup.get('/api/team')).body.inviteRoles.includes('owner'));
    // Um dono tira o perfil de outro (sobram donos) e remove outro dono.
    assert.equal((await cliente.put(`/api/team/members/${resp2.id}`, { role: 'superior' })).status, 200);
    assert.equal((await cliente.del(`/api/team/members/${socio.id}`)).status, 200);
    assert.equal((await cliente.get('/api/auth/me')).body.user.role, 'owner');
  });

  it('na EC11 o proprietário promove a proprietário em Equipe; Pessoas traz para a EC11 como colaborador', async () => {
    const p = await pessoa(dono, { name: 'José Luiz', email: 'jose.luiz@ec11.com', role: 'superior' });
    assert.equal((await dono.put(`/api/team/members/${p.id}`, { role: 'owner' })).status, 200);
    const me = (await p.c.get('/api/auth/me')).body.user;
    assert.equal(me.isProprietario, true);
    assert.equal(me.isPlatformAdmin, true);
    assert.equal((await dono.get('/api/auth/me')).body.user.role, 'owner', 'o outro proprietário continua');
    // A equipe da plataforma no console lista os proprietários, marcados.
    const team = (await dono.get('/api/partner/me/team')).body.members;
    const jose = team.find((m) => m.id === p.id);
    assert.ok(jose, 'proprietário aparece na equipe da plataforma');
    assert.equal(jose.proprietario, true);
    assert.equal(jose.partnerAdmin, false);
    assert.equal(team.find((m) => m.email === 'henrique@ec11.com').proprietario, true);

    // Pessoas: sem perfil escolhido, quem chega na EC11 é colaborador (não proprietário).
    const vem = await pessoa(cliente, { name: 'Vem', email: 'vem@perfis.com', role: 'colaborador' });
    assert.equal((await dono.post(`/api/platform/users/${vem.id}/move`, { orgId: ec11Org })).status, 200);
    assert.equal((await P.db.get('SELECT role FROM users WHERE id = $1', [vem.id])).role, 'colaborador');
  });

  it('auditoria da EC11: o espelho do console (empresas clientes) é só dos proprietários', async () => {
    assert.equal((await dono.put(`/api/partner/me/clients/${clienteOrg}`, { name: 'Cantina Perfis' })).status, 200);
    const doDono = (await dono.get('/api/audit')).body.entries;
    assert.ok(doDono.some((e) => e.entity === 'organizacao' && /pelo console/.test(e.action)), 'o proprietário vê o espelho');
    const sup = await ec11.superior.get('/api/audit');
    assert.equal(sup.status, 200);
    assert.ok(!sup.body.entries.some((e) => e.entity === 'organizacao'), 'o superior da EC11 não vê');
    assert.ok(!JSON.stringify(sup.body).includes('ana@perfis.com'));
  });

  it('o console não suspende, não muda o plano nem exclui a EC11', async () => {
    assert.equal((await dono.put(`/api/partner/me/clients/${ec11Org}`, { status: 'suspensa' })).status, 409);
    assert.equal((await dono.put(`/api/partner/me/clients/${ec11Org}`, { limits: { members: 3 } })).status, 409);
    assert.equal((await dono.del(`/api/partner/me/clients/${ec11Org}`, { confirm: 'EC11' })).status, 409);
    const org = await P.db.get('SELECT status, limits FROM organizations WHERE id = $1', [ec11Org]);
    assert.equal(org.status, 'ativa');
    assert.equal((await dono.get('/api/auth/me')).body.user.orgStatus, 'ativa');
  });

  it('PENN: várias chamadas ao mesmo tempo criam um só interlocutor', async () => {
    const c = P.client();
    await c.post('/api/auth/signup', { name: 'Gil', company: 'Oficina Penn', email: 'gil@penn.com', password: 'senhaforte1' });
    const org = (await c.get('/api/auth/me')).body.user.orgId;
    const rs = await Promise.all(Array.from({ length: 6 }, () => c.post('/api/penn/agent')));
    assert.ok(rs.every((r) => r.status === 200));
    assert.equal(new Set(rs.map((r) => r.body.agent.id)).size, 1);
    assert.equal((await P.db.get("SELECT COUNT(*)::int AS n FROM agents WHERE org_id = $1 AND area = 'Interlocutor'", [org])).n, 1);
  });
});

describe('migrações: EC11 marcada uma vez e proprietário só para quem administra a plataforma', () => {
  let P;
  let MIGRATIONS;
  before(async () => {
    P = await startPlatform();
    ({ MIGRATIONS } = await import('../../server/schema.js'));
  });
  after(async () => {
    await P.stop();
  });
  const rodar = async (marca) => {
    const sql = MIGRATIONS.find((m) => m.includes(marca));
    assert.ok(sql, marca);
    for (const stmt of sql.split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) await P.db.run(stmt);
  };
  const MARCA_EC11 = 'Marca no máximo UMA empresa por parceiro padrão';
  const MARCA_DONOS = "Proprietário = perfil 'owner' da EC11";
  const empresa = async (name) => (await P.db.get('INSERT INTO organizations (partner_id, name, slug) VALUES ($1, $2, $3) RETURNING id', [P.platform.id, name, name.toLowerCase().replace(/\W+/g, '-')])).id;
  const gente = async (orgId, email, role, admin = false) =>
    (await P.db.get('INSERT INTO users (partner_id, org_id, name, email, password_hash, role, is_partner_admin) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id', [P.platform.id, orgId, email, email, 'x', role, admin])).id;
  const estudios = async () => (await P.db.all('SELECT name FROM organizations WHERE is_studio ORDER BY id')).map((o) => o.name);

  it('backfill do is_studio: no máximo uma, preferindo "EC11..."; sem ela, a mais antiga com administrador', async () => {
    const alfa = await empresa('Alfa');
    await gente(alfa, 'adm@alfa.com', 'owner', true);
    const ec = await empresa('EC11 Inteligência');
    const gama = await empresa('Gama');
    await gente(gama, 'adm@gama.com', 'owner', true);
    await rodar(MARCA_EC11);
    assert.deepEqual(await estudios(), ['EC11 Inteligência']);
    await rodar(MARCA_EC11);
    assert.deepEqual(await estudios(), ['EC11 Inteligência'], 'com estúdio, não marca outra');

    await P.db.run('UPDATE organizations SET is_studio = false');
    await P.db.run("UPDATE organizations SET name = 'Beta' WHERE id = $1", [ec]);
    await rodar(MARCA_EC11);
    assert.deepEqual(await estudios(), ['Alfa'], 'a mais antiga com administrador do parceiro');
  });

  it('rebaixa a superior os donos da EC11 que não administram a plataforma, se sobra um proprietário', async () => {
    await P.db.run('UPDATE organizations SET is_studio = false');
    const ec = await empresa('EC11 Matriz');
    await P.db.run('UPDATE organizations SET is_studio = true WHERE id = $1', [ec]);
    const henrique = await gente(ec, 'h@ec11m.com', 'owner', true);
    const leonir = await gente(ec, 'l@ec11m.com', 'owner');
    const ana = await gente(ec, 'a@ec11m.com', 'colaborador');
    // Outra empresa marcada como estúdio sem nenhum administrador do parceiro: nada muda.
    const solta = await empresa('Estúdio Solto');
    await P.db.run('UPDATE organizations SET is_studio = true WHERE id = $1', [solta]);
    const so = await gente(solta, 's@solto.com', 'owner');
    // Cliente: dono continua dono.
    const cli = await empresa('Cliente Mig');
    const donoCli = await gente(cli, 'd@cli.com', 'owner');
    await rodar(MARCA_DONOS);
    const role = async (id) => (await P.db.get('SELECT role FROM users WHERE id = $1', [id])).role;
    assert.equal(await role(henrique), 'owner');
    assert.equal(await role(leonir), 'superior');
    assert.equal(await role(ana), 'colaborador');
    assert.equal(await role(so), 'owner', 'sem proprietário administrador, nada muda');
    assert.equal(await role(donoCli), 'owner', 'cliente não é afetado');
  });
});

describe('console da plataforma: só o proprietário; EC11 só por is_studio', () => {
  let P;
  let implantador;
  let solto;
  let clienteOrg;
  before(async () => {
    P = await startPlatform();
  });
  after(async () => {
    await P.stop();
  });

  const convidarAdmin = async (email) => {
    const { createToken } = await import('../../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email, role: 'partner_admin', ttlMs: 60_000 });
    const c = P.client();
    assert.equal((await c.post(`/api/invites/${raw}/accept`, { name: email.split('@')[0], password: 'senhaforte1' })).status, 201);
    return c;
  };

  it('implantação: sem EC11, o administrador do parceiro padrão usa o console só para criá-la', async () => {
    implantador = await convidarAdmin('henrique@ec11.com');
    const me = (await implantador.get('/api/auth/me')).body.user;
    assert.equal(me.orgId, null);
    assert.equal(me.isPlatformAdmin, true);
    assert.equal((await implantador.get('/api/platform/clientes')).status, 200);
    assert.equal((await implantador.post('/api/partner/me/team', { email: 'x@ec11.com' })).status, 403, 'equipe da plataforma só pelo proprietário');
    assert.equal((await implantador.post('/api/platform/my-company', { name: 'EC11' })).status, 201);
    const depois = (await implantador.get('/api/auth/me')).body.user;
    assert.equal(depois.isStudio, true);
    assert.equal(depois.isProprietario, true);
    const org = await P.db.get('SELECT is_studio FROM organizations WHERE id = $1', [depois.orgId]);
    assert.equal(org.is_studio, true, 'a EC11 nasce marcada');
  });

  it('com a EC11 criada, administrador do parceiro sem empresa não usa o console', async () => {
    const cl = P.client();
    await cl.post('/api/auth/signup', { name: 'Ana', company: 'Cantina Console', email: 'ana@console.com', password: 'senhaforte1' });
    clienteOrg = (await cl.get('/api/auth/me')).body.user.orgId;
    solto = await convidarAdmin('solto@ec11.com');
    const me = (await solto.get('/api/auth/me')).body.user;
    assert.equal(me.isPlatformAdmin, false);
    assert.equal(me.isPartnerAdmin, false);
    assert.equal((await solto.get('/api/platform/clientes')).status, 403);
    assert.equal((await solto.get('/api/platform/users?q=a')).status, 403);
    assert.equal((await solto.get(`/api/platform/orgs/${clienteOrg}/acessos`)).status, 403);
    assert.equal((await solto.get('/api/platform/partners')).status, 403);
    assert.equal((await solto.post('/api/platform/partners', { name: 'X', slug: 'xis', adminEmail: 'x@x.com' })).status, 403);
    // Uma só EC11: o segundo administrador não cria outra empresa (409) e nada é criado.
    const antes = (await P.db.get('SELECT COUNT(*)::int AS n FROM organizations')).n;
    const mc = await solto.post('/api/platform/my-company', { name: 'Outra EC11' });
    assert.equal(mc.status, 409);
    assert.match(mc.body.error, /A EC11 já existe/);
    assert.equal((await P.db.get('SELECT COUNT(*)::int AS n FROM organizations')).n, antes);
    assert.equal((await P.db.get('SELECT COUNT(*)::int AS n FROM organizations WHERE is_studio')).n, 1);
    assert.equal((await solto.get('/api/auth/me')).body.user.orgId, null);
    assert.equal((await solto.post('/api/partner/me/team', { email: 'y@ec11.com' })).status, 403);
    // O proprietário continua com o console.
    assert.equal((await implantador.get('/api/platform/partners')).status, 200);
    assert.equal((await implantador.get(`/api/platform/orgs/${clienteOrg}/acessos`)).status, 200);
  });

  it('administrador do parceiro levado ou incluído num cliente não transforma o cliente em EC11', async () => {
    const soltoId = (await solto.get('/api/auth/me')).body.user.id;
    // Pela ferramenta Pessoas (a outra frente pode recusar a mudança; em qualquer caso o cliente não vira EC11).
    await implantador.post(`/api/platform/users/${soltoId}/move`, { orgId: clienteOrg, role: 'colaborador' });
    // E incluído direto no banco, como dono.
    await P.db.run("UPDATE users SET org_id = $2, role = 'owner' WHERE id = $1", [soltoId, clienteOrg]);
    const c = P.client();
    assert.equal((await c.post('/api/auth/login', { email: 'solto@ec11.com', password: 'senhaforte1' })).status, 200);
    const me = (await c.get('/api/auth/me')).body.user;
    assert.equal(me.orgId, clienteOrg);
    assert.equal(me.isStudio, false);
    assert.equal(me.isProprietario, false);
    assert.equal(me.isPlatformAdmin, false);
    assert.equal((await c.get('/api/platform/clientes')).status, 403);
    assert.equal((await P.db.get('SELECT is_studio FROM organizations WHERE id = $1', [clienteOrg])).is_studio, false);
    const { studioOrgIds } = await import('../../server/estudio.js');
    assert.ok(!(await studioOrgIds()).includes(clienteOrg));
    const { limitsFor } = await import('../../server/usage.js');
    assert.ok(!(await limitsFor(clienteOrg)).unlimited, 'cliente não ganha o plano da EC11');
  });
});
