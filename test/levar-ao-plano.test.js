// "Levar para o plano": recomendação ou apontamento de conselho vira rascunho de ação ('acao') na fila do
// Planejamento. Nada vale antes da aprovação do dono: levar cria só o rascunho; a tarefa nasce ao aprovar (origin
// 'conselho'). O texto vem da recomendação já conferida pela RN-01 ou do alerta do sistema; o que o dono completa ou
// edita é texto dele (origem humana). Itens do Fiscal ficam ocultos na fila para quem não vê o financeiro.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { acaoDaRecomendacao, acaoDoApontamento, apontamentoPorChave, checarPodeLevar, decidirRecomendacao, consolidarFiscal, levadaAtiva, ConselhoError } from '../domain/conselho.js';

const PRAZO = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
const MENOR = { id: 7, kind: 'consultivo_menor', label: 'Conselho Consultivo Menor', periodLabel: '2026-11' };
const FISCAL = { id: 8, kind: 'fiscal', label: 'Conselho Fiscal', periodLabel: '2026-11' };
const leitura = (kpis) => ({ status: 'ok', kpis: Object.fromEntries(Object.entries(kpis).map(([k, v]) => [k, { valor: v, formula: k }])) });
const status = (n) => (e) => e instanceof ConselhoError && e.status === n;

describe('Levar para o plano (regras)', () => {
  it('destino único: recusada e aceita não vão, levada não vai de novo nem é decidida; texto vira o quê e o porquê', () => {
    const rec = { id: 2, texto: 'Rever o cardápio', porque: 'Pratos parados', status: 'rascunho' };
    const { titulo, content } = acaoDaRecomendacao(rec, { where: 'Cozinha', how: 'Listar os 5 menos vendidos', dueDate: PRAZO, responsibleId: 3 }, { conselho: MENOR });
    assert.equal(titulo, 'Rever o cardápio');
    assert.equal(content.what, 'Rever o cardápio');
    assert.equal(content.why, 'Pratos parados');
    assert.deepEqual(content.origem, { tipo: 'conselho', id: 7, rotulo: 'Conselho Consultivo Menor de 2026-11', recomendacaoId: 2 });
    assert.equal(acaoDaRecomendacao(rec, { what: 'Rever o cardápio do almoço' }, { conselho: MENOR }).content.what, 'Rever o cardápio do almoço', 'o dono pode editar');
    assert.throws(() => acaoDaRecomendacao({ ...rec, status: 'recusada' }, {}, { conselho: MENOR }), /recusada/);
    assert.throws(() => acaoDaRecomendacao({ ...rec, status: 'aceita' }, {}, { conselho: MENOR }), /aceita/);
    assert.throws(() => acaoDaRecomendacao({ ...rec, levadaAoPlano: { draftId: 1 } }, {}, { conselho: MENOR }), status(409));
    assert.throws(() => acaoDaRecomendacao(undefined, {}, { conselho: MENOR }), status(404));
    assert.throws(() => decidirRecomendacao({ ...rec, levadaAoPlano: { draftId: 1 } }, { aceitar: false, motivo: 'não' }), /fila do Planejamento/);
    assert.throws(() => decidirRecomendacao({ ...rec, levadaAoPlano: { draftId: 1 } }, { aceitar: true }), /fila do Planejamento/);
  });

  it('recusada na fila libera o item: pode ir de novo ou ser decidida no conselho', () => {
    const marca = { draftId: 1, estado: { status: 'recusado', motivo: 'Agora não' } };
    assert.equal(levadaAtiva(marca), false);
    assert.equal(levadaAtiva({ draftId: 1, estado: { status: 'rascunho' } }), true);
    assert.equal(levadaAtiva({ draftId: 1 }), true, 'sem estado lido: conta como ativa');
    const rec = { id: 2, texto: 'Rever o cardápio', porque: 'Pratos parados', status: 'rascunho', levadaAoPlano: marca };
    assert.ok(acaoDaRecomendacao(rec, {}, { conselho: MENOR }));
    assert.equal(decidirRecomendacao(rec, { aceitar: true }).status, 'aceita');
  });

  it('Fiscal: título neutro e marca de financeiro; apontamento pela chave, sem o neutro', () => {
    const r = acaoDaRecomendacao({ id: 1, texto: 'Cortar R$ 12.500 de frete', porque: 'Frete subiu', status: 'rascunho' }, {}, { conselho: FISCAL });
    assert.equal(r.titulo, 'Ação do Conselho Fiscal de 2026-11');
    assert.equal(r.content.origem.financeiro, true);
    const con = consolidarFiscal({ mes: '2026-11', atual: leitura({ faturamento: 8000, resultado: -500, pontoEquilibrio: 9000 }), anterior: null, metas: [{ id: 4, title: 'Faturar', kpiId: 'faturamento', target: 9000, direction: 'subir' }] });
    assert.deepEqual(con.alertas.map((a) => a.chave), ['resultado_negativo', 'abaixo_equilibrio', 'meta:4', undefined]);
    assert.throws(() => apontamentoPorChave(con, 'qualquer'), status(404));
    assert.throws(() => apontamentoPorChave(con, undefined), status(404), 'o alerta neutro não é apontamento');
    const ap = apontamentoPorChave(con, 'meta:4');
    const a = acaoDoApontamento(ap, { what: 'Plano de vendas para dezembro', why: 'texto do cliente é ignorado' }, { conselho: FISCAL });
    assert.equal(a.content.why, ap.texto, 'o porquê é o texto do alerta, nunca o do cliente');
    assert.deepEqual(a.content.origem, { tipo: 'conselho', id: 8, rotulo: 'Conselho Fiscal de 2026-11', apontamento: 'meta:4', financeiro: true });
    assert.throws(() => acaoDoApontamento(ap, { what: '' }, { conselho: FISCAL }), /o que fazer/);
    assert.throws(() => acaoDoApontamento(ap, { what: 'x' }, { conselho: FISCAL, marca: { draftId: 3 } }), status(409));
  });

  // Função de checagem isolada: pela API o dono sempre recebe 'planejamento' (server/auth.js), então o caso "dono sem
  // planejamento" só é exercido aqui.
  it('checagem de quem leva: dono, com planejamento, vendo os números', () => {
    assert.throws(() => checarPodeLevar({ dono: false, temPlanejamento: true }), (e) => e.status === 403 && /Só o dono/.test(e.message));
    assert.throws(() => checarPodeLevar({ dono: true, temPlanejamento: false }), (e) => e.status === 403 && /Planejamento/.test(e.message));
    assert.throws(() => checarPodeLevar({ dono: true, temPlanejamento: true, veNumeros: false }), (e) => e.status === 403 && /financeiro/.test(e.message));
    assert.doesNotThrow(() => checarPodeLevar({ dono: true, temPlanejamento: true }));
  });
});

