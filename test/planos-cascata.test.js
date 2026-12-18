// Planos de ação em cascata: Plano Geral (dono) → Planos dos Setores, e a ação avulsa ('acao').
// Nada vale antes da aprovação do dono; aprovar cria objetivos, metas e tarefas com o vínculo certo; o setor só
// nasce de objetivo ativo da própria empresa; responsável de fora não entra; RN-01 barra número sem origem.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { lerPlanoGeral, lerPlanoSetor, lerAcaoAvulsa, lerAcao5w2h, quantiasSemOrigem, dataValida } from '../domain/planos.js';
import { AREA_IDS, AREA_BY_ID } from '../shared/catalogoAreas.js';
import { RascunhoError } from '../domain/rascunhos.js';

const ANO = new Date().getUTCFullYear() + 1;
const HOJE = new Date().toISOString().slice(0, 10);
const PRAZO = `${ANO}-03-15`;
const acao = (extra = {}) => ({ what: 'Fechar o caixa toda sexta', why: 'Controle frágil', where: 'Escritório', dueDate: PRAZO, responsibleId: 1, how: 'Conferir extrato com o sistema', howMuch: 'a definir com o dono', level: 'importante', ...extra });
const resposta = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }], stop_reason: 'end_turn' });

describe('Planos em cascata (regras)', () => {
  const objetivos = [{ id: 10, title: 'Organizar o financeiro', start: `${ANO}-01-01`, end: `${ANO}-06-30`, metas: [{ id: 50 }] }];

  it('ação: 5W2H completo, responsável da equipe, prazo dentro do objetivo', () => {
    assert.equal(lerAcao5w2h(acao(), { quem: [1], hoje: HOJE }).what, 'Fechar o caixa toda sexta');
    assert.throws(() => lerAcao5w2h(acao({ where: '' }), { quem: [1] }), /onde e como/);
    assert.throws(() => lerAcao5w2h(acao({ responsibleId: 9 }), { quem: [1] }), /equipe/);
    assert.throws(() => lerAcao5w2h(acao({ dueDate: '2000-01-01' }), { quem: [1], hoje: HOJE }), /já passou/);
    assert.throws(() => lerAcao5w2h(acao({ dueDate: `${ANO}-12-31` }), { quem: [1], ate: `${ANO}-06-30` }), /passa do fim/);
    assert.throws(() => lerAcao5w2h(acao({ why: '' }), { quem: [1] }), /por quê/);
  });

  it('plano geral: ação ligada a objetivo ativo e meta do próprio objetivo; todo objetivo com ação', () => {
    const p = lerPlanoGeral({ resumo: 'Rumos', prioridades: ['Caixa'], acoes: [acao({ objetivoId: 10, metaId: 50 })] }, { objetivos, equipe: [1], hoje: HOJE });
    assert.equal(p.acoes[0].metaId, 50);
    assert.throws(() => lerPlanoGeral({ resumo: 'R', acoes: [acao({ objetivoId: 99 })] }, { objetivos, equipe: [1] }), /Ação 1: .*objetivo ativo/);
    assert.throws(() => lerPlanoGeral({ resumo: 'R', acoes: [acao({ objetivoId: 10, metaId: 77 })] }, { objetivos, equipe: [1] }), /meta indicada/);
    assert.throws(() => lerPlanoGeral({ resumo: 'R', acoes: [] }, { objetivos, equipe: [1] }), /ao menos uma ação/);
    const dois = [...objetivos, { id: 11, title: 'Delegar', end: `${ANO}-06-30`, metas: [] }];
    assert.throws(() => lerPlanoGeral({ resumo: 'R', acoes: [acao({ objetivoId: 10 })] }, { objetivos: dois, equipe: [1] }), /Sem ação: Delegar/);
    assert.equal(lerPlanoGeral({ resumo: 'R', acoes: [acao({ objetivoId: 10 })] }, { objetivos: dois, equipe: [1], exigirTodos: false }).acoes.length, 1);
  });

  it('plano do setor: objetivo da área nasce de objetivo da empresa e cabe no período dele', () => {
    const base = { parentId: 10, title: 'Conciliar o caixa', why: 'Base do financeiro', start: `${ANO}-01-01`, end: `${ANO}-03-31`, metas: [{ title: 'Conciliação semanal', kind: 'tarefas' }], acoes: [acao({ metaIndice: 0 })] };
    const ctx = { area: 'financeiro', pais: objetivos, quem: [1], hoje: HOJE };
    assert.equal(lerPlanoSetor({ resumo: 'R', objetivos: [base] }, ctx).objetivos[0].parentId, 10);
    assert.throws(() => lerPlanoSetor({ resumo: 'R', objetivos: [{ ...base, parentId: null }] }, ctx), /Objetivo 1: .*objetivo da empresa/);
    assert.throws(() => lerPlanoSetor({ resumo: 'R', objetivos: [{ ...base, parentId: 99 }] }, ctx), /objetivo ativo da empresa/);
    assert.throws(() => lerPlanoSetor({ resumo: 'R', objetivos: [{ ...base, end: `${ANO}-12-31` }] }, ctx), /caber no do objetivo/);
    assert.throws(() => lerPlanoSetor({ resumo: 'R', objetivos: [{ ...base, acoes: [acao({ metaIndice: 3 })] }] }, ctx), /meta indicada não existe/);
    assert.throws(() => lerPlanoSetor({ resumo: 'R', objetivos: [{ ...base, acoes: [] }] }, ctx), /ao menos uma ação/);
    assert.throws(() => lerPlanoSetor({ resumo: 'R', objetivos: [{ ...base, metas: [{ title: 'x', kind: 'indicador', kpiArea: 'financeiro', kpiId: 'zzz', target: 1 }] }] }, { ...ctx, indicadorExiste: () => false }), /catálogo/);
  });

  it('data inválida vira erro de rascunho (422), não erro do servidor', () => {
    assert.equal(dataValida('2027-13-01'), false);
    assert.equal(dataValida('2027-00-10'), false);
    assert.equal(dataValida('2027-02-30'), false);
    assert.equal(dataValida(`${ANO}-03-15`), true);
    assert.throws(() => lerAcao5w2h(acao({ dueDate: '2027-13-01' }), { quem: [1] }), (e) => e instanceof RascunhoError && e.status === 422 && /Prazo inválido/.test(e.message));
    const base = { parentId: 10, title: 'T', why: 'W', start: '2027-00-10', end: `${ANO}-03-31`, acoes: [acao()] };
    assert.throws(() => lerPlanoSetor({ resumo: 'R', objetivos: [base] }, { area: 'financeiro', pais: objetivos, quem: [1] }), (e) => e.status === 422 && /período inválido/.test(e.message));
  });

  it('RN-01 no quanto: todo número, de qualquer tamanho, precisa de origem', () => {
    const p = (howMuch) => ({ acoes: [{ what: 'Comprar balança', howMuch }] });
    assert.deepEqual(quantiasSemOrigem(p('a definir com o dono'), []), []);
    assert.equal(quantiasSemOrigem(p('800 reais'), ['nada']).length, 1);
    assert.equal(quantiasSemOrigem(p('5 mil'), ['5 unidades']).length, 1, '"5 mil" precisa de 5.000');
    assert.deepEqual(quantiasSemOrigem(p('5 mil'), ['orçamento de 5.000']), []);
    assert.deepEqual(quantiasSemOrigem(p('R$ 800'), ['pode gastar 800 reais']), []);
    assert.equal(quantiasSemOrigem({ objetivos: [{ acoes: [{ what: 'x', howMuch: 'R$ 15' }] }] }, ['texto']).length, 1, 'plano do setor');
  });

  it('ação avulsa: meta define o objetivo; objetivo e área precisam existir', () => {
    const ctx = { equipe: [1], areas: ['financeiro'], objetivos: [{ id: 10, area: null, end: `${ANO}-06-30`, metas: [{ id: 50 }] }], hoje: HOJE };
    assert.equal(lerAcaoAvulsa(acao({ goalId: 50 }), ctx).objectiveId, 10);
    assert.equal(lerAcaoAvulsa(acao({ area: 'financeiro' }), ctx).objectiveId, null);
    assert.throws(() => lerAcaoAvulsa(acao({ goalId: 51 }), ctx), /meta indicada/);
    assert.throws(() => lerAcaoAvulsa(acao({ objectiveId: 11 }), ctx), /não está ativo/);
    assert.throws(() => lerAcaoAvulsa(acao({ area: 'marte' }), ctx), /Área desconhecida/);
  });
});

