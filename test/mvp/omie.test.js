// Omie (preparado, desligado até a liberação): conversão do ListarMovimentos, rateio por categoria e
// departamento, renovação do token pelo refresh token e leitura do mês como carga.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startPlatform } from '../helpers.js';
import { omieParaLancamentos, mesOmie, erpLiberado } from '../../domain/erp.js';

const MOV = [
  {
    detalhes: { nCodTitulo: 11, cNatureza: 'R', cStatus: 'RECEBIDO', dDtVenc: '05/11/2026', dDtPagamento: '06/11/2026', nValorTitulo: 1000, cCodCateg: '1.01.01', cNumTitulo: 'NF 10' },
    resumo: { nValPago: 1000 },
    departamentos: [
      { cCodDepartamento: 'D1', nDistrPercentual: 60 },
      { cCodDepartamento: 'D2', nDistrPercentual: 40 },
    ],
  },
  { detalhes: { nCodTitulo: 12, cNatureza: 'P', cStatus: 'AVENCER', dDtVenc: '20/11/2026', nValorTitulo: 300, cCodCateg: '2.01.01' }, resumo: { nValPago: 0 } },
  { detalhes: { nCodTitulo: 13, cNatureza: 'R', cStatus: 'CANCELADO', dDtVenc: '21/11/2026', nValorTitulo: 999 }, resumo: {} },
];
const CAT = { '1.01.01': 'Vendas', '2.01.01': 'Aluguel' };
const DEP = { D1: 'Loja', D2: 'Online' };

describe('Omie: conversão (domínio)', () => {
  it('competência reparte por departamento e ignora cancelado', () => {
    const { lancamentos, ignorados } = omieParaLancamentos({ movimentos: MOV, categorias: CAT, departamentos: DEP });
    assert.deepEqual(
      lancamentos.map((x) => [x.data, x.conta, x.centroCusto, x.valor]),
      [
        ['2026-11-05', 'Omie · Receita · 1.01.01 Vendas', 'Loja', 600],
        ['2026-11-05', 'Omie · Receita · 1.01.01 Vendas', 'Online', 400],
        ['2026-11-20', 'Omie · Despesa · 2.01.01 Aluguel', 'Geral', 300],
      ],
    );
    assert.equal(ignorados[0].motivo, 'cancelado');
  });
  it('caixa usa data e valor pagos; mês no formato do Omie', () => {
    const { lancamentos } = omieParaLancamentos({ movimentos: MOV, categorias: CAT, departamentos: DEP, regime: 'caixa' });
    assert.equal(lancamentos.reduce((t, x) => t + x.valor, 0), 1000);
    assert.deepEqual(mesOmie('2026-11'), { de: '01/11/2026', ate: '30/11/2026' });
  });
  it('fica desligado até entrar na lista liberada', () => {
    assert.equal(erpLiberado('omie', ''), false);
    assert.equal(erpLiberado('omie', 'omie'), true);
    assert.equal(erpLiberado('sap', 'sap'), false, 'sem campos, não liga');
  });
});

describe('Omie pela API do PENN', () => {
  let P;
  let srv;
  const chamadas = [];
  before(async () => {
    let token = 'ainda-nao-renovado'; // o token enviado ('velho') já venceu no servidor
    srv = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const j = body ? JSON.parse(body) : {};
        const send = (status, obj) => {
          res.writeHead(status, { 'content-type': 'application/json' });
          res.end(JSON.stringify(obj));
        };
        chamadas.push({ path: req.url, call: j.call, auth: req.headers.authorization, param: j.param?.[0] });
        if (req.url === '/portal/apps/HASH1/refresh-token/') {
          if (j.refresh_token !== 'ref-1') return send(403, { message: 'revogado' });
          token = 'novo';
          return send(200, { token: 'novo', refresh_token: 'ref-2' });
        }
        if (req.headers.authorization !== `Bearer ${token}`) return send(401, { faultstring: 'token vencido' });
        if (j.call === 'ListarCategorias') return send(200, { pagina: 1, total_de_paginas: 1, categoria_cadastro: Object.entries(CAT).map(([codigo, descricao]) => ({ codigo, descricao })) });
        if (j.call === 'ListarDepartamentos') return send(500, { faultstring: 'ERROR: Não existem registros para a página [1]!' });
        if (j.call === 'ListarMovimentos') return send(200, { nPagina: 1, nTotPaginas: 1, movimentos: MOV });
        send(500, { faultstring: 'chamada desconhecida' });
      });
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${srv.address().port}`;
    process.env.OMIE_API_URL = `${base}/v1`;
    process.env.OMIE_PORTAL_URL = `${base}/portal`;
    P = await startPlatform();
  });
  after(async () => {
    await P.stop();
    srv.close();
    delete process.env.OMIE_API_URL;
    delete process.env.OMIE_PORTAL_URL;
    delete process.env.PENN_ERPS_LIBERADOS;
  });

  it('desligado recusa; liberado conecta, renova o token, grava o par novo e lê o mês', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Olga', company: 'Loja Omie', email: 'olga@omie.com', password: 'senhaforte1' });
    const cred = { name: 'Omie', port: 'api', erp: 'omie', appHash: 'HASH1', token: 'velho', refreshToken: 'ref-1' };
    assert.equal((await a.post('/api/data-sources', cred)).status, 400, 'Omie ainda em breve');
    assert.equal((await a.get('/api/data-model')).body.erps.omie.pronto, false);

    process.env.PENN_ERPS_LIBERADOS = 'omie';
    const ok = await a.post('/api/data-sources', cred);
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.ok(chamadas.some((c) => c.path.endsWith('/refresh-token/')), 'token vencido foi renovado');
    const { decrypt } = await import('../../server/crypto.js');
    const salvo = decrypt((await P.db.get('SELECT credentials_enc FROM data_sources WHERE id = $1', [ok.body.source.id])).credentials_enc);
    assert.equal(salvo.token, 'novo');
    assert.equal(salvo.refreshToken, 'ref-2');
    assert.ok(!JSON.stringify((await a.get('/api/data-sources')).body).includes('ref-2'), 'segredo não volta');

    const sync = await a.post(`/api/data-sources/${ok.body.source.id}/sync`, { period: '2026-11' });
    assert.equal(sync.status, 201, JSON.stringify(sync.body));
    assert.equal(sync.body.load.computedTotal, 1300);
    const mf = chamadas.find((c) => c.call === 'ListarMovimentos');
    assert.equal(mf.param.dDtVencDe, '01/11/2026');
    assert.equal(mf.param.dDtVencAte, '30/11/2026');
    assert.equal(mf.param.nRegPorPagina, 50);
    assert.equal(mf.param.cExibirDepartamentos, 'S');
  });
});
