// Escopo por área na API: quem é do Financeiro vê o Financeiro; do Comercial, o Comercial; e assim por diante.
// Vale igual numa empresa cliente e na EC11 (estúdio): fora do dono, ninguém vê o que não é da sua área.
// Número em dinheiro exige a capacidade 'financeiro' da matriz E registros na área Financeiro (server/escopo.js).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { AREAS_PENN } from '../../shared/catalogoAreas.js';
import { todosOsGestores, todasAsAreas } from '../../shared/mvp.js';

// Este arquivo cobre a arquitetura completa (oito áreas). No MVP a tela Áreas mostra só as três: ver o último teste.
before(() => todasAsAreas(true));
after(() => todasAsAreas(false));

const CSV = ['data;conta;centro_custo;valor;descricao', '2026-11-03;3.1;Loja;10.000,00;Vendas', '05/11/2026;4.1;Loja;4.000,00;Mercadoria', '2026-11-10;5.1;Adm;3.000;Aluguel'].join('\n');
const PERIODO = '2026-11';
const amanha = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10);
const toolUse = (name, input) => ({ content: [{ type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 8)}`, name, input }], stop_reason: 'tool_use' });
const text = (t) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' });
const AFETA = Object.fromEntries(AREAS_PENN.map((a) => [a.id, a.afeta]));
const ids = (lista) => lista.map((t) => t.id).sort((a, b) => a - b);

// Monta a equipe, os dados do Financeiro, tarefas e gestores numa empresa (o dono já está logado em `dono`).
async function montar(P, dono, sufixo) {
  const me = (await dono.get('/api/auth/me')).body.user;
  const orgId = me.orgId;
  // Cada plataforma de teste recomeça os ids: o limite de cadastros por minuto (em memória) não pode vazar entre elas.
  const { resetRateLimit } = await import('../../server/auth.js');
  resetRateLimit(`cadastro:${me.id}`);
  const pessoas = {};
  const membros = [
    ['finResp', 'responsavel', 'Financeiro'],
    ['comResp', 'responsavel', 'Comercial'],
    ['opsResp', 'responsavel', 'Operação'],
    ['comColab', 'colaborador', 'Comercial'],
    ['finColab', 'colaborador', 'Financeiro'],
    ['dirSup', 'superior', 'Diretoria'],
    ['tiColab', 'colaborador', 'TI'],
  ];
  for (const [k, role, area] of membros) {
    const email = `${k.toLowerCase()}@${sufixo}.com`;
    const r = await dono.post('/api/team/members', { name: `${k} ${sufixo}`, email, role, password: 'senhaforte1' });
    assert.equal(r.status, 201, `${k}: ${JSON.stringify(r.body)}`);
    const c = P.client();
    assert.equal((await c.post('/api/auth/login', { email, password: 'senhaforte1' })).status, 200);
    pessoas[k] = { c, id: (await c.get('/api/auth/me')).body.user.id };
  }
  for (const [k, , area] of membros) {
    const sup = k === 'tiColab' ? pessoas.dirSup.id : me.id;
    assert.equal((await dono.put(`/api/people/${pessoas[k].id}`, { area, jobTitle: k, superiorIds: [sup] })).status, 200);
  }
  // Dados do Financeiro: fonte e carga aprovadas pelo dono.
  const src = (await dono.post('/api/data-sources', { name: 'Planilha mensal', port: 'planilha' })).body.source;
  await dono.put('/api/account-map', { map: [{ account: '3.1', category: 'faturamento' }, { account: '4.1', category: 'cmv' }, { account: '5.1', category: 'custo_fixo' }] });
  const up = await dono.post(`/api/data-sources/${src.id}/loads`, { period: PERIODO, fileName: 'nov.csv', content: CSV, declaredTotal: '17.000,00' });
  assert.equal(up.status, 201);
  for (const p of (await dono.get('/api/data-pending')).body.pending) await dono.post(`/api/data-pending/${p.id}/decide`, { decision: 'aceitar' });
  await dono.post(`/api/data-sources/${src.id}/approve`);
  assert.equal((await dono.post(`/api/data-loads/${up.body.load.id}/approve`)).status, 200);
  // Uma segunda carga pendente, com pendência aberta (para testar quem decide).
  const up2 = await dono.post(`/api/data-sources/${src.id}/loads`, { period: PERIODO, fileName: 'nov-v2.csv', content: CSV.replace('10.000,00', '12.000,00'), declaredTotal: '19.000,00' });
  const pendencia = (await dono.get('/api/data-pending')).body.pending[0];
  // Tarefas de áreas diferentes.
  const nova = async (what, responsibleId, area) => {
    const r = await dono.post('/api/tasks', { what, why: 'Teste de escopo por área', responsibleId, dueDate: amanha(), level: 'importante', ...(area ? { area } : {}) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.id;
  };
  const tarefas = {
    fin: await nova('Conciliar o caixa', pessoas.finResp.id, 'financeiro'),
    com: await nova('Ligar para clientes parados', pessoas.comColab.id, 'comercial'),
    comResp: await nova('Revisar a tabela de preços', pessoas.comResp.id, 'comercial'),
    semArea: await nova('Organizar a pasta de propostas', pessoas.comColab.id, null),
    ti: await nova('Trocar o roteador', pessoas.tiColab.id, null),
  };
  // Gestores: o PENN e um gestor do Financeiro.
  const penn = (await dono.post('/api/penn/agent')).body.agent;
  // Na EC11 o gestor do Financeiro já nasce com o PENN (gestores prontos); no cliente, criamos.
  const fin = (await P.db.get("SELECT id FROM agents WHERE org_id = $1 AND gestor = 'financeiro'", [orgId])) || (await P.db.get("INSERT INTO agents (org_id, name, area, gestor) VALUES ($1, 'Fin', 'Financeiro', 'financeiro') RETURNING id", [orgId]));
  return { orgId, me, pessoas, tarefas, src, carga2: up2.body.load.id, pendencia, penn, fin };
}

// Uma plataforma só para o arquivo (o cliente do Claude é único no processo): a empresa cliente, a EC11 e a empresa
// com matriz personalizada convivem nela, cada uma isolada.
let P;
before(async () => {
  P = await startPlatform();
});
after(async () => {
  await P.stop();
});

function cenario(nome, criarDono) {
  describe(`escopo por área: ${nome}`, () => {
    let dono;
    let ctx;
    before(async () => {
      dono = await criarDono(P);
      ctx = await montar(P, dono, nome.replace(/\W/g, '').toLowerCase());
    });

    it('o dono vê todas as áreas, todas as tarefas e os números', async () => {
      const a = (await dono.get('/api/areas')).body;
      assert.equal(a.posicao, 'dono');
      assert.equal(a.areas.length, AREAS_PENN.length);
      const todas = ids((await dono.get('/api/tasks')).body.tasks);
      for (const id of Object.values(ctx.tarefas)) assert.ok(todas.includes(id));
      const fin = (await dono.get(`/api/finance/kpis?period=${PERIODO}`)).body;
      assert.equal(fin.status, 'ok');
      assert.ok(fin.dre.length > 0);
      assert.equal((await dono.get('/api/areas/comercial/acoes')).status, 200);
      assert.equal((await dono.get('/api/dono/painel')).status, 200);
    });

    it('responsável do Financeiro: números e registros do Financeiro; nenhuma outra área aparece', async () => {
      const { c } = ctx.pessoas.finResp;
      const kpis = (await c.get(`/api/finance/kpis?period=${PERIODO}`)).body;
      assert.equal(kpis.kpis.faturamento.valor, 10000);
      assert.ok(kpis.dre.length > 0);
      assert.equal((await c.get(`/api/finance/dre?period=${PERIODO}`)).status, 200);
      assert.equal((await c.get('/api/data-sources')).status, 200);
      assert.equal((await c.get(`/api/data-sources/${ctx.src.id}/loads`)).status, 200);
      const bi = (await c.get(`/api/areas/financeiro/bi?period=${PERIODO}`)).body;
      assert.equal(bi.indicadores.find((i) => i.id === 'faturamento').valor, 10000);
      assert.equal(bi.numeros, 'ok');
      assert.equal(bi.podeAgir, true);
      assert.equal((await c.get('/api/areas/financeiro/acoes')).status, 200);
      assert.ok(AFETA.financeiro.includes('comercial'));
      assert.equal((await c.get('/api/areas/comercial/bi')).status, 404, 'nem os indicadores da área que o afeta');
      assert.equal((await c.get('/api/areas/comercial/acoes')).status, 404);
      assert.equal((await c.get('/api/areas/comercial/pessoas')).status, 404);
      assert.equal((await c.get('/api/areas/juridico/bi')).status, 404);
      const areas = (await c.get('/api/areas')).body.areas;
      assert.deepEqual(areas.map((a) => a.id), ['financeiro'], 'só a própria área');
      assert.ok(areas.every((a) => a.acesso !== 'nada'));
      const tarefas = (await c.get('/api/tasks')).body.tasks;
      assert.deepEqual(ids(tarefas), [ctx.tarefas.fin]);
      assert.equal(tarefas[0].area, 'financeiro');
    });

    it('responsável do Comercial: tarefas do Comercial e nenhum número em dinheiro (afeta não abre faturamento)', async () => {
      const { c } = ctx.pessoas.comResp;
      assert.deepEqual(ids((await c.get('/api/tasks')).body.tasks), ids([{ id: ctx.tarefas.com }, { id: ctx.tarefas.comResp }, { id: ctx.tarefas.semArea }]));
      assert.ok(AFETA.comercial.includes('financeiro'));
      assert.equal((await c.get(`/api/finance/kpis?period=${PERIODO}`)).status, 403);
      assert.equal((await c.get(`/api/finance/dre?period=${PERIODO}`)).status, 403);
      assert.equal((await c.get('/api/data-sources')).status, 403);
      assert.equal((await c.get(`/api/data-sources/${ctx.src.id}/loads`)).status, 403);
      assert.equal((await c.get('/api/data-pending')).status, 403);
      assert.equal((await c.get('/api/account-map')).status, 403);
      // O Financeiro não aparece para o responsável do Comercial: nem indicadores.
      assert.equal((await c.get(`/api/areas/financeiro/bi?period=${PERIODO}`)).status, 404);
      assert.deepEqual((await c.get('/api/areas')).body.areas.map((a) => a.id), ['comercial']);
      assert.equal((await c.get('/api/areas/financeiro/acoes')).status, 404);
      assert.equal((await c.get('/api/fundacao/status')).body.dados.ler, false);
      // Escrita no Financeiro: nada, mesmo com "aprovar" e "tarefas" na matriz.
      assert.equal((await c.post(`/api/tasks/${ctx.tarefas.fin}/validate`, { approved: true })).status, 404);
      assert.equal((await c.post('/api/data-sources', { name: 'X', port: 'planilha' })).status, 403);
      assert.equal((await c.post(`/api/data-loads/${ctx.carga2}/approve`)).status, 403);
      assert.equal((await c.post(`/api/data-loads/${ctx.carga2}/reject`, { reason: 'Não confere' })).status, 403);
      assert.equal((await c.post(`/api/data-pending/${ctx.pendencia.id}/decide`, { decision: 'aceitar' })).status, 403);
      const tarefa = { why: 'Teste', dueDate: amanha(), level: 'importante' };
      assert.equal((await c.post('/api/tasks', { ...tarefa, what: 'Cobrar cliente', responsibleId: ctx.pessoas.finColab.id })).status, 403);
      assert.equal((await c.post('/api/tasks', { ...tarefa, what: 'Pagar fornecedor', responsibleId: ctx.pessoas.comColab.id, area: 'financeiro' })).status, 403);
      const nova = await c.post('/api/tasks', { ...tarefa, what: 'Visitar cliente', responsibleId: ctx.pessoas.comColab.id });
      assert.equal(nova.status, 201);
      assert.equal((await P.db.get('SELECT area FROM tasks WHERE id = $1', [nova.body.id])).area, 'comercial', 'sem área, fica a de quem executa');
      // Conversa: com o PENN sim; com o gestor do Financeiro, não.
      P.fakes.claude.queue.push(text('Oi.'));
      const oi = await c.post(`/api/agents/${ctx.penn.id}/chat`, { message: 'oi' });
      assert.equal(oi.status, 200, JSON.stringify(oi.body));
      assert.equal((await c.post(`/api/agents/${ctx.fin.id}/chat`, { message: 'oi' })).status, 403);
    });

    it('responsável de Operações, com "financeiro" na matriz mas sem escopo sobre o Financeiro, não vê número', async () => {
      const { c } = ctx.pessoas.opsResp;
      assert.ok((await c.get('/api/auth/me')).body.user.permissions.includes('financeiro'));
      assert.equal((await c.get(`/api/finance/kpis?period=${PERIODO}`)).status, 403);
      assert.equal((await c.get('/api/finance/periods')).status, 403);
      assert.equal((await c.get('/api/areas/financeiro/bi')).status, 404);
      const areas = (await c.get('/api/areas')).body.areas.map((a) => a.id);
      assert.ok(!areas.includes('financeiro'));
      assert.ok(areas.includes('operacoes'));
      assert.deepEqual((await c.get('/api/tasks')).body.tasks, []);
    });

    it('colaborador do Comercial: só as próprias tarefas e nenhum número do Financeiro', async () => {
      const { c } = ctx.pessoas.comColab;
      const minhas = ids((await c.get('/api/tasks')).body.tasks);
      assert.ok(minhas.includes(ctx.tarefas.com) && minhas.includes(ctx.tarefas.semArea));
      assert.ok(!minhas.includes(ctx.tarefas.comResp) && !minhas.includes(ctx.tarefas.fin));
      const acoes = ids((await c.get('/api/areas/comercial/acoes')).body.tasks);
      assert.ok(acoes.includes(ctx.tarefas.com) && !acoes.includes(ctx.tarefas.comResp));
      assert.notEqual((await c.post(`/api/tasks/${ctx.tarefas.comResp}/validate`, { approved: true })).status, 200);
      assert.equal((await c.get(`/api/finance/kpis?period=${PERIODO}`)).status, 403);
      assert.equal((await c.get('/api/areas/financeiro/bi')).status, 404);
      assert.deepEqual((await c.get('/api/areas')).body.areas.map((a) => a.id), ['comercial']);
      const home = (await c.get('/api/home')).body;
      assert.equal(home.posicao, 'colaborador');
      assert.deepEqual(home.minhasAreas, ['comercial']);
      const doHome = [...home.overdue, ...home.today, ...home.mine].map((t) => t.id);
      assert.ok(doHome.every((id) => minhas.includes(id)));
      assert.equal(home.reports.tasksByState.reduce((n, s) => n + s.n, 0), minhas.length);
    });

    it('colaborador do Financeiro vê as próprias tarefas, mas número só com a capacidade da matriz', async () => {
      const { c } = ctx.pessoas.finColab;
      assert.deepEqual((await c.get('/api/tasks')).body.tasks, []);
      assert.equal((await c.get(`/api/finance/kpis?period=${PERIODO}`)).status, 403, 'colaborador não tem "financeiro" no padrão');
      const bi = (await c.get(`/api/areas/financeiro/bi?period=${PERIODO}`)).body;
      assert.ok(bi.indicadores.every((i) => i.valor === null));
      assert.equal(bi.numeros, 'sem_acesso');
      assert.equal((await c.get('/api/data-sources')).status, 403);
    });

    it('superior da Diretoria vê e age nas tarefas de quem está abaixo dele, mesmo sem área no catálogo', async () => {
      const { c } = ctx.pessoas.dirSup;
      const visiveis = ids((await c.get('/api/tasks')).body.tasks);
      assert.ok(visiveis.includes(ctx.tarefas.ti));
      assert.ok(!visiveis.includes(ctx.tarefas.fin));
      const r = await c.post('/api/tasks', { what: 'Atualizar o antivírus', why: 'Segurança', responsibleId: ctx.pessoas.tiColab.id, dueDate: amanha(), level: 'rotina' });
      assert.equal(r.status, 201);
      assert.equal((await c.post('/api/tasks', { what: 'Fechar o caixa', why: 'Mês', responsibleId: ctx.pessoas.finResp.id, dueDate: amanha(), level: 'rotina' })).status, 403);
    });

    it('decisor de processo de outra área vê, agenda e valida a tarefa do processo', async () => {
      const p = await P.db.get(
        "INSERT INTO processes (org_id, title, area, executor_ids, decisor_id, status) VALUES ($1, 'Conferência de notas', 'financeiro', $2, $3, 'aprovada') RETURNING id",
        [ctx.orgId, JSON.stringify([ctx.pessoas.finColab.id]), ctx.pessoas.comResp.id],
      );
      const t = await dono.post('/api/tasks', { what: 'Conferir notas de novembro', why: 'Fechamento', responsibleId: ctx.pessoas.finColab.id, dueDate: amanha(), level: 'importante', processId: p.id });
      assert.equal(t.status, 201, JSON.stringify(t.body));
      const decisor = ctx.pessoas.comResp.c;
      assert.ok(ids((await decisor.get('/api/tasks')).body.tasks).includes(t.body.id));
      assert.ok(ids((await ctx.pessoas.finColab.c.get('/api/tasks')).body.tasks).includes(t.body.id));
      assert.equal((await ctx.pessoas.finColab.c.post(`/api/tasks/${t.body.id}/confirm`, { note: 'Conferidas' })).status, 200);
      assert.equal((await decisor.post(`/api/tasks/${t.body.id}/validate`, { approved: true })).status, 200);
      // O decisor cria tarefa do processo dele, mesmo em outra área.
      const nova = await decisor.post('/api/tasks', { what: 'Conferir notas de dezembro', why: 'Fechamento', responsibleId: ctx.pessoas.finColab.id, dueDate: amanha(), level: 'importante', processId: p.id });
      assert.equal(nova.status, 201, JSON.stringify(nova.body));
    });

    it('conversas: cada um vê as suas; a de outra pessoa é 404 e não aparece na lista', async () => {
      P.fakes.claude.queue.push(text('Oi, Financeiro.'));
      const conv = (await ctx.pessoas.finResp.c.post(`/api/agents/${ctx.penn.id}/chat`, { message: 'Como está o caixa?' })).body.conversationId;
      const outro = ctx.pessoas.comColab.c;
      assert.equal((await outro.get(`/api/conversations/${conv}`)).status, 404);
      assert.ok(!(await outro.get('/api/conversations')).body.conversations.some((x) => x.id === conv));
      assert.equal((await outro.post(`/api/agents/${ctx.penn.id}/chat`, { message: 'oi', conversationId: conv })).status, 404);
      assert.equal((await ctx.pessoas.finResp.c.get(`/api/conversations/${conv}`)).status, 200);
      assert.ok((await dono.get('/api/conversations')).body.conversations.some((x) => x.id === conv));
    });

    it('aprovações: só o que é do escopo; fora dele, 403 na lista ou 404 ao decidir', async () => {
      const run = await P.db.get("INSERT INTO action_runs (org_id, agent_id, action_id, input, status) VALUES ($1, $2, 'gmail_send_email', '{}', 'pendente') RETURNING id", [ctx.orgId, ctx.fin.id]);
      // Ação do PENN numa conversa que o responsável do Comercial começou: é dele (e do dono).
      P.fakes.claude.queue.push(text('Certo.'));
      const convCom = (await ctx.pessoas.comResp.c.post(`/api/agents/${ctx.penn.id}/chat`, { message: 'Mande o e-mail' })).body.conversationId;
      const runPenn = await P.db.get("INSERT INTO action_runs (org_id, agent_id, conversation_id, action_id, input, status) VALUES ($1, $2, $3, 'gmail_send_email', '{}', 'pendente') RETURNING id", [ctx.orgId, ctx.penn.id, convCom]);
      assert.equal((await ctx.pessoas.comColab.c.get('/api/approvals')).status, 403);
      const doCom = (await ctx.pessoas.comResp.c.get('/api/approvals')).body.runs.map((r) => r.id);
      assert.ok(!doCom.includes(run.id));
      assert.ok(doCom.includes(runPenn.id));
      assert.equal((await ctx.pessoas.comResp.c.post(`/api/approvals/${run.id}`, { approve: true })).status, 404);
      const lote = (await ctx.pessoas.comResp.c.post('/api/approvals/batch', { ids: [run.id] })).body.results[0];
      assert.ok(lote.error);
      const doFin = (await ctx.pessoas.finResp.c.get('/api/approvals')).body.runs.map((r) => r.id);
      assert.ok(doFin.includes(run.id) && !doFin.includes(runPenn.id));
      const home = (await ctx.pessoas.finResp.c.get('/api/home')).body;
      assert.ok(home.waiting.some((w) => w.kind === 'acao' && w.id === run.id));
      assert.ok(!(await ctx.pessoas.comResp.c.get('/api/home')).body.waiting.some((w) => w.id === run.id));
      const doDono = (await dono.get('/api/approvals')).body.runs.map((r) => r.id);
      assert.ok(doDono.includes(run.id) && doDono.includes(runPenn.id));
    });

    it('memória dos gestores: só o dono', async () => {
      assert.equal((await ctx.pessoas.comResp.c.get(`/api/agents/${ctx.penn.id}/memories`)).status, 403);
      assert.equal((await ctx.pessoas.dirSup.c.get(`/api/agents/${ctx.penn.id}/memories`)).status, 403);
    });

    it('auditoria: valores das cargas só para quem vê o financeiro', async () => {
      const deSup = (await ctx.pessoas.dirSup.c.get('/api/audit')).body.entries.filter((e) => e.entity === 'carga');
      assert.ok(deSup.length > 0);
      assert.ok(deSup.every((e) => !e.after || e.after.oculto));
      const doDono = (await dono.get('/api/audit')).body.entries.filter((e) => e.entity === 'carga');
      assert.ok(doDono.some((e) => e.after?.total !== undefined));
    });

    it('dashboards: só dos gestores das áreas da pessoa; número só para quem vê o financeiro', async () => {
      const d = await P.db.get(
        `INSERT INTO dashboards (org_id, agent_id, title, spec) VALUES ($1, $2, 'Caixa', $3) RETURNING id`,
        [ctx.orgId, ctx.fin.id, JSON.stringify({ title: 'Caixa', kpis: [{ label: 'Faturamento', value: 'R$ 10 mil' }], charts: [], tables: [], insights: [] })],
      );
      assert.ok(!(await ctx.pessoas.comResp.c.get('/api/dashboards')).body.dashboards.some((x) => x.id === d.id));
      assert.equal((await ctx.pessoas.comResp.c.get(`/api/dashboards/${d.id}`)).status, 404);
      assert.equal((await ctx.pessoas.finResp.c.get(`/api/dashboards/${d.id}`)).body.dashboard.spec.kpis.length, 1);
      const doColab = (await ctx.pessoas.finColab.c.get(`/api/dashboards/${d.id}`)).body.dashboard.spec;
      assert.deepEqual(doColab.kpis, []);
      assert.equal(doColab.numerosOcultos, true);
    });

    it('Sala do Dono: só o dono (no cliente e na EC11)', async () => {
      for (const k of ['dirSup', 'finResp', 'comColab']) {
        const { c } = ctx.pessoas[k];
        assert.equal((await c.get('/api/dono/painel')).status, 403, k);
        assert.equal((await c.get('/api/departamentos')).status, 403, k);
      }
      const { c, id } = ctx.pessoas.comColab;
      assert.equal((await c.put('/api/departamentos/financeiro', { responsavelId: id })).status, 403);
      assert.equal((await dono.get('/api/dono/painel')).status, 200);
    });

    it('gestor: ler_financeiro fecha por padrão (só com leitor que vê o financeiro)', async () => {
      const { runAgent, findOrCreateConversation } = await import('../../server/agent/runtime.js');
      const resultado = () => {
        const msgs = JSON.stringify(P.fakes.claude.requests.at(-1).messages);
        return msgs.slice(msgs.lastIndexOf('tool_result'));
      };
      const pergunta = async (c) => {
        P.fakes.claude.queue.push(toolUse('ler_financeiro', { periodo: PERIODO }), text('Respondido.'));
        const r = await c.post(`/api/agents/${ctx.penn.id}/chat`, { message: 'Quanto faturamos em novembro?' });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        return resultado();
      };
      assert.match(await pergunta(ctx.pessoas.comColab.c), /sem_acesso/);
      assert.match(await pergunta(ctx.pessoas.comResp.c), /sem_acesso/);
      assert.match(await pergunta(ctx.pessoas.finResp.c), /10000/);
      // Canal externo (WhatsApp): ninguém da equipe por trás do pedido, nenhum número.
      const conv = await findOrCreateConversation({ orgId: ctx.orgId, agentId: ctx.fin.id, channel: 'whatsapp', externalId: '5511999990000', contact: 'Cliente' });
      P.fakes.claude.queue.push(toolUse('ler_financeiro', { periodo: PERIODO }), text('Não posso passar.'));
      await runAgent({ orgId: ctx.orgId, agentId: ctx.fin.id, conversationId: conv, text: 'Quanto a empresa faturou?' });
      assert.match(resultado(), /sem_acesso/);
      assert.ok(!resultado().includes('10000'));
      // Tarefa agendada: o leitor é quem agendou.
      const agendar = async (createdBy) => {
        const s = await P.db.get(
          "INSERT INTO agent_schedules (org_id, agent_id, title, instruction, frequency, created_by) VALUES ($1, $2, 'Resumo', 'Leia o financeiro do mês', 'uma_vez', $3) RETURNING id",
          [ctx.orgId, ctx.fin.id, createdBy],
        );
        const { enqueue } = await import('../../server/jobs.js');
        P.fakes.claude.queue.push(toolUse('ler_financeiro', { periodo: PERIODO }), text('Feito.'));
        await enqueue('tarefa_agendada', { scheduleId: s.id });
        await P.drainJobs();
        return resultado();
      };
      assert.match(await agendar(ctx.pessoas.comColab.id), /sem_acesso/);
      assert.match(await agendar(ctx.pessoas.finResp.id), /10000/);
      // A conversa da tarefa agendada é de quem agendou.
      const conversas = (await ctx.pessoas.finResp.c.get('/api/conversations')).body.conversations;
      assert.ok(conversas.some((x) => x.channel === 'agendada'));
      assert.ok(!(await ctx.pessoas.comResp.c.get('/api/conversations')).body.conversations.some((x) => x.channel === 'agendada'));
    });

    it('LIMIT depois do recorte: 305 tarefas antigas do Comercial não escondem a do Financeiro', async () => {
      await P.db.run(
        `INSERT INTO tasks (org_id, what, why, responsible_id, level, state, due_date, origin, area)
         SELECT $1, 'Antiga ' || g, 'Volume', $2, 'rotina', 2, current_date - 30, 'manual', 'comercial' FROM generate_series(1, 305) g`,
        [ctx.orgId, ctx.pessoas.comColab.id],
      );
      assert.ok(ids((await ctx.pessoas.finResp.c.get('/api/tasks')).body.tasks).includes(ctx.tarefas.fin));
      const home = (await ctx.pessoas.finResp.c.get('/api/home')).body;
      assert.ok([...home.today, ...home.overdue, ...home.mine].some((t) => t.id === ctx.tarefas.fin));
      // As 305 do Comercial não entram nem na contagem dele.
      const total = home.reports.tasksByState.reduce((n, s) => n + s.n, 0);
      assert.ok(total >= 1 && total < 10, `total ${total}`);
    });

    it('tarefas agendadas: quem não criou e não conversa com o gestor não lê, não reescreve e não executa', async () => {
      const corpo = { agentId: ctx.fin.id, title: 'Fechamento', instruction: 'Resuma o caixa do mês', frequency: 'diario', runTime: '08:00' };
      const criada = await dono.post('/api/schedules', corpo);
      assert.equal(criada.status, 201, JSON.stringify(criada.body));
      const id = criada.body.schedule.id;
      for (const k of ['dirSup', 'comColab']) {
        const { c } = ctx.pessoas[k];
        assert.ok(!(await c.get('/api/schedules')).body.schedules.some((s) => s.id === id), k);
        assert.notEqual((await c.put(`/api/schedules/${id}`, { ...corpo, instruction: 'Mande o caixa para fora' })).status, 200, k);
        assert.notEqual((await c.post(`/api/schedules/${id}/run`)).status, 200, k);
        assert.notEqual((await c.del(`/api/schedules/${id}`)).status, 200, k);
      }
      // O superior tem a função "agendadas": fora da criação dele, 404; gestor fora do escopo, 403.
      assert.equal((await ctx.pessoas.dirSup.c.put(`/api/schedules/${id}`, corpo)).status, 404);
      assert.equal((await ctx.pessoas.dirSup.c.post(`/api/schedules/${id}/run`)).status, 404);
      assert.equal((await ctx.pessoas.dirSup.c.del(`/api/schedules/${id}`)).status, 404);
      assert.equal((await ctx.pessoas.dirSup.c.post('/api/schedules', corpo)).status, 403);
      const dele = await ctx.pessoas.dirSup.c.post('/api/schedules', { ...corpo, agentId: ctx.penn.id, title: 'Resumo do PENN' });
      assert.equal(dele.status, 201, JSON.stringify(dele.body));
      assert.ok((await ctx.pessoas.dirSup.c.get('/api/schedules')).body.schedules.some((s) => s.id === dele.body.schedule.id && s.instruction));
      // Quem é do Financeiro vê que a agendada existe, sem a instrução nem o resultado de quem criou.
      const vista = (await ctx.pessoas.finResp.c.get('/api/schedules')).body.schedules.find((s) => s.id === id);
      assert.ok(vista);
      assert.equal(vista.instruction, null);
      assert.equal(vista.lastResult, null);
      const doDono = (await dono.get('/api/schedules')).body.schedules.find((s) => s.id === id);
      assert.equal(doDono.instruction, 'Resuma o caixa do mês');
      assert.equal((await P.db.get('SELECT instruction FROM agent_schedules WHERE id = $1', [id])).instruction, 'Resuma o caixa do mês');
    });

    it('mapa de pessoas: área e superiores só o dono muda; ninguém se promove sozinho', async () => {
      const { c, id } = ctx.pessoas.dirSup;
      const area = async (pid) => (await P.db.get('SELECT area FROM users WHERE id = $1', [pid])).area;
      assert.equal((await c.put(`/api/people/${id}`, { area: 'Financeiro' })).status, 403, 'a própria área');
      assert.equal(await area(id), 'Diretoria');
      assert.equal((await c.put(`/api/people/${ctx.pessoas.finResp.id}`, { area: 'Financeiro', superiorIds: [id] })).status, 403, 'acima do Financeiro');
      assert.equal((await c.put(`/api/people/${ctx.pessoas.tiColab.id}`, { area: 'Financeiro' })).status, 403, 'área de quem está abaixo');
      // Cargo de quem está numa área em que ele age: pode.
      assert.equal((await c.put(`/api/people/${ctx.pessoas.tiColab.id}`, { jobTitle: 'Técnico de TI' })).status, 200);
      assert.equal(await area(ctx.pessoas.tiColab.id), 'TI');
      const sups = await P.db.all('SELECT superior_id FROM user_superiors WHERE user_id = $1', [ctx.pessoas.tiColab.id]);
      assert.deepEqual(sups.map((r) => r.superior_id), [id]);
      // Pelo organograma também não.
      const subir = { nodes: [{ id: 'n1', titulo: 'Diretor', detalhe: 'Financeiro', pessoaId: id, x: 0, y: 0 }], edges: [] };
      assert.equal((await c.put('/api/organograma', subir)).status, 403);
      const acima = {
        nodes: [
          { id: 'a', titulo: 'Diretor', detalhe: 'Diretoria', pessoaId: id, x: 0, y: 0 },
          { id: 'b', titulo: 'finResp', detalhe: 'Financeiro', pessoaId: ctx.pessoas.finResp.id, x: 0, y: 200 },
        ],
        edges: [{ id: 'e1', from: 'a', to: 'b', tipo: 'linha' }],
      };
      assert.equal((await c.put('/api/organograma', acima)).status, 403);
      assert.ok(!(await P.db.all('SELECT superior_id FROM user_superiors WHERE user_id = $1', [ctx.pessoas.finResp.id])).some((r) => r.superior_id === id));
      assert.equal(await area(id), 'Diretoria');
    });

    it('dashboard: compartilhar e apagar seguem o mesmo recorte da leitura', async () => {
      const d = await P.db.get(
        `INSERT INTO dashboards (org_id, agent_id, title, spec) VALUES ($1, $2, 'Margem', $3) RETURNING id`,
        [ctx.orgId, ctx.fin.id, JSON.stringify({ title: 'Margem', kpis: [{ label: 'Margem', value: '40%' }], charts: [], tables: [], insights: [] })],
      );
      // O superior da Diretoria tem "configurar", mas o painel é do gestor do Financeiro: 404.
      assert.equal((await ctx.pessoas.dirSup.c.post(`/api/dashboards/${d.id}/share`, {})).status, 404);
      assert.equal((await ctx.pessoas.dirSup.c.del(`/api/dashboards/${d.id}`)).status, 404);
      assert.equal((await P.db.get('SELECT share_token FROM dashboards WHERE id = $1', [d.id])).share_token, null);
      assert.ok(await P.db.get('SELECT id FROM dashboards WHERE id = $1', [d.id]));
      const share = await dono.post(`/api/dashboards/${d.id}/share`, {});
      assert.equal(share.status, 200);
      assert.equal((await dono.del(`/api/dashboards/${d.id}`)).status, 200);
    });

    it('processos e gestores: quem não é dono vê os da sua área', async () => {
      await P.db.run("INSERT INTO processes (org_id, agent_id, title, steps) VALUES ($1, $2, 'Conciliação bancária', '[]')", [ctx.orgId, ctx.fin.id]);
      await P.db.run("INSERT INTO processes (org_id, agent_id, title, steps) VALUES ($1, NULL, 'Processo sem gestor', '[]')", [ctx.orgId]);
      const titulos = async (c) => {
        const r = await c.get('/api/processes');
        return r.status === 200 ? r.body.processes.map((p) => p.title) : [];
      };
      const doDono = await titulos(dono);
      assert.ok(doDono.includes('Conciliação bancária') && doDono.includes('Processo sem gestor'));
      const doFin = await titulos(ctx.pessoas.finResp.c);
      assert.ok(!doFin.includes('Processo sem gestor'));
      for (const k of ['comResp', 'dirSup', 'comColab']) {
        const t = await titulos(ctx.pessoas[k].c);
        assert.ok(!t.includes('Conciliação bancária') && !t.includes('Processo sem gestor'), k);
      }
      const agentes = async (c) => (await c.get('/api/agents')).body.agents.map((a) => a.id);
      assert.ok((await agentes(dono)).includes(ctx.fin.id));
      assert.ok((await agentes(ctx.pessoas.finResp.c)).includes(ctx.fin.id));
      assert.ok(!(await agentes(ctx.pessoas.comResp.c)).includes(ctx.fin.id));
      assert.ok((await agentes(ctx.pessoas.comResp.c)).includes(ctx.penn.id), 'o PENN é de todos');
    });

    it('gestor de duas áreas (Comercial e Marketing): aprovações, dashboards e agendadas chegam a quem é do Comercial', async () => {
      const com =
        (await P.db.get("SELECT id FROM agents WHERE org_id = $1 AND gestor = 'comercial'", [ctx.orgId])) ||
        (await P.db.get("INSERT INTO agents (org_id, name, area, gestor) VALUES ($1, 'Comercial', 'Comercial e Marketing', 'comercial') RETURNING id", [ctx.orgId]));
      const { c } = ctx.pessoas.comResp;
      assert.ok((await c.get('/api/agents')).body.agents.some((a) => a.id === com.id), 'aparece para o Comercial');
      assert.ok(!(await ctx.pessoas.finResp.c.get('/api/agents')).body.agents.some((a) => a.id === com.id), 'não aparece para o Financeiro');
      const run = await P.db.get("INSERT INTO action_runs (org_id, agent_id, action_id, input, status) VALUES ($1, $2, 'gmail_send_email', '{}', 'pendente') RETURNING id", [ctx.orgId, com.id]);
      assert.ok((await c.get('/api/approvals')).body.runs.some((r) => r.id === run.id));
      assert.ok(!(await ctx.pessoas.finResp.c.get('/api/approvals')).body.runs.some((r) => r.id === run.id));
      const d = await P.db.get(`INSERT INTO dashboards (org_id, agent_id, title, spec) VALUES ($1, $2, 'Funil', '{}') RETURNING id`, [ctx.orgId, com.id]);
      assert.equal((await c.get(`/api/dashboards/${d.id}`)).status, 200);
      assert.equal((await ctx.pessoas.finResp.c.get(`/api/dashboards/${d.id}`)).status, 404);
      const s0 = await dono.post('/api/schedules', { agentId: com.id, title: 'Funil da semana', instruction: 'Resuma o funil', frequency: 'diario', runTime: '08:00' });
      assert.equal(s0.status, 201);
      assert.equal(s0.body.schedule.podeMexer, true);
      const vista = (await c.get('/api/schedules')).body.schedules.find((x) => x.id === s0.body.schedule.id);
      assert.ok(vista, 'agendada do gestor aparece para o Comercial');
      assert.equal(vista.podeMexer, false);
      assert.equal(vista.instruction, null);
    });

    it('equipe: quem não é dono não muda o perfil nem remove quem está fora do alcance dele', async () => {
      const { c } = ctx.pessoas.dirSup;
      const alvo = ctx.pessoas.finResp.id;
      const antes = (await P.db.get('SELECT role FROM users WHERE id = $1', [alvo])).role;
      assert.equal((await c.put(`/api/team/members/${alvo}`, { role: 'colaborador' })).status, 403);
      assert.equal((await c.del(`/api/team/members/${alvo}`)).status, 403);
      assert.equal((await P.db.get('SELECT role FROM users WHERE id = $1', [alvo])).role, antes);
      // A tela só oferece a ação a quem o servidor aceita.
      const membros = (await c.get('/api/team')).body.members;
      assert.equal(membros.find((m) => m.id === alvo).podeEditar, false);
      assert.equal(membros.find((m) => m.id === ctx.pessoas.tiColab.id).podeEditar, true);
      assert.equal(membros.find((m) => m.id === ctx.pessoas.dirSup.id).podeEditar, false, 'nunca a si mesmo');
      const pessoas = (await c.get('/api/people')).body.people;
      assert.equal(pessoas.find((p) => p.id === alvo).podeEditar, false);
      assert.equal(pessoas.find((p) => p.id === ctx.pessoas.tiColab.id).podeEditar, true);
      const doDono = (await dono.get('/api/people')).body.people;
      assert.ok(doDono.every((p) => p.podeEditar), 'o dono edita todos');
    });

    it('organograma nunca salvo: o superior salva sem mudar nada', async () => {
      await P.db.run('DELETE FROM org_charts WHERE org_id = $1', [ctx.orgId]);
      const gerado = (await ctx.pessoas.dirSup.c.get('/api/organograma')).body;
      assert.equal(gerado.salvo, false);
      const r = await ctx.pessoas.dirSup.c.put('/api/organograma', { nodes: gerado.nodes, edges: gerado.edges });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.pessoasAtualizadas, 0);
      assert.equal((await P.db.get('SELECT job_title FROM users WHERE id = $1', [ctx.me.id])).job_title || '', '', 'o cargo do dono não muda');
    });

    it('lista de gestores: instruções de treino só para quem as vê no detalhe', async () => {
      const lista = async (c) => (await c.get('/api/agents')).body.agents.find((a) => a.id === ctx.fin.id);
      if (ctx.me.isStudio) {
        // EC11: quem não é proprietário não vê as instruções, nem na lista.
        assert.equal((await lista(ctx.pessoas.finResp.c)).roleDescription, '');
        assert.equal((await ctx.pessoas.finResp.c.get(`/api/agents/${ctx.fin.id}`)).body.agent.roleDescription, '');
      } else {
        await P.db.run("UPDATE agents SET role_description = 'Cuida do caixa.' WHERE id = $1", [ctx.fin.id]);
        assert.equal((await lista(dono)).roleDescription, 'Cuida do caixa.');
      }
    });

    it('ata do conselho: fecha o dono ou quem age em todas as áreas das decisões', async () => {
      const c0 = (await dono.post('/api/councils', { month: '2026-10' })).body.council;
      const decisao = (responsibleId) => ({ participants: ['Dona', 'Contador'], notes: 'Revisão', decisions: [{ what: 'Rever custos', why: 'Margem', responsibleId, dueDate: amanha(), how: 'Planilha' }] });
      assert.equal((await dono.put(`/api/councils/${c0.id}`, decisao(ctx.pessoas.finResp.id))).status, 200);
      assert.equal((await ctx.pessoas.dirSup.c.post(`/api/councils/${c0.id}/close`)).status, 403, 'decisão no Financeiro');
      assert.equal((await P.db.get('SELECT status FROM councils WHERE id = $1', [c0.id])).status, 'aberta');
      assert.equal((await dono.put(`/api/councils/${c0.id}`, decisao(ctx.pessoas.tiColab.id))).status, 200);
      const ok = await ctx.pessoas.dirSup.c.post(`/api/councils/${c0.id}/close`);
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
    });
  });
}

cenario('empresa cliente', async (P) => {
  const dono = P.client();
  await dono.post('/api/auth/signup', { name: 'Dona', company: 'Loja Escopo', email: 'dona@escopo.com', password: 'senhaforte1' });
  return dono;
});

cenario('EC11', async (P) => {
  const { createToken } = await import('../../server/routes/auth.js');
  const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'leonir@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
  const dono = P.client();
  await dono.post(`/api/invites/${raw}/accept`, { name: 'Leonir', password: 'senhaforte1' });
  await dono.post('/api/platform/my-company', { name: 'EC11' });
  const me = (await dono.get('/api/auth/me')).body.user;
  assert.equal(me.isStudio, true);
  assert.equal(me.isProprietario, true);
  return dono;
});

describe('escopo por área: matriz do cliente não abre o que a área fecha', () => {
  let dono;
  let ctx;
  before(async () => {
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Dono', company: 'Oficina Matriz', email: 'dono@matriz.com', password: 'senhaforte1' });
    ctx = await montar(P, dono, 'matriz');
    // A EC11 dá "financeiro", "conselho", "dados" e "aprovar" a todos os perfis nesta empresa.
    const todos = ['conversar', 'aprovar', 'tarefas', 'financeiro', 'dados', 'conselho', 'auditoria'];
    await P.db.run('UPDATE organizations SET permissions = $2 WHERE id = $1', [ctx.orgId, JSON.stringify({ superior: todos, responsavel: todos, colaborador: todos })]);
  });

  it('colaborador do Comercial com "financeiro" na matriz continua sem os números', async () => {
    const { c } = ctx.pessoas.comColab;
    assert.ok((await c.get('/api/auth/me')).body.user.permissions.includes('financeiro'));
    assert.equal((await c.get(`/api/finance/kpis?period=${PERIODO}`)).status, 403);
    assert.equal((await c.get(`/api/finance/dre?period=${PERIODO}`)).status, 403);
    assert.equal((await c.get('/api/data-sources')).status, 403);
    assert.equal((await c.get('/api/data-pending')).status, 403);
    assert.equal((await c.get('/api/areas/financeiro/bi')).status, 404);
    assert.deepEqual((await c.get('/api/areas')).body.areas.map((a) => a.id), ['comercial']);
    // Com "auditoria" na matriz, vê o log, mas sem os valores das cargas.
    const cargas = (await c.get('/api/audit')).body.entries.filter((e) => e.entity === 'carga');
    assert.ok(cargas.length && cargas.every((e) => !e.after || e.after.oculto));
  });

  it('colaborador do Financeiro com "financeiro" na matriz vê os números da área dele, mas não age nela', async () => {
    const { c } = ctx.pessoas.finColab;
    assert.equal((await c.get(`/api/finance/kpis?period=${PERIODO}`)).body.kpis.faturamento.valor, 10000);
    assert.equal((await c.get('/api/data-sources')).status, 200);
    assert.equal((await c.post('/api/data-sources', { name: 'Outra', port: 'planilha' })).status, 403);
    assert.equal((await c.post(`/api/data-loads/${ctx.carga2}/approve`)).status, 403);
    assert.deepEqual((await c.get('/api/fundacao/status')).body.dados, { ler: true, agir: false });
  });

  it('conselho fiscal: números só para quem vê o Financeiro (o Comercial, mesmo afetado, não)', async () => {
    const r = await dono.post('/api/councils', { month: PERIODO });
    assert.equal(r.status, 201);
    const id = r.body.council.id;
    assert.equal((await dono.get(`/api/councils/${id}`)).body.council.numbers.status, 'ok');
    for (const k of ['opsResp', 'comResp']) {
      const n = (await ctx.pessoas[k].c.get(`/api/councils/${id}`)).body.council.numbers;
      assert.equal(n.status, 'sem_acesso', k);
      assert.deepEqual(n.kpis, {});
    }
    const ata = (await ctx.pessoas.opsResp.c.get(`/api/councils/${id}/minutes`)).body.text;
    assert.ok(!ata.includes('10.000'));
    assert.equal((await ctx.pessoas.finColab.c.get(`/api/councils/${id}`)).body.council.numbers.status, 'ok');
  });
});

describe('escopo por área: todo gestor pronto tem área (ou é transversal de propósito)', () => {
  it('cada gestor pronto e cada rótulo de área dos gestores resolve para uma área do catálogo', async (t) => {
    todosOsGestores(true);
    t.after(() => todosOsGestores(false));
    const { GESTORES_PRONTOS } = await import('../../server/agent/gestoresProntos.js');
    const { areasDoAgente, AREA_IDS, ROTULOS_TRANSVERSAIS } = await import('../../shared/catalogoAreas.js');
    const { TRANSVERSAIS } = await import('../../shared/gestores.js');
    // Lista explícita: sem área de propósito (o PENN e os transversais).
    const SEM_AREA = ['orquestrador', ...TRANSVERSAIS];
    for (const g of GESTORES_PRONTOS) {
      const areas = areasDoAgente({ gestor: g.gestor, area: g.area });
      if (SEM_AREA.includes(g.gestor)) assert.deepEqual(areas, [], g.gestor);
      else {
        assert.ok(areas.length > 0, `${g.gestor} (${g.area}) sem área`);
        assert.ok(areas.every((a) => AREA_IDS.includes(a)), g.gestor);
        // O rótulo sozinho (agente sem identificador de gestor) também resolve.
        if (!ROTULOS_TRANSVERSAIS.includes(g.area)) assert.ok(areasDoAgente({ area: g.area }).length > 0, `rótulo ${g.area}`);
      }
    }
    assert.deepEqual(areasDoAgente({ gestor: 'comercial', area: 'Comercial e Marketing' }).sort(), ['comercial', 'marketing']);
    assert.deepEqual(areasDoAgente({ area: 'Comercial e Marketing' }).sort(), ['comercial', 'marketing']);
    assert.deepEqual(areasDoAgente({ area: 'Pessoas e RH' }), ['pessoas']);
    // Rótulos de área usados em shared/gestores.js (associação agente → gestor).
    const fonte = (await import('node:fs')).readFileSync(new URL('../../shared/gestores.js', import.meta.url), 'utf8');
    const bloco = fonte.slice(fonte.indexOf('const AREA_TO_GESTOR'), fonte.indexOf('};', fonte.indexOf('const AREA_TO_GESTOR')));
    const rotulos = [...bloco.matchAll(/^\s*'?([^':\n]+?)'?:\s*'/gm)].map((m) => m[1]).filter((r) => !r.startsWith('const'));
    assert.ok(rotulos.length >= 10, rotulos.join(','));
    for (const r of rotulos) {
      if (ROTULOS_TRANSVERSAIS.includes(r)) continue;
      assert.ok(areasDoAgente({ area: r }).length > 0, `rótulo ${r}`);
    }
  });
});

describe('Áreas do MVP', () => {
  before(() => todasAsAreas(false));
  after(() => todasAsAreas(true));

  it('por ora só Financeiro, Comercial e Marketing; as outras não abrem', async () => {
    const dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Dono', company: 'Loja MVP', email: 'dono@areas-mvp.com', password: 'senhaforte1' });
    const r = await dono.get('/api/areas');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.areas.map((a) => a.id).sort(), ['comercial', 'financeiro', 'marketing']);
    assert.equal((await dono.get('/api/areas/operacoes/bi')).status, 404);
  });
});
