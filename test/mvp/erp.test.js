// Porta "dado nativo": VHSYS (API v2) convertido em lançamentos, com tokens criptografados por empresa,
// sincronização do mês como carga auditada (pendências, RN-08) e isolamento entre empresas.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startPlatform } from '../helpers.js';
import { vhsysParaLancamentos, doPeriodo, ERPS } from '../../domain/erp.js';

const REC = [
  { id_conta_rec: 1, nome_conta: 'Venda balcão', categoria_rec: 'Vendas', centro_custos_rec: 'Loja', vencimento_rec: '2026-11-05', valor_rec: '1000.00', valor_pago: '1000.00', data_pagamento: '2026-11-06', liquidado_rec: 'Sim', lixeira: 'Nao' },
  { id_conta_rec: 2, nome_conta: 'Venda a prazo', categoria_rec: 'Vendas', centro_custos_rec: 'Loja', vencimento_rec: '2026-11-20', valor_rec: '500.00', valor_pago: '0.00', data_pagamento: '0000-00-00', liquidado_rec: 'Nao', lixeira: 'Nao' },
  { id_conta_rec: 3, nome_conta: 'Apagada', categoria_rec: 'Vendas', vencimento_rec: '2026-11-21', valor_rec: '999', lixeira: 'Sim' },
  { id_conta_rec: 4, nome_conta: 'Dezembro', categoria_rec: 'Vendas', vencimento_rec: '2026-12-02', valor_rec: '700', lixeira: 'Nao' },
];
const PAG = [{ id_conta_pag: 9, nome_conta: 'Aluguel', categoria_pag: 'Aluguel', centro_custos_pag: '', vencimento_pag: '2026-11-10', valor_pag: '300.00', valor_pago: '300.00', data_pagamento: '2026-11-10', liquidado_pag: 'Sim', lixeira: 'Nao', nome_fornecedor: 'Imobiliária' }];

