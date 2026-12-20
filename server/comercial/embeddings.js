// Embeddings da base de conhecimento do Comercial IA (decisão D3: Voyage AI, com busca por palavra como reserva).
// Sem VOYAGE_API_KEY o módulo funciona só com palavras. A chave fica nas variáveis do servidor, nunca no banco ou log.
export const DIMENSOES = 1024;
const LOTE = 64;
const TIMEOUT_MS = 20_000;

export class EmbeddingError extends Error {}

const modelo = () => process.env.VOYAGE_MODEL || 'voyage-3.5';
const baseUrl = () => (process.env.VOYAGE_URL || 'https://api.voyageai.com').replace(/\/+$/, '');

export const embeddingsDisponiveis = () => Boolean(process.env.VOYAGE_API_KEY);

// tipo: 'documento' (trechos da base) ou 'consulta' (pergunta do contato). Devolve { modelo, vetores, tokens }.
export async function gerarEmbeddings(textos, tipo = 'documento') {
  const chave = process.env.VOYAGE_API_KEY;
  if (!chave) throw new EmbeddingError('Busca por significado desligada: falta a chave da Voyage AI no servidor.');
  const vetores = [];
  let tokens = 0;
  for (let i = 0; i < textos.length; i += LOTE) {
    const lote = textos.slice(i, i + LOTE).map((t) => String(t).slice(0, 16_000));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let res;
    try {
      res = await fetch(`${baseUrl()}/v1/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${chave}` },
        body: JSON.stringify({ input: lote, model: modelo(), input_type: tipo === 'consulta' ? 'query' : 'document', output_dimension: DIMENSOES }),
        signal: ctrl.signal,
      });
    } catch {
      throw new EmbeddingError('A Voyage AI não respondeu.');
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new EmbeddingError(`A Voyage AI recusou o pedido (${res.status}).`);
    const corpo = await res.json().catch(() => null);
    const dados = Array.isArray(corpo?.data) ? [...corpo.data].sort((a, b) => a.index - b.index) : [];
    if (dados.length !== lote.length || dados.some((d) => !Array.isArray(d.embedding) || d.embedding.length !== DIMENSOES || d.embedding.some((x) => typeof x !== 'number' || !Number.isFinite(x)))) {
      throw new EmbeddingError('A Voyage AI devolveu vetores em formato inesperado.');
    }
    vetores.push(...dados.map((d) => d.embedding));
    tokens += Number(corpo.usage?.total_tokens) || 0;
  }
  return { modelo: modelo(), vetores, tokens };
}

export const vetorSql = (v) => `[${v.map((x) => Number(x).toFixed(7)).join(',')}]`;
