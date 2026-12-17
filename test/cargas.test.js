// Onda 2 e 3: planilha padronizada, auditoria de período e totais, pendências (RN-08) e leitura do mês.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { lerPlanilhaLancamentos, auditarCarga, compararCargas, lancamentosEfetivos, podeAprovar, lerValor, lerData, CargaError } from '../domain/cargas.js';
import { leituraDoMes } from '../domain/financeiro.js';

const CSV = ['data;conta;centro_custo;valor;descricao', '2026-11-03;3.1;Loja;10.000,00;Vendas', '05/11/2026;4.1;Loja;4.000,00;Mercadoria', '2026-11-10;5.1;Adm;3.000;Aluguel'].join('\n');
const DEPARA = { 3.1: 'faturamento', 4.1: 'cmv', 5.1: 'custo_fixo' };

describe('cargas (regras)', () => {
  it('lê valores e datas no formato brasileiro', () => {
    assert.equal(lerValor('1.234,56'), 1234.56);
    assert.equal(lerValor('R$ 10'), 10);
    assert.equal(lerValor('3.000'), 3000);
    assert.equal(lerValor('1234.5'), 1234.5);
    assert.equal(lerValor('abc'), null);
    assert.equal(lerData('31/02/2026'), null);
    assert.equal(lerData('05/11/2026'), '2026-11-05');
  });

  it('lê a planilha e devolve os erros de linha sem derrubar a carga', () => {
    const { lancamentos, erros } = lerPlanilhaLancamentos(CSV + '\n2026-11-11;3.1;Loja;xx;');
    assert.equal(lancamentos.length, 3);
    assert.deepEqual(erros, [{ linha: 5, erro: 'valor inválido' }]);
    assert.throws(() => lerPlanilhaLancamentos('a;b\n1;2'), CargaError);
  });

  it('auditoria: total que não bate, período errado e conta sem de-para viram pendência', () => {
    const { lancamentos } = lerPlanilhaLancamentos(CSV + '\n2026-10-30;3.1;Loja;500;Outubro\n2026-11-12;9.9;Loja;50;');
    const a = auditarCarga({ lancamentos, periodo: '2026-11', totalInformado: '17.000,00', dePara: DEPARA });
    assert.equal(a.total, 17050);
    assert.deepEqual(a.pendencias.map((p) => p.tipo).sort(), ['de_para', 'periodo', 'total']);
    const ok = auditarCarga({ lancamentos: lancamentos.slice(0, 3), periodo: '2026-11', totalInformado: 17000, dePara: DEPARA });
    assert.deepEqual(ok.pendencias, []);
    assert.throws(() => auditarCarga({ lancamentos, periodo: '2026-11', totalInformado: '' }), CargaError);
  });

  it('nova carga do mesmo período: a diferença vira pendência e "manter" preserva o valor anterior (RN-08)', () => {
    const ant = lerPlanilhaLancamentos(CSV).lancamentos;
    const nov = lerPlanilhaLancamentos(CSV.replace('10.000,00', '12.000,00')).lancamentos;
    const dif = compararCargas(ant, nov);
    assert.equal(dif.length, 1);
    assert.equal(dif[0].diferenca, 2000);
    assert.equal(podeAprovar(dif).ok, false);
    const decidida = dif.map((p) => ({ ...p, status: 'decidida', decisao: 'manter' }));
    assert.equal(podeAprovar(decidida).ok, true);
    const ef = lancamentosEfetivos({ novos: nov, anteriores: ant, pendencias: decidida });
    assert.equal(ef.find((x) => x.conta === '3.1').valor, 10000, 'valor antigo permanece');
    const aceita = lancamentosEfetivos({ novos: nov, anteriores: ant, pendencias: dif.map((p) => ({ ...p, decisao: 'aceitar' })) });
    assert.equal(aceita.find((x) => x.conta === '3.1').valor, 12000);
  });
});

