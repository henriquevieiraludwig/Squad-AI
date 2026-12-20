// Busca na base de conhecimento do Comercial IA: palavras (tsvector em português, sem acento) e significado
// (pgvector), combinadas por RRF. Toda consulta filtra a empresa e o status aprovado na própria SQL, além do
// isolamento por linha de comOrg. Indexação dos trechos (vetores) feita pela fila, sem duplicar.
import { comOrg, registrarUso } from './banco.js';
import { gerarEmbeddings, embeddingsDisponiveis, vetorSql, EmbeddingError } from './embeddings.js';
import { normalizarBusca, chaveDaPergunta, mascararDadosPessoais } from '../../domain/conhecimento.js';
import { limparTextoEntrada } from '../../domain/comercial.js';

const RRF_K = 60;
const CANDIDATOS = 20;
// Similaridade mínima para um trecho contar como evidência quando não há palavra em comum. Ajustada pela avaliação.
export const LIMIAR_SIMILARIDADE = 0.5;
// Abaixo disto o trecho nem entra na lista (só ruído).
const PISO_SIMILARIDADE = 0.25;
// Por palavras, o trecho conta como evidência se cobre ao menos metade dos termos da pergunta.
export const COBERTURA_MINIMA = 0.5;

let temVetor = null;
export async function colunaVetor(t) {
  if (temVetor === null) {
    const r = await t.get("SELECT 1 AS ok FROM information_schema.columns WHERE table_name = 'com_kb_trechos' AND column_name = 'embedding'");
    temVetor = Boolean(r);
  }
  return temVetor;
}

// Preenche os vetores que faltam de um documento (idempotente: só os nulos; versão antiga é ignorada).
export async function indexarDocumento(orgId, documentoId, versao) {
  if (!embeddingsDisponiveis()) return { pulado: 'sem_chave' };
  const pendentes = await comOrg(orgId, async (t) => {
    if (!(await colunaVetor(t))) return null;
    const d = await t.get('SELECT id, versao FROM com_kb_documentos WHERE id = $1', [documentoId]);
    if (!d || (versao && d.versao !== versao)) return [];
    return t.all('SELECT id, texto, secao FROM com_kb_trechos WHERE documento_id = $1 AND embedding IS NULL ORDER BY ordem', [documentoId]);
  });
  if (pendentes === null) return { pulado: 'sem_pgvector' };
  if (!pendentes.length) return { indexados: 0 };
  const { modelo, vetores, tokens } = await gerarEmbeddings(pendentes.map((p) => (p.secao ? `${p.secao}\n${p.texto}` : p.texto)), 'documento');
  return comOrg(orgId, async (t) => {
    const d = await t.get('SELECT versao FROM com_kb_documentos WHERE id = $1', [documentoId]);
    if (!d || (versao && d.versao !== versao)) return { indexados: 0 };
    let n = 0;
    for (let i = 0; i < pendentes.length; i++) {
      const r = await t.run('UPDATE com_kb_trechos SET embedding = $2::vector, embedding_modelo = $3 WHERE id = $1 AND embedding IS NULL', [pendentes[i].id, vetorSql(vetores[i]), modelo]);
      n += r?.count ?? 0;
    }
    const falta = await t.get('SELECT COUNT(*)::int AS n FROM com_kb_trechos WHERE documento_id = $1 AND embedding IS NULL', [documentoId]);
    if (!falta.n) await t.run('UPDATE com_kb_documentos SET indexado_em = now() WHERE id = $1', [documentoId]);
    await registrarUso(t, orgId, 'embedding', { quantidade: tokens, referencia: `kb:${documentoId}` });
    return { indexados: n };
  });
}