describe('Levar para o plano (API)', () => {
  let P;
  let dono;
  let outra;
  let superior;
  let donoId;
  let outraObj;
  let orgId;
  const SUP = (perms) => P.db.run('UPDATE organizations SET permissions = $1 WHERE id = $2', [perms ? JSON.stringify(perms) : null, orgId]);
  before(async () => {
    P = await startPlatform();
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Dona', company: 'Cantina Levar', email: 'dona@levar.com', password: 'senhaforte1' });
    outra = P.client();
    await outra.post('/api/auth/signup', { name: 'Outro', company: 'Outra Levar', email: 'outro@levar.com', password: 'senhaforte1' });
    await dono.post('/api/team/invites', { email: 'sup@levar.com', role: 'superior' });
    await P.drainJobs();
    superior = P.client();
    await superior.post(`/api/invites/${P.lastLink('sup@levar.com', '/convite')}/accept`, { name: 'Sup', password: 'senhaforte1' });
    donoId = (await dono.get('/api/people')).body.people.find((p) => p.name === 'Dona').id;
    orgId = (await P.db.get("SELECT org_id FROM users WHERE email = 'dona@levar.com'")).org_id;
    const outraOrg = (await P.db.get("SELECT org_id FROM users WHERE email = 'outro@levar.com'")).org_id;
    outraObj = (await P.db.get("INSERT INTO objectives (org_id, title, why, period_start, period_end) VALUES ($1, 'Objetivo alheio', 'x', '2026-01-01', '2027-12-31') RETURNING id", [outraOrg])).id;
  });
  after(async () => {
    await P.stop();
  });

  // Consultivo Menor com discussão e duas recomendações da IA (sem números) em rascunho.
  async function conselhoComRecomendacoes(month, textos = ['Rever o cardápio', 'Rever a escala']) {
    const c = (await dono.post('/api/councils', { month, kind: 'consultivo_menor' })).body.council;
    await dono.put(`/api/councils/${c.id}`, { participants: ['Dona'], notes: 'Cardápio parado e equipe cansada.', decisions: [] });
    P.fakes.claude.queue.push({ content: [{ type: 'text', text: JSON.stringify(textos.map((t) => ({ texto: t, porque: 'Cardápio parado' }))) }], stop_reason: 'end_turn' });
    const g = await dono.post(`/api/councils/${c.id}/recommendations`);
    assert.equal(g.status, 200);
    return { c, recs: g.body.recommendations };
  }
  const corpo = (extra = {}) => ({ where: 'Cozinha', how: 'Listar os pratos menos vendidos', dueDate: PRAZO, responsibleId: donoId, level: 'importante', ...extra });
  const levar = (cli, c, rid, b = corpo()) => cli.post(`/api/councils/${c.id}/recommendations/${rid}/levar-ao-plano`, b);

  it('levar cria rascunho de ação com rótulos e nenhuma tarefa; aprovar cria a tarefa com origem conselho', async () => {
    const { c, recs } = await conselhoComRecomendacoes('2026-11');
    const antes = (await P.db.get('SELECT COUNT(*)::int AS n FROM tasks')).n;
    const r = await levar(dono, c, recs[0].id);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.draft.kind, 'acao');
    assert.equal(r.body.draft.status, 'rascunho');
    assert.equal(r.body.draft.origin, 'conselho');
    assert.equal(r.body.draft.originId, c.id);
    assert.equal(r.body.draft.content.what, 'Rever o cardápio');
    assert.equal(r.body.draft.content.responsavelNome, 'Dona', 'rótulo para a fila');
    assert.equal(r.body.draft.content.origem.rotulo, 'Conselho Consultivo Menor de 2026-11');
    const marca = r.body.council.recommendations.find((x) => x.id === recs[0].id).levadaAoPlano;
    assert.equal(marca.draftId, r.body.draft.id);
    assert.equal(marca.estado.status, 'rascunho');
    assert.equal((await P.db.get('SELECT COUNT(*)::int AS n FROM tasks')).n, antes, 'nenhuma tarefa antes de aprovar');

    assert.equal((await levar(dono, c, recs[0].id)).status, 409, 'duas vezes não');
    assert.equal((await dono.post(`/api/councils/${c.id}/recommendations/${recs[0].id}/decide`, { aceitar: true })).status, 400, 'levada não vira decisão na ata');
    await dono.post(`/api/councils/${c.id}/recommendations/${recs[1].id}/decide`, { aceitar: true });
    assert.equal((await levar(dono, c, recs[1].id)).status, 400, 'aceita já está na ata');

    const ok = await dono.post(`/api/drafts/${r.body.draft.id}/approve`);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const t = await P.db.get('SELECT id, what, origin, state, responsible_id FROM tasks WHERE org_id = $1 ORDER BY id DESC LIMIT 1', [orgId]);
    assert.deepEqual({ ...t, id: undefined }, { id: undefined, what: 'Rever o cardápio', origin: 'conselho', state: 2, responsible_id: donoId });

    const v = (await dono.get(`/api/councils/${c.id}`)).body.council.recommendations.find((x) => x.id === recs[0].id);
    assert.deepEqual([v.levadaAoPlano.estado.status, v.levadaAoPlano.estado.tarefa], ['aprovado', t.id], 'estado da fila volta ao conselho');
    const ata = (await dono.get(`/api/councils/${c.id}/minutes`)).body.text;
    assert.match(ata, new RegExp(`Levados para o plano de ação:\\n- Recomendação: Rever o cardápio · rascunho nº ${r.body.draft.id} · aprovada · tarefa nº ${t.id}`));
    const audit = (await P.db.all("SELECT action FROM audit_log WHERE entity IN ('conselho', 'rascunho') AND entity_id IN ($1, $2)", [String(c.id), String(r.body.draft.id)])).map((a) => a.action);
    assert.ok(audit.includes('levou recomendação do Conselho Consultivo Menor para o plano'), 'auditado no conselho');
    assert.ok(audit.some((a) => a.startsWith('propôs rascunho:')), 'auditado na fila');
  });

  it('pedir de novo ao PENN preserva a recomendação levada', async () => {
    const { c, recs } = await conselhoComRecomendacoes('2026-06', ['A1', 'A2']);
    assert.equal((await levar(dono, c, recs[1].id)).status, 201);
    P.fakes.claude.queue.push({ content: [{ type: 'text', text: JSON.stringify([{ texto: 'B1', porque: 'Cardápio parado' }]) }], stop_reason: 'end_turn' });
    const g = await dono.post(`/api/councils/${c.id}/recommendations`);
    assert.deepEqual(g.body.recommendations.map((x) => [x.texto, Boolean(x.levadaAoPlano)]), [['A2', true], ['B1', false]]);
  });

  it('recusada na fila: o estado volta ao conselho e o item pode ir de novo', async () => {
    const { c, recs } = await conselhoComRecomendacoes('2026-05');
    const r = await levar(dono, c, recs[0].id);
    assert.equal((await dono.post(`/api/drafts/${r.body.draft.id}/reject`, { reason: 'Prazo ruim' })).status, 200);
    const v = (await dono.get(`/api/councils/${c.id}`)).body.council.recommendations.find((x) => x.id === recs[0].id);
    assert.deepEqual([v.levadaAoPlano.estado.status, v.levadaAoPlano.estado.motivo], ['recusado', 'Prazo ruim']);
    assert.match((await dono.get(`/api/councils/${c.id}/minutes`)).body.text, /recusada na fila: Prazo ruim/);
    const de = await levar(dono, c, recs[0].id, corpo({ dueDate: PRAZO, how: 'Com a nutricionista' }));
    assert.equal(de.status, 201, JSON.stringify(de.body));
    assert.notEqual(de.body.draft.id, r.body.draft.id);
  });

  it('duas requisições ao mesmo tempo: um rascunho só', async () => {
    const { c, recs } = await conselhoComRecomendacoes('2026-10');
    const [x, y] = await Promise.all([1, 2].map(() => levar(dono, c, recs[0].id)));
    assert.deepEqual([x.status, y.status].sort(), [201, 409]);
    const n = (await P.db.get("SELECT COUNT(*)::int AS n FROM ai_drafts WHERE kind = 'acao' AND origin_id = $1", [c.id])).n;
    assert.equal(n, 1);
  });

  it('recusada não vai; 5W2H incompleto não vira rascunho; só o dono; outra empresa 404', async () => {
    const { c, recs } = await conselhoComRecomendacoes('2026-09');
    await dono.post(`/api/councils/${c.id}/recommendations/${recs[1].id}/decide`, { aceitar: false, motivo: 'Escala já revista' });
    assert.equal((await levar(dono, c, recs[1].id)).status, 400);
    const sem = await levar(dono, c, recs[0].id, corpo({ how: '' }));
    assert.equal(sem.status, 422);
    assert.match(sem.body.error, /5W2H/);
    assert.equal((await levar(dono, c, recs[0].id, corpo({ dueDate: '2020-01-01' }))).status, 422, 'prazo no passado');
    assert.equal((await levar(superior, c, recs[0].id)).status, 403, 'não é dono');
    assert.equal((await levar(outra, c, recs[0].id)).status, 404);
    assert.equal((await levar(dono, c, 999)).status, 404);
    const rec = (await dono.get(`/api/councils/${c.id}`)).body.council.recommendations.find((x) => x.id === recs[0].id);
    assert.equal(rec.levadaAoPlano, undefined, 'falha não marca a recomendação');
  });

  it('objetivo de outra empresa e responsável de outra empresa são recusados', async () => {
    const { c, recs } = await conselhoComRecomendacoes('2026-08');
    assert.equal((await levar(dono, c, recs[0].id, corpo({ objectiveId: outraObj }))).status, 422);
    const outroId = (await P.db.get("SELECT id FROM users WHERE email = 'outro@levar.com'")).id;
    assert.equal((await levar(dono, c, recs[0].id, corpo({ responsibleId: outroId }))).status, 422);
    assert.equal((await P.db.get("SELECT COUNT(*)::int AS n FROM ai_drafts WHERE kind = 'acao' AND origin_id = $1", [c.id])).n, 0);
  });

  it('Fiscal: apontamento levado pela chave; só o dono; 409 na segunda; oculto na fila para quem não vê o financeiro', async () => {
    const CSV = (fat, cmv, fixo, mes) => ['data;conta;centro_custo;valor;descricao', `${mes}-03;3.1;Loja;${fat};Vendas`, `${mes}-05;4.1;Loja;${cmv};Mercadoria`, `${mes}-10;5.1;Adm;${fixo};Aluguel`].join('\n');
    const src = (await dono.post('/api/data-sources', { name: 'Planilha', port: 'planilha' })).body.source;
    await dono.put('/api/account-map', { map: [{ account: '3.1', category: 'faturamento' }, { account: '4.1', category: 'cmv' }, { account: '5.1', category: 'custo_fixo' }] });
    await dono.post(`/api/data-sources/${src.id}/approve`);
    for (const [mes, fat, fixo, total] of [['2026-03', '10.000,00', '3.000,00', '17.000,00'], ['2026-04', '8.000,00', '5.000,00', '17.000,00']]) {
      const up = await dono.post(`/api/data-sources/${src.id}/loads`, { period: mes, fileName: `${mes}.csv`, content: CSV(fat, '4.000,00', fixo, mes), declaredTotal: total });
      assert.equal((await dono.post(`/api/data-loads/${up.body.load.id}/approve`)).status, 200);
    }
    const f = (await dono.post('/api/councils', { month: '2026-04' })).body.council;
    const alertas = (await dono.get(`/api/councils/${f.id}`)).body.council.numbers.consolidacao.alertas;
    const chave = 'variacao:faturamento';
    assert.ok(alertas.some((a) => a.chave === chave), JSON.stringify(alertas));
    const url = `/api/councils/${f.id}/apontamentos/levar-ao-plano`;
    const b = corpo({ chave, what: 'Campanha de vendas no bairro', why: 'texto inventado pelo cliente' });

    assert.equal((await superior.post(url, b)).status, 403);
    assert.equal((await outra.post(url, b)).status, 404);
    assert.equal((await dono.post(url, { ...b, chave: 'nao_existe' })).status, 404);
    const r = await dono.post(url, b);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.match(r.body.draft.content.why, /Faturamento caiu 20%/, 'o porquê é o alerta do sistema');
    assert.equal(r.body.draft.title, 'Ação do Conselho Fiscal de 2026-04');
    assert.equal(r.body.draft.content.origem.financeiro, true);
    assert.equal(r.body.council.apontamentosLevados[chave].draftId, r.body.draft.id);
    assert.equal((await dono.post(url, b)).status, 409);
    assert.match((await dono.get(`/api/councils/${f.id}/minutes`)).body.text, /- Apontamento: Faturamento caiu 20%.* · rascunho nº \d+ · aguarda aprovação na fila/);

    // Recomendação do Fiscal sem algarismo: também oculta para quem não vê o financeiro (marca de origem).
    await P.db.run('UPDATE councils SET recommendations = $2 WHERE id = $1', [f.id, JSON.stringify([{ id: 1, texto: 'Cortar o frete do fornecedor novo', porque: 'Frete pesou no mês', status: 'rascunho', motivo: '', origem: 'ia' }])]);
    const rr = await levar(dono, f, 1);
    assert.equal(rr.status, 201, JSON.stringify(rr.body));

    await SUP({ superior: ['conselho', 'planejamento'], responsavel: [], colaborador: [] });
    const fila = (await superior.get('/api/drafts?kind=acao')).body.drafts.filter((d) => d.originId === f.id);
    assert.equal(fila.length, 2);
    for (const d of fila) {
      assert.equal(d.oculto, true);
      assert.equal(d.content, null);
      assert.equal(d.title, 'Ação do Conselho Fiscal de 2026-04');
    }
    assert.equal((await superior.post(url, { ...b, chave: 'resultado_negativo' })).status, 403);
    await SUP(null);
  });

  it('Consultivo: título com número vira rótulo neutro na fila de quem não vê o financeiro', async () => {
    const { c } = await conselhoComRecomendacoes('2026-07');
    await P.db.run('UPDATE councils SET recommendations = $2 WHERE id = $1', [c.id, JSON.stringify([{ id: 1, texto: 'Abrir 2.500 vagas de delivery', porque: 'Bairro cresce', status: 'rascunho', motivo: '', origem: 'ia' }])]);
    const r = await levar(dono, c, 1);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    await SUP({ superior: ['conselho', 'planejamento'], responsavel: [], colaborador: [] });
    const d = (await superior.get('/api/drafts?kind=acao')).body.drafts.find((x) => x.id === r.body.draft.id);
    assert.equal(d.oculto, true);
    assert.doesNotMatch(d.title, /2\.500/);
    await SUP(null);
  });
});
