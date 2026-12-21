// ERP além do financeiro: pedidos, orçamentos e produtos do VHSYS viram os indicadores e gráficos das áreas
// Comercial e Estoque, com origem, fórmula e período. Cálculo testado aqui, nunca texto de modelo.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startPlatform } from './helpers.js';
import { somarMeses } from '../domain/erp.js';
import { comercialVhsys, kpisComercial, estoqueVhsys, giroEstoque, valorPedido, painelComercial, painelEstoque } from '../domain/erpVendas.js';
import { indicador } from '../domain/acesso.js';

const agora = new Date(Date.now() - 3 * 3600_000);
const ATUAL = `${agora.getUTCFullYear()}-${String(agora.getUTCMonth() + 1).padStart(2, '0')}`;
const ANTERIOR = somarMeses(ATUAL, -1);

const pedido = (id, mes, total, extra = {}) => ({ id_ped: id, data_pedido: `${mes}-03`, valor_total_nota: String(total), vendedor_pedido: 'Ana', status_pedido: 'Atendido', nome_cliente: 'Cliente Sigiloso', lixeira: 'Nao', ...extra });
const orcamento = (id, mes, emitido) => ({ id_orcamento: id, data_pedido: `${mes}-02`, valor_total_produtos: '100.00', desconto_pedido: '0.00', frete_pedido: '0.00', valor_total_nota: '0.00', pedido_emitido: emitido ? 1 : 0, lixeira: 'Nao' });
const produto = (id, est, min, extra = {}) => ({ id_produto: id, cod_produto: `P${id}`, desc_produto: `Produto ${id}`, estoque_produto: String(est), minimo_produto: String(min), maximo_produto: '0', valor_custo_produto: '10.000000', valor_produto: '25.000000', unidade_produto: 'UN', status_produto: 'Ativo', tipo_produto: 'Produto', kit_produto: 'Nao', lixeira: 'Nao', ...extra });

const PEDIDOS = [
  pedido(1, ATUAL, 1000),
  pedido(2, ATUAL, 500, { vendedor_pedido: 'Bruno' }),
  pedido(3, ATUAL, 9999, { status_pedido: 'Cancelado' }),
  pedido(4, ATUAL, 7777, { lixeira: 'Sim' }),
  pedido(5, ANTERIOR, 1000),
  // Sem nota: produtos − desconto + frete.
  pedido(6, ATUAL, 0, { valor_total_produtos: '300.00', desconto_pedido: '50.00', frete_pedido: '20.00' }),
];
const ORCAMENTOS = [orcamento(1, ATUAL, true), orcamento(2, ATUAL, false), orcamento(3, ATUAL, false), orcamento(4, ATUAL, true), orcamento(5, ANTERIOR, true)];
const PRODUTOS = [
  produto(1, 0, 5),
  produto(2, 2, 5),
  produto(3, 50, 5),
  produto(4, 10, 0),
  produto(5, 0, 0, { status_produto: 'Inativo' }),
  produto(6, 0, 0, { tipo_produto: 'Serviço' }),
  produto(7, 0, 0, { kit_produto: 'Sim' }),
];

describe('ERP: vendas e estoque no domínio', () => {
  it('valor do pedido: nota; sem nota, produtos − desconto + frete', () => {
    assert.equal(valorPedido({ valor_total_nota: '150.50' }), 150.5);
    assert.equal(valorPedido({ valor_total_nota: '0.00', valor_total_produtos: '300.00', desconto_pedido: '50.00', frete_pedido: '20.00' }), 270);
  });

  it('vendas do mês sem cancelados nem lixeira, ticket médio e conversão de orçamentos', () => {
    const foto = comercialVhsys({ pedidos: PEDIDOS, orcamentos: ORCAMENTOS, hoje: agora });
    const k = kpisComercial(foto, ATUAL);
    assert.equal(k.vendas, 1770);
    assert.equal(k.pedidos, 3);
    assert.equal(k.ticketMedio, 590);
    assert.equal(k.cancelados, 1);
    assert.equal(k.orcamentos, 4);
    assert.equal(k.convertidos, 2);
    assert.equal(k.conversao, 50);
    assert.equal(kpisComercial(foto, ANTERIOR).vendas, 1000);
    assert.equal(foto.janela.length, 12);
    assert.equal(JSON.stringify(foto).includes('Cliente Sigiloso'), false, 'nome de cliente não entra na foto');
  });

  it('estoque: ruptura só dos ativos, abaixo do mínimo, valor a custo e giro', () => {
    const e = estoqueVhsys(PRODUTOS);
    assert.equal(e.ativos, 4);
    assert.equal(e.zerados, 1);
    assert.equal(e.abaixoMinimo, 1);
    assert.equal(e.ruptura, 25);
    assert.equal(e.valorCusto, 620);
    assert.equal(e.semMinimo, 1);
    assert.deepEqual(e.criticos.map((c) => c.situacao), ['zerado', 'abaixo']);
    assert.equal(giroEstoque(1240, 620), 2);
    assert.equal(giroEstoque(null, 620), null);
    assert.equal(giroEstoque(100, 0), null);
  });

  it('painéis levam fonte e período; sem acesso ao financeiro, nada em reais', () => {
    const foto = comercialVhsys({ pedidos: PEDIDOS, orcamentos: ORCAMENTOS, hoje: agora });
    const com = painelComercial({ foto, periodo: ATUAL, fonte: 'VHSYS', em: new Date().toISOString() });
    assert.ok(com.source.includes('VHSYS'));
    assert.ok(com.charts.some((c) => c.title === 'Vendas por mês'));
    const sem = painelComercial({ foto, periodo: ATUAL, fonte: 'VHSYS', em: new Date().toISOString(), comValores: false });
    assert.equal(JSON.stringify(sem).includes('R$'), false);
    const est = painelEstoque({ foto: estoqueVhsys(PRODUTOS), fonte: 'VHSYS', em: new Date().toISOString(), comValores: false });
    assert.equal(JSON.stringify(est).includes('R$'), false);
    assert.equal(est.tables[0].rows.length, 2);
    assert.equal(indicador({ id: 'vendas', label: 'Vendas', kpi: { valor: 1, origem: {} }, semAcesso: true }).estado, 'sem_acesso');
  });
});

