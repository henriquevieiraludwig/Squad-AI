// Gestor Comercial IA, fase 1, critério de aceite: autenticado como empresa A, nenhuma leitura ou escrita alcança a
// empresa B, por API, por consulta direta ao banco (papel penn_app + políticas por linha) e por busca.
// Também: auditoria dos eventos do módulo, uso medido por empresa e papéis da matriz.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { startPlatform } from './helpers.js';
import { normalizarEndereco, mascararEndereco } from '../shared/comercial.js';

describe('Comercial IA: isolamento entre empresas', () => {
  let P;
  let A;
  let B;
  let colab;
  let orgA;
  let orgB;
  let contatoA;
  let contatoB;
  let leadB;
  let comOrg;

  before(async () => {
    P = await startPlatform();
    ({ comOrg } = await import('../server/comercial/banco.js'));
    A = P.client();
    B = P.client();
    assert.equal((await A.post('/api/auth/signup', { name: 'Ana', company: 'Moveis A', email: 'ana@a.test', password: 'senhaforte1' })).status, 201);
    assert.equal((await B.post('/api/auth/signup', { name: 'Bia', company: 'Clinica B', email: 'bia@b.test', password: 'senhaforte1' })).status, 201);
    orgA = (await P.db.get("SELECT org_id FROM users WHERE email = 'ana@a.test'")).org_id;
    orgB = (await P.db.get("SELECT org_id FROM users WHERE email = 'bia@b.test'")).org_id;

    const ca = await A.post('/api/comercial/contatos', { canal: 'whatsapp', endereco: '+55 11 90000-0001', nome: 'Carlos Cliente A', optIn: { origem: 'formulário do site' } });
    assert.equal(ca.status, 201, JSON.stringify(ca.body));
    contatoA = ca.body.id;
    const cb = await B.post('/api/comercial/contatos', { canal: 'email', endereco: 'Segredo@B.test', nome: 'Paciente Sigiloso B' });
    assert.equal(cb.status, 201);
    contatoB = cb.body.id;
    leadB = cb.body.leadId;

    await A.post('/api/team/invites', { email: 'col@a.test', role: 'colaborador' });
    await P.drainJobs();
    colab = P.client();
    await colab.post(`/api/invites/${P.lastLink('col@a.test', '/convite')}/accept`, { name: 'Col', password: 'senhaforte1' });
  });
  after(async () => {
    await P.stop();
  });

  it('API: A não lê, não altera e não descadastra o contato de B (404, sem vazar existência)', async () => {
    assert.equal((await A.get(`/api/comercial/contatos/${contatoB}`)).status, 404);
    assert.equal((await A.patch(`/api/comercial/leads/${leadB}`, { etapa: 'descartado' })).status, 404);
    assert.equal((await A.post(`/api/comercial/contatos/${contatoB}/opt-out`, {})).status, 404);
    const b = await B.get(`/api/comercial/contatos/${contatoB}`);
    assert.equal(b.status, 200);
    assert.equal(b.body.contato.leads[0].etapa, 'novo');
    assert.equal(b.body.contato.opt_out_em, null);
    // A empresa vem da sessão: org_id no corpo é ignorado.
    const forjado = await A.post('/api/comercial/contatos', { canal: 'whatsapp', endereco: '5511900000099', nome: 'X', org_id: orgB, orgId: orgB });
    assert.equal(forjado.status, 201);
    assert.equal((await P.db.get('SELECT org_id FROM com_contatos WHERE id = $1', [forjado.body.id])).org_id, orgA);
    // Responsável de outra empresa é recusado.
    const biaId = (await P.db.get("SELECT id FROM users WHERE email = 'bia@b.test'")).id;
    const leadA = (await A.get(`/api/comercial/contatos/${contatoA}`)).body.contato.leads[0].id;
    assert.equal((await A.patch(`/api/comercial/leads/${leadA}`, { responsavelId: biaId })).status, 400);
  });

  it('busca: A nunca encontra contatos de B, nem com curinga', async () => {
    for (const busca of ['Sigiloso', 'segredo@b.test', '%', '_', '']) {
      const r = await A.get(`/api/comercial/contatos?busca=${encodeURIComponent(busca)}`);
      assert.equal(r.status, 200);
      assert.ok(r.body.contatos.every((c) => c.id !== contatoB), `busca "${busca}" vazou B`);
    }
    assert.equal((await A.get('/api/comercial/contatos?busca=Sigiloso')).body.contatos.length, 0);
    assert.equal((await A.get('/api/comercial/contatos?busca=%25')).body.contatos.length, 0, 'curinga literal, não "tudo"');
    assert.ok((await A.get('/api/comercial/contatos')).body.contatos.some((c) => c.id === contatoA));
  });

  it('consulta direta: no papel penn_app, as políticas por linha escondem e protegem as linhas de B', async () => {
    await comOrg(orgA, async (t) => {
      const todos = await t.all('SELECT org_id FROM com_contatos');
      assert.ok(todos.length > 0 && todos.every((r) => r.org_id === orgA));
      assert.equal(await t.get('SELECT id FROM com_contatos WHERE id = $1', [contatoB]), null);
      assert.equal((await t.all('SELECT id FROM com_leads WHERE org_id = $1', [orgB])).length, 0);
      assert.equal((await t.run("UPDATE com_leads SET etapa = 'descartado' WHERE id = $1", [leadB])).count, 0);
      assert.equal((await t.run('DELETE FROM com_contatos WHERE id = $1', [contatoB])).count, 0);
    });
    await assert.rejects(comOrg(orgA, (t) => t.run("INSERT INTO com_contatos (org_id, canal, endereco) VALUES ($1, 'email', 'x@y.test')", [orgB])), /row-level security|política|policy/i);
    // Lead de A apontando para contato de B: a chave composta (org_id, contato_id) impede.
    await assert.rejects(comOrg(orgA, (t) => t.run('INSERT INTO com_leads (org_id, contato_id) VALUES ($1, $2)', [orgA, contatoB])));
    // Fora das tabelas do módulo, o papel não tem permissão nenhuma.
    await assert.rejects(comOrg(orgA, (t) => t.all('SELECT email FROM users')), /permission denied|permissão negada/i);
    // Consentimento e uso são só de inclusão para o papel do módulo.
    await assert.rejects(comOrg(orgA, (t) => t.run('DELETE FROM com_consentimentos')), /permission denied|permissão negada/i);
    // Sem empresa válida, nem entra.
    for (const bad of [null, 0, -1, 'abc', '1 OR 1=1']) await assert.rejects(comOrg(bad, async () => {}), /Empresa não identificada/);
    // Papel sem app.org_id fixado não vê nada.
    const nada = await P.db.tx(async (t) => {
      await t.run('SET LOCAL ROLE penn_app');
      return t.all('SELECT id FROM com_contatos');
    });
    assert.equal(nada.length, 0);
    // A transação termina e a conexão volta ao papel original.
    assert.ok((await P.db.get('SELECT count(*)::int AS n FROM users')).n >= 3);
  });

  it('toda tabela com_* tem RLS ligado e política por empresa; só o módulo consulta essas tabelas', async () => {
    const tabelas = await P.db.all("SELECT c.relname, c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'com\\_%'");
    assert.ok(tabelas.length >= 4);
    for (const t of tabelas) {
      assert.ok(t.relrowsecurity, `${t.relname} sem RLS`);
      const pol = await P.db.get('SELECT qual FROM pg_policies WHERE tablename = $1', [t.relname]);
      assert.match(pol?.qual || '', /app\.org_id/, `${t.relname} sem política por empresa`);
    }
    const { TABELAS_MODULO } = await import('../server/comercial/banco.js');
    assert.deepEqual([...TABELAS_MODULO].sort(), tabelas.map((t) => t.relname).sort());
    // Fora de server/comercial e da rota do módulo, nenhum arquivo do servidor toca nas tabelas com_*.
    const ROTAS = ['server/routes/comercial.js', 'server/routes/comercial-caixa.js', 'server/routes/comercial-conhecimento.js', 'server/routes/comercial-agente.js'];
    const permitidos = new Set(['server/schema.js', ...ROTAS]);
    const tabelaDoModulo = new RegExp(`\\b(${TABELAS_MODULO.join('|')})\\b`);
    const arquivos = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? arquivos(join(d, f)) : [join(d, f)]));
    for (const f of arquivos('server').filter((f) => f.endsWith('.js'))) {
      if (permitidos.has(f) || f.startsWith('server/comercial/')) continue;
      assert.doesNotMatch(readFileSync(f, 'utf8'), tabelaDoModulo, f);
    }
    // Nas rotas do módulo, toda consulta às tabelas com_* está dentro de comOrg (t.*), nunca na conexão global.
    for (const f of ROTAS) assert.doesNotMatch(readFileSync(f, 'utf8'), /db\.(get|all|run)\([^)]*com_/, f);
  });

  it('papéis: colaborador sem acesso; dono opera; uso só para quem administra', async () => {
    assert.equal((await colab.get('/api/comercial/contatos')).status, 403);
    assert.equal((await colab.post('/api/comercial/contatos', { canal: 'email', endereco: 'z@z.test' })).status, 403);
    assert.equal((await colab.get('/api/comercial/uso')).status, 403);
    assert.equal((await A.get('/api/comercial/uso')).status, 200);
  });

  it('auditoria registra os eventos do módulo na empresa certa, sem o endereço em claro', async () => {
    const leadA = (await A.get(`/api/comercial/contatos/${contatoA}`)).body.contato.leads[0].id;
    assert.equal((await A.patch(`/api/comercial/leads/${leadA}`, { etapa: 'em_qualificacao' })).status, 200);
    assert.equal((await A.post(`/api/comercial/contatos/${contatoA}/opt-out`, { origem: 'pediu por telefone' })).status, 200);
    const repetido = await A.post(`/api/comercial/contatos/${contatoA}/opt-out`, {});
    assert.equal(repetido.body.jaEstava, true);
    const ev = await P.db.all("SELECT org_id, action, before, after FROM audit_log WHERE action LIKE 'comercial.%' ORDER BY id");
    const deA = ev.filter((e) => e.org_id === orgA).map((e) => e.action);
    assert.ok(deA.includes('comercial.contato_criado'));
    assert.ok(deA.includes('comercial.lead_atualizado'));
    assert.equal(deA.filter((a) => a === 'comercial.opt_out').length, 1, 'opt-out repetido não duplica');
    assert.ok(ev.some((e) => e.org_id === orgB && e.action === 'comercial.contato_criado'));
    const texto = JSON.stringify(ev);
    assert.ok(!texto.includes('5511900000001') && !texto.includes('segredo@b.test'), 'endereço só mascarado');
    const lead = ev.find((e) => e.action === 'comercial.lead_atualizado');
    assert.equal(lead.before.etapa, 'novo');
    assert.equal(lead.after.etapa, 'em_qualificacao');
    // O log de auditoria continua imutável.
    await assert.rejects(P.db.run("DELETE FROM audit_log WHERE action LIKE 'comercial.%'"));
    // Consentimento guarda o histórico (opt-in e opt-out), sem duplicar.
    const cons = (await A.get(`/api/comercial/contatos/${contatoA}`)).body.contato.consentimentos.map((c) => c.tipo);
    assert.deepEqual(cons, ['opt_in', 'opt_out']);
  });

  it('uso é medido por empresa: A não vê o consumo de B', async () => {
    const ua = (await A.get('/api/comercial/uso')).body.uso.find((u) => u.tipo === 'contato_criado');
    const ub = (await B.get('/api/comercial/uso')).body.uso.find((u) => u.tipo === 'contato_criado');
    assert.equal(ua.quantidade, 2); // contato A + o do teste com org_id forjado
    assert.equal(ub.quantidade, 1);
    const linhas = await P.db.all('SELECT org_id, count(*)::int AS n FROM com_usage_events GROUP BY org_id ORDER BY org_id');
    assert.deepEqual(linhas, [{ org_id: orgA, n: 2 }, { org_id: orgB, n: 1 }]);
  });

  it('validação de entrada: endereço, etapa e ids', async () => {
    assert.equal((await A.post('/api/comercial/contatos', { canal: 'sms', endereco: '5511900000002' })).status, 400);
    assert.equal((await A.post('/api/comercial/contatos', { canal: 'whatsapp', endereco: '123' })).status, 400);
    assert.equal((await A.post('/api/comercial/contatos', { canal: 'email', endereco: 'a@b.test', optIn: {} })).status, 400);
    assert.equal((await A.post('/api/comercial/contatos', { canal: 'whatsapp', endereco: '55 11 90000-0001' })).status, 409);
    assert.equal((await A.get('/api/comercial/contatos/abc')).status, 404);
    assert.equal((await A.get('/api/comercial/contatos/99999999999')).status, 404);
    assert.equal((await A.patch(`/api/comercial/leads/${leadB}`, { etapa: 'inventada' })).status, 400);
    assert.equal(normalizarEndereco('email', ' Fulano@Empresa.COM.br '), 'fulano@empresa.com.br');
    assert.equal(normalizarEndereco('email', 'a@b'), null);
    assert.equal(normalizarEndereco('whatsapp', '+55 (11) 98888-7777'), '5511988887777');
    assert.equal(mascararEndereco('whatsapp', '5511988887777'), '*********7777');
    assert.equal(mascararEndereco('email', 'fulano@empresa.com'), 'f***@empresa.com');
  });
});

