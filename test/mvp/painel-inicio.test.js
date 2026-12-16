// Painel do Início preenchido pelo ERP: faturamento do mês, margem bruta, caixa, inadimplência,
// faturamento × meta (12 meses) e despesas por categoria. Cada número sai com a origem (RN-01).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startPlatform } from '../helpers.js';
import { somarMeses, caixaDosSaldos, inadimplenciaVhsys } from '../../domain/erp.js';
import { margemBruta, despesasPorCategoria, faturamentoAteDia, metaDoMes, variacaoPercentual } from '../../domain/financeiro.js';

const agora = new Date(Date.now() - 3 * 3600_000);
const ATUAL = agora.toISOString().slice(0, 7);
const ANTERIOR = somarMeses(ATUAL, -1);
const DIA = Number(agora.toISOString().slice(8, 10));

const rec = (id, data, valor, extra = {}) => ({
  id_conta_rec: id,
  nome_conta: `Venda ${id}`,
  categoria_rec: 'Vendas',
  centro_custos_rec: 'Loja',
  vencimento_rec: data,
  valor_rec: String(valor),
  lixeira: 'Nao',
  ...extra,
});
const pag = (id, data, valor, categoria) => ({
  id_conta_pag: id,
  nome_conta: `Conta ${id}`,
  categoria_pag: categoria,
  centro_custos_pag: 'Loja',
  vencimento_pag: data,
  valor_pag: String(valor),
  lixeira: 'Nao',
});

describe('Painel: cálculos do domínio', () => {
  it('margem bruta só com faturamento e CMV', () => {
    assert.deepEqual(margemBruta({ faturamento: 1000, cmv: 600 }), { valor: 400, percentual: 40 });
    assert.equal(margemBruta({ faturamento: 1000, cmv: null }), null);
    assert.equal(margemBruta({ faturamento: null, cmv: 10 }), null);
  });
  it('caixa soma o saldo das contas fora da lixeira e ignora conta sem movimento', () => {
    const c = caixaDosSaldos([
      { nome_banco_cad: 'A', saldo: '-25.00', lixeira: 'Nao' },
      { nome_banco_cad: 'B', saldo: null, lixeira: 'Nao' },
      { nome_banco_cad: 'C', saldo: '1000.50', lixeira: 'Nao' },
      { nome_banco_cad: 'D', saldo: '99', lixeira: 'Sim' },
    ]);
    assert.equal(c.valor, 975.5);
    assert.equal(c.contas.length, 2);
    assert.equal(c.semMovimento, 1);
  });
  it('inadimplência: vencidos nos últimos 12 meses ainda em aberto (pago em parte conta o que falta)', () => {
    const r = inadimplenciaVhsys(
      [
        { vencimento_rec: '2026-12-01', valor_rec: '1000', liquidado_rec: 'Sim' },
        { vencimento_rec: '2026-12-02', valor_rec: '500', liquidado_rec: 'Nao', valor_pago: '100' },
        { vencimento_rec: '2026-12-20', valor_rec: '700', liquidado_rec: 'Nao' }, // ainda não venceu
        { vencimento_rec: '2024-01-10', valor_rec: '900', liquidado_rec: 'Nao' }, // fora dos 12 meses
      ],
      new Date('2026-12-16T12:00:00Z'),
    );
    assert.equal(r.valor, 400);
    assert.equal(r.totalVencido, 1500);
    assert.equal(r.percentual, 26.7);
    assert.equal(inadimplenciaVhsys([], new Date()), null);
  });
  it('despesas por categoria de origem, sem "outras", com percentual', () => {
    const d = despesasPorCategoria(
      [
        { conta: 'VHSYS · Despesa · Aluguel', valor: 300 },
        { conta: 'VHSYS · Despesa · Transferência', valor: 999 },
        { conta: 'VHSYS · Receita · Vendas', valor: 1000 },
        { conta: 'VHSYS · Despesa · Folha', valor: 700 },
      ],
      { 'VHSYS · Despesa · Aluguel': 'custo_fixo', 'VHSYS · Despesa · Folha': 'custo_fixo', 'VHSYS · Despesa · Transferência': 'outras', 'VHSYS · Receita · Vendas': 'faturamento' },
    );
    assert.equal(d.total, 1000);
    assert.deepEqual(
      d.linhas.map((x) => [x.categoria, x.percentual]),
      [
        ['Folha', 70],
        ['Aluguel', 30],
      ],
    );
  });
  it('faturamento até o dia, variação e meta do mês', () => {
    const m = { V: 'faturamento' };
    assert.equal(
      faturamentoAteDia(
        [
          { data: '2026-11-03', conta: 'V', valor: 800 },
          { data: '2026-11-25', conta: 'V', valor: 400 },
        ],
        m,
        16,
      ),
      800,
    );
    assert.equal(variacaoPercentual(1000, 800), 25);
    assert.equal(variacaoPercentual(1000, 0), null);
    const metas = [
      { id: 1, title: 'Ano', target: 12000, period_start: '2026-01-01', period_end: '2026-12-31', status: 'ativo' },
      { id: 2, title: 'Dezembro', target: 1500, period_start: '2026-12-01', period_end: '2026-12-31', status: 'ativo' },
    ];
    assert.equal(metaDoMes(metas, '2026-12').valor, 1500, 'a mais específica');
    assert.equal(metaDoMes(metas, '2026-05').valor, 12000);
    assert.equal(metaDoMes(metas, '2027-01'), null);
  });
});