describe('Planos em cascata (API)', () => {
  let P;
  let dono;
  let colab;
  let superior;
  let outra;
  let donoId;
  let colabId;
  let outroId;
  let objA;
  let metaA;
  let objOutra;
  let area;
  before(async () => {
    P = await startPlatform();
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Dona', company: 'Cantina Cascata', email: 'dona@cascata.com', password: 'senhaforte1' });
    outra = P.client();
    await outra.post('/api/auth/signup', { name: 'Outro', company: 'Outra Cascata', email: 'outro@cascata.com', password: 'senhaforte1' });
    await dono.post('/api/team/invites', { email: 'colab@cascata.com', role: 'colaborador' });
    await dono.post('/api/team/invites', { email: 'sup@cascata.com', role: 'superior' });
    await P.drainJobs();
    superior = P.client();
    await superior.post(`/api/invites/${P.lastLink('sup@cascata.com', '/convite')}/accept`, { name: 'Sup', password: 'senhaforte1' });
    colab = P.client();
    await colab.post(`/api/invites/${P.lastLink('colab@cascata.com', '/convite')}/accept`, { name: 'Colab', password: 'senhaforte1' });
    const pessoas = (await dono.get('/api/people')).body.people;
    donoId = pessoas.find((p) => p.name === 'Dona').id;
    colabId = pessoas.find((p) => p.name === 'Colab').id;
    outroId = (await outra.get('/api/people')).body.people[0].id;

    objA = (await dono.post('/api/estrategia/objetivos', { title: 'Organizar o financeiro', why: 'Controle frágil', start: `${ANO}-01-01`, end: `${ANO}-06-30` })).body.id;
    metaA = (await dono.post(`/api/estrategia/objetivos/${objA}/metas`, { title: 'Fechar o mês até o dia 5', kind: 'tarefas' })).body.id;
    // Meta por indicador com alvo informado pelo dono (oficial): fonte de números e dado do financeiro.
    assert.equal((await dono.post(`/api/estrategia/objetivos/${objA}/metas`, { title: 'Faturar 90.000 por mês', kind: 'indicador', kpiArea: 'financeiro', kpiId: 'faturamento', target: 90000 })).status, 201);
    objOutra = (await outra.post('/api/estrategia/objetivos', { title: 'Objetivo da outra', why: 'x', start: `${ANO}-01-01`, end: `${ANO}-06-30` })).body.id;
    assert.ok(objA && metaA && objOutra);
  });
  after(async () => {
    await P.stop();
  });

  const tarefas = async (c) => (await c.get('/api/tasks')).body.tasks;
  const planoGeral = (extra = {}) => ({ resumo: 'Primeiro o caixa, depois a delegação.', prioridades: ['Caixa em dia'], acoes: [acao({ objetivoId: objA, metaId: metaA, responsibleId: donoId })], ...extra });

  it('permissão: colaborador não vê os planos; só o dono pede proposta', async () => {
    assert.equal((await colab.get('/api/planos')).status, 403);
    assert.equal((await colab.post('/api/planos/geral/gerar')).status, 403);
    const p = (await dono.get('/api/planos')).body;
    assert.equal(p.podeDecidir, true);
    assert.deepEqual(p.geral.objetivos.map((o) => o.id), [objA]);
    area = p.setores.find((s) => s.id === 'financeiro')?.id || p.setores[0].id;
    assert.ok(area, 'empresa tem ao menos uma área ativa');
    assert.equal((await dono.post('/api/planos/setores/marte/gerar')).status, 404);
    assert.equal((await dono.post(`/api/planos/setores/${area}/gerar`)).status, 409, 'setor só depois do plano geral aprovado');
  });

  it('plano geral: rascunho não cria tarefa; ajuste versiona; aprovado vira tarefa ligada ao objetivo e à meta', async () => {
    const antes = (await tarefas(dono)).length;
    P.fakes.claude.queue.push(resposta(planoGeral()));
    const g = await dono.post('/api/planos/geral/gerar');
    assert.equal(g.status, 201, JSON.stringify(g.body));
    assert.equal(g.body.draft.kind, 'plano_geral');
    assert.equal(g.body.draft.content.acoes[0].objetivoTitulo, 'Organizar o financeiro');
    assert.equal(g.body.draft.content.acoes[0].responsavelNome, 'Dona');
    assert.equal((await tarefas(dono)).length, antes, 'nada vale antes de aprovar');
    const pedido = JSON.stringify(P.fakes.claude.requests.at(-1));
    assert.match(pedido, /OBJETIVOS DA EMPRESA APROVADOS/);
    assert.doesNotMatch(pedido, /Objetivo da outra/, 'a IA só recebe dados da própria empresa');
    assert.doesNotMatch(pedido, /outro@cascata/);

    assert.equal((await colab.post(`/api/drafts/${g.body.draft.id}/approve`)).status, 403);
    assert.equal((await outra.post(`/api/drafts/${g.body.draft.id}/approve`)).status, 404, 'isolamento');
    assert.equal((await dono.post(`/api/drafts/${g.body.draft.id}/reject`, { reason: '' })).status, 400, 'recusa exige motivo');

    P.fakes.claude.queue.push(resposta(planoGeral({ acoes: [acao({ objetivoId: objA, metaId: metaA, responsibleId: colabId, what: 'Delegar a conferência do caixa' })] })));
    const aj = await dono.post(`/api/drafts/${g.body.draft.id}/adjust`, { pedido: 'Passe a conferência para a Colab.' });
    assert.equal(aj.status, 201, JSON.stringify(aj.body));
    assert.equal(aj.body.draft.version, 2);
    assert.equal(aj.body.draft.aceitaAjuste, true);
    const ultimo = JSON.stringify(P.fakes.claude.requests.at(-1));
    assert.match(ultimo, /AJUSTE PEDIDO PELO DONO/);
    assert.doesNotMatch(ultimo, /responsavelNome/, 'rótulos do servidor não voltam para a IA');
    assert.equal((await dono.post(`/api/drafts/${g.body.draft.id}/approve`)).status, 409, 'versão substituída não vale');

    const ap = await dono.post(`/api/drafts/${aj.body.draft.id}/approve`);
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    const [tid] = ap.body.draft.result.tarefas;
    const t = (await tarefas(dono)).find((x) => x.id === tid);
    assert.equal(t.what, 'Delegar a conferência do caixa');
    assert.equal(t.state, 2, 'entra na agenda');
    const row = await P.db.get('SELECT goal_id, objective_id, origin FROM tasks WHERE id = $1', [tid]);
    assert.deepEqual(row, { goal_id: metaA, objective_id: objA, origin: 'planejamento' });
    assert.deepEqual(await tarefas(outra), [], 'tarefa só na própria empresa');

    const p = (await dono.get('/api/planos')).body;
    assert.equal(p.geral.aprovado.id, aj.body.draft.id);
    assert.equal(p.geral.aberto, null);
    assert.equal(p.geral.objetivos[0].acoes[0].id, tid);
    assert.match(JSON.stringify((await dono.get('/api/audit')).body), /aprovou rascunho da IA: Plano de ação geral/);
  });

  it('responsável de outra empresa é recusado pela IA e na aprovação', async () => {
    P.fakes.claude.queue.push(resposta(planoGeral({ acoes: [acao({ objetivoId: objA, responsibleId: outroId })] })));
    P.fakes.claude.queue.push(resposta(planoGeral({ acoes: [acao({ objetivoId: objA, responsibleId: outroId })] })));
    const r = await dono.post('/api/planos/geral/gerar');
    assert.equal(r.status, 422);
    assert.match(r.body.error, /responsável/);
    // Mesmo que o conteúdo chegue na fila (ex.: pessoa que saiu da empresa), a aprovação revalida.
    const { criarRascunho } = await import('../server/rascunhos.js');
    const orgId = (await P.db.get('SELECT org_id FROM users WHERE id = $1', [donoId])).org_id;
    const d = await criarRascunho({ orgId, kind: 'plano_geral', content: planoGeral({ acoes: [acao({ objetivoId: objA, responsibleId: outroId })] }), origin: 'ia' });
    const ap = await dono.post(`/api/drafts/${d.id}/approve`);
    assert.equal(ap.status, 422);
    assert.equal((await P.db.get('SELECT status FROM ai_drafts WHERE id = $1', [d.id])).status, 'rascunho', 'erro desfaz a aprovação');
    await dono.post(`/api/drafts/${d.id}/reject`, { reason: 'Responsável de fora.' });
  });

  it('RN-01: quantia inventada é refeita uma vez; se insistir, nada é gravado', async () => {
    const abertos = (await dono.get('/api/drafts?status=rascunho')).body.drafts.length;
    const n = P.fakes.claude.requests.length;
    P.fakes.claude.queue.push(resposta(planoGeral({ acoes: [acao({ objetivoId: objA, responsibleId: donoId, howMuch: 'R$ 48.750' })] })));
    P.fakes.claude.queue.push(resposta(planoGeral({ acoes: [acao({ objetivoId: objA, responsibleId: donoId, howMuch: 'R$ 48.750' })] })));
    const r = await dono.post('/api/planos/geral/gerar');
    assert.equal(r.status, 422);
    assert.match(r.body.error, /RN-01/);
    assert.equal(P.fakes.claude.requests.length, n + 2);
    assert.match(JSON.stringify(P.fakes.claude.requests.at(-1).messages), /Barreira de números/);
    assert.equal((await dono.get('/api/drafts?status=rascunho')).body.drafts.length, abertos);
  });

  it('plano do setor: objetivo da área ligado ao da empresa, metas e tarefas da área; um rascunho por área', async () => {
    const setor = (extra = {}) => ({
      resumo: 'O setor organiza o caixa.',
      objetivos: [{ parentId: objA, title: 'Conciliar o caixa', why: 'Base do financeiro', start: `${ANO}-01-01`, end: `${ANO}-03-31`, metas: [{ title: 'Conciliação semanal', kind: 'tarefas' }], acoes: [acao({ metaIndice: 0, responsibleId: donoId })], ...extra }],
    });
    P.fakes.claude.queue.push(resposta(setor({ parentId: objOutra })));
    P.fakes.claude.queue.push(resposta(setor({ parentId: objOutra })));
    const fora = await dono.post(`/api/planos/setores/${area}/gerar`);
    assert.equal(fora.status, 422, 'pai de outra empresa é recusado');
    assert.match(fora.body.error, /objetivo ativo da empresa/);

    P.fakes.claude.queue.push(resposta(setor()));
    const g1 = await dono.post(`/api/planos/setores/${area}/gerar`);
    assert.equal(g1.status, 201, JSON.stringify(g1.body));
    assert.equal(g1.body.draft.area, area);
    assert.equal(g1.body.draft.content.objetivos[0].parentTitulo, 'Organizar o financeiro');
    P.fakes.claude.queue.push(resposta(setor({ title: 'Conciliar o caixa toda semana' })));
    const g2 = await dono.post(`/api/planos/setores/${area}/gerar`);
    assert.equal(g2.body.draft.version, 2, 'nova proposta da mesma área vira versão');
    assert.equal((await P.db.get('SELECT status FROM ai_drafts WHERE id = $1', [g1.body.draft.id])).status, 'substituido');
    assert.equal((await P.db.get("SELECT COUNT(*)::int AS n FROM objectives WHERE area = $1", [area])).n, 0, 'nada antes de aprovar');

    const ap = await dono.post(`/api/drafts/${g2.body.draft.id}/approve`);
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    const [oid] = ap.body.draft.result.objetivos;
    const ob = await P.db.get('SELECT area, parent_id, title, origin FROM objectives WHERE id = $1', [oid]);
    assert.deepEqual(ob, { area, parent_id: objA, title: 'Conciliar o caixa toda semana', origin: 'planejamento' });
    const [gid] = ap.body.draft.result.metas;
    const tk = await P.db.get('SELECT area, goal_id, objective_id FROM tasks WHERE id = $1', [ap.body.draft.result.tarefas[0]]);
    assert.deepEqual(tk, { area, goal_id: gid, objective_id: oid });
    const s = (await dono.get('/api/planos')).body.setores.find((x) => x.id === area);
    assert.equal(s.objetivos[0].parentTitulo, 'Organizar o financeiro');
    assert.equal(s.objetivos[0].acoes.length, 1);
    assert.equal(s.aprovado.id, g2.body.draft.id);
    assert.deepEqual((await outra.get('/api/planos')).body.setores.flatMap((x) => x.objetivos), [], 'isolamento');
  });

  it('RN-01 no setor: alvo de meta sem origem é barrado em qualquer tamanho; com o número no pedido do dono, passa', async () => {
    const comAlvo = (alvo) => ({
      resumo: 'Meta em números.',
      objetivos: [{ parentId: objA, title: 'Reduzir o custo fixo', why: 'Margem', start: `${ANO}-01-01`, end: `${ANO}-03-31`, metas: [{ title: 'Custo fixo abaixo do alvo', kind: 'indicador', kpiArea: 'financeiro', kpiId: 'custoFixo', target: alvo, direction: 'descer' }], acoes: [acao({ metaIndice: 0, responsibleId: donoId })] }],
    });
    P.fakes.claude.queue.push(resposta(comAlvo(777)));
    P.fakes.claude.queue.push(resposta(comAlvo(777)));
    const r = await dono.post(`/api/planos/setores/${area}/gerar`);
    assert.equal(r.status, 422);
    assert.match(r.body.error, /alvo 777/);

    // Proposta sem meta em números; o dono pede ajuste informando o alvo: a versão nova pode usá-lo.
    P.fakes.claude.queue.push(resposta({ ...comAlvo(1), objetivos: [{ ...comAlvo(1).objetivos[0], metas: [{ title: 'Rever contratos', kind: 'tarefas' }] }] }));
    const g = await dono.post(`/api/planos/setores/${area}/gerar`);
    assert.equal(g.status, 201, JSON.stringify(g.body));
    P.fakes.claude.queue.push(resposta(comAlvo(777)));
    const aj = await dono.post(`/api/drafts/${g.body.draft.id}/adjust`, { pedido: 'Ponha a meta de custo fixo em 777.' });
    assert.equal(aj.status, 201, JSON.stringify(aj.body));
    assert.equal(aj.body.draft.content.objetivos[0].metas[0].target, 777);
    // A aprovação passa pela conferência RN-01 (alvo vindo do pedido do dono) e cria a meta.
    const ap = await dono.post(`/api/drafts/${aj.body.draft.id}/approve`);
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    const [gid] = ap.body.draft.result.metas;
    assert.equal(Number((await P.db.get('SELECT target FROM goals WHERE id = $1', [gid])).target), 777);
  });

  it('RN-01 no plano geral: "800 reais" e "5 mil" sem origem são barrados; data inválida é refeita', async () => {
    for (const howMuch of ['800 reais', '5 mil']) {
      P.fakes.claude.queue.push(resposta(planoGeral({ acoes: [acao({ objetivoId: objA, responsibleId: donoId, howMuch })] })));
      P.fakes.claude.queue.push(resposta(planoGeral({ acoes: [acao({ objetivoId: objA, responsibleId: donoId, howMuch })] })));
      const r = await dono.post('/api/planos/geral/gerar');
      assert.equal(r.status, 422, howMuch);
      assert.match(r.body.error, /RN-01/);
    }
    const n = P.fakes.claude.requests.length;
    P.fakes.claude.queue.push(resposta(planoGeral({ acoes: [acao({ objetivoId: objA, responsibleId: donoId, dueDate: '2027-13-01' })] })));
    P.fakes.claude.queue.push(resposta(planoGeral({ acoes: [acao({ objetivoId: objA, responsibleId: donoId, howMuch: 'R$ 90.000' })] })));
    const ok = await dono.post('/api/planos/geral/gerar');
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(P.fakes.claude.requests.length, n + 2, 'data inválida foi refeita');
    assert.match(JSON.stringify(P.fakes.claude.requests.at(-1).messages), /Prazo inválido/);
    // Quem não vê o financeiro (superior) recebe os planos sem os alvos e sem rascunho com valores.
    const s = (await superior.get('/api/planos')).body;
    assert.ok(s.avisoOculto);
    assert.equal(s.geral.aberto.oculto, true);
    assert.equal(s.geral.aberto.content, null);
    const ind = s.geral.objetivos[0].metas.find((m) => m.kind === 'indicador');
    assert.equal(ind.target, null);
    assert.equal(ind.alvoOculto, true);
    const d = (await dono.get('/api/planos')).body;
    assert.equal(d.geral.objetivos[0].metas.find((m) => m.kind === 'indicador').target, 90000, 'o dono vê');
    assert.equal(d.geral.aberto.content.acoes[0].howMuch, 'R$ 90.000');
    await dono.post(`/api/drafts/${ok.body.draft.id}/reject`, { reason: 'Já temos o plano.' });
  });

  it('RN-01 no setor: datas e ids do plano geral não viram números conhecidos', async () => {
    // O plano geral aprovado tem prazo em `${ANO}-03-15` e ids: "R$ 15" no quanto do setor não tem origem.
    const setor = { resumo: 'R', objetivos: [{ parentId: objA, title: 'Caixa', why: 'Base', start: `${ANO}-01-01`, end: `${ANO}-03-31`, metas: [], acoes: [acao({ responsibleId: donoId, howMuch: 'R$ 15' })] }] };
    P.fakes.claude.queue.push(resposta(setor));
    P.fakes.claude.queue.push(resposta(setor));
    const r = await dono.post(`/api/planos/setores/${area}/gerar`);
    assert.equal(r.status, 422);
    assert.match(r.body.error, /R\$ 15/);
  });

  it('setor: responsável de outra área é recusado; área inativa dá 409 ao gerar e ao aprovar', async () => {
    const outraArea = AREA_IDS.find((a) => a !== area);
    await P.db.run('UPDATE users SET area = $2 WHERE id = $1', [colabId, AREA_BY_ID[outraArea].label]);
    const setor = (resp) => ({ resumo: 'R', objetivos: [{ parentId: objA, title: 'Caixa', why: 'Base', start: `${ANO}-01-01`, end: `${ANO}-03-31`, metas: [], acoes: [acao({ responsibleId: resp })] }] });
    P.fakes.claude.queue.push(resposta(setor(colabId)));
    P.fakes.claude.queue.push(resposta(setor(colabId)));
    const r = await dono.post(`/api/planos/setores/${area}/gerar`);
    assert.equal(r.status, 422);
    assert.match(r.body.error, /responsável/);

    P.fakes.claude.queue.push(resposta(setor(donoId)));
    const g = await dono.post(`/api/planos/setores/${area}/gerar`);
    assert.equal(g.status, 201, JSON.stringify(g.body));
    const orgId = (await P.db.get('SELECT org_id FROM users WHERE id = $1', [donoId])).org_id;
    await P.db.run(
      `INSERT INTO area_settings (org_id, area, active) VALUES ($1, $2, false)
       ON CONFLICT (org_id, area) DO UPDATE SET active = false`,
      [orgId, area],
    );
    assert.equal((await dono.post(`/api/planos/setores/${area}/gerar`)).status, 409, 'área inativa não gera');
    const ap = await dono.post(`/api/drafts/${g.body.draft.id}/approve`);
    assert.equal(ap.status, 409, 'área inativa não aprova');
    assert.equal((await P.db.get('SELECT status FROM ai_drafts WHERE id = $1', [g.body.draft.id])).status, 'rascunho');
    assert.ok(!(await dono.get('/api/planos')).body.setores.some((x) => x.id === area), 'área inativa sai da lista');
    // Área não contratada (fora do plano da empresa) também não gera, quando existir.
    const lista = (await dono.get('/api/planos')).body.setores.map((x) => x.id);
    const fora = AREA_IDS.find((a) => a !== area && !lista.includes(a));
    if (fora) assert.equal((await dono.post(`/api/planos/setores/${fora}/gerar`)).status, 409, 'área não contratada');
    await P.db.run('UPDATE area_settings SET active = true WHERE org_id = $1 AND area = $2', [orgId, area]);
    await dono.post(`/api/drafts/${g.body.draft.id}/reject`, { reason: 'Teste de área inativa.' });
  });

  it('ação avulsa aprovada vira tarefa; objetivo de outra empresa é recusado', async () => {
    const { criarRascunho } = await import('../server/rascunhos.js');
    const orgId = (await P.db.get('SELECT org_id FROM users WHERE id = $1', [donoId])).org_id;
    const ruim = await criarRascunho({ orgId, kind: 'acao', content: acao({ responsibleId: donoId, objectiveId: objOutra }), origin: 'conselho', originId: 1, userId: donoId, userName: 'Dona' });
    assert.equal((await dono.post(`/api/drafts/${ruim.id}/approve`)).status, 422);
    await dono.post(`/api/drafts/${ruim.id}/reject`, { reason: 'Objetivo errado.' });

    const d = await criarRascunho({ orgId, kind: 'acao', title: 'Rever preço', content: acao({ what: 'Rever o preço do prato executivo', responsibleId: colabId, goalId: metaA, origem: { tipo: 'conselho', id: 1, rotulo: 'Conselho Fiscal' } }), origin: 'conselho', originId: 1, userId: donoId, userName: 'Dona' });
    assert.equal(draftCount(await tarefas(dono), 'Rever o preço do prato executivo'), 0, 'nada antes de aprovar');
    const ap = await dono.post(`/api/drafts/${d.id}/approve`);
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    const row = await P.db.get('SELECT what, state, goal_id, objective_id, origin, responsible_id FROM tasks WHERE id = $1', [ap.body.draft.result.tarefas[0]]);
    assert.deepEqual(row, { what: 'Rever o preço do prato executivo', state: 2, goal_id: metaA, objective_id: objA, origin: 'conselho', responsible_id: colabId });
  });

  it('planejamento novo encerra o plano geral: setores bloqueados e objetivo de setor com pai encerrado marcado', async () => {
    const orgId = (await P.db.get('SELECT org_id FROM users WHERE id = $1', [donoId])).org_id;
    const { criarRascunho } = await import('../server/rascunhos.js');
    const aberto = await criarRascunho({ orgId, kind: 'plano_setor', area, content: { resumo: 'R', objetivos: [] }, origin: 'ia' });
    // Um planejamento novo aprovado depois do plano geral (o aplicador do planejamento encerra os objetivos do anterior).
    await P.db.run("INSERT INTO ai_drafts (org_id, kind, title, content, status, decided_at) VALUES ($1, 'planejamento', 'Novo', '{}'::jsonb, 'aprovado', now() + interval '1 second')", [orgId]);
    await P.db.run("UPDATE objectives SET status = 'cancelado' WHERE id = $1", [objA]);
    const p = (await dono.get('/api/planos')).body;
    assert.equal(p.geral.vigente, false);
    assert.ok(p.geral.aprovado, 'o histórico continua');
    const doSetor = p.setores.find((x) => x.id === area).objetivos;
    assert.ok(doSetor.length > 0 && doSetor.every((o) => o.paiEncerrado), 'objetivo de setor com pai encerrado');
    assert.equal((await dono.post(`/api/planos/setores/${area}/gerar`)).status, 409);
    const ap = await dono.post(`/api/drafts/${aberto.id}/approve`);
    assert.equal(ap.status, 409);
    assert.match(ap.body.error, /plano geral/);
  });
});

const draftCount = (lista, what) => lista.filter((t) => t.what === what).length;
