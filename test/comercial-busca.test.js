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

  it('lacunas: pergunta sem evidência vira lacuna (sem dado pessoal), conta repetição e resolve com FAQ em rascunho', async () => {
    const r = await buscar(A, 'Vocês consertam bicicleta? Meu zap é 11 98765-4321');
    assert.equal(r.evidencia, false);
    assert.ok(r.lacunaId);
    await buscar(A, 'voces consertam bicicleta? meu zap e 11 98765-4321');
    assert.equal((await buscar(A, 'entrega em Campinas')).lacunaId, null); // com evidência não vira lacuna
    const lista = await A.c.get('/api/comercial/conhecimento/lacunas');
    const l = lista.body.lacunas.find((x) => /zap/.test(x.pergunta));
    assert.ok(l);
    assert.ok(lista.body.lacunas.some((x) => x.pergunta === 'horário da loja')); // rascunho não responde: lacuna
    assert.equal(l.ocorrencias, 2);
    assert.doesNotMatch(l.pergunta, /98765/);
    assert.ok((await B.c.get('/api/comercial/conhecimento/lacunas')).body.lacunas.every((x) => x.id !== l.id && !/zap/.test(x.pergunta)));
    assert.equal((await B.c.post(`/api/comercial/conhecimento/lacunas/${l.id}`, { resposta: 'x' })).status, 404);
    const res = await A.c.post(`/api/comercial/conhecimento/lacunas/${l.id}`, { pergunta: 'Vocês consertam bicicleta?', resposta: 'Não, só vendemos móveis.' });
    assert.equal(res.status, 201);
    assert.equal(res.body.documento.status, 'rascunho');
    assert.equal((await A.c.post(`/api/comercial/conhecimento/lacunas/${l.id}`, { ignorar: true })).status, 409);
    const resolvidas = (await A.c.get('/api/comercial/conhecimento/lacunas?status=resolvida')).body.lacunas;
    assert.equal(resolvidas[0].documentoStatus, 'rascunho');
    await A.c.post(`/api/comercial/conhecimento/${res.body.documento.id}/aprovar`, {});
    await P.drainJobs();
    assert.equal((await buscar(A, 'Vocês consertam bicicleta?')).evidencia, true);
    // Ignorada volta a abrir se a pergunta se repetir.
    await buscar(A, 'Fazem instalação de ar-condicionado?');
    const nova = (await A.c.get('/api/comercial/conhecimento/lacunas')).body.lacunas.find((x) => /instala/.test(x.pergunta));
    assert.equal((await A.c.post(`/api/comercial/conhecimento/lacunas/${nova.id}`, { ignorar: true })).status, 200);
    await buscar(A, 'Fazem instalação de ar condicionado?');
    assert.ok((await A.c.get('/api/comercial/conhecimento/lacunas')).body.lacunas.some((x) => x.id === nova.id));
  });

  it('avaliação: casos com resposta esperada e sem resposta; resultado gravado e auditado; sem lacuna nova', async () => {
    assert.equal((await A.c.post('/api/comercial/conhecimento/avaliacao/executar', {})).status, 400);
    const pag = (await P.db.get("SELECT id FROM com_kb_documentos WHERE org_id = $1 AND titulo = 'Pagamento'", [A.orgId])).id;
    await A.c.post(`/api/comercial/conhecimento/${pag}/aprovar`, {});
    await P.drainJobs();
    assert.equal((await A.c.post('/api/comercial/conhecimento/avaliacao/casos', { pergunta: 'Qual o prazo de entrega em Campinas?', trechoEsperado: 'Campinas leva até 5 dias' })).status, 201);
    assert.equal((await A.c.post('/api/comercial/conhecimento/avaliacao/casos', { pergunta: 'Posso parcelar?', documentoId: pag })).status, 201);
    assert.equal((await A.c.post('/api/comercial/conhecimento/avaliacao/casos', { pergunta: 'Vocês fazem tatuagem?', semResposta: true })).status, 201);
    assert.equal((await A.c.post('/api/comercial/conhecimento/avaliacao/casos', { pergunta: 'Sem gabarito' })).status, 400);
    const docB = (await P.db.get('SELECT id FROM com_kb_documentos WHERE org_id = $1 LIMIT 1', [B.orgId])).id;
    assert.equal((await A.c.post('/api/comercial/conhecimento/avaliacao/casos', { pergunta: 'x?', documentoId: docB })).status, 400);
    const lacunasAntes = (await P.db.get('SELECT COUNT(*)::int AS n FROM com_kb_lacunas WHERE org_id = $1', [A.orgId])).n;
    const r = await A.c.post('/api/comercial/conhecimento/avaliacao/executar', {});
    assert.equal(r.status, 201);
    const a = r.body.avaliacao;
    assert.equal(a.modo, 'hibrida');
    assert.equal(a.total, 3);
    assert.equal(a.acertosTop1, 2);
    assert.equal(a.mrr, 1);
    assert.equal(a.evidenciaCerta, 3);
    assert.equal((await P.db.get('SELECT COUNT(*)::int AS n FROM com_kb_lacunas WHERE org_id = $1', [A.orgId])).n, lacunasAntes);
    const g = await A.c.get('/api/comercial/conhecimento/avaliacao');
    assert.equal(g.body.casos.length, 3);
    assert.equal(g.body.rodadas[0].acertosTop3, 2);
    assert.equal(g.body.rodadas[0].executadaPor, 'Dona');
    assert.equal((await B.c.get('/api/comercial/conhecimento/avaliacao')).body.rodadas.length, 0);
    assert.equal((await P.db.get("SELECT COUNT(*)::int AS n FROM audit_log WHERE org_id = $1 AND action = 'comercial.kb_avaliacao'", [A.orgId])).n, 1);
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