describe('Comercial IA: dados de exemplo', () => {
  let P;
  before(async () => {
    P = await startPlatform();
  });
  after(async () => {
    await P.stop();
  });

  it('semeia duas empresas isoladas, de forma idempotente, e o dono de exemplo entra e vê só a própria', async () => {
    const { semearExemplo, EMPRESAS_EXEMPLO } = await import('../server/comercial/exemplo.js');
    const { comOrg } = await import('../server/comercial/banco.js');
    const [a, b] = await semearExemplo({ senha: 'senhaforte1' });
    await semearExemplo({ senha: 'senhaforte1' });
    const contA = await comOrg(a.orgId, (t) => t.all('SELECT nome FROM com_contatos'));
    const contB = await comOrg(b.orgId, (t) => t.all('SELECT nome FROM com_contatos'));
    assert.equal(contA.length, EMPRESAS_EXEMPLO[0].contatos.length);
    assert.equal(contB.length, EMPRESAS_EXEMPLO[1].contatos.length);
    const dono = P.client();
    assert.equal((await dono.post('/api/auth/login', { email: 'dono@exemplo-a.test', password: 'senhaforte1' })).status, 200);
    const lista = (await dono.get('/api/comercial/contatos')).body.contatos.map((c) => c.nome).sort();
    assert.deepEqual(lista, contA.map((c) => c.nome).sort());
    // Rascunhos e handoff de exemplo: cada dono vê só os da própria empresa (filtro "Para aprovar" incluído).
    const aprovar = (await dono.get('/api/comercial/conversas?rascunhos=1')).body.conversas;
    assert.equal(aprovar.length, 2);
    assert.ok(aprovar.every((c) => c.rascunhos === 1));
    const convB = await comOrg(b.orgId, (t) => t.get("SELECT id, handoff FROM com_conversas WHERE estado = 'com_pessoa'"));
    assert.ok(convB.handoff.execucaoId, 'handoff de exemplo aponta para o registro');
    assert.equal((await dono.get(`/api/comercial/conversas/${convB.id}`)).status, 404);
    assert.equal((await dono.get(`/api/comercial/execucoes/${convB.handoff.execucaoId}`)).status, 404);
    const det = (await dono.get(`/api/comercial/conversas/${aprovar[0].id}`)).body;
    const r = det.mensagens.find((m) => m.status === 'rascunho');
    assert.ok(r.agente.execucaoId);
    assert.equal((await dono.get(`/api/comercial/execucoes/${r.agente.execucaoId}`)).status, 200);
  });
});
