// Planejamento Estratégico (dono + IA) e fila de rascunhos: tudo o que a IA propõe nasce rascunho e só vale com a
// aprovação explícita do dono. Recusa exige motivo; ajuste gera versão nova; RN-01 barra número sem origem.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { checarDecisao, checarAjuste, RascunhoError, extrairJson } from '../domain/rascunhos.js';
import { limparRespostas, faltando, PERGUNTAS, QUESTIONARIO, lerDiagnostico } from '../domain/diagnostico.js';
import { lerPlanejamento } from '../domain/planejamento.js';
import { permissionsFor } from '../server/auth.js';
import { menuFor, podeAbrir } from '../src/pages/platform/menu.js';
import { PADRAO, IDS } from '../shared/permissoes.js';

const ANO = new Date().getUTCFullYear() + 1;
const DIAG = { resumo: 'Empresa com boa clientela e controle financeiro frágil.', forcas: ['Clientela fiel'], fraquezas: ['Controle em planilha'], oportunidades: ['Entrega'], riscos: ['Dependência do dono'], prioridades: ['Organizar o financeiro', 'Delegar a operação'] };
const PLANO = {
  missao: 'Servir comida de verdade, rápido.',
  visao: 'Ser a cantina de referência do bairro.',
  valores: ['Qualidade', 'Respeito'],
  objetivos: [
    {
      title: 'Organizar o financeiro',
      why: 'O diagnóstico mostrou controle frágil.',
      start: `${ANO}-01-01`,
      end: `${ANO}-06-30`,
      metas: [
        { title: 'Faturar 120.000 por mês', kind: 'indicador', kpiArea: 'financeiro', kpiId: 'faturamento', target: 120000, direction: 'subir' },
        { title: 'Fechar o mês até o dia 5', kind: 'tarefas' },
      ],
    },
  ],
};
const resposta = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }], stop_reason: 'end_turn' });
const respostasCompletas = (extra = {}) => ({ ...Object.fromEntries(PERGUNTAS.filter((p) => p.obrigatoria).map((p) => [p.id, `Resposta para ${p.id}`])), ...extra });

describe('Rascunhos e diagnóstico (regras)', () => {
  it('só o dono decide, só rascunho em aberto, recusa com motivo', () => {
    const d = { status: 'rascunho' };
    assert.throws(() => checarDecisao(d, { aprovar: true, ehDono: false }), (e) => e instanceof RascunhoError && e.status === 403);
    assert.throws(() => checarDecisao(d, { aprovar: false, motivo: '  ', ehDono: true }), /por que recusou/);
    assert.deepEqual(checarDecisao(d, { aprovar: false, motivo: 'Fora da realidade', ehDono: true }), { status: 'recusado', reason: 'Fora da realidade' });
    assert.throws(() => checarDecisao({ status: 'aprovado' }, { aprovar: true, ehDono: true }), (e) => e.status === 409);
    assert.throws(() => checarAjuste(d, { pedido: '', ehDono: true }), /ajustar/);
    assert.throws(() => checarAjuste({ status: 'substituido' }, { pedido: 'x', ehDono: true }), (e) => e.status === 409);
    assert.deepEqual(extrairJson('```json\n{"a":1}\n```'), { a: 1 });
    assert.throws(() => extrairJson('sem json'), RascunhoError);
  });

  it('questionário provisório: só perguntas conhecidas, obrigatórias conferidas', () => {
    assert.equal(QUESTIONARIO.provisorio, true);
    const r = limparRespostas({ oQueFaz: '  Comida  ', invasor: 'x' });
    assert.deepEqual(r, { oQueFaz: 'Comida' });
    assert.ok(faltando(r).length > 0);
    assert.equal(faltando(respostasCompletas()).length, 0);
    assert.throws(() => lerDiagnostico({ resumo: 'x', prioridades: [] }), RascunhoError);
  });

  it('planejamento passa pelas regras de objetivo e meta', () => {
    assert.equal(lerPlanejamento(PLANO).objetivos[0].metas.length, 2);
    assert.throws(() => lerPlanejamento({ ...PLANO, missao: '' }), /missão/);
    assert.throws(() => lerPlanejamento({ ...PLANO, objetivos: [{ ...PLANO.objetivos[0], why: '' }] }), /Objetivo 1/);
    assert.throws(() => lerPlanejamento(PLANO, { indicadorExiste: () => false }), /catálogo/);
  });

  it('matriz: dono sempre tem planejamento; responsável e colaborador não, por padrão', () => {
    assert.ok(IDS.includes('planejamento'));
    assert.ok(permissionsFor('owner', { superior: ['conversar'] }).includes('planejamento'), 'dono mesmo com matriz gravada sem a função');
    assert.ok(!PADRAO.responsavel.includes('planejamento'));
    assert.ok(!PADRAO.colaborador.includes('planejamento'));
    const dono = { role: 'owner', permissions: permissionsFor('owner') };
    const colab = { role: 'colaborador', permissions: permissionsFor('colaborador') };
    assert.ok(menuFor(dono, null).some((m) => m.label === 'Planejamento'));
    assert.ok(podeAbrir(dono, '/app/planejamento/rascunhos'));
    assert.equal(podeAbrir(colab, '/app/planejamento'), false);
    assert.equal(podeAbrir(colab, '/app/planejamento/estrategia'), false);
  });
});

