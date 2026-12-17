// Leitura automática do ERP: conectou, o PENN puxa os últimos 12 meses e segue lendo todo dia, sem aprovação manual.
// Mês aberto (o corrente) atualiza direto; mês fechado que mudar no ERP vira pendência (RN-08).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startPlatform } from '../helpers.js';
import { periodosDaJanela, mesAberto, classificarContaErp, somarMeses } from '../../domain/erp.js';

const agora = new Date(Date.now() - 3 * 3600_000);
const ATUAL = `${agora.getUTCFullYear()}-${String(agora.getUTCMonth() + 1).padStart(2, '0')}`;
const ANTIGO = somarMeses(ATUAL, -3);
const MUITO_ANTIGO = somarMeses(ATUAL, -20); // fora da janela de 12 meses

const rec = (id, mes, valor, categoria = 'Vendas') => ({
  id_conta_rec: id,
  nome_conta: `Venda ${id}`,
  categoria_rec: categoria,
  centro_custos_rec: 'Loja',
  vencimento_rec: `${mes}-05`,
  valor_rec: String(valor),
  lixeira: 'Nao',
});
const pag = (id, mes, valor, categoria) => ({
  id_conta_pag: id,
  nome_conta: `Conta ${id}`,
  categoria_pag: categoria,
  centro_custos_pag: 'Loja',
  vencimento_pag: `${mes}-10`,
  valor_pag: String(valor),
  lixeira: 'Nao',
});

describe('ERP: domínio da leitura automática', () => {
  it('janela de 12 meses mais o corrente e mês aberto até o dia 10', () => {
    const j = periodosDaJanela(new Date('2026-12-16T12:00:00Z'));
    assert.equal(j.length, 13);
    assert.equal(j[0], '2025-12');
    assert.equal(j.at(-1), '2026-12');
    assert.equal(mesAberto('2026-12', new Date('2026-12-16T12:00:00Z')), true);
    assert.equal(mesAberto('2026-11', new Date('2026-12-09T12:00:00Z')), true);
    assert.equal(mesAberto('2026-11', new Date('2026-12-11T12:00:00Z')), false);
    assert.equal(mesAberto('2026-09', new Date('2026-12-05T12:00:00Z')), false);
  });
  it('classifica a conta pelo lado e pelo nome da categoria', () => {
    assert.equal(classificarContaErp('VHSYS · Receita · Vendas'), 'faturamento');
    assert.equal(classificarContaErp('VHSYS · Receita · Rendimentos de aplicação'), 'outras');
    assert.equal(classificarContaErp('VHSYS · Despesa · Simples Nacional'), 'impostos');
    assert.equal(classificarContaErp('VHSYS · Despesa · Taxas da maquininha'), 'taxas_cartao');
    assert.equal(classificarContaErp('VHSYS · Despesa · Compra de mercadorias'), 'cmv');
    assert.equal(classificarContaErp('VHSYS · Despesa · Transferência entre contas'), 'outras');
    assert.equal(classificarContaErp('VHSYS · Despesa · Aluguel'), 'custo_fixo');
  });
});

