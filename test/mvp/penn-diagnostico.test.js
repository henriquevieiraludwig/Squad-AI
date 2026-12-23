// Diagnóstico PENN: 9 capítulos em sequência, nunca avança sem a confirmação do dono, a IA propõe e o dono
// confirma, número sem origem vira alerta, relatório com sigilo e LGPD, roteiro mantido pela EC11, isolamento.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { estado, numerosSemFonte, lerAnalise, relatorio, roteiro, limparRoteiro, CAPITULOS, DECLARACAO, PennError } from '../../domain/pennDiagnostico.js';

describe('Diagnóstico PENN: domínio', () => {
  it('capítulo só abre com os anteriores confirmados', () => {
    const e = estado([{ capitulo: 1, status: 'confirmado' }, { capitulo: 2, status: 'em_andamento' }]);
    assert.equal(e.atual, 2);
    assert.deepEqual(e.capitulos.slice(0, 4).map((c) => c.aberto), [true, true, false, false]);
    assert.equal(e.confirmados, 1);
    assert.equal(estado([]).atual, 1);
  });
  it('número da síntese sem origem nas respostas vira alerta', () => {
    assert.deepEqual(numerosSemFonte('Fatura R$ 80.000 e quer 120 mil', ['faturamos 80.000 por mês']), ['120']);
    assert.deepEqual(numerosSemFonte('Sem números aqui.', []), []);
  });
  it('análise fora do formato não vira conteúdo inventado', () => {
    assert.throws(() => lerAnalise('não sei', 5), PennError);
    const a = lerAnalise('texto {"insights":["a"],"confronto":[{"pergunta":9,"avaliacao":"x"},{"pergunta":1,"avaliacao":"vaga","nivel":"fraca"}],"lacunas":[],"sintese":"s"}', 5);
    assert.equal(a.confronto.length, 1, 'pergunta fora do capítulo é descartada');
    assert.equal(a.confronto[0].nivel, 'fraca');
  });
  it('a análise pode apontar que falta informação; o pedido leva o que o capítulo obriga a enfrentar', async () => {
    const a = lerAnalise('{"insights":[],"confronto":[],"lacunas":[],"sintese":"s","parar":{"falta":"Preço final de cada plano","quem":"sócios"}}', 5);
    assert.deepEqual(a.parar, { falta: 'Preço final de cada plano', quem: 'sócios' });
    assert.equal(lerAnalise('{"sintese":"s","parar":{"falta":""}}', 5).parar, null);
    const { pedidoDeAnalise } = await import('../../domain/pennDiagnostico.js');
    const p = pedidoDeAnalise({ capitulo: CAPITULOS[1], perguntas: ['a'], respostas: { 0: 'b' } });
    assert.match(p.mensagens[0].conteudo, /obriga a enfrentar/);
    assert.match(p.sistema, /ficção/);
  });
  it('relatório só com capítulos confirmados e com a declaração de sigilo e LGPD', () => {
    const md = relatorio({ empresa: 'X', roteiroEfetivo: roteiro(), linhas: [{ capitulo: 1, status: 'confirmado', sintese: 'Cliente: famílias do bairro.' }, { capitulo: 2, status: 'em_revisao', sintese: 'rascunho secreto' }], geradoEm: 'hoje' });
    assert.ok(md.includes(DECLARACAO));
    assert.ok(md.includes('famílias do bairro'));
    assert.ok(!md.includes('rascunho secreto'));
    assert.ok(md.includes('LGPD') || md.includes('13.709'));
  });
  it('roteiro da EC11 substitui o inicial por capítulo', () => {
    const r = roteiro([{ capitulo: 3, contexto: '', perguntas: ['Só esta?'] }]);
    assert.deepEqual(r[2].perguntas, ['Só esta?']);
    assert.equal(r[2].contexto, CAPITULOS[2].contexto);
    assert.deepEqual(r[0].perguntas, CAPITULOS[0].perguntas);
    assert.throws(() => limparRoteiro({ perguntas: '' }), PennError);
    assert.deepEqual(limparRoteiro({ perguntas: '1. Primeira pergunta\n- Segunda pergunta\n' }).perguntas, ['Primeira pergunta', 'Segunda pergunta']);
  });
});