describe('Planejamento com a IA (API)', () => {
  let P;
  let dono;
  let superior;
  let colab;
  let outra;
  before(async () => {
    P = await startPlatform();
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Dona', company: 'Cantina Plano', email: 'dona@plano.com', password: 'senhaforte1' });
    outra = P.client();
    await outra.post('/api/auth/signup', { name: 'Outro', company: 'Outra Plano', email: 'outro@plano.com', password: 'senhaforte1' });
    await dono.post('/api/team/invites', { email: 'sup@plano.com', role: 'superior' });
    await dono.post('/api/team/invites', { email: 'colab@plano.com', role: 'colaborador' });
    await P.drainJobs();
    superior = P.client();
    await superior.post(`/api/invites/${P.lastLink('sup@plano.com', '/convite')}/accept`, { name: 'Sup', password: 'senhaforte1' });
    colab = P.client();
    await colab.post(`/api/invites/${P.lastLink('colab@plano.com', '/convite')}/accept`, { name: 'Colab', password: 'senhaforte1' });
  });
  after(async () => {
    await P.stop();
  });

  const objetivosDe = async (c) => (await c.get('/api/estrategia')).body.objetivos.filter((o) => !o.area);

  it('permissão: colaborador não entra; superior vê, mas não responde nem gera', async () => {
    assert.equal((await colab.get('/api/planejamento')).status, 403);
    assert.equal((await colab.get('/api/drafts')).status, 403);
    const s = await superior.get('/api/planejamento');
    assert.equal(s.status, 200);
    assert.equal(s.body.podeDecidir, false);
    assert.equal((await superior.put('/api/planejamento/diagnostico/respostas', { respostas: respostasCompletas() })).status, 403);
    assert.equal((await superior.post('/api/planejamento/diagnostico/gerar')).status, 403);
  });

  it('diagnóstico: pede as obrigatórias, a IA propõe rascunho e só vale com a aprovação do dono', async () => {
    assert.equal((await dono.post('/api/planejamento/diagnostico/gerar')).status, 400, 'sem respostas obrigatórias');
    const salvo = await dono.put('/api/planejamento/diagnostico/respostas', { respostas: respostasCompletas({ numerosChave: 'Faturamos 85.000 no último mês (planilha do contador).' }) });
    assert.equal(salvo.status, 200);
    assert.deepEqual(salvo.body.faltando, []);

    P.fakes.claude.queue.push(resposta({ ...DIAG, resumo: `${DIAG.resumo} Faturamento de R$ 85.000 no último mês.` }));
    const g = await dono.post('/api/planejamento/diagnostico/gerar');
    assert.equal(g.status, 201, JSON.stringify(g.body));
    assert.equal(g.body.draft.status, 'rascunho');
    assert.equal(g.body.draft.version, 1);
    const pedido = P.fakes.claude.requests.at(-1);
    assert.match(JSON.stringify(pedido.messages), /DADOS DO SISTEMA/);

    let e = (await dono.get('/api/planejamento')).body;
    assert.equal(e.diagnostico, null, 'rascunho não é o diagnóstico vigente');
    assert.equal(e.rascunhosAbertos.diagnostico, 1);
    assert.equal((await dono.post('/api/planejamento/estrategia/gerar')).status, 409, 'planejamento só depois do diagnóstico aprovado');

    assert.equal((await superior.post(`/api/drafts/${g.body.draft.id}/approve`)).status, 403, 'só o dono aprova');
    assert.equal((await outra.post(`/api/drafts/${g.body.draft.id}/approve`)).status, 404, 'outra empresa não vê');
    assert.equal((await outra.get(`/api/drafts/${g.body.draft.id}`)).status, 404);
    assert.deepEqual((await outra.get('/api/drafts')).body.drafts, []);

    const ap = await dono.post(`/api/drafts/${g.body.draft.id}/approve`);
    assert.equal(ap.status, 200);
    assert.equal(ap.body.draft.status, 'aprovado');
    assert.equal((await dono.post(`/api/drafts/${g.body.draft.id}/approve`)).status, 409, 'aprovado não muda');
    e = (await dono.get('/api/planejamento')).body;
    assert.equal(e.diagnostico.id, g.body.draft.id);
  });

  it('RN-01: número sem origem é refeito uma vez; se insistir, nada é gravado', async () => {
    const antes = (await dono.get('/api/drafts?status=rascunho')).body.drafts.length;
    const n = P.fakes.claude.requests.length;
    P.fakes.claude.queue.push(resposta({ ...DIAG, resumo: 'Margem de 37,5% e caixa de R$ 912.345.' }));
    P.fakes.claude.queue.push(resposta({ ...DIAG, resumo: 'Caixa de R$ 912.345.' }));
    const r = await dono.post('/api/planejamento/diagnostico/gerar');
    assert.equal(r.status, 422);
    assert.match(r.body.error, /RN-01/);
    assert.equal(P.fakes.claude.requests.length, n + 2, 'refez uma vez');
    assert.match(JSON.stringify(P.fakes.claude.requests.at(-1).messages), /Barreira de números/);
    assert.equal((await dono.get('/api/drafts?status=rascunho')).body.drafts.length, antes, 'nada gravado');

    // Na segunda tentativa sem o número, passa.
    P.fakes.claude.queue.push(resposta({ ...DIAG, resumo: 'Caixa de R$ 912.345.' }));
    P.fakes.claude.queue.push(resposta(DIAG));
    const ok = await dono.post('/api/planejamento/diagnostico/gerar');
    assert.equal(ok.status, 201);
    assert.equal((await dono.post(`/api/drafts/${ok.body.draft.id}/reject`, { reason: 'Já temos um aprovado.' })).status, 200);
  });

  it('planejamento: recusa exige motivo, ajuste cria versão nova e aprovado cria objetivos e metas', async () => {
    assert.deepEqual(await objetivosDe(dono), []);
    P.fakes.claude.queue.push(resposta({ ...PLANO, objetivos: [{ ...PLANO.objetivos[0], metas: [{ title: 'Fechar o mês até o dia 5', kind: 'tarefas' }] }] }));
    const g = await dono.post('/api/planejamento/estrategia/gerar');
    assert.equal(g.status, 201, JSON.stringify(g.body));
    assert.deepEqual(await objetivosDe(dono), [], 'rascunho não cria objetivo');

    assert.equal((await dono.post(`/api/drafts/${g.body.draft.id}/reject`, { reason: '' })).status, 400, 'recusa sem motivo');
    assert.equal((await superior.post(`/api/drafts/${g.body.draft.id}/reject`, { reason: 'não' })).status, 403);
    assert.equal((await superior.post(`/api/drafts/${g.body.draft.id}/adjust`, { pedido: 'mude' })).status, 403);

    // Ajuste com a meta em números que o dono informou no pedido.
    P.fakes.claude.queue.push(resposta(PLANO));
    const aj = await dono.post(`/api/drafts/${g.body.draft.id}/adjust`, { pedido: 'Inclua a meta de faturar 120.000 por mês.' });
    assert.equal(aj.status, 201, JSON.stringify(aj.body));
    assert.equal(aj.body.draft.version, 2);
    assert.equal(aj.body.draft.groupId, g.body.draft.id);
    const det = (await dono.get(`/api/drafts/${aj.body.draft.id}`)).body;
    assert.deepEqual(det.versions.map((v) => [v.version, v.status]), [[2, 'rascunho'], [1, 'substituido']]);
    assert.equal((await dono.post(`/api/drafts/${g.body.draft.id}/approve`)).status, 409, 'versão substituída não é aprovada');
    assert.match(JSON.stringify(P.fakes.claude.requests.at(-1).messages), /AJUSTE PEDIDO PELO DONO/);

    const ap = await dono.post(`/api/drafts/${aj.body.draft.id}/approve`);
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    const objs = await objetivosDe(dono);
    assert.equal(objs.length, 1);
    assert.equal(objs[0].title, 'Organizar o financeiro');
    assert.equal(objs[0].origin, 'planejamento');
    assert.deepEqual(objs[0].metas.map((m) => m.kind).sort(), ['indicador', 'tarefas']);
    assert.deepEqual(ap.body.draft.result.objetivos, [objs[0].id]);
    assert.deepEqual(await objetivosDe(outra), [], 'isolamento');
    const e = (await dono.get('/api/planejamento')).body;
    assert.equal(e.planejamento.content.missao, PLANO.missao);

    const log = (await dono.get('/api/audit')).body;
    const acoes = JSON.stringify(log);
    assert.match(acoes, /aprovou rascunho da IA: Planejamento estratégico/);
    assert.match(acoes, /pediu ajuste no rascunho/);
  });

  it('a recusa volta para a IA na próxima proposta', async () => {
    P.fakes.claude.queue.push(resposta(PLANO));
    const g = await dono.post('/api/planejamento/estrategia/gerar');
    assert.equal(g.status, 201);
    assert.equal((await dono.post(`/api/drafts/${g.body.draft.id}/reject`, { reason: 'Metas agressivas demais para o semestre.' })).status, 200);
    P.fakes.claude.queue.push(resposta(PLANO));
    assert.equal((await dono.post('/api/planejamento/estrategia/gerar')).status, 201);
    assert.match(JSON.stringify(P.fakes.claude.requests.at(-1).messages), /Metas agressivas demais/);
    const recusados = (await dono.get('/api/drafts?status=recusado')).body.drafts;
    assert.ok(recusados.some((d) => d.reason === 'Metas agressivas demais para o semestre.'));
  });
  it('RN-01 nos alvos: alvo pequeno sem origem é barrado; ponto de partida da IA é descartado', async () => {
    const meta = (target) => ({ ...PLANO, objetivos: [{ ...PLANO.objetivos[0], title: 'Vender mais', metas: [{ title: 'Faturamento', kind: 'indicador', kpiArea: 'financeiro', kpiId: 'faturamento', target, baseline: 777, direction: 'subir' }] }] });
    const n = P.fakes.claude.requests.length;
    P.fakes.claude.queue.push(resposta(meta(345)));
    P.fakes.claude.queue.push(resposta(meta(345)));
    const r = await dono.post('/api/planejamento/estrategia/gerar');
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.match(r.body.error, /alvo 345/);
    assert.equal(P.fakes.claude.requests.length, n + 2);
    // Alvo informado pelo dono nas respostas passa; o ponto de partida (777) não vem da IA.
    await dono.put('/api/planejamento/diagnostico/respostas', { respostas: respostasCompletas({ umAno: 'Faturar 345 por dia a mais no balcão.' }) });
    P.fakes.claude.queue.push(resposta(meta(345)));
    const ok = await dono.post('/api/planejamento/estrategia/gerar');
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.draft.content.objetivos[0].metas[0].baseline, null);
    // O dono tira o número das respostas: a aprovação confere de novo e não aprova.
    await dono.put('/api/planejamento/diagnostico/respostas', { respostas: respostasCompletas() });
    const ap = await dono.post(`/api/drafts/${ok.body.draft.id}/approve`);
    assert.equal(ap.status, 409);
    assert.match(ap.body.error, /RN-01/);
    assert.equal((await dono.get(`/api/drafts/${ok.body.draft.id}`)).body.draft.status, 'rascunho', 'nada mudou');
    assert.equal((await dono.post(`/api/drafts/${ok.body.draft.id}/reject`, { reason: 'Sem origem.' })).status, 200);
  });

  it('planejamento novo substitui o vigente: encerra os objetivos anteriores sem apagar', async () => {
    const antes = await objetivosDe(dono);
    assert.equal(antes.length, 1);
    const setor = await dono.post('/api/estrategia/objetivos', { title: 'Fechar o caixa diário', why: 'Desdobra o objetivo da empresa.', area: 'financeiro', parentId: antes[0].id, start: `${ANO}-01-01`, end: `${ANO}-06-30` });
    assert.equal(setor.status, 201, JSON.stringify(setor.body));
    const novo = { ...PLANO, objetivos: [{ title: 'Delegar a operação', why: 'Dependência do dono.', start: `${ANO}-01-01`, end: `${ANO}-12-31`, metas: [{ title: 'Nomear responsáveis', kind: 'tarefas' }] }] };
    P.fakes.claude.queue.push(resposta(novo));
    const g = await dono.post('/api/planejamento/estrategia/gerar');
    assert.equal(g.status, 201);
    const ap = await dono.post(`/api/drafts/${g.body.draft.id}/approve`);
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    assert.deepEqual(ap.body.draft.result.encerrados, [antes[0].id]);
    assert.deepEqual(ap.body.draft.result.setoresLigadosAosEncerrados, [setor.body.id]);
    assert.equal((await P.db.get('SELECT status FROM objectives WHERE id = $1', [setor.body.id])).status, 'ativo', 'objetivo de setor continua');
    const depois = await objetivosDe(dono);
    assert.deepEqual(depois.map((o) => o.title), ['Delegar a operação'], 'sem duplicar');
    const velho = await P.db.get('SELECT status FROM objectives WHERE id = $1', [antes[0].id]);
    assert.equal(velho.status, 'cancelado', 'encerrado, não apagado');
    assert.match(JSON.stringify((await dono.get('/api/audit')).body), /encerrou objetivo do planejamento anterior/);
  });

  it('quem não vê o financeiro não recebe diagnóstico, planejamento nem respostas com números', async () => {
    await dono.put('/api/planejamento/diagnostico/respostas', { respostas: respostasCompletas({ numerosChave: 'Faturamos 85.000 no mês.', umAno: 'Chegar a 120.000 por mês.' }) });
    const d = (await dono.get('/api/planejamento')).body;
    assert.ok(d.diagnostico.content.resumo, 'o dono vê');
    assert.equal(d.respostas.numerosChave, 'Faturamos 85.000 no mês.');
    const s = await superior.get('/api/planejamento');
    assert.equal(s.status, 200);
    assert.equal(s.body.diagnostico.oculto, true);
    assert.equal(s.body.diagnostico.content, null);
    assert.equal(s.body.planejamento.content, null);
    assert.equal(s.body.respostas.numerosChave, undefined);
    assert.equal(s.body.respostas.umAno, undefined);
    assert.equal(s.body.respostas.saude, undefined, 'bloco Finanças oculto');
    assert.ok(s.body.respostas.oQueFaz);
    assert.ok(s.body.avisoOculto);
    // Quem não vê não salva por cima: o PUT é só do dono e nada se perde.
    assert.equal((await superior.put('/api/planejamento/diagnostico/respostas', { respostas: s.body.respostas })).status, 403);
    assert.equal((await dono.get('/api/planejamento')).body.respostas.numerosChave, 'Faturamos 85.000 no mês.');
    // Só número financeiro esconde: resposta com dígito comum continua visível.
    await dono.put('/api/planejamento/diagnostico/respostas', { respostas: respostasCompletas({ numerosChave: 'Faturamos 85.000 no mês.', umAno: 'Chegar a 120.000 por mês.', tempo: 'Abrimos há 8 anos.' }) });
    assert.equal((await superior.get('/api/planejamento')).body.respostas.tempo, 'Abrimos há 8 anos.');
    const lista = (await superior.get('/api/drafts?status=aprovado')).body.drafts;
    assert.ok(lista.length > 0 && lista.every((x) => x.content === null && x.oculto));
    const det = (await superior.get(`/api/drafts/${lista[0].id}`)).body;
    assert.ok(det.versions.every((x) => x.content === null));
  });

  it('tipo sem aplicador não é aprovado em silêncio', async () => {
    const orgId = (await dono.get('/api/auth/me')).body.user.orgId;
    const r = await P.db.get("INSERT INTO ai_drafts (org_id, kind, title, content) VALUES ($1, 'experimento', 'x', '{}'::jsonb) RETURNING id", [orgId]);
    const ap = await dono.post(`/api/drafts/${r.id}/approve`);
    assert.equal(ap.status, 409);
    assert.match(ap.body.error, /ainda não pode ser aplicado/);
    assert.equal((await P.db.get('SELECT status FROM ai_drafts WHERE id = $1', [r.id])).status, 'rascunho');
    await P.db.run('DELETE FROM ai_drafts WHERE id = $1', [r.id]);
  });

  it('pedidos simultâneos do mesmo tipo deixam uma só proposta em aberto', async () => {
    P.fakes.claude.queue.push(resposta(DIAG), resposta(DIAG), resposta(DIAG));
    const rs = await Promise.all([1, 2, 3].map(() => dono.post('/api/planejamento/diagnostico/gerar')));
    assert.deepEqual(rs.map((r) => r.status), [201, 201, 201]);
    const abertos = (await dono.get('/api/drafts?status=rascunho&kind=diagnostico')).body.drafts;
    assert.equal(abertos.length, 1);
    assert.equal(abertos[0].version, 3);
  });
  it('dono sem "financeiro" na matriz vê tudo, salva sem perder nada e aprova o que viu', async () => {
    const d2 = P.client();
    await d2.post('/api/auth/signup', { name: 'Dona Dois', company: 'Sem Fin', email: 'dona@semfin.com', password: 'senhaforte1' });
    const resp = respostasCompletas({ saude: 'Caixa apertado', umAno: 'Crescer 20% em 12 meses' });
    await d2.put('/api/planejamento/diagnostico/respostas', { respostas: resp });
    await P.db.run("UPDATE organizations SET permissions = $1 WHERE name = 'Sem Fin'", [JSON.stringify({ superior: ['conversar', 'aprovar', 'tarefas', 'conselho'] })]);
    const me = (await d2.get('/api/auth/me')).body.user;
    assert.ok(!me.permissions.includes('financeiro') && me.permissions.includes('planejamento'));
    const e = (await d2.get('/api/planejamento')).body;
    assert.equal(e.respostasOcultas, 0);
    assert.equal(e.respostas.umAno, 'Crescer 20% em 12 meses');
    assert.equal(e.respostas.saude, 'Caixa apertado');
    const salvo = await d2.put('/api/planejamento/diagnostico/respostas', { respostas: e.respostas });
    assert.deepEqual(salvo.body.faltando, []);
    P.fakes.claude.queue.push(resposta(DIAG));
    const g = await d2.post('/api/planejamento/diagnostico/gerar');
    assert.equal(g.status, 201);
    assert.ok(!g.body.draft.oculto && g.body.draft.content.resumo, 'quem decide vê o que decide');
    assert.equal((await d2.post(`/api/drafts/${g.body.draft.id}/approve`)).status, 200);
  });

  it('RN-01 nos alvos: contagem do sistema (total da equipe) não serve de alvo', async () => {
    const equipe = (await dono.get('/api/people')).body.people.length;
    const meta = { ...PLANO, objetivos: [{ ...PLANO.objetivos[0], title: 'Equipe', metas: [{ title: 'Faturamento', kind: 'indicador', kpiArea: 'financeiro', kpiId: 'faturamento', target: equipe, direction: 'subir' }] }] };
    P.fakes.claude.queue.push(resposta(meta), resposta(meta));
    const r = await dono.post('/api/planejamento/estrategia/gerar');
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.match(r.body.error, new RegExp(`alvo ${equipe}\\b`));
  });
});