// Busca híbrida. Devolve os trechos aprovados mais relevantes e se há evidência suficiente para responder.
export async function buscarConhecimento(orgId, pergunta, { limite = 5, lacuna = null } = {}) {
  const consulta = normalizarBusca(pergunta).slice(0, 1000).trim();
  if (!consulta) return { modo: 'palavra', resultados: [], evidencia: false };
  let vetor = null;
  let modo = 'palavra';
  let aviso = null;
  const vetorial = embeddingsDisponiveis() && (await comOrg(orgId, (t) => colunaVetor(t)));
  if (vetorial) {
    try {
      const e = await gerarEmbeddings([pergunta], 'consulta');
      vetor = e.vetores[0];
      modo = 'hibrida';
      await comOrg(orgId, (t) => registrarUso(t, orgId, 'embedding', { quantidade: e.tokens, referencia: 'busca' }));
    } catch (err) {
      if (!(err instanceof EmbeddingError)) throw err;
      aviso = 'A busca por significado falhou; resultado só por palavras.';
    }
  }
  return comOrg(orgId, async (t) => {
    const porPalavra = await t.all(
      `WITH q AS (SELECT to_tsquery('portuguese', NULLIF(replace(plainto_tsquery('portuguese', $2)::text, '&', '|'), '')) AS q)
       SELECT tr.id, ts_rank_cd(tr.tsv, q.q) AS nota, tsvector_to_array(tr.tsv) AS lexemas
         FROM com_kb_trechos tr JOIN com_kb_documentos d ON d.id = tr.documento_id AND d.org_id = tr.org_id, q
        WHERE tr.org_id = $1 AND d.status = 'aprovado' AND tr.tsv @@ q.q
        ORDER BY nota DESC, tr.id LIMIT ${CANDIDATOS}`,
      [orgId, consulta],
    );
    const porSentido = vetor
      ? await t.all(
          `SELECT tr.id, 1 - (tr.embedding <=> $2::vector) AS sim
             FROM com_kb_trechos tr JOIN com_kb_documentos d ON d.id = tr.documento_id AND d.org_id = tr.org_id
            WHERE tr.org_id = $1 AND d.status = 'aprovado' AND tr.embedding IS NOT NULL
            ORDER BY tr.embedding <=> $2::vector, tr.id LIMIT ${CANDIDATOS}`,
          [orgId, vetorSql(vetor)],
        )
      : [];
    const termos = (await t.get("SELECT tsvector_to_array(to_tsvector('portuguese', $1)) AS l", [consulta])).l || [];
    const cobertura = new Map(porPalavra.map((r) => [r.id, termos.length ? termos.filter((x) => r.lexemas.includes(x)).length / termos.length : 0]));
    const placar = new Map();
    const somar = (lista, campo) =>
      lista.forEach((r, i) => {
        const p = placar.get(r.id) || { id: r.id, rrf: 0, posPalavra: null, posSentido: null, similaridade: null };
        p.rrf += 1 / (RRF_K + i + 1);
        if (campo === 'palavra') p.posPalavra = i + 1;
        else {
          p.posSentido = i + 1;
          p.similaridade = Number(r.sim);
        }
        placar.set(r.id, p);
      });
    somar(porPalavra, 'palavra');
    somar(porSentido.filter((r) => Number(r.sim) >= PISO_SIMILARIDADE), 'sentido');
    const top = [...placar.values()].sort((a, b) => b.rrf - a.rrf || a.id - b.id).slice(0, Math.min(Math.max(1, limite), 20));
    const ids = top.map((p) => p.id);
    const linhas = ids.length
      ? await t.all(
          `SELECT tr.id, tr.documento_id, tr.ordem, tr.secao, tr.texto, d.titulo, d.tipo, d.origem
             FROM com_kb_trechos tr JOIN com_kb_documentos d ON d.id = tr.documento_id AND d.org_id = tr.org_id
            WHERE tr.org_id = $1 AND d.status = 'aprovado' AND tr.id = ANY($2::int[])`,
          [orgId, ids],
        )
      : [];
    const porId = new Map(linhas.map((l) => [l.id, l]));
    const resultados = top
      .filter((p) => porId.has(p.id))
      .map((p) => {
        const l = porId.get(p.id);
        return { trechoId: l.id, documentoId: l.documento_id, titulo: l.titulo, tipo: l.tipo, origem: l.origem, secao: l.secao, ordem: l.ordem, texto: l.texto, pontuacao: Number(p.rrf.toFixed(5)), cobertura: cobertura.has(p.id) ? Number(cobertura.get(p.id).toFixed(2)) : null, posPalavra: p.posPalavra, posSentido: p.posSentido, similaridade: p.similaridade === null ? null : Number(p.similaridade.toFixed(4)) };
      });
    const melhorSim = Math.max(0, ...porSentido.map((r) => Number(r.sim)));
    const melhorCobertura = Math.max(0, ...cobertura.values());
    const evidencia = melhorCobertura >= COBERTURA_MINIMA || melhorSim >= LIMIAR_SIMILARIDADE;
    const lacunaId = !evidencia && lacuna ? await registrarLacuna(t, orgId, pergunta, lacuna) : null;
    return { modo, aviso, resultados, evidencia, lacunaId };
  });
}

// Pergunta sem evidência na base vira lacuna (uma por pergunta, contando as repetições). Reabre se foi ignorada antes.
export async function registrarLacuna(t, orgId, pergunta, { origem = 'teste', conversaId = null } = {}) {
  const texto = mascararDadosPessoais(limparTextoEntrada(pergunta, 500));
  const chave = chaveDaPergunta(texto);
  if (!chave) return null;
  const r = await t.get(
    `INSERT INTO com_kb_lacunas (org_id, chave, pergunta, origem, conversa_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (org_id, chave) DO UPDATE SET ocorrencias = com_kb_lacunas.ocorrencias + 1, ultima_em = now(),
       origem = CASE WHEN EXCLUDED.origem = 'conversa' THEN 'conversa' ELSE com_kb_lacunas.origem END,
       conversa_id = COALESCE(EXCLUDED.conversa_id, com_kb_lacunas.conversa_id),
       status = CASE WHEN com_kb_lacunas.status = 'ignorada' THEN 'aberta' ELSE com_kb_lacunas.status END
     RETURNING id`,
    [orgId, chave, texto, origem === 'conversa' ? 'conversa' : 'teste', conversaId],
  );
  return r.id;
}
