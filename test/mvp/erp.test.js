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
    const rec = pedidos.find((p) => p.path === '/contas-receber');
    assert.equal(rec.query.lixeira, 'Nao');
    assert.equal(rec.query.limit, '250');

    // Sem pedir aprovação: a fonte e a carga ficam aprovadas e as contas novas entram no de-para classificadas.
    assert.equal(sync.body.pending, 0);
    assert.equal(sync.body.load.status, 'aprovada');
    assert.equal((await a.get('/api/data-sources')).body.sources[0].status, 'aprovada');
    const mapa = (await a.get('/api/account-map')).body.map;
    assert.deepEqual(
      mapa.map((x) => [x.account, x.category, x.auto]),
      [
        ['VHSYS · Despesa · Aluguel', 'custo_fixo', true],
        ['VHSYS · Receita · Vendas', 'faturamento', true],
      ],
    );
    const k = await a.get('/api/finance/kpis?period=2026-11');
    assert.equal(k.body.status, 'ok');
    assert.equal(k.body.kpis.faturamento.valor, 1500);
    assert.equal(k.body.kpis.faturamento.origem.rotulo, 'Dado nativo');
  });
});