describe('ERP: VHSYS lido sozinho depois de conectar', () => {
  let P;
  let srv;
  let recusar = false;
  const dados = {
    receitas: [rec(1, ATUAL, 1000), rec(2, ANTIGO, 2000), rec(3, MUITO_ANTIGO, 9999)],
    despesas: [pag(10, ATUAL, 100, 'Simples Nacional'), pag(11, ANTIGO, 300, 'Aluguel')],
  };
  let a;
  let b;
  let fonte;
  let sinc;

  before(async () => {
    srv = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://x');
      if (recusar) {
        res.writeHead(403, { 'content-type': 'application/json' });
        return res.end('{}');
      }
      const lista = url.pathname === '/contas-receber' ? dados.receitas : url.pathname === '/contas-pagar' ? dados.despesas : [{ id_banco: 1 }];
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 200, paging: { total: lista.length }, data: lista }));
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    process.env.VHSYS_API_URL = `http://127.0.0.1:${srv.address().port}`;
    P = await startPlatform();
    sinc = await import('../../server/erp-sync.js');
    a = P.client();
    await a.post('/api/auth/signup', { name: 'Ana', company: 'Loja Auto', email: 'ana@auto.com', password: 'senhaforte1' });
    b = P.client();
    await b.post('/api/auth/signup', { name: 'Beto', company: 'Outra Auto', email: 'beto@auto.com', password: 'senhaforte1' });
  });
  after(async () => {
    await P.stop();
    srv.close();
    delete process.env.VHSYS_API_URL;
  });

  const kpis = async (c, period) => (await c.get(`/api/finance/kpis?period=${period}`)).body;
  const cargas = (period) => P.db.all('SELECT id, status FROM data_loads WHERE source_id = $1 AND period = $2 ORDER BY id', [fonte.id, period]);

  it('conectou: lê o histórico, classifica as contas e aprova sem ninguém pedir', async () => {
    const ok = await a.post('/api/data-sources', { name: 'VHSYS', port: 'api', erp: 'vhsys', accessToken: 't', secretToken: 's' });
    assert.equal(ok.status, 201);
    fonte = ok.body.source;
    await P.drainJobs();
    const src = (await a.get('/api/data-sources')).body.sources[0];
    assert.equal(src.status, 'aprovada');
    assert.ok(src.lastSyncAt);
    assert.equal(src.automatica, true);
    for (const period of [ATUAL, ANTIGO])
      assert.deepEqual(
        (await cargas(period)).map((x) => x.status),
        ['aprovada'],
        period,
      );
    assert.equal((await cargas(MUITO_ANTIGO)).length, 0, 'fora da janela de 12 meses');
    const k = await kpis(a, ANTIGO);
    assert.equal(k.status, 'ok');
    assert.equal(k.kpis.faturamento.valor, 2000);
    assert.equal(k.kpis.faturamento.origem.rotulo, 'Dado nativo');
    const imp = await P.db.get("SELECT category, auto FROM account_map WHERE account = 'VHSYS · Despesa · Simples Nacional'");
    assert.deepEqual(imp, { category: 'impostos', auto: true });
    // A outra empresa não vê nada disso.
    assert.equal((await kpis(b, ANTIGO)).status, 'sem_fonte');
    const log = await P.db.get("SELECT actor_type FROM audit_log WHERE action = 'leu o VHSYS' ORDER BY id DESC LIMIT 1");
    assert.equal(log.actor_type, 'sistema');
  });

  it('sem mudança no ERP, a leitura do dia não cria carga nova', async () => {
    await sinc.sincronizarFonte(fonte.id);
    assert.equal((await cargas(ATUAL)).length, 1);
    assert.equal((await cargas(ANTIGO)).length, 1);
  });

  it('mês aberto: o que mudou no ERP vale direto, com a diferença registrada', async () => {
    dados.receitas[0] = rec(1, ATUAL, 1500);
    await sinc.sincronizarFonte(fonte.id);
    assert.deepEqual(
      (await cargas(ATUAL)).map((x) => x.status),
      ['aprovada', 'aprovada'],
    );
    assert.equal((await kpis(a, ATUAL)).kpis.faturamento.valor, 1500);
    const d = await P.db.get("SELECT p.status, p.decision FROM data_pending p JOIN data_loads l ON l.id = p.load_id WHERE l.source_id = $1 AND l.period = $2 AND p.kind = 'diferenca'", [
      fonte.id,
      ATUAL,
    ]);
    assert.deepEqual(d, { status: 'decidida', decision: 'aceitar' });
  });

  it('mês fechado que mudou no ERP vira pendência e o valor anterior segue valendo (RN-08)', async () => {
    dados.receitas[1] = rec(2, ANTIGO, 2600);
    await sinc.sincronizarFonte(fonte.id);
    assert.deepEqual(
      (await cargas(ANTIGO)).map((x) => x.status),
      ['aprovada', 'pendente'],
    );
    assert.equal((await kpis(a, ANTIGO)).kpis.faturamento.valor, 2000);
    const pend = (await a.get('/api/data-pending')).body.pending;
    assert.equal(pend.length, 1);
    assert.equal(pend[0].kind, 'diferenca');
    // A leitura do dia seguinte, igual, não empilha outra carga.
    await sinc.sincronizarFonte(fonte.id);
    assert.equal((await cargas(ANTIGO)).length, 2);
    // Mudou de novo antes da decisão: a leitura nova toma o lugar da que esperava.
    dados.receitas[1] = rec(2, ANTIGO, 2700);
    await sinc.sincronizarFonte(fonte.id);
    assert.deepEqual(
      (await cargas(ANTIGO)).map((x) => x.status),
      ['aprovada', 'recusada', 'pendente'],
    );
  });

  it('a leitura roda sozinha uma vez por dia', async () => {
    assert.equal(await sinc.enfileirarLeiturasDoErp(), 0, 'já leu hoje');
    await P.db.run("UPDATE data_sources SET sync_attempt_at = now() - interval '2 days' WHERE id = $1", [fonte.id]);
    assert.equal(await sinc.enfileirarLeiturasDoErp(), 1);
    assert.equal(await sinc.enfileirarLeiturasDoErp(), 0, 'reservada: não enfileira duas vezes');
    await P.drainJobs();
  });

  it('token recusado pelo ERP aparece na Fundação e não derruba os números já aprovados', async () => {
    recusar = true;
    await P.db.run("UPDATE data_sources SET sync_attempt_at = now() - interval '2 days' WHERE id = $1", [fonte.id]);
    await sinc.enfileirarLeiturasDoErp();
    await P.drainJobs();
    const src = (await a.get('/api/data-sources')).body.sources[0];
    assert.match(src.syncError, /recusou os tokens/);
    assert.equal((await kpis(a, ANTIGO)).kpis.faturamento.valor, 2000);
    recusar = false;
    const r = await a.post(`/api/data-sources/${fonte.id}/sync`, {});
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await a.get('/api/data-sources')).body.sources[0].syncError, null);
  });

  it('outra empresa não dispara a leitura da fonte da primeira', async () => {
    assert.equal((await b.post(`/api/data-sources/${fonte.id}/sync`, {})).status, 404);
  });

  it('desconectar apaga os tokens, para a leitura diária, mantém o histórico e reconectar reaproveita a fonte', async () => {
    assert.equal((await b.post(`/api/data-sources/${fonte.id}/desconectar`)).status, 404, 'outra empresa não desconecta');
    const antes = await P.db.get('SELECT COUNT(*)::int AS n FROM data_loads WHERE source_id = $1', [fonte.id]);

    assert.equal((await a.post(`/api/data-sources/${fonte.id}/desconectar`)).status, 200);
    let src = (await a.get('/api/data-sources')).body.sources[0];
    assert.equal(src.connected, false);
    assert.equal(src.automatica, false);
    assert.equal(src.status, 'pendente');
    const row = await P.db.get('SELECT credentials_enc FROM data_sources WHERE id = $1', [fonte.id]);
    assert.equal(row.credentials_enc, null, 'tokens apagados do cofre');
    assert.equal((await a.post(`/api/data-sources/${fonte.id}/desconectar`)).status, 400, 'já desconectado');
    assert.equal((await kpis(a, ANTIGO)).status, 'sem_fonte', 'sem ERP conectado, sem número');

    // A leitura do dia não roda sem tokens; o histórico continua lá.
    await P.db.run("UPDATE data_sources SET sync_attempt_at = now() - interval '2 days' WHERE id = $1", [fonte.id]);
    await sinc.enfileirarLeiturasDoErp();
    await P.drainJobs();
    const depois = await P.db.get('SELECT COUNT(*)::int AS n FROM data_loads WHERE source_id = $1', [fonte.id]);
    assert.equal(depois.n, antes.n);
    assert.ok((await cargas(ANTIGO)).some((x) => x.status === 'aprovada'), 'histórico aprovado continua');
    assert.ok(await P.db.get("SELECT id FROM audit_log WHERE action = 'desconectou o ERP VHSYS'"));
    assert.equal((await a.get('/api/fundacao/status')).body.erp, null, 'Passos: nenhum ERP conectado');

    // Reconectar: mesma fonte, a leitura aprova de novo e os números voltam.
    const r = await a.post('/api/data-sources', { name: 'VHSYS', port: 'api', erp: 'vhsys', accessToken: 't', secretToken: 's' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.source.id, fonte.id);
    await P.drainJobs();
    assert.equal((await a.get('/api/data-sources')).body.sources.filter((x) => x.port === 'api').length, 1);
    src = (await a.get('/api/data-sources')).body.sources[0];
    assert.equal(src.status, 'aprovada');
    assert.equal((await kpis(a, ANTIGO)).kpis.faturamento.valor, 2000);
    assert.equal((await a.get('/api/fundacao/status')).body.erp.sistema, 'VHSYS');
  });
});
