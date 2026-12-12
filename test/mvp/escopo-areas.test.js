// Escopo por área na API: quem é do Financeiro vê o Financeiro; do Comercial, o Comercial; e assim por diante.
// Vale igual numa empresa cliente e na EC11 (estúdio): fora do dono, ninguém vê o que não é da sua área.
// Número do financeiro exige a capacidade da matriz E o escopo sobre a área (domain/acesso.js).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { AREAS_PENN } from '../../shared/catalogoAreas.js';

const CSV = ['data;conta;centro_custo;valor;descricao', '2026-11-03;3.1;Loja;10.000,00;Vendas', '05/11/2026;4.1;Loja;4.000,00;Mercadoria', '2026-11-10;5.1;Adm;3.000;Aluguel'].join('\n');
const PERIODO = '2026-11';
const amanha = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10);
const toolUse = (name, input) => ({ content: [{ type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 8)}`, name, input }], stop_reason: 'tool_use' });
const text = (t) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' });
const AFETA = Object.fromEntries(AREAS_PENN.map((a) => [a.id, a.afeta]));

// Monta a equipe e os dados numa empresa (o dono já está logado em `dono`).
async function montar(P, dono, sufixo) {
  const orgId = (await dono.get('/api/auth/me')).body.user.orgId;
  const pessoas = {};
  const membros = [
    ['finResp', 'responsavel', 'Financeiro'],
    ['comResp', 'responsavel', 'Comercial'],
    ['opsResp', 'responsavel', 'Operação'],
    ['comColab', 'colaborador', 'Comercial'],
    ['finColab', 'colaborador', 'Financeiro'],
  ];
  const donoId = (await dono.get('/api/auth/me')).body.user.id;
  for (const [k, role, area] of membros) {
    const email = `${k.toLowerCase()}@${sufixo}.com`;
    const r = await dono.post('/api/team/members', { name: `${k} ${sufixo}`, email, role, password: 'senhaforte1' });
    assert.equal(r.status, 201, `${k}: ${JSON.stringify(r.body)}`);
    const c = P.client();
    assert.equal((await c.post('/api/auth/login', { email, password: 'senhaforte1' })).status, 200);
    const id = (await c.get('/api/auth/me')).body.user.id;
    assert.equal((await dono.put(`/api/people/${id}`, { area, jobTitle: k, superiorIds: [donoId] })).status, 200);
    pessoas[k] = { c, id };
  }
  // Dados do Financeiro: fonte e carga aprovadas pelo dono.
  const src = (await dono.post('/api/data-sources', { name: 'Planilha mensal', port: 'planilha' })).body.source;
  await dono.put('/api/account-map', { map: [{ account: '3.1', category: 'faturamento' }, { account: '4.1', category: 'cmv' }, { account: '5.1', category: 'custo_fixo' }] });
  const up = await dono.post(`/api/data-sources/${src.id}/loads`, { period: PERIODO, fileName: 'nov.csv', content: CSV, declaredTotal: '17.000,00' });
  assert.equal(up.status, 201);
  for (const p of (await dono.get('/api/data-pending')).body.pending) await dono.post(`/api/data-pending/${p.id}/decide`, { decision: 'aceitar' });
  await dono.post(`/api/data-sources/${src.id}/approve`);
  assert.equal((await dono.post(`/api/data-loads/${up.body.load.id}/approve`)).status, 200);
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
  };
  return { orgId, pessoas, tarefas, src };
}

function cenario(nome, criarDono) {
  describe(`escopo por área: ${nome}`, () => {
    let P;
    let dono;
    let ctx;
    before(async () => {
      P = await startPlatform();
      dono = await criarDono(P);
      ctx = await montar(P, dono, nome.replace(/\W/g, '').toLowerCase());
    });
    after(async () => {
      await P.stop();
    });

    it('o dono vê todas as áreas, todas as tarefas e os números', async () => {
      const a = (await dono.get('/api/areas')).body;
      assert.equal(a.posicao, 'dono');
      assert.equal(a.areas.length, AREAS_PENN.length);
      const ids = (await dono.get('/api/tasks')).body.tasks.map((t) => t.id);
      for (const id of Object.values(ctx.tarefas)) assert.ok(ids.includes(id));
      const fin = (await dono.get(`/api/finance/kpis?period=${PERIODO}`)).body;
      assert.equal(fin.status, 'ok');
      assert.ok(fin.dre.length > 0);
      assert.equal((await dono.get(`/api/areas/comercial/acoes`)).status, 200);
    });

    it('responsável do Financeiro: números e registros do Financeiro; do resto, só indicadores do que o afeta', async () => {
      const { c } = ctx.pessoas.finResp;
      const kpis = (await c.get(`/api/finance/kpis?period=${PERIODO}`)).body;
      assert.equal(kpis.status, 'ok');
      assert.equal(kpis.kpis.faturamento.valor, 10000);
      assert.ok(kpis.dre.length > 0);
      assert.equal((await c.get(`/api/finance/dre?period=${PERIODO}`)).status, 200);
      assert.equal((await c.get('/api/data-sources')).status, 200);
      assert.equal((await c.get(`/api/data-sources/${ctx.src.id}/loads`)).status, 200);
      const bi = (await c.get(`/api/areas/financeiro/bi?period=${PERIODO}`)).body;
      assert.equal(bi.indicadores.find((i) => i.id === 'faturamento').valor, 10000);
      assert.equal((await c.get('/api/areas/financeiro/acoes')).status, 200);
      // Comercial é afetado pelo Financeiro: indicadores sim, registros (tarefas, pessoas) não.
      assert.ok(AFETA.financeiro.includes('comercial'));
      assert.equal((await c.get('/api/areas/comercial/bi')).status, 200);
      assert.equal((await c.get('/api/areas/comercial/acoes')).status, 404);
      assert.equal((await c.get('/api/areas/comercial/pessoas')).status, 404);
      // Jurídico não afeta o Financeiro: nada.
      assert.equal((await c.get('/api/areas/juridico/bi')).status, 404);
      // A lista de áreas só traz o Financeiro e as que o afetam, nenhuma sem acesso.
      const areas = (await c.get('/api/areas')).body.areas;
      assert.deepEqual(areas.map((a) => a.id).sort(), ['financeiro', ...AFETA.financeiro].sort());
      assert.ok(areas.every((a) => a.acesso !== 'nada'));
      // Tarefas: só as do Financeiro (com a área, para a aba Planos filtrar).
      const tarefas = (await c.get('/api/tasks')).body.tasks;
      assert.deepEqual(tarefas.map((t) => t.id), [ctx.tarefas.fin]);
      assert.equal(tarefas[0].area, 'financeiro');
      assert.equal(bi.numeros, 'ok');
    });

    it('responsável do Comercial: tarefas do Comercial e só os indicadores do Financeiro (sem DRE, cargas nem lançamentos)', async () => {
      const { c } = ctx.pessoas.comResp;
      const ids = (await c.get('/api/tasks')).body.tasks.map((t) => t.id).sort((a, b) => a - b);
      assert.deepEqual(ids, [ctx.tarefas.com, ctx.tarefas.comResp, ctx.tarefas.semArea].sort((a, b) => a - b));
      // O Comercial consulta indicadores do Financeiro (AFETA), nunca registros.
      assert.ok(AFETA.comercial.includes('financeiro'));
      const kpis = (await c.get(`/api/finance/kpis?period=${PERIODO}`)).body;
      assert.equal(kpis.kpis.faturamento.valor, 10000);
      assert.deepEqual(kpis.dre, []);
      assert.equal(kpis.categorias, undefined);
      assert.equal((await c.get(`/api/finance/dre?period=${PERIODO}`)).status, 403);
      assert.equal((await c.get('/api/data-sources')).status, 403);
      assert.equal((await c.get(`/api/data-sources/${ctx.src.id}/loads`)).status, 403);
      assert.equal((await c.get('/api/data-pending')).status, 403);
      assert.equal((await c.get('/api/account-map')).status, 403);
      assert.equal((await c.get('/api/areas/financeiro/acoes')).status, 404);
      // Não decide nada do Financeiro, mesmo com "aprovar" e "tarefas" na matriz.
      assert.equal((await c.post(`/api/tasks/${ctx.tarefas.fin}/validate`, { approved: true })).status, 404);
      assert.equal((await c.post(`/api/data-sources`, { name: 'X', port: 'planilha' })).status, 403);
    });

    it('responsável de Operações, com "financeiro" na matriz mas sem escopo sobre o Financeiro, não vê número', async () => {
      const { c } = ctx.pessoas.opsResp;
      assert.ok((await c.get('/api/auth/me')).body.user.permissions.includes('financeiro'));
      assert.ok(!AFETA.operacoes.includes('financeiro'));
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
      const ids = (await c.get('/api/tasks')).body.tasks.map((t) => t.id).sort((a, b) => a - b);
      assert.deepEqual(ids, [ctx.tarefas.com, ctx.tarefas.semArea].sort((a, b) => a - b));
      // Na área dele, também só as próprias.
      assert.deepEqual((await c.get('/api/areas/comercial/acoes')).body.tasks.map((t) => t.id), [ctx.tarefas.com]);
      assert.notEqual((await c.post(`/api/tasks/${ctx.tarefas.comResp}/validate`, { approved: true })).status, 200);
      assert.equal((await c.get(`/api/finance/kpis?period=${PERIODO}`)).status, 403);
      assert.equal((await c.get('/api/areas/financeiro/bi')).status, 404);
      assert.deepEqual((await c.get('/api/areas')).body.areas.map((a) => a.id), ['comercial']);
      // Início: só o que é dele.
      const home = (await c.get('/api/home')).body;
      assert.equal(home.posicao, 'colaborador');
      assert.deepEqual(home.minhasAreas, ['comercial']);
      const doHome = [...home.overdue, ...home.today, ...home.mine].map((t) => t.id);
      assert.ok(doHome.every((id) => [ctx.tarefas.com, ctx.tarefas.semArea].includes(id)));
      assert.equal(home.reports.tasksByState.reduce((n, s) => n + s.n, 0), 2);
    });

    it('colaborador do Financeiro vê as próprias tarefas, mas número só com a capacidade da matriz', async () => {
      const { c } = ctx.pessoas.finColab;
      assert.deepEqual((await c.get('/api/tasks')).body.tasks, []);
      assert.equal((await c.get(`/api/finance/kpis?period=${PERIODO}`)).status, 403, 'colaborador não tem "financeiro" no padrão');
      const bi = (await c.get(`/api/areas/financeiro/bi?period=${PERIODO}`)).body;
      assert.ok(bi.indicadores.every((i) => i.valor === null));
      assert.equal(bi.numeros, 'sem_acesso', 'a tela explica por que não há número');
      assert.equal((await c.get('/api/data-sources')).status, 403);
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
  assert.equal((await dono.get('/api/auth/me')).body.user.isStudio, true);
  return dono;
});

describe('escopo por área: matriz do cliente não abre o que a área fecha', () => {
  let P;
  let dono;
  let ctx;
  before(async () => {
    P = await startPlatform();
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Dono', company: 'Oficina Matriz', email: 'dono@matriz.com', password: 'senhaforte1' });
    ctx = await montar(P, dono, 'matriz');
    // A EC11 dá "financeiro" e "conselho" ao colaborador e ao responsável nesta empresa.
    const matriz = { superior: ['conversar', 'aprovar', 'tarefas', 'financeiro', 'dados', 'conselho'], responsavel: ['conversar', 'aprovar', 'tarefas', 'financeiro', 'conselho', 'dados'], colaborador: ['conversar', 'financeiro', 'conselho', 'dados', 'aprovar'] };
    await P.db.run('UPDATE organizations SET permissions = $2 WHERE id = $1', [ctx.orgId, JSON.stringify(matriz)]);
  });
  after(async () => {
    await P.stop();
  });

  it('colaborador do Comercial com "financeiro" na matriz continua sem os números', async () => {
    const { c } = ctx.pessoas.comColab;
    const me = (await c.get('/api/auth/me')).body.user;
    assert.ok(me.permissions.includes('financeiro'));
    assert.equal((await c.get(`/api/finance/kpis?period=${PERIODO}`)).status, 403);
    assert.equal((await c.get(`/api/finance/dre?period=${PERIODO}`)).status, 403);
    assert.equal((await c.get('/api/data-sources')).status, 403);
    assert.equal((await c.get('/api/data-pending')).status, 403);
    assert.equal((await c.get('/api/areas/financeiro/bi')).status, 404);
    assert.deepEqual((await c.get('/api/areas')).body.areas.map((a) => a.id), ['comercial']);
  });

  it('colaborador do Financeiro com "financeiro" na matriz vê os números da área dele', async () => {
    const { c } = ctx.pessoas.finColab;
    const kpis = (await c.get(`/api/finance/kpis?period=${PERIODO}`)).body;
    assert.equal(kpis.kpis.faturamento.valor, 10000);
    // Lê registros da própria área, mas não age nela (enviar e aprovar cargas é de quem age).
    assert.equal((await c.get('/api/data-sources')).status, 200);
    assert.equal((await c.post('/api/data-sources', { name: 'Outra', port: 'planilha' })).status, 403);
  });

  it('conselho fiscal: números só para quem vê o Financeiro', async () => {
    const r = await dono.post('/api/councils', { month: PERIODO });
    assert.equal(r.status, 201);
    const id = r.body.council.id;
    const daDona = (await dono.get(`/api/councils/${id}`)).body.council.numbers;
    assert.equal(daDona.status, 'ok');
    const doOps = (await ctx.pessoas.opsResp.c.get(`/api/councils/${id}`)).body.council.numbers;
    assert.equal(doOps.status, 'sem_acesso');
    assert.deepEqual(doOps.kpis, {});
    const ata = (await ctx.pessoas.opsResp.c.get(`/api/councils/${id}/minutes`)).body.text;
    assert.ok(!ata.includes('10.000'));
  });

  it('gestor: ler_financeiro só devolve número a quem vê o Financeiro na tela', async () => {
    const penn = (await dono.post('/api/penn/agent')).body.agent;
    const pergunta = async (c) => {
      P.fakes.claude.queue.push(toolUse('ler_financeiro', { periodo: PERIODO }), text('Respondido.'));
      const r = await c.post(`/api/agents/${penn.id}/chat`, { message: 'Quanto faturamos em novembro?' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const msgs = JSON.stringify(P.fakes.claude.requests.at(-1).messages);
      return msgs.slice(msgs.lastIndexOf('tool_result'));
    };
    const doComercial = await pergunta(ctx.pessoas.comColab.c);
    assert.match(doComercial, /sem_acesso/);
    assert.ok(!doComercial.includes('10000'));
    const doFinanceiro = await pergunta(ctx.pessoas.finResp.c);
    assert.match(doFinanceiro, /10000/);
  });
});
