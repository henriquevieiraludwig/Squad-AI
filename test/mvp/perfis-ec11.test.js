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

  it('responsável do Financeiro na EC11: age no Financeiro; só indicadores das áreas que o afetam; nada nas outras', async () => {
    const r = (await ec11.responsavel.get('/api/areas')).body;
    assert.equal(r.posicao, 'responsavel');
    const nivel = Object.fromEntries(r.areas.map((a) => [a.id, a.acesso]));
    assert.equal(nivel.financeiro, 'agir');
    const afeta = AREA_BY_ID.financeiro.afeta;
    for (const id of AREA_IDS) {
      if (id === 'financeiro') continue;
      // Área sem acesso nem aparece na lista (fica 'nada').
      assert.equal(nivel[id] ?? 'nada', afeta.includes(id) ? 'indicadores' : 'nada', `área ${id}`);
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