describe('Painel: Início preenchido com o VHSYS', () => {
  let P;
  let srv;
  let a;
  let b;
  let fonte;
  let saldoFalha = false;
  const dados = {
    receitas: [
      rec(1, `${ATUAL}-05`, 1000, { liquidado_rec: 'Sim' }),
      rec(2, `${ANTERIOR}-03`, 800, { liquidado_rec: 'Sim' }),
      rec(3, `${ANTERIOR}-25`, 400, { liquidado_rec: 'Nao', valor_pago: '0' }),
    ],
    despesas: [
      pag(10, `${ATUAL}-10`, 100, 'Simples Nacional'),
      pag(11, `${ATUAL}-10`, 300, 'Aluguel'),
      pag(12, `${ATUAL}-10`, 200, 'Compra de mercadorias'),
      pag(13, `${ATUAL}-10`, 500, 'Transferência entre contas'),
    ],
    saldos: [
      { id_banco_cad: 1, nome_banco_cad: 'Banco A', saldo: '1500.25', lixeira: 'Nao' },
      { id_banco_cad: 2, nome_banco_cad: 'Cofre', saldo: null, lixeira: 'Nao' },
    ],
  };

  before(async () => {
    srv = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/saldo-bancos' && saldoFalha) {
        res.writeHead(403, { 'content-type': 'application/json' });
        return res.end('{}');
      }
      const lista = { '/contas-receber': dados.receitas, '/contas-pagar': dados.despesas, '/saldo-bancos': dados.saldos }[url.pathname] || [{ id_banco: 1 }];
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 200, paging: { total: lista.length }, data: lista }));
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    process.env.VHSYS_API_URL = `http://127.0.0.1:${srv.address().port}`;
    P = await startPlatform();
    a = P.client();
    await a.post('/api/auth/signup', { name: 'Ana', company: 'Loja Painel', email: 'ana@painel.com', password: 'senhaforte1' });
    b = P.client();
    await b.post('/api/auth/signup', { name: 'Beto', company: 'Outra Painel', email: 'beto@painel.com', password: 'senhaforte1' });
  });
  after(async () => {
    await P.stop();
    srv.close();
    delete process.env.VHSYS_API_URL;
  });

  it('sem fonte, o painel não mostra número', async () => {
    const r = await a.get('/api/finance/painel');
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'sem_fonte');
    assert.equal(r.body.faturamento, undefined);
  });

  it('conectou o VHSYS: indicadores e gráficos com a origem', async () => {
    const ok = await a.post('/api/data-sources', { name: 'VHSYS', port: 'api', erp: 'vhsys', accessToken: 't', secretToken: 's' });
    assert.equal(ok.status, 201);
    fonte = ok.body.source;
    await P.drainJobs();
    const { org_id: orgId } = await P.db.get('SELECT org_id FROM data_sources WHERE id = $1', [fonte.id]);
    const ob = await P.db.get("INSERT INTO objectives (org_id, title, period_start, period_end) VALUES ($1, 'Vender mais', $2, $3) RETURNING id", [orgId, `${ATUAL}-01`, `${ATUAL}-28`]);
    await P.db.run("INSERT INTO goals (org_id, objective_id, title, kind, kpi_area, kpi_id, target) VALUES ($1, $2, 'Faturar 1.200', 'indicador', 'financeiro', 'faturamento', 1200)", [orgId, ob.id]);

    const p = (await a.get('/api/finance/painel')).body;
    assert.equal(p.status, 'ok');
    assert.equal(p.periodo, ATUAL);
    assert.equal(p.aberto, true);
    // Faturamento do mês contra o mesmo trecho do mês anterior.
    assert.equal(p.faturamento.valor, 1000);
    assert.equal(p.faturamento.origem.rotulo, 'Dado nativo');
    const base = (DIA >= 3 ? 800 : 0) + (DIA >= 25 ? 400 : 0);
    if (base) {
      assert.equal(p.faturamento.comparacao.valor, base);
      assert.equal(p.faturamento.comparacao.ateDia, DIA);
      assert.equal(p.faturamento.comparacao.variacao, variacaoPercentual(1000, base));
    }
    // Margem bruta: (1000 − 200) ÷ 1000.
    assert.deepEqual([p.margemBruta.valor, p.margemBruta.percentual], [800, 80]);
    // Caixa: saldo das contas bancárias, foto do dia.
    assert.equal(p.caixa.valor, 1500.25);
    assert.equal(p.caixa.origem.sistema, 'VHSYS');
    assert.ok(p.caixa.origem.em);
    // Inadimplência: R$ 400 vencidos em aberto.
    assert.equal(p.inadimplencia.valor, 400);
    const vencido = 1200 + (DIA > 5 ? 1000 : 0);
    assert.equal(p.inadimplencia.percentual, Math.round((400 / vencido) * 1000) / 10);
    // Série de 12 meses com a meta.
    assert.equal(p.serie.pontos.length, 12);
    assert.deepEqual(p.serie.pontos.at(-1), { periodo: ATUAL, faturamento: 1000, meta: 1200, metaTitulo: 'Faturar 1.200' });
    assert.equal(p.serie.pontos.at(-2).faturamento, 1200);
    assert.equal(p.serie.temMeta, true);
    // Despesas do mês, sem a transferência.
    assert.equal(p.despesas.total, 600);
    assert.deepEqual(
      p.despesas.linhas.map((x) => x.categoria),
      ['Aluguel', 'Compra de mercadorias', 'Simples Nacional'],
    );
  });

  it('saldo bancário fora do ar não derruba a leitura nem apaga o último caixa', async () => {
    saldoFalha = true;
    dados.receitas[0] = rec(1, `${ATUAL}-05`, 1100, { liquidado_rec: 'Sim' });
    const sinc = await import('../../server/erp-sync.js');
    await sinc.sincronizarFonte(fonte.id);
    const src = await P.db.get('SELECT sync_error FROM data_sources WHERE id = $1', [fonte.id]);
    assert.equal(src.sync_error, null);
    const p = (await a.get('/api/finance/painel')).body;
    assert.equal(p.faturamento.valor, 1100);
    assert.equal(p.caixa.valor, 1500.25);
    saldoFalha = false;
  });

  it('outra empresa não vê o painel desta', async () => {
    const r = (await b.get('/api/finance/painel')).body;
    assert.equal(r.status, 'sem_fonte');
    assert.equal(r.caixa, undefined);
  });
});
