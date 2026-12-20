// Gestor Comercial IA, fase 3.2: vetores (Voyage, aqui falsa) e busca híbrida com filtro de empresa e de aprovação.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startPlatform } from './helpers.js';
import { prepararEmpresa } from './comercial-helpers.js';

// Voyage falsa: cada palavra cai numa dimensão (sinônimos na mesma), vetor normalizado. Conta as chamadas.
const SINONIMOS = { envio: 'entreg', enviar: 'entreg', frete: 'entreg', entrega: 'entreg', entregam: 'entreg', entregamos: 'entreg', parcelar: 'pagam', parcela: 'pagam', cartao: 'pagam', pix: 'pagam', pagamento: 'pagam' };
const PARADAS = new Set(['o', 'a', 'de', 'do', 'da', 'em', 'e', 'que', 'para', 'com', 'os', 'as', 'um', 'uma', 'voces', 'qual', 'quanto', 'como', 'no', 'na', 'e', 'pergunta', 'resposta', 'ate', 'ser', 'pode', 'posso']);
function vetorFalso(texto) {
  const v = new Array(1024).fill(0);
  const palavras = texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]+/g) || [];
  for (const p of palavras) {
    if (PARADAS.has(p)) continue;
    const chave = SINONIMOS[p] || p.slice(0, 5);
    let h = 0;
    for (const ch of chave) h = (h * 31 + ch.charCodeAt(0)) % 1024;
    v[h] += 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

describe('Comercial IA: busca na base de conhecimento', () => {
  let P;
  let A;
  let B;
  let voyage;
  const chamadas = [];
  let falhar = false;

  const incluir = async (E, corpo, aprovar = true) => {
    const r = await E.c.post('/api/comercial/conhecimento', corpo);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    if (aprovar) assert.equal((await E.c.post(`/api/comercial/conhecimento/${r.body.documento.id}/aprovar`, { confirmarAlertas: true })).status, 200);
    return r.body.documento.id;
  };
  const buscar = async (E, pergunta) => {
    const r = await E.c.post('/api/comercial/conhecimento/buscar', { pergunta });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };

  before(async () => {
    voyage = http.createServer((req, res) => {
      let corpo = '';
      req.on('data', (c) => (corpo += c));
      req.on('end', () => {
        const b = JSON.parse(corpo);
        chamadas.push({ auth: req.headers.authorization, tipo: b.input_type, n: b.input.length, modelo: b.model, dim: b.output_dimension });
        if (falhar) {
          res.writeHead(500);
          return res.end('{}');
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: b.input.map((t, index) => ({ index, embedding: vetorFalso(t) })), usage: { total_tokens: b.input.join(' ').split(/\s+/).length } }));
      });
    });
    await new Promise((r) => voyage.listen(0, '127.0.0.1', r));
    P = await startPlatform();
    A = await prepararEmpresa(P, { email: 'dona@a.test', empresa: 'Loja A' });
    B = await prepararEmpresa(P, { email: 'dona@b.test', empresa: 'Loja B' });
  });
  after(async () => {
    delete process.env.VOYAGE_API_KEY;
    delete process.env.VOYAGE_URL;
    voyage.close();
    await P.stop();
  });

  it('sem chave da Voyage: só palavras, só aprovado, sem fila de vetores', async () => {
    await incluir(A, { tipo: 'faq', pergunta: 'Vocês entregam em Campinas?', resposta: 'Sim, a entrega em Campinas leva até 5 dias úteis.' });
    await incluir(A, { tipo: 'faq', pergunta: 'Qual o horário da loja?', resposta: 'Das 9h às 18h, de segunda a sábado.' }, false); // rascunho
    assert.equal((await P.db.get("SELECT COUNT(*)::int AS n FROM jobs WHERE kind = 'comercial_kb_indexar'")).n, 0);
    const r = await buscar(A, 'Qual o prazo de entrega para campinas?');
    assert.equal(r.modo, 'palavra');
    assert.equal(r.evidencia, true);
    assert.match(r.resultados[0].texto, /Campinas/);
    assert.equal(r.resultados[0].posPalavra, 1);
    const rascunho = await buscar(A, 'horário da loja');
    assert.equal(rascunho.resultados.length, 0); // rascunho não aparece
    assert.equal(rascunho.evidencia, false);
    assert.equal((await A.c.get('/api/comercial/conhecimento')).body.busca.significado, false);
    assert.equal((await A.c.post('/api/comercial/conhecimento/reindexar', {})).status, 409);
  });

  it('com chave: a fila gera os vetores uma vez só e registra o uso', async () => {
    process.env.VOYAGE_API_KEY = 'chave-falsa';
    process.env.VOYAGE_URL = `http://127.0.0.1:${voyage.address().port}`;
    assert.equal((await A.c.get('/api/comercial/conhecimento')).body.busca.significado, true);
    // Documento antigo (sem vetor) entra pela reindexação.
    const re = await A.c.post('/api/comercial/conhecimento/reindexar', {});
    assert.equal(re.status, 200);
    assert.equal(re.body.documentos, 2);
    await incluir(A, { tipo: 'texto', titulo: 'Pagamento', texto: 'Aceitamos PIX e cartão de crédito em até 10 vezes sem juros.' });
    await P.drainJobs();
    assert.equal((await P.db.get('SELECT COUNT(*)::int AS n FROM com_kb_trechos WHERE org_id = $1 AND embedding IS NULL', [A.orgId])).n, 0);
    assert.ok(chamadas.every((c) => c.auth === 'Bearer chave-falsa' && c.tipo === 'document' && c.dim === 1024 && c.modelo === 'voyage-3.5'));
    const antes = chamadas.length;
    await P.db.run("INSERT INTO jobs (kind, payload) SELECT 'comercial_kb_indexar', jsonb_build_object('orgId', org_id, 'documentoId', id, 'versao', versao) FROM com_kb_documentos WHERE org_id = $1", [A.orgId]);
    await P.drainJobs();
    assert.equal(chamadas.length, antes); // nada a refazer
    assert.ok((await P.db.get("SELECT COUNT(*)::int AS n FROM com_kb_documentos WHERE org_id = $1 AND indexado_em IS NOT NULL", [A.orgId])).n >= 3);
    const uso = await P.db.get("SELECT COUNT(*)::int AS n, SUM(quantidade)::int AS tokens FROM com_usage_events WHERE org_id = $1 AND tipo = 'embedding'", [A.orgId]);
    assert.ok(uso.n >= 2 && uso.tokens > 0);
  });

  it('busca por significado acha a resposta sem palavra em comum', async () => {
    const r = await buscar(A, 'Posso parcelar?');
    assert.equal(r.modo, 'hibrida');
    assert.equal(r.evidencia, true);
    assert.match(r.resultados[0].texto, /PIX e cartão/);
    assert.equal(r.resultados[0].posPalavra, null);
    assert.ok(r.resultados[0].similaridade >= 0.5);
    assert.equal(chamadas.at(-1).tipo, 'query');
    const nada = await buscar(A, 'Vocês consertam bicicleta?');
    assert.equal(nada.evidencia, false);
  });

  it('isolamento: a busca de uma empresa nunca devolve trecho de outra', async () => {
    await incluir(B, { tipo: 'faq', pergunta: 'Fazem entrega em Campinas?', resposta: 'Loja B: entregamos em Campinas no mesmo dia.' });
    await P.drainJobs();
    const a = await buscar(A, 'entrega em Campinas');
    assert.ok(a.resultados.length > 0);
    assert.ok(a.resultados.every((x) => !/Loja B/.test(x.texto)));
    const b = await buscar(B, 'Aceitam PIX e cartão?');
    assert.ok(b.resultados.every((x) => !/10 vezes/.test(x.texto)));
    const docsA = new Set((await P.db.all('SELECT id FROM com_kb_documentos WHERE org_id = $1', [A.orgId])).map((d) => d.id));
    assert.ok(a.resultados.every((x) => docsA.has(x.documentoId)));
  });

  it('edição gera versão nova e vetores novos; job da versão antiga não grava', async () => {
    const id = (await P.db.get("SELECT id FROM com_kb_documentos WHERE org_id = $1 AND titulo = 'Pagamento'", [A.orgId])).id;
    assert.equal((await A.c.patch(`/api/comercial/conhecimento/${id}`, { texto: 'Aceitamos PIX, boleto e cartão de crédito em até 12 vezes.' })).status, 200);
    await P.db.run("INSERT INTO jobs (kind, payload) VALUES ('comercial_kb_indexar', $1)", [JSON.stringify({ orgId: A.orgId, documentoId: id, versao: 1 })]);
    await P.drainJobs();
    const tr = await P.db.get('SELECT texto, embedding IS NOT NULL AS tem FROM com_kb_trechos WHERE documento_id = $1', [id]);
    assert.match(tr.texto, /12 vezes/);
    assert.equal(tr.tem, true);
    // Rascunho (após edição) sai da busca até nova aprovação.
    assert.ok((await buscar(A, 'Posso parcelar?')).resultados.every((x) => x.documentoId !== id));
  });

  it('Voyage fora do ar: a busca cai para palavras e avisa; a indexação fica para a nova tentativa', async () => {
    falhar = true;
    const r = await buscar(A, 'entrega em Campinas');
    assert.equal(r.modo, 'palavra');
    assert.match(r.aviso, /significado falhou/);
    assert.ok(r.resultados.length > 0);
    await incluir(A, { tipo: 'faq', pergunta: 'Tem loja física?', resposta: 'Sim, na Rua das Flores, 100.' });
    await P.drainJobs();
    const job = await P.db.get("SELECT status, last_error FROM jobs WHERE kind = 'comercial_kb_indexar' ORDER BY id DESC LIMIT 1");
    assert.notEqual(job.status, 'concluido');
    assert.doesNotMatch(String(job.last_error), /chave-falsa/); // segredo fora do log
    falhar = false;
  });
});