describe('ERP: conversão do VHSYS (domínio)', () => {
  it('competência usa vencimento e valor do título; ignora lixeira', () => {
    const { lancamentos, ignorados } = vhsysParaLancamentos({ receitas: REC, despesas: PAG, regime: 'competencia' });
    assert.equal(ignorados.length, 1);
    const nov = doPeriodo(lancamentos, '2026-11');
    assert.deepEqual(nov.map((x) => x.valor), [1000, 500, 300]);
    assert.equal(nov[0].conta, 'VHSYS · Receita · Vendas');
    assert.equal(nov[2].centroCusto, 'Geral');
    assert.match(nov[2].descricao, /Imobiliária \(VHSYS #9\)/);
  });
  it('caixa usa só o liquidado, com data e valor pagos', () => {
    const { lancamentos } = vhsysParaLancamentos({ receitas: REC, despesas: PAG, regime: 'caixa' });
    assert.deepEqual(lancamentos.map((x) => [x.data, x.valor]), [['2026-11-06', 1000], ['2026-11-10', 300]]);
  });
  it('STI3 ainda não liga', () => assert.equal(ERPS.sti3.pronto, false));
});

describe('ERP: VHSYS pela API do PENN', () => {
  let P;
  let srv;
  const pedidos = [];
  before(async () => {
    srv = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      pedidos.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), headers: req.headers });
      if (req.headers['access-token'] !== 'tok-a' || req.headers['secret-access-token'] !== 'seg-a') {
        // Como a API real: HTTP 200 com o erro no corpo.
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ code: 401, status: 'error', data: 'Aplicativo API não está instalado na sua conta do VHSYS' }));
      }
      const lista = url.pathname === '/contas-receber' ? REC : url.pathname === '/contas-pagar' ? PAG : [{ id_banco: 1 }];
      const offset = Number(url.searchParams.get('offset') || 0);
      const limit = Number(url.searchParams.get('limit') || 250);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 200, status: 'success', paging: { total: lista.length, offset, limit }, data: lista.slice(offset, offset + limit) }));
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    process.env.VHSYS_API_URL = `http://127.0.0.1:${srv.address().port}`;
    P = await startPlatform();
  });
  after(async () => {
    await P.stop();
    srv.close();
    delete process.env.VHSYS_API_URL;
  });

  it('conecta com tokens, sincroniza o mês como carga e não devolve segredo', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Ana', company: 'Loja ERP', email: 'ana@erp.com', password: 'senhaforte1' });
    const b = P.client();
    await b.post('/api/auth/signup', { name: 'Beto', company: 'Outra ERP', email: 'beto@erp.com', password: 'senhaforte1' });

    assert.equal((await a.post('/api/data-sources', { name: 'STI3', port: 'api', erp: 'sti3' })).status, 400);
    const ruim = await a.post('/api/data-sources', { name: 'VHSYS', port: 'api', erp: 'vhsys', accessToken: 'tok-a', secretToken: 'errado' });
    assert.equal(ruim.status, 400);
    assert.match(ruim.body.error, /recusou os tokens/);

    const ok = await a.post('/api/data-sources', { name: 'VHSYS', port: 'api', erp: 'vhsys', accessToken: 'tok-a', secretToken: 'seg-a' });
    assert.equal(ok.status, 201);
    const src = ok.body.source;
    assert.equal(src.connected, true);
    assert.equal(src.system, 'VHSYS');
    const h = pedidos.at(-1).headers;
    assert.equal(h['user-agent'], 'PENNApp/1.0');

    const lista = await a.get('/api/data-sources');
    assert.ok(!JSON.stringify(lista.body).includes('seg-a'), 'segredo nunca volta');
    const row = await P.db.get('SELECT credentials_enc FROM data_sources WHERE id = $1', [src.id]);
    assert.ok(row.credentials_enc && !row.credentials_enc.includes('seg-a'), 'guardado criptografado');

    // Outra empresa não sincroniza a fonte da primeira.
    assert.equal((await b.post(`/api/data-sources/${src.id}/sync`, { period: '2026-11' })).status, 404);

    const sync = await a.post(`/api/data-sources/${src.id}/sync`, { period: '2026-11' });
    assert.equal(sync.status, 201, JSON.stringify(sync.body));
    assert.equal(sync.body.titulos, 3);
    assert.equal(sync.body.load.computedTotal, 1800);
    assert.ok(sync.body.pending >= 1, 'contas sem de-para viram pendência');
    const rec = pedidos.find((p) => p.path === '/contas-receber');
    assert.equal(rec.query.lixeira, 'Nao');
    assert.equal(rec.query.limit, '250');

    // De-para feito, aprovar fonte e carga: o financeiro passa a usar o dado nativo.
    await a.put('/api/account-map', { map: [{ account: 'VHSYS · Receita · Vendas', category: 'faturamento' }, { account: 'VHSYS · Despesa · Aluguel', category: 'custo_fixo' }] });
    const sync2 = await a.post(`/api/data-sources/${src.id}/sync`, { period: '2026-11' });
    assert.equal(sync2.body.pending, 0);
    await a.post(`/api/data-sources/${src.id}/approve`);
    assert.equal((await a.post(`/api/data-loads/${sync2.body.load.id}/approve`)).status, 200);
    const k = await a.get('/api/finance/kpis?period=2026-11');
    assert.equal(k.body.status, 'ok');
    assert.equal(k.body.kpis.faturamento.valor, 1500);
    assert.equal(k.body.kpis.faturamento.origem.rotulo, 'Dado nativo');
  });

  it('ler e aprovar numa ação só: para no de-para, aprova com a escolha da pessoa e não passa por cima de diferença (RN-08)', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Carla', company: 'Loja Botão', email: 'carla@erp.com', password: 'senhaforte1' });
    const b = P.client();
    await b.post('/api/auth/signup', { name: 'Davi', company: 'Outra Botão', email: 'davi@erp.com', password: 'senhaforte1' });
    const src = (await a.post('/api/data-sources', { name: 'VHSYS', port: 'api', erp: 'vhsys', accessToken: 'tok-a', secretToken: 'seg-a' })).body.source;
    assert.equal((await b.post(`/api/data-sources/${src.id}/carregar`, { period: '2026-11' })).status, 404, 'outra empresa não carrega');

    // 1) Sem de-para: aprova a fonte, lê o mês e para mostrando as contas.
    let r = await a.post(`/api/data-sources/${src.id}/carregar`, { period: '2026-11' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.status, 'falta_de_para');
    assert.deepEqual(r.body.semDePara.map((x) => [x.conta, x.valor]).sort(), [['VHSYS · Despesa · Aluguel', 300], ['VHSYS · Receita · Vendas', 1500]]);
    assert.equal((await a.get('/api/data-sources')).body.sources.find((x) => x.id === src.id).status, 'aprovada');
    assert.equal((await a.get('/api/finance/kpis?period=2026-11')).body.status, 'sem_fonte', 'nada aprovado ainda');
    const loadId = r.body.loadId;

    assert.equal((await a.post(`/api/data-sources/${src.id}/carregar`, { period: '2026-11', dePara: [{ account: 'VHSYS · Receita · Vendas', category: 'inventada' }] })).status, 400);

    // 2) Com a categoria escolhida pela pessoa: usa a mesma leitura (sem ler o ERP de novo) e aprova.
    const leiturasAntes = pedidos.filter((p) => p.path === '/contas-receber').length;
    r = await a.post(`/api/data-sources/${src.id}/carregar`, {
      period: '2026-11',
      dePara: [
        { account: 'VHSYS · Receita · Vendas', category: 'faturamento' },
        { account: 'VHSYS · Despesa · Aluguel', category: 'custo_fixo' },
      ],
    });
    assert.equal(r.body.status, 'aprovada', JSON.stringify(r.body));
    assert.equal(r.body.loadId, loadId);
    assert.equal(r.body.entries, 3);
    assert.equal(pedidos.filter((p) => p.path === '/contas-receber').length, leiturasAntes, 'não releu o ERP');
    const home = (await a.get('/api/home')).body.financeiro;
    assert.equal(home.status, 'ok');
    assert.equal(home.kpis.faturamento.valor, 1500);
    assert.equal(home.kpis.faturamento.origem.rotulo, 'Dado nativo');
    assert.equal((await b.get('/api/home')).body.financeiro.kpis, undefined, 'isolamento');

    // 3) O ERP mudou o valor do mês já aprovado: vira pendência, o botão não aprova sozinho.
    const antes = REC[0].valor_rec;
    REC[0].valor_rec = '1200.00';
    try {
      r = await a.post(`/api/data-sources/${src.id}/carregar`, { period: '2026-11' });
      assert.equal(r.body.status, 'falta_decidir', JSON.stringify(r.body));
      assert.ok(r.body.outras.some((x) => x.tipo === 'diferenca'));
      assert.equal((await a.get('/api/finance/kpis?period=2026-11')).body.kpis.faturamento.valor, 1500, 'valor aprovado vale até a decisão');
    } finally {
      REC[0].valor_rec = antes;
    }

    const acoes = (await a.get('/api/audit')).body.entries.map((e) => e.action);
    for (const x of ['aprovou fonte de dados', 'sincronizou o VHSYS', 'atualizou o de-para', 'decidiu pendência de dado', 'aprovou carga']) assert.ok(acoes.includes(x), x);
  });

  it('desconectar apaga os tokens, mantém o histórico, para os números até reconectar e não duplica a fonte', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Elisa', company: 'Loja Desc', email: 'elisa@desc.com', password: 'senhaforte1' });
    const b = P.client();
    await b.post('/api/auth/signup', { name: 'Fabio', company: 'Outra Desc', email: 'fabio@desc.com', password: 'senhaforte1' });
    const src = (await a.post('/api/data-sources', { name: 'VHSYS', port: 'api', erp: 'vhsys', accessToken: 'tok-a', secretToken: 'seg-a' })).body.source;
    await a.put('/api/account-map', { map: [{ account: 'VHSYS · Receita · Vendas', category: 'faturamento' }, { account: 'VHSYS · Despesa · Aluguel', category: 'custo_fixo' }] });
    const sync = await a.post(`/api/data-sources/${src.id}/sync`, { period: '2026-11' });
    await a.post(`/api/data-sources/${src.id}/approve`);
    assert.equal((await a.post(`/api/data-loads/${sync.body.load.id}/approve`)).status, 200);
    assert.equal((await a.get('/api/home')).body.financeiro.status, 'ok');

    assert.equal((await b.post(`/api/data-sources/${src.id}/desconectar`)).status, 404, 'outra empresa não desconecta');

    const d = await a.post(`/api/data-sources/${src.id}/desconectar`);
    assert.equal(d.status, 200);
    const depois = (await a.get('/api/data-sources')).body.sources.find((x) => x.id === src.id);
    assert.equal(depois.connected, false);
    assert.equal(depois.status, 'pendente');
    assert.equal((await a.post(`/api/data-sources/${src.id}/desconectar`)).status, 400, 'já desconectado');
    assert.equal((await a.post(`/api/data-sources/${src.id}/sync`, { period: '2026-11' })).status, 400, 'sem tokens não lê');
    assert.equal((await a.get('/api/home')).body.financeiro.kpis, undefined, 'sem ERP conectado, sem número');
    const hist = await a.get(`/api/data-sources/${src.id}/loads`);
    assert.ok(hist.body.loads.some((l) => l.status === 'aprovada'), 'histórico aprovado continua');
    assert.ok((await a.get('/api/audit')).body.entries.some((e) => e.action === 'desconectou o ERP VHSYS'));

    const r = await a.post('/api/data-sources', { name: 'VHSYS', port: 'api', erp: 'vhsys', accessToken: 'tok-a', secretToken: 'seg-a' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.source.id, src.id, 'reconectar reaproveita a fonte');
    assert.equal((await a.get('/api/data-sources')).body.sources.filter((x) => x.port === 'api').length, 1);
    assert.equal((await a.post(`/api/data-sources/${src.id}/approve`)).status, 200);
    assert.equal((await a.get('/api/home')).body.financeiro.status, 'ok', 'números voltam com a fonte reaprovada');
  });
});