describe('leitura do mês (fórmulas oficiais com origem)', () => {
  const fonte = { porta: 'planilha', rotulo: 'Dado importado', cargaId: 1, arquivo: 'nov.csv' };

  it('margem com reserva de impostos e taxas, ponto de equilíbrio, resultado e DRE', () => {
    const { lancamentos } = lerPlanilhaLancamentos(CSV);
    const r = leituraDoMes({ lancamentos, dePara: DEPARA, periodo: '2026-11', fonte });
    // MC = 10000 − (4000 + 600 + 200) = 5200 (52%); PE = 3000 ÷ 0,52; resultado = 5200 − 3000.
    assert.equal(r.kpis.margemContribuicao.valor, 5200);
    assert.equal(r.kpis.margemContribuicao.reservas.length, 2);
    assert.equal(r.kpis.pontoEquilibrio.valor, 5769.23);
    assert.equal(r.kpis.resultado.valor, 2200);
    assert.equal(r.kpis.faturamento.origem.periodo, '2026-11');
    assert.equal(r.kpis.faturamento.origem.arquivo, 'nov.csv');
    assert.equal(r.dre.at(-1).valor, 2200);
  });

  it('margem bruta = (faturamento − CMV) ÷ faturamento, com origem', () => {
    const { lancamentos } = lerPlanilhaLancamentos(CSV);
    const r = leituraDoMes({ lancamentos, dePara: DEPARA, periodo: '2026-11', fonte });
    assert.equal(r.kpis.margemBruta.valor, 6000);
    assert.equal(r.kpis.margemBruta.percentual, 60);
    assert.equal(r.kpis.margemBruta.origem.arquivo, 'nov.csv');
    const semCmv = leituraDoMes({ lancamentos, dePara: { 3.1: 'faturamento' }, periodo: '2026-11', fonte });
    assert.equal(semCmv.kpis.margemBruta, undefined, 'sem CMV não há margem');
  });

  it('sem faturamento não há número: só aviso', () => {
    const r = leituraDoMes({ lancamentos: [], dePara: DEPARA, periodo: '2026-11', fonte });
    assert.deepEqual(r.kpis, {});
    assert.ok(r.avisos.length);
  });
});

