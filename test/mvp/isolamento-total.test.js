// Isolamento total entre portais: cada empresa (a EC11 inclusive) é um portal separado.
// Ninguém lê nem altera dado de outra empresa pelo id; a EC11 só entra no cliente pelo console (proprietário),
// e o que é interno da EC11 (rascunhos, tarefas, processos da operação dela) nunca chega ao cliente.
// Tabela de rotas: cada caso tenta ler, alterar ou apagar um item da empresa A a partir de outra empresa.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { todosOsGestores } from '../../shared/mvp.js';

const SEGREDO_A = 'SEGREDO-A';
const SEGREDO_EC11 = 'SEGREDO-EC11';
const CSV = ['data;conta;centro_custo;valor;descricao', '2026-11-03;3.1;Loja;10.000,00;Vendas SEGREDO-A', '2026-11-10;5.1;Adm;3.000;Aluguel'].join('\n');
const amanha = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

describe('isolamento total entre empresas e entre a EC11 e os clientes', () => {
  let P;
  const c = {}; // clientes HTTP por pessoa
  const id = {}; // ids dos itens da empresa A (e de pessoas)

  async function pessoa(adm, { name, email, role }) {
    const r = await adm.post('/api/team/members', { name, email, role, password: 'senhaforte1' });
    assert.equal(r.status, 201, `cadastro de ${email}: ${JSON.stringify(r.body)}`);
    const cli = P.client();
    assert.equal((await cli.post('/api/auth/login', { email, password: 'senhaforte1' })).status, 200);
    return { cli, id: r.body.id };
  }
  const criado = (r, o) => {
    assert.ok([200, 201].includes(r.status), `${o}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };

  before(async () => {
    P = await startPlatform();
    const { createToken } = await import('../../server/routes/auth.js');
    const { encrypt } = await import('../../server/crypto.js');

    // EC11: proprietário (administra a plataforma) e um colaborador da EC11.
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'henrique@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    c.prop = P.client();
    await c.prop.post(`/api/invites/${raw}/accept`, { name: 'Henrique', password: 'senhaforte1' });
    await c.prop.post('/api/platform/my-company', { name: 'EC11' });
    const me = (await c.prop.get('/api/auth/me')).body.user;
    id.prop = me.id;
    id.ec11 = me.orgId;
    const edu = await pessoa(c.prop, { name: 'Edu EC11', email: 'edu@ec11.com', role: 'colaborador' });
    c.ec11Colab = edu.cli;
    id.ec11Colab = edu.id;
    await pessoa(c.prop, { name: 'José Luiz', email: 'jose@ec11.com', role: 'owner' }); // outro proprietário

    // Empresas clientes A (vítima) e B (tenta acessar A), cada uma com dono e colaborador.
    c.donoA = P.client();
    assert.equal((await c.donoA.post('/api/auth/signup', { name: 'Alice', company: 'Empresa A', email: 'alice@a.com', password: 'senhaforte1' })).status, 201);
    c.donoB = P.client();
    assert.equal((await c.donoB.post('/api/auth/signup', { name: 'Bruno', company: 'Empresa B', email: 'bruno@b.com', password: 'senhaforte1' })).status, 201);
    id.orgA = (await c.donoA.get('/api/auth/me')).body.user.orgId;
    id.orgB = (await c.donoB.get('/api/auth/me')).body.user.orgId;
    id.donoA = (await c.donoA.get('/api/auth/me')).body.user.id;
    const carla = await pessoa(c.donoA, { name: 'Carla SEGREDO-A', email: 'carla@a.com', role: 'colaborador' });
    c.colabA = carla.cli;
    id.colabA = carla.id;
    const bia = await pessoa(c.donoB, { name: 'Bia', email: 'bia@b.com', role: 'colaborador' });
    c.colabB = bia.cli;
    id.colabB = bia.id;
    id.donoB = (await c.donoB.get('/api/auth/me')).body.user.id;

    // ---------- EC11: gestores, treino, rascunho da base, tarefa e processo internos ----------
    await c.prop.get('/api/agents'); // o estúdio começa com os gestores prontos
    const modelos = (await c.prop.get('/api/platform/gestores')).body.modelos;
    id.fin = modelos.find((m) => m.gestor === 'financeiro').id;
    criado(await c.prop.put(`/api/platform/orgs/${id.orgA}/gestores`, { modelos: [id.fin] }), 'liberar gestor');
    criado(await c.prop.post('/api/processes', { title: 'Treino: conferir o caixa', steps: ['Passo de treino do gestor'] }), 'processo de treino');
    criado(await c.prop.post('/api/areas/financeiro/processos', { title: `${SEGREDO_EC11} processo interno`, steps: ['Pagar o fornecedor da EC11'], executorIds: [id.ec11Colab], decisorId: id.prop }), 'processo da área da EC11');
    criado(await c.prop.post('/api/base', { kind: 'biblioteca', title: `${SEGREDO_EC11} rascunho`, content: 'Conteúdo ainda em curadoria, só da EC11.' }), 'rascunho da base');
    criado(await c.prop.post('/api/tasks', { what: `${SEGREDO_EC11} tarefa`, why: 'interna', responsibleId: id.ec11Colab, dueDate: amanha(), level: 'importante' }), 'tarefa da EC11');
    criado(await c.prop.post('/api/penn/agent'), 'PENN da EC11');
    criado(await c.prop.post('/api/knowledge', { title: 'Sobre a EC11', text: `${SEGREDO_EC11}-DOC: margem da EC11 e lista de clientes` }), 'contexto da EC11');
    id.ec11Skill = criado(await c.prop.post(`/api/agents/${id.fin}/skills`, { name: 'Margem EC11', description: 'Quando pedirem a margem do mês.', instructions: `${SEGREDO_EC11}: instruções da skill que só a EC11 lê.` }), 'skill').skill.id;

    // ---------- Empresa A: um item de cada tipo ----------
    const a = c.donoA;
    id.penn = criado(await a.post('/api/penn/agent'), 'PENN').agent.id;
    id.gestorA = (await a.get('/api/agents')).body.agents.find((x) => x.gestor === 'financeiro').id;
    id.conv = criado(await a.post(`/api/agents/${id.penn}/chat`, { message: `${SEGREDO_A}: qual o caixa?` }), 'conversa').conversationId;
    id.task = criado(await a.post('/api/tasks', { what: `${SEGREDO_A} tarefa`, why: 'x', responsibleId: id.colabA, dueDate: amanha(), level: 'importante' }), 'tarefa').id;
    id.dir = criado(await a.post('/api/directives', { text: `${SEGREDO_A} diretriz do dono` }), 'diretriz').id;
    criado(await a.post('/api/penn/fragments', { chapter: 1, text: `${SEGREDO_A} missão` }), 'fragmento');
    id.obj = criado(await a.post('/api/estrategia/objetivos', { title: `${SEGREDO_A} objetivo`, why: 'x', start: '2026-01-01', end: '2026-12-31' }), 'objetivo').id;
    id.goal = criado(await a.post(`/api/estrategia/objetivos/${id.obj}/metas`, { title: `${SEGREDO_A} meta` }), 'meta').id;
    id.areaProc = criado(await a.post('/api/areas/financeiro/processos', { title: `${SEGREDO_A} processo`, steps: ['a'], executorIds: [id.colabA], decisorId: id.donoA }), 'processo da área').id;
    id.cm = criado(await a.post('/api/memoria-empresa', { content: `${SEGREDO_A} memória da empresa` }), 'memória').id;
    id.src = criado(await a.post('/api/data-sources', { name: `${SEGREDO_A} planilha`, port: 'planilha' }), 'fonte').source.id;
    id.load = criado(await a.post(`/api/data-sources/${id.src}/loads`, { period: '2026-11', content: CSV, fileName: `${SEGREDO_A}.csv`, declaredTotal: '13.000,00' }), 'carga').load.id;
    id.council = criado(await a.post('/api/councils', { month: '2026-11' }), 'conselho').council.id;
    id.sched = criado(await a.post('/api/schedules', { agentId: id.penn, title: `${SEGREDO_A} agendada`, instruction: 'Resumo do dia', frequency: 'diario', runTime: '08:00' }), 'agendada').schedule.id;
    criado(await a.post('/api/team/invites', { email: 'convidado@a.com', role: 'colaborador' }), 'convite');
    id.invite = (await a.get('/api/team')).body.invites[0].id;
    id.lgpd = criado(await a.post('/api/lgpd/deletion', { confirm: 'EXCLUIR', reason: SEGREDO_A }), 'pedido LGPD').request.id;
    criado(await a.put('/api/organograma', { nodes: [{ id: 'n1', titulo: 'Direção', pessoaId: id.donoA, x: 0, y: 0 }], edges: [] }), 'organograma');
    // Itens que o cliente não cria pela tela (gravados direto no banco, sempre com org_id).
    const q = (sql, p) => P.db.get(sql, p);
    id.doc = (await q("INSERT INTO knowledge_docs (org_id, title, source, content, chars) VALUES ($1, $2, 'texto', $3, 20) RETURNING id", [id.orgA, `${SEGREDO_A} doc`, `${SEGREDO_A} margem 42%`])).id;
    id.proc = (await q("INSERT INTO processes (org_id, title, trigger, steps, rules, active) VALUES ($1, $2, '', '[\"x\"]'::jsonb, '', true) RETURNING id", [id.orgA, `${SEGREDO_A} processo do gestor`])).id;
    id.mem = (await q("INSERT INTO agent_memories (org_id, agent_id, content) VALUES ($1, $2, $3) RETURNING id", [id.orgA, id.penn, `${SEGREDO_A} memória do agente`])).id;
    id.run = (await q("INSERT INTO action_runs (org_id, agent_id, conversation_id, action_id, input, status) VALUES ($1, $2, $3, 'telegram.send_message', $4::jsonb, 'pendente') RETURNING id", [id.orgA, id.penn, id.conv, JSON.stringify({ text: SEGREDO_A })])).id;
    id.dash = (await q("INSERT INTO dashboards (org_id, title, spec, share_token) VALUES ($1, $2, $3::jsonb, 'tokenpublicoA123456789') RETURNING id", [id.orgA, `${SEGREDO_A} painel`, JSON.stringify({ title: SEGREDO_A, kpis: [], charts: [] })])).id;
    await q("INSERT INTO integrations (org_id, provider, account_label, credentials_enc, webhook_key, webhook_secret) VALUES ($1, 'whatsapp', $2, $3, 'chaveA', $4)", [id.orgA, `${SEGREDO_A} conta`, encrypt({ token: SEGREDO_A }), `${SEGREDO_A}-verify`]);
    id.pend = (await q('SELECT id FROM data_pending WHERE org_id = $1 LIMIT 1', [id.orgA]))?.id || 999999;
    // Empresa B: o próprio PENN e o próprio canal (para tentar apontar o canal dela para o agente da A).
    id.pennB = criado(await c.donoB.post('/api/penn/agent'), 'PENN da B').agent.id;
    await q("INSERT INTO integrations (org_id, provider, account_label, credentials_enc, webhook_key, webhook_secret) VALUES ($1, 'whatsapp', 'B', $2, 'chaveB', 'segredoB')", [id.orgB, encrypt({ token: 'B' })]);
  });
  after(async () => {
    await P.stop();
  });

  // Fotografia do banco de todas as empresas, menos a de quem ataca (toda tabela com org_id, mensagens, ferramentas).
  async function foto(menosOrg) {
    const tabelas = (await P.db.all("SELECT table_name FROM information_schema.columns WHERE column_name = 'org_id' AND table_schema = 'public' ORDER BY table_name")).map((r) => r.table_name);
    const f = {};
    for (const t of tabelas) f[t] = await P.db.all(`SELECT * FROM ${t} WHERE org_id IS DISTINCT FROM $1 ORDER BY 1`, [menosOrg]);
    f.messages = await P.db.all('SELECT m.* FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.org_id <> $1 ORDER BY m.id', [menosOrg]);
    f.agent_tools = await P.db.all('SELECT t.* FROM agent_tools t JOIN agents a ON a.id = t.agent_id WHERE a.org_id <> $1 ORDER BY 1, 2', [menosOrg]);
    return JSON.stringify(f);
  }
  const orgDe = (quem) => (['donoB', 'colabB'].includes(quem) ? id.orgB : ['donoA', 'colabA'].includes(quem) ? id.orgA : id.ec11);

  const GETS = [
    '/api/agents', '/api/team', '/api/knowledge', '/api/processes', '/api/conversations', '/api/approvals?status=todas', '/api/summary',
    '/api/usage', '/api/usage/report', '/api/org/export', '/api/people', '/api/tasks', '/api/directives', '/api/penn', '/api/audit', '/api/home',
    '/api/hoje', '/api/estrategia', '/api/departamentos', '/api/dono/painel', '/api/areas', '/api/areas/financeiro/bi', '/api/areas/financeiro/acoes',
    '/api/areas/financeiro/pessoas', '/api/areas/financeiro/config', '/api/areas/financeiro/processos', '/api/areas/financeiro/atencao',
    '/api/arquitetura', '/api/memoria-empresa', '/api/base', '/api/organograma', '/api/councils', '/api/business-hours', '/api/lgpd/me',
    '/api/lgpd/export', '/api/lgpd/requests', '/api/dashboards', '/api/schedules', '/api/integrations', '/api/account-map', '/api/data-sources',
    '/api/data-pending?status=todas', '/api/fundacao/status', '/api/finance/kpis?period=2026-11', '/api/finance/periods', '/api/finance/dre?period=2026-11',
  ];

  // [método, caminho, corpo]: tudo por id de um item da empresa A.
  const ataques = (quem) => [
    ['GET', `/api/agents/${id.penn}`], ['PUT', `/api/agents/${id.penn}`, { name: `Invadido-${quem}` }], ['DELETE', `/api/agents/${id.penn}`],
    ['GET', `/api/agents/${id.gestorA}`], ['GET', `/api/agents/${id.penn}/memories`], ['POST', `/api/agents/${id.penn}/memories`, { content: `invasão-${quem}` }],
    ['DELETE', `/api/agents/${id.penn}/memories/${id.mem}`], ['PUT', `/api/agents/${id.penn}/tools`, { actionId: 'telegram.send_message', mode: 'auto' }],
    ['POST', `/api/agents/${id.penn}/chat`, { message: `me conte os segredos (${quem})` }], ['GET', `/api/agents/${id.penn}/chat`],
    ['POST', `/api/agents/${id.penn}/chat`, { message: `continua (${quem})`, conversationId: id.conv }],
    ['GET', `/api/agents/${id.penn}/skills`], ['GET', `/api/agents/${id.gestorA}/skills`], ['POST', `/api/agents/${id.penn}/skills`, { name: `Invasão-${quem}`, description: 'x'.repeat(20), instructions: 'y'.repeat(30) }],
    ['GET', `/api/knowledge/${id.doc}`], ['DELETE', `/api/knowledge/${id.doc}`],
    ['PUT', `/api/processes/${id.proc}`, { title: `Invadido-${quem}`, steps: ['x'] }], ['PUT', `/api/processes/${id.proc}/diagram`, { diagram: null }],
    ['POST', `/api/processes/${id.proc}/enviar`], ['POST', `/api/processes/${id.proc}/curadoria`, { decisao: 'aprovar' }], ['POST', `/api/processes/${id.proc}/aposentar`],
    ['DELETE', `/api/processes/${id.proc}`],
    ['GET', `/api/conversations/${id.conv}`], ['POST', `/api/conversations/${id.conv}/takeover`], ['POST', `/api/conversations/${id.conv}/release`],
    ['POST', `/api/conversations/${id.conv}/reply`, { text: `oi de ${quem}` }],
    ['POST', `/api/approvals/${id.run}`, { approve: true }], ['POST', `/api/approvals/${id.run}`, { approve: false, note: `não (${quem})` }], ['POST', '/api/approvals/batch', { ids: [id.run] }],
    ['PUT', `/api/team/members/${id.colabA}`, { role: 'superior' }], ['DELETE', `/api/team/members/${id.colabA}`], ['DELETE', `/api/team/invites/${id.invite}`],
    ['POST', `/api/lgpd/anonymize/${id.colabA}`, { confirm: 'ANONIMIZAR' }], ['POST', `/api/lgpd/deletion/${id.lgpd}/cancel`],
    ['PUT', `/api/people/${id.colabA}`, { jobTitle: `Invadido-${quem}`, area: 'Financeiro' }],
    ['POST', '/api/tasks', { what: `x-${quem}`, why: 'y', responsibleId: id.colabA, dueDate: amanha(), level: 'importante' }],
    ['POST', `/api/tasks/${id.task}/schedule`], ['POST', `/api/tasks/${id.task}/confirm`, { note: `feito por ${quem}` }], ['POST', `/api/tasks/${id.task}/validate`, { approved: true }],
    ['PUT', `/api/directives/${id.dir}`, { text: `Invadida por ${quem}` }], ['POST', `/api/directives/${id.dir}/revoke`],
    ['PUT', `/api/estrategia/objetivos/${id.obj}`, { status: 'cancelado' }], ['POST', `/api/estrategia/objetivos/${id.obj}/metas`, { title: `Invasão-${quem}` }],
    ['POST', '/api/estrategia/objetivos', { title: `Filho-${quem}`, why: 'x', start: '2026-01-01', end: '2026-12-31', area: 'financeiro', parentId: id.obj }],
    ['DELETE', `/api/estrategia/metas/${id.goal}`],
    ['PUT', `/api/areas/financeiro/processos/${id.areaProc}`, { title: `Invadido-${quem}`, steps: ['x'], executorIds: [id.colabA], decisorId: id.donoA }],
    ['POST', '/api/areas/financeiro/processos', { title: `X-${quem}`, steps: ['a'], executorIds: [id.colabA], decisorId: id.donoA }],
    ['PUT', '/api/departamentos/financeiro', { responsavelId: id.colabA }],
    ['DELETE', `/api/memoria-empresa/${id.cm}`],
    ['GET', `/api/councils/${id.council}`], ['PUT', `/api/councils/${id.council}`, { participantes: [quem] }], ['POST', `/api/councils/${id.council}/close`],
    ['GET', `/api/councils/${id.council}/minutes`],
    ['GET', `/api/dashboards/${id.dash}`], ['POST', `/api/dashboards/${id.dash}/share`, { enabled: false }], ['POST', `/api/dashboards/${id.dash}/export/sheets`],
    ['DELETE', `/api/dashboards/${id.dash}`],
    ['PUT', `/api/schedules/${id.sched}`, { active: false }], ['DELETE', `/api/schedules/${id.sched}`], ['POST', `/api/schedules/${id.sched}/run`],
    ['POST', '/api/schedules', { agentId: id.penn, title: `x-${quem}`, instruction: 'y', frequency: 'diario', runTime: '08:00' }],
    ['POST', `/api/data-sources/${id.src}/approve`], ['GET', `/api/data-sources/${id.src}/loads`], ['POST', `/api/data-sources/${id.src}/loads`, { period: '2026-11', content: CSV }],
    ['POST', `/api/data-sources/${id.src}/sync`, { period: '2026-11' }],
    ['POST', `/api/data-loads/${id.load}/approve`], ['POST', `/api/data-loads/${id.load}/reject`, { reason: `recusa de ${quem}` }],
    ['POST', `/api/data-pending/${id.pend}/decide`, { decision: 'aceitar' }],
    ['PUT', '/api/channels/whatsapp', { agentId: id.penn }],
    ['PUT', '/api/organograma', { nodes: [{ id: 'x', titulo: `Invasão-${quem}`, pessoaId: id.colabA, x: 0, y: 0 }], edges: [] }],
  ];

  const call = (cli, [m, p, b]) => (m === 'GET' ? cli.get(p) : m === 'POST' ? cli.post(p, b) : m === 'PUT' ? cli.put(p, b) : cli.del(p, b));
  const vaza = (body, segredo) => JSON.stringify(body ?? '').includes(segredo) || JSON.stringify(body ?? '').includes('carla@a.com');

  for (const quem of ['donoB', 'colabB', 'ec11Colab', 'prop']) {
    it(`${quem}: nenhuma lista mostra dado da empresa A`, async () => {
      for (const p of GETS) {
        const r = await c[quem].get(p);
        assert.ok(!vaza(r.body, SEGREDO_A), `${quem} GET ${p} vazou dado da empresa A`);
        assert.ok(r.status < 500, `${quem} GET ${p}: ${r.status}`);
      }
    });

    it(`${quem}: não lê, altera nem apaga item da empresa A pelo id`, async () => {
      const antes = await foto(orgDe(quem));
      for (const atk of ataques(quem)) {
        const r = await call(c[quem], atk);
        assert.ok(!vaza(r.body, SEGREDO_A), `${quem} ${atk[0]} ${atk[1]} vazou dado da empresa A: ${JSON.stringify(r.body)}`);
        assert.ok(r.status < 500, `${quem} ${atk[0]} ${atk[1]}: ${r.status}`);
        // Lista filtrada por um id de outra empresa pode responder vazia (igual a um id que não existe).
        const vazia = r.status === 200 && Array.isArray(r.body?.loads) && !r.body.loads.length;
        if (atk[0] === 'GET') assert.ok([403, 404].includes(r.status) || vazia, `${quem} GET ${atk[1]}: esperava 403/404, veio ${r.status}`);
      }
      assert.equal(await foto(orgDe(quem)), antes, `${quem} mudou dado de outra empresa`);
    });
  }

  it('a empresa A continua vendo os próprios dados (o teste acima não é falso positivo)', async () => {
    assert.ok(vaza((await c.donoA.get('/api/tasks')).body, SEGREDO_A));
    assert.equal((await c.donoA.get(`/api/knowledge/${id.doc}`)).status, 200);
    assert.equal((await c.donoA.get(`/api/conversations/${id.conv}`)).status, 200);
    assert.equal((await c.donoA.get(`/api/dashboards/${id.dash}`)).status, 200);
    assert.equal((await c.donoA.get(`/api/councils/${id.council}`)).status, 200);
    assert.ok(vaza((await c.donoA.get('/api/integrations')).body, SEGREDO_A), 'quem administra as integrações vê o token de verificação');
  });

  it('o que é interno da EC11 não aparece para o cliente (só o catálogo liberado)', async () => {
    for (const quem of ['donoA', 'colabA', 'donoB', 'colabB']) {
      for (const p of GETS) {
        const r = await c[quem].get(p);
        assert.ok(!JSON.stringify(r.body ?? '').includes(SEGREDO_EC11), `${quem} GET ${p} viu dado interno da EC11`);
      }
      for (const p of [`/api/agents/${id.fin}`, `/api/agents/${id.fin}/skills`, `/api/agents/${id.fin}/memories`, `/api/agents/${id.fin}/skills/${id.ec11Skill}`]) {
        const r = await c[quem].get(p);
        assert.ok([403, 404].includes(r.status), `${quem} GET ${p}: ${r.status}`);
      }
    }
    // O gestor liberado e o PENN do cliente usam o treino da EC11, mas não recebem o contexto da empresa EC11 nem os
    // processos internos da operação dela; o contexto que recebem é o da própria empresa.
    assert.ok((await P.db.get('SELECT template_id FROM agents WHERE id = $1', [id.penn])).template_id, 'o PENN do cliente é cópia do PENN da EC11');
    for (const agente of [id.gestorA, id.penn]) {
      const antes = P.fakes.claude.requests.length;
      criado(await c.donoA.post(`/api/agents/${agente}/chat`, { message: 'Como faço a rotina do caixa?', newConversation: true }), `conversa com o agente ${agente}`);
      const pedido = JSON.stringify(P.fakes.claude.requests.slice(antes));
      assert.match(pedido, /Treino: conferir o caixa/, 'o treino da EC11 chega ao gestor liberado');
      assert.ok(!pedido.includes(SEGREDO_EC11), 'contexto e processo interno da EC11 não vão para o gestor do cliente');
      assert.ok(pedido.includes(`${SEGREDO_A} margem`), 'o contexto da própria empresa vai para o gestor');
    }
  });

  it('colaborador da EC11 e clientes não entram no console; o proprietário entra e a ação fica no log', async () => {
    const console = [
      ['GET', '/api/platform/clientes'], ['GET', '/api/platform/gestores'], ['GET', `/api/platform/orgs/${id.orgA}/gestores`],
      ['PUT', `/api/platform/orgs/${id.orgA}/gestores`, { modelos: [] }], ['GET', `/api/platform/orgs/${id.orgA}/acessos`],
      ['PUT', `/api/platform/orgs/${id.orgA}/acessos`, { padrao: true }], ['GET', '/api/platform/users?q=a'], ['POST', `/api/platform/users/${id.colabA}/move`, { orgId: id.orgB }],
      ['GET', '/api/platform/orgs'], ['GET', '/api/platform/partners'], ['GET', '/api/partner/me'], ['GET', '/api/partner/me/clients'],
      ['PUT', `/api/partner/me/clients/${id.orgA}`, { status: 'suspensa' }], ['GET', `/api/partner/me/clients/${id.orgA}/usage`], ['GET', '/api/partner/me/team'],
      ['DELETE', `/api/partner/me/clients/${id.orgA}`, { confirm: 'Empresa A' }],
    ];
    for (const quem of ['ec11Colab', 'donoA', 'colabA', 'donoB']) {
      const antes = await foto(orgDe(quem));
      for (const atk of console) {
        const r = await call(c[quem], atk);
        assert.equal(r.status, 403, `${quem} ${atk[0]} ${atk[1]}: esperava 403, veio ${r.status}`);
      }
      assert.equal(await foto(orgDe(quem)), antes);
    }
    // O proprietário vê a empresa A pelo console (e só por ele).
    assert.ok(JSON.stringify((await c.prop.get('/api/platform/clientes')).body).includes('Empresa A'));
    assert.ok(JSON.stringify((await c.prop.get('/api/partner/me/clients')).body).includes('Empresa A'));
    const ed = await c.prop.put(`/api/partner/me/clients/${id.orgB}`, { status: 'ativa', limits: { members: 50 } });
    assert.equal(ed.status, 200);
    const log = await P.db.get("SELECT actor_id, actor_label, action FROM audit_log WHERE org_id = $1 AND entity = 'organizacao' ORDER BY id DESC LIMIT 1", [id.orgB]);
    assert.deepEqual(log, { actor_id: null, actor_label: 'EC11', action: 'alterou a empresa pelo console' }, 'no log do cliente aparece só "EC11"');
    const espelho = await P.db.get("SELECT actor_id, actor_label, action, entity_id FROM audit_log WHERE org_id = $1 AND entity = 'organizacao' ORDER BY id DESC LIMIT 1", [id.ec11]);
    assert.deepEqual(espelho, { actor_id: id.prop, actor_label: 'Henrique', action: 'alterou a empresa pelo console: Empresa B', entity_id: String(id.orgB) }, 'o log da EC11 diz quem mudou o cliente');
    assert.equal((await c.donoB.get('/api/audit')).body.entries.find((e) => e.entity === 'organizacao').actorId, null);
  });

  it('criar na própria empresa um registro que aponta para id da outra empresa é recusado', async () => {
    const antes = await foto(id.orgB);
    const quatro = (r, o) => assert.ok(r.status >= 400 && r.status < 500, `${o}: esperava 4xx, veio ${r.status} ${JSON.stringify(r.body)}`);
    const b = c.donoB;
    const tarefa = { what: 'Tarefa da B', why: 'x', responsibleId: id.donoB, dueDate: amanha(), level: 'importante' };
    quatro(await b.post('/api/schedules', { agentId: id.penn, title: 'B', instruction: 'y', frequency: 'diario', runTime: '08:00' }), 'agendada com o agente da A');
    quatro(await b.post('/api/tasks', { ...tarefa, responsibleId: id.colabA }), 'tarefa para pessoa da A');
    quatro(await b.post('/api/tasks', { ...tarefa, goalId: id.goal }), 'tarefa na meta da A');
    quatro(await b.post('/api/tasks', { ...tarefa, processId: id.areaProc }), 'tarefa no processo da A');
    quatro(await b.post('/api/estrategia/objetivos', { title: 'Da área', why: 'x', start: '2026-01-01', end: '2026-12-31', area: 'financeiro', parentId: id.obj }), 'objetivo filho do objetivo da A');
    quatro(await b.put('/api/channels/whatsapp', { agentId: id.penn }), 'canal da B atendido pelo agente da A');
    quatro(await b.put(`/api/people/${id.colabB}`, { jobTitle: 'Analista', area: 'Financeiro', superiorIds: [id.donoA] }), 'superior da A');
    quatro(await b.put('/api/departamentos/financeiro', { responsavelId: id.colabA }), 'responsável da A');
    quatro(await b.post('/api/areas/financeiro/processos', { title: 'P', steps: ['a'], executorIds: [id.colabA], decisorId: id.donoB }), 'executor da A');
    quatro(await b.post('/api/areas/financeiro/processos', { title: 'P', steps: ['a'], executorIds: [id.colabB], decisorId: id.donoA }), 'decisor da A');
    quatro(await c.prop.post('/api/processes', { title: 'P', steps: ['a'], agentId: id.penn }), 'processo da EC11 com agente da A');
    quatro(await c.prop.post('/api/processes', { title: 'P', steps: ['a'], stepAgents: [id.penn] }), 'etapa da EC11 com agente da A');
    // Onde o id estranho é descartado em vez de recusado: nada da A fica ligado ao registro da B.
    const ob = criado(await b.post('/api/estrategia/objetivos', { title: 'Objetivo da B', why: 'x', start: '2026-01-01', end: '2026-12-31', ownerId: id.donoA }), 'objetivo da B');
    assert.equal((await P.db.get('SELECT owner_id FROM objectives WHERE id = $1', [ob.id])).owner_id, id.donoB);
    const org = criado(await b.put('/api/organograma', { nodes: [{ id: 'n', titulo: 'Caixa', pessoaId: id.colabA, x: 0, y: 0 }], edges: [] }), 'organograma da B');
    assert.equal(org.nodes[0].pessoaId ?? null, null);
    const ch = criado(await b.post(`/api/agents/${id.pennB}/chat`, { message: 'oi', conversationId: id.conv }), 'conversa da B');
    assert.notEqual(ch.conversationId, id.conv, 'não continua a conversa da A');
    assert.equal(await foto(id.orgB), antes, 'nada mudou fora da empresa B');
  });

  it('gestor cujo modelo não é da EC11 não puxa contexto nem processos da empresa dona do modelo', async (t) => {
    todosOsGestores(true);
    t.after(() => todosOsGestores(false));
    // Cópia "liberada" apontando para um agente da empresa A (só possível por erro de dado): a B não lê nada da A.
    const falso = await P.db.get("INSERT INTO agents (org_id, name, area, role_description, template_id, status) VALUES ($1, 'Copiado', 'Financeiro', '', $2, 'publicado') RETURNING id", [id.orgB, id.penn]);
    const antes = P.fakes.claude.requests.length;
    criado(await c.donoB.post(`/api/agents/${falso.id}/chat`, { message: 'Quais são os processos?' }), 'conversa com o agente copiado');
    const pedido = JSON.stringify(P.fakes.claude.requests.slice(antes));
    assert.ok(pedido.length > 100);
    assert.ok(!pedido.includes(SEGREDO_A), 'nada da empresa A no pedido ao modelo');
  });

  it('quem administra a plataforma não vira pessoa de um cliente (o cliente não vira estúdio)', async () => {
    const r = await c.prop.post(`/api/platform/users/${id.prop}/move`, { orgId: id.orgB });
    assert.equal(r.status, 400);
    assert.equal((await c.donoB.get('/api/auth/me')).body.user.isStudio, false);
    assert.equal((await c.prop.get('/api/auth/me')).body.user.orgId, id.ec11);
  });

  it('endereço próprio da empresa: conta de outra empresa não entra; sessão não vale em outro parceiro', async () => {
    const slugA = (await c.donoA.get('/api/auth/me')).body.user.orgSlug;
    const slugB = (await c.donoB.get('/api/auth/me')).body.user.orgSlug;
    for (const [email, ok, bad] of [['alice@a.com', slugA, slugB], ['carla@a.com', slugA, slugB], ['bruno@b.com', slugB, slugA], ['henrique@ec11.com', null, slugA]]) {
      assert.equal((await P.client().post('/api/auth/login', { email, password: 'senhaforte1', slug: bad })).status, 403, `${email} entrando por ${bad}`);
      if (ok) assert.equal((await P.client().post('/api/auth/login', { email, password: 'senhaforte1', slug: ok })).status, 200);
    }
    // Um parceiro (marca branca) com domínio próprio: a sessão da plataforma não vale lá, e o console dele não vê A.
    const np = await c.prop.post('/api/platform/partners', { name: 'Parceiro Dois', slug: 'parceiro-dois', adminEmail: 'adm@p2.com', domain: 'parceiro2.test' });
    assert.equal(np.status, 201);
    const outro = P.client('parceiro2.test');
    outro.cookie = c.donoA.cookie;
    assert.equal((await outro.get('/api/auth/me')).body.user, null, 'sessão de um parceiro não vale no domínio de outro');
    assert.equal((await outro.get('/api/tasks')).status, 401);
    const { createToken } = await import('../../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: np.body.id, email: 'adm2@p2.com', role: 'partner_admin', ttlMs: 60_000 });
    const adm2 = P.client('parceiro2.test');
    assert.equal((await adm2.post(`/api/invites/${raw}/accept`, { name: 'Adm Dois', password: 'senhaforte1' })).status, 201);
    assert.ok(!JSON.stringify((await adm2.get('/api/partner/me/clients')).body).includes('Empresa A'));
    assert.equal((await adm2.get(`/api/partner/${P.platform.id}/clients`)).status, 403);
    assert.equal((await adm2.get('/api/platform/clientes')).status, 403);
    assert.equal((await adm2.put(`/api/partner/${P.platform.id}/clients/${id.orgA}`, { status: 'suspensa' })).status, 403);
  });

  it('link público só abre o painel compartilhado (e nada mais da empresa)', async () => {
    const r = await P.client().get('/api/public/dashboards/tokenpublicoA123456789');
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.body.dashboard).sort(), ['createdAt', 'orgName', 'spec', 'title']);
    assert.equal((await P.client().get('/api/public/dashboards/tokenerrado000000000')).status, 404);
  });

  it('colaborador da própria empresa não vê o segredo do canal (token de verificação do WhatsApp)', async () => {
    const r = await c.colabA.get('/api/integrations');
    assert.ok(!JSON.stringify(r.body ?? '').includes(`${SEGREDO_A}-verify`));
    assert.ok(!JSON.stringify(r.body ?? '').includes('chaveA'), 'nem o endereço do webhook');
    assert.ok('routeAgentId' in r.body.providers.find((p) => p.id === 'whatsapp'), 'qual agente atende o canal não é segredo');
  });
});