describe('ERP: Comercial e Estoque preenchidos pela leitura do VHSYS', () => {
  let P;
  let srv;
  let a;
  let b;
  const listas = {
    '/contas-receber': [{ id_conta_rec: 1, nome_conta: 'Venda', categoria_rec: 'Vendas', vencimento_rec: `${ATUAL}-05`, valor_rec: '2000', lixeira: 'Nao' }],
    '/contas-pagar': [{ id_conta_pag: 2, nome_conta: 'Compra', categoria_pag: 'Compra de mercadorias', vencimento_pag: `${ATUAL}-05`, valor_pag: '1240', lixeira: 'Nao' }],
    '/pedidos': PEDIDOS,
    '/orcamentos': ORCAMENTOS,
    '/produtos': PRODUTOS,
  };

  before(async () => {
    srv = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      const lista = listas[url.pathname] || [{ id_banco: 1 }];
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 200, paging: { total: lista.length }, data: lista }));
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    process.env.VHSYS_API_URL = `http://127.0.0.1:${srv.address().port}`;
    P = await startPlatform();
    a = P.client();
    await a.post('/api/auth/signup', { name: 'Ana', company: 'Loja Vendas', email: 'ana@vendas.com', password: 'senhaforte1' });
    b = P.client();
    await b.post('/api/auth/signup', { name: 'Beto', company: 'Outra Vendas', email: 'beto@vendas.com', password: 'senhaforte1' });
  });
  after(async () => {
    await P.stop();
    srv.close();
    delete process.env.VHSYS_API_URL;
  });

  it('conectou o VHSYS: Comercial mostra vendas, ticket e conversão com a origem', async () => {
    const ok = await a.post('/api/data-sources', { name: 'VHSYS', port: 'api', erp: 'vhsys', accessToken: 't', secretToken: 's' });
    assert.equal(ok.status, 201);
    await P.drainJobs();
    const r = await a.get(`/api/areas/comercial/bi?period=${ATUAL}`);
    assert.equal(r.status, 200);
    const k = Object.fromEntries(r.body.indicadores.map((i) => [i.id, i]));
    assert.equal(k.vendas.valor, 1770);
    assert.equal(k.vendas.unidade, 'brl');
    assert.equal(k.ticketMedio.valor, 590);
    assert.equal(k.conversao.valor, 50);
    assert.equal(k.conversao.unidade, 'pct');
    assert.equal(k.vendas.origem.porta, 'api');
    assert.ok(k.vendas.formula);
    assert.equal(r.body.erp.vazio, false);
    assert.ok(r.body.erp.charts.length >= 3);
  });

  it('Estoque mostra ruptura e giro (CMV do financeiro ÷ estoque a custo)', async () => {
    const r = await a.get(`/api/areas/estoque/bi?period=${ATUAL}`);
    const k = Object.fromEntries(r.body.indicadores.map((i) => [i.id, i]));
    assert.equal(k.ruptura.valor, 25);
    assert.equal(k.giro.valor, 2);
    assert.equal(k.giro.unidade, 'vezes');
    assert.equal(r.body.erp.tables[0].rows.length, 2);
  });

  it('outra empresa não vê nada das fotos (isolamento)', async () => {
    for (const area of ['comercial', 'estoque']) {
      const r = await b.get(`/api/areas/${area}/bi?period=${ATUAL}`);
      assert.equal(r.status, 200);
      assert.equal(r.body.erp, null);
      assert.ok(r.body.indicadores.every((i) => i.estado === 'aguardando_fonte'));
    }
  });

  it('a leitura fica no log de auditoria com as fotos tiradas', async () => {
    const row = await P.db.get("SELECT after FROM audit_log WHERE action = 'leu o VHSYS' ORDER BY id DESC LIMIT 1");
    const after = typeof row.after === 'string' ? JSON.parse(row.after) : row.after;
    assert.equal(after.fotos.comercial, 1770);
    assert.equal(after.fotos.estoque, 620);
  });
});