describe('cargas (API, com isolamento)', async () => {
  const { startPlatform } = await import('./helpers.js');
  let P;
  const { before, after } = await import('node:test');
  before(async () => {
    P = await startPlatform();
  });
  after(async () => {
    await P.stop();
  });

  it('fluxo da carga: fonte, de-para, auditoria, pendência, aprovação, nova carga e financeiro com origem', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Ana', company: 'Empresa A', email: 'ana@a.com', password: 'senhaforte1' });
    const b = P.client();
    await b.post('/api/auth/signup', { name: 'Beto', company: 'Empresa B', email: 'beto@b.com', password: 'senhaforte1' });

    assert.equal((await a.get('/api/finance/kpis?period=2026-11')).body.status, 'sem_fonte', 'trava de fonte (RN-14)');
    assert.equal((await a.post('/api/data-sources', { name: 'ERP', port: 'api' })).status, 400, 'porta API exige escolher o ERP e os tokens');
    const src = (await a.post('/api/data-sources', { name: 'Planilha mensal', port: 'planilha' })).body.source;
    await a.put('/api/account-map', { map: [{ account: '3.1', category: 'faturamento' }, { account: '4.1', category: 'cmv' }] });

    // Total errado e conta 5.1 sem de-para: duas pendências, a carga não aprova.
    const up = await a.post(`/api/data-sources/${src.id}/loads`, { period: '2026-11', fileName: 'nov.csv', content: CSV, declaredTotal: '16.000,00' });
    assert.equal(up.status, 201);
    assert.equal(up.body.pending, 2);
    const loadId = up.body.load.id;
    assert.equal((await a.post(`/api/data-loads/${loadId}/approve`)).status, 400);

    // Outra empresa não vê nem decide nada desta.
    assert.deepEqual((await b.get('/api/data-pending')).body.pending, []);
    assert.equal((await b.post(`/api/data-loads/${loadId}/approve`)).status, 404);
    assert.deepEqual((await b.get(`/api/data-sources/${src.id}/loads`)).body.loads, []);

    let pend = (await a.get('/api/data-pending')).body.pending;
    const dp = pend.find((p) => p.kind === 'de_para');
    assert.equal((await a.post(`/api/data-pending/${dp.id}/decide`, { decision: 'aceitar' })).status, 400, 'precisa do de-para antes');
    await a.put('/api/account-map', { map: [{ account: '3.1', category: 'faturamento' }, { account: '4.1', category: 'cmv' }, { account: '5.1', category: 'custo_fixo' }] });
    for (const p of pend) assert.equal((await a.post(`/api/data-pending/${p.id}/decide`, { decision: 'aceitar' })).status, 200);
    assert.equal((await a.post(`/api/data-loads/${loadId}/approve`)).status, 400, 'fonte ainda não aprovada');
    await a.post(`/api/data-sources/${src.id}/approve`);
    assert.equal((await a.post(`/api/data-loads/${loadId}/approve`)).status, 200);

    let fin = (await a.get('/api/finance/kpis?period=2026-11')).body;
    assert.equal(fin.status, 'ok');
    assert.equal(fin.kpis.margemContribuicao.valor, 5200);
    assert.equal(fin.kpis.faturamento.origem.cargas[0].arquivo, 'nov.csv');
    assert.equal(fin.kpis.faturamento.origem.rotulo, 'Dado importado');
    assert.equal((await b.get('/api/finance/kpis?period=2026-11')).body.status, 'sem_fonte', 'isolamento');

    // Nova carga com faturamento diferente: pendência; "manter" preserva o valor antigo (RN-08).
    const up2 = await a.post(`/api/data-sources/${src.id}/loads`, { period: '2026-11', fileName: 'nov-v2.csv', content: CSV.replace('10.000,00', '12.000,00'), declaredTotal: '19.000,00' });
    assert.equal(up2.body.pending, 1);
    fin = (await a.get('/api/finance/kpis?period=2026-11')).body;
    assert.equal(fin.kpis.faturamento.valor, 10000, 'valor antigo vale até a decisão');
    pend = (await a.get('/api/data-pending')).body.pending;
    assert.equal(pend[0].difference, 2000);
    await a.post(`/api/data-pending/${pend[0].id}/decide`, { decision: 'manter' });
    await a.post(`/api/data-loads/${up2.body.load.id}/approve`);
    fin = (await a.get('/api/finance/kpis?period=2026-11')).body;
    assert.equal(fin.kpis.faturamento.valor, 10000);

    const st = (await a.get('/api/fundacao/status')).body;
    assert.equal(st.travas.fonte, true);
    assert.equal(st.travas.mapa, false, 'só o dono na equipe');
    const log = (await a.get('/api/audit')).body;
    const acoes = (log.entries || log.audit || log.items || []).map((e) => e.action);
    assert.ok(acoes.includes('aprovou carga'), 'aprovação registrada na auditoria');
  });

  it('painel do Início: diz o que falta em cada etapa e, aprovado, mostra os números com origem só para a própria empresa', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Caio', company: 'Empresa C', email: 'caio@c.com', password: 'senhaforte1' });
    const b = P.client();
    await b.post('/api/auth/signup', { name: 'Duda', company: 'Empresa D', email: 'duda@d.com', password: 'senhaforte1' });
    const painel = async (c) => (await c.get('/api/home')).body.financeiro;

    let f = await painel(a);
    assert.equal(f.status, 'sem_numero');
    assert.match(f.falta[0], /Conectar o ERP/);

    const src = (await a.post('/api/data-sources', { name: 'Planilha mensal', port: 'planilha' })).body.source;
    f = await painel(a);
    assert.ok(f.falta.some((x) => /Aprovar a fonte/.test(x)));
    assert.ok(f.falta.some((x) => /Ler o primeiro mês/.test(x)));

    const up = await a.post(`/api/data-sources/${src.id}/loads`, { period: '2026-11', fileName: 'nov.csv', content: CSV, declaredTotal: '17.000,00' });
    assert.equal(up.body.pending, 3, 'três contas sem de-para');
    f = await painel(a);
    assert.ok(f.falta.some((x) => /Decidir 3 pendência\(s\) da leitura de novembro de 2026.*3 conta\(s\) sem de-para/.test(x)), f.falta.join(' | '));
    assert.equal(f.kpis, undefined, 'sem carga aprovada não sai número');
    const st = (await a.get('/api/fundacao/status')).body;
    assert.equal(st.cargasPendentes, 1, 'Passos mostram a leitura esperando aprovação');
    assert.equal(st.erp, null, 'sem ERP conectado, os Passos dizem isso');

    await a.put('/api/account-map', { map: Object.entries(DEPARA).map(([account, category]) => ({ account, category })) });
    for (const p of (await a.get('/api/data-pending')).body.pending) await a.post(`/api/data-pending/${p.id}/decide`, { decision: 'aceitar' });
    await a.post(`/api/data-sources/${src.id}/approve`);
    f = await painel(a);
    assert.ok(f.falta.some((x) => /Aprovar a leitura de novembro de 2026/.test(x)));
    assert.equal((await a.post(`/api/data-loads/${up.body.load.id}/approve`)).status, 200);

    f = await painel(a);
    assert.equal(f.status, 'ok');
    assert.equal(f.periodo, '2026-11');
    assert.deepEqual(f.falta, []);
    assert.equal(f.kpis.faturamento.valor, 10000);
    assert.equal(f.kpis.margemBruta.percentual, 60);
    assert.equal(f.kpis.faturamento.origem.cargas[0].arquivo, 'nov.csv');
    assert.equal(f.kpis.faturamento.origem.rotulo, 'Dado importado');
    assert.deepEqual(f.serie, [{ periodo: '2026-11', faturamento: 10000 }]);
    assert.equal(f.categorias.cmv, 4000);

    // Outra empresa: nenhum número da primeira.
    const fb = await painel(b);
    assert.equal(fb.status, 'sem_numero');
    assert.equal(fb.kpis, undefined);
  });
});