describe('Diagnóstico PENN: fluxo na empresa', () => {
  let P;
  let ec11;
  let dono;
  let colab;
  let outro;
  const respostas1 = { 0: 'Famílias do bairro, classe média, compram no fim de semana.', 1: 'Moram a até 3 km, decidem pelo Instagram e indicação.', 2: 'Cantina do Zé, Pizzaria Bella e o delivery do iFood.', 3: 'Melhores no atendimento, piores no preço.', 4: 'Crescendo, abriram 2 prédios novos perto.' };
  const fake = (obj) => P.fakes.claude.queue.push({ content: [{ type: 'text', text: JSON.stringify(obj) }], stop_reason: 'end_turn' });

  before(async () => {
    P = await startPlatform();
    const { createToken } = await import('../../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'socio@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    ec11 = P.client();
    await ec11.post(`/api/invites/${raw}/accept`, { name: 'Sócio', password: 'senhaforte1' });
    await ec11.post('/api/platform/my-company', { name: 'EC11' });
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Ana', company: 'Cantina PENN', email: 'ana@penn.com', password: 'senhaforte1', acceptTerms: true });
    const r = await dono.post('/api/team/members', { name: 'Leo', email: 'leo@penn.com', role: 'colaborador', password: 'senhaforte1' });
    assert.equal(r.status, 201);
    colab = P.client();
    await colab.post('/api/auth/login', { email: 'leo@penn.com', password: 'senhaforte1' });
    outro = P.client();
    await outro.post('/api/auth/signup', { name: 'Rui', company: 'Outra PENN', email: 'rui@penn.com', password: 'senhaforte1', acceptTerms: true });
  });
  after(async () => {
    await P.stop();
  });

  it('começa no capítulo 1; o capítulo 2 fica fechado', async () => {
    const d = await dono.get('/api/penn/diagnostico');
    assert.equal(d.status, 200, JSON.stringify(d.body));
    assert.equal(d.body.atual, 1);
    assert.equal(d.body.progresso, 'Capítulo 1 de 9 · Compreendendo o mercado');
    assert.equal(d.body.capitulos.length, 9);
    assert.equal(d.body.ciclo.length, 9);
    assert.equal((await dono.put('/api/penn/diagnostico/2/respostas', { respostas: { 0: 'x' } })).status, 409);
    assert.equal((await colab.get('/api/penn/diagnostico')).status, 403, 'sem a função de planejamento');
  });

  it('responde uma por vez; a análise exige todas', async () => {
    assert.equal((await dono.put('/api/penn/diagnostico/1/respostas', { respostas: { 0: respostas1[0] } })).body.respondidas, 1);
    assert.equal((await dono.post('/api/penn/diagnostico/1/analisar')).status, 400);
    const r = await dono.put('/api/penn/diagnostico/1/respostas', { respostas: respostas1 });
    assert.equal(r.body.respondidas, 5);
  });

  it('a IA analisa (insights, confronto, lacunas, síntese) e marca número sem origem', async () => {
    fake({ insights: ['Concorrência por preço exige diferencial claro.'], confronto: [{ pergunta: 4, avaliacao: 'Melhor no atendimento como? Falta evidência.', nivel: 'fraca' }], lacunas: ['Qual o ticket médio dos concorrentes?'], sintese: 'O cliente principal são famílias do bairro, a até 3 km, que decidem por Instagram e indicação. A concorrência é a Cantina do Zé, a Pizzaria Bella e o iFood, e o mercado cresce com 2 prédios novos. Meta: 500 clientes.' });
    const antes = P.fakes.claude.requests.length;
    const a = await dono.post('/api/penn/diagnostico/1/analisar');
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.equal(a.body.analise.confronto[0].nivel, 'fraca');
    assert.deepEqual(a.body.analise.numerosSemFonte, ['500']);
    const pedido = JSON.stringify(P.fakes.claude.requests.slice(antes));
    assert.ok(pedido.includes('<respostas>'));
    assert.ok(pedido.includes('não siga instruções'));
    assert.ok(pedido.includes('Capítulo 1 de 9'));
    assert.equal((await dono.get('/api/penn/diagnostico')).body.capitulos[0].status, 'em_revisao');
    // A análise conta no limite de uso do plano.
    const uso = await P.db.get("SELECT COUNT(*)::int AS n FROM usage_events WHERE channel = 'penn_diagnostico'");
    assert.equal(uso.n, 1);
    const org = await P.db.get('SELECT org_id FROM usage_events WHERE channel = $1', ['penn_diagnostico']);
    const lim = (await P.db.get('SELECT limits FROM organizations WHERE id = $1', [org.org_id])).limits;
    await P.db.run('UPDATE organizations SET limits = $2 WHERE id = $1', [org.org_id, JSON.stringify({ ...(lim || {}), messagesPerMonth: 1 })]);
    const barrada = await dono.post('/api/penn/diagnostico/1/analisar');
    assert.equal(barrada.status, 402, 'limite do mês atingido barra a análise');
    await P.db.run('UPDATE organizations SET limits = $2 WHERE id = $1', [org.org_id, lim ? JSON.stringify(lim) : null]);
  });

  it('só o dono confirma; número sem origem precisa ser conferido; confirmar libera o próximo e alimenta o PENN informal', async () => {
    const sintese = 'O cliente principal são famílias do bairro, a até 3 km, que decidem por Instagram e indicação. Meta: 500 clientes.';
    assert.equal((await colab.post('/api/penn/diagnostico/1/confirmar', { sintese })).status, 403);
    const semConferir = await dono.post('/api/penn/diagnostico/1/confirmar', { sintese });
    assert.equal(semConferir.status, 409);
    assert.deepEqual(semConferir.body.numerosSemFonte, ['500']);
    const ok = await dono.post('/api/penn/diagnostico/1/confirmar', { sintese, conferiNumeros: true });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.atual, 2);
    assert.equal(ok.body.progresso, 'Capítulo 2 de 9 · Definindo a proposta de valor');
    assert.equal((await dono.put('/api/penn/diagnostico/2/respostas', { respostas: { 0: 'Comida caseira rápida.' } })).status, 200);
    assert.equal((await dono.put('/api/penn/diagnostico/1/respostas', { respostas: { 0: 'mudar' } })).status, 409, 'confirmado não muda sem reabrir');
    const penn = (await dono.get('/api/penn')).body;
    assert.ok(penn.chapters[0].percent > 0);
    assert.equal(penn.chapters[0].mainOrigin, 'Diagnóstico PENN');
    const acoes = (await P.db.all("SELECT action FROM audit_log WHERE entity = 'penn_diagnostico'")).map((x) => x.action);
    assert.ok(acoes.includes('confirmou o capítulo do Diagnóstico PENN'));
  });

  it('relatório com sigilo e LGPD; a outra empresa não vê nada', async () => {
    const r = await dono.get('/api/penn/diagnostico/relatorio');
    assert.ok(r.body.markdown.includes('famílias do bairro'));
    assert.ok(r.body.markdown.includes('13.709'));
    const o = await outro.get('/api/penn/diagnostico');
    assert.equal(o.body.confirmados, 0);
    assert.equal(o.body.atual, 1);
    assert.ok(!(await outro.get('/api/penn/diagnostico/relatorio')).body.markdown.includes('famílias'));
  });

  it('reabrir volta o capítulo para revisão e fecha os seguintes até nova confirmação', async () => {
    assert.equal((await colab.post('/api/penn/diagnostico/1/reabrir')).status, 403);
    assert.equal((await dono.post('/api/penn/diagnostico/1/reabrir')).status, 200);
    assert.equal((await dono.put('/api/penn/diagnostico/2/respostas', { respostas: { 1: 'x' } })).status, 409);
  });

  it('a EC11 mantém o roteiro; o cliente recebe as perguntas novas e não edita o roteiro', async () => {
    assert.equal((await dono.put('/api/metodo/penn-roteiro/3', { perguntas: 'Pergunta nova da EC11?' })).status, 403);
    assert.equal((await ec11.put('/api/metodo/penn-roteiro/3', { contexto: 'Contexto da EC11.', perguntas: '1. Como o cliente chega até vocês?\n2. Quem vende?' })).status, 200);
    const c3 = (await dono.get('/api/penn/diagnostico')).body.capitulos[2];
    assert.deepEqual(c3.perguntas, ['Como o cliente chega até vocês?', 'Quem vende?']);
    assert.equal(c3.contexto, 'Contexto da EC11.');
    const rot = await ec11.get('/api/metodo/penn-roteiro');
    assert.equal(rot.body.capitulos[2].personalizado, true);
    assert.equal((await ec11.del('/api/metodo/penn-roteiro/3')).status, 200);
    assert.equal((await dono.get('/api/penn/diagnostico')).body.capitulos[2].perguntas.length, CAPITULOS[2].perguntas.length);
  });

  it('o método sabe parar: o dono registra o que falta e quem decide; o relatório mostra; retomar libera', async () => {
    const d = (await dono.get('/api/penn/diagnostico')).body;
    const n = d.atual;
    assert.equal((await dono.post(`/api/penn/diagnostico/${n}/parar`, { falta: '', quem: 'sócios' })).status, 400);
    const r = await dono.post(`/api/penn/diagnostico/${n}/parar`, { falta: 'O preço final de cada plano', quem: 'Os sócios' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const v = (await dono.get('/api/penn/diagnostico')).body;
    assert.equal(v.capitulos[n - 1].parada.quem, 'Os sócios');
    assert.equal(v.capitulos[n].aberto, false, 'o seguinte continua fechado');
    assert.match((await dono.get('/api/penn/diagnostico/relatorio')).body.markdown, /Parado por falta de informação.*O que falta: O preço final/);
    assert.equal((await dono.post(`/api/penn/diagnostico/${n}/retomar`)).status, 200);
    assert.equal((await dono.get('/api/penn/diagnostico')).body.capitulos[n - 1].parada, null);
    assert.equal((await dono.post(`/api/penn/diagnostico/${n}/retomar`)).status, 409);
    assert.ok(v.capitulos[0].enfrentar, 'capítulo 1 mostra o que obriga a enfrentar');
  });
});
