// Cliente da API v2 da Zernio (https://docs.zernio.com). Único ponto do sistema que fala com a Zernio.
// A chave vem só do ambiente do servidor (ZERNIO_API_KEY): nunca vai para o navegador, para o prompt dos gestores,
// para o banco ou para o log. O log registra método, caminho, status, código do erro e tempo, nada mais.
import { randomUUID, createHmac, timingSafeEqual } from 'node:crypto';

const BASE_PADRAO = 'https://api.zernio.com/v2';
const TIMEOUT_MS = 20_000;
const TENTATIVAS = 3;

export class ZernioError extends Error {
  constructor(message, { status = 502, code = 'zernio_erro', retryAfter = null, detalhes = null } = {}) {
    super(message);
    this.name = 'ZernioError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
    this.detalhes = detalhes;
  }
}

export const zernioConfigurada = () => Boolean(process.env.ZERNIO_API_KEY);
const base = () => String(process.env.ZERNIO_API_URL || BASE_PADRAO).replace(/\/+$/, '');

// Tira do texto qualquer coisa com cara de chave (sk_..., Bearer ...), por garantia: mensagens da Zernio vão para a tela.
export const semSegredo = (t) =>
  String(t ?? '')
    .replace(/Bearer\s+[\w.-]+/gi, 'Bearer ***')
    .replace(/\b(sk|whsec)_[\w-]+/g, '$1_***')
    .slice(0, 500);

const MENSAGENS = {
  401: 'A chave da Zernio foi recusada. Confira ZERNIO_API_KEY no servidor.',
  403: 'A chave da Zernio não tem acesso a este recurso.',
  404: 'A Zernio não encontrou este recurso.',
  429: 'Limite de uso da Zernio atingido. Tente de novo em alguns instantes.',
};

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Pedido à API. Repete em falha de rede, 429 e 5xx só quando é seguro: leitura (GET) ou escrita com Idempotency-Key.
export async function zernioRequest(method, path, { query, body, idempotencyKey } = {}) {
  const chave = process.env.ZERNIO_API_KEY;
  if (!chave) throw new ZernioError('A integração com o Instagram ainda não foi configurada na plataforma (ZERNIO_API_KEY).', { status: 503, code: 'nao_configurada' });
  const url = new URL(base() + path);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  const headers = { Authorization: `Bearer ${chave}`, Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  const podeRepetir = method === 'GET' || Boolean(idempotencyKey);

  for (let tentativa = 1; ; tentativa++) {
    const inicio = Date.now();
    let res;
    try {
      res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      console.warn(`[zernio] ${method} ${path} falha de rede (${Date.now() - inicio} ms): ${semSegredo(err.name)}`);
      if (podeRepetir && tentativa < TENTATIVAS) {
        await esperar(500 * tentativa);
        continue;
      }
      throw new ZernioError('Não foi possível falar com a Zernio agora. Tente de novo em alguns instantes.', { status: 503, code: 'rede' });
    }
    const texto = await res.text();
    let dados = null;
    try {
      dados = texto ? JSON.parse(texto) : null;
    } catch {
      dados = null;
    }
    const erro = dados?.error || null;
    console.info(`[zernio] ${method} ${path} -> ${res.status}${erro?.code ? ` ${erro.code}` : ''} (${Date.now() - inicio} ms)`);
    if (res.ok) return dados;

    const retryAfter = Number(res.headers.get('retry-after')) || null;
    const repetivel = res.status === 429 || res.status >= 500 || (res.status === 409 && retryAfter);
    if (podeRepetir && repetivel && tentativa < TENTATIVAS) {
      await esperar(Math.min((retryAfter || tentativa) * 1000, 5000));
      continue;
    }
    const mensagem = MENSAGENS[res.status] || semSegredo(erro?.message) || `A Zernio respondeu com erro ${res.status}.`;
    throw new ZernioError(mensagem, { status: res.status >= 500 ? 502 : res.status, code: erro?.code || `http_${res.status}`, retryAfter, detalhes: erro?.details || null });
  }
}

// ---------- Recursos usados pelo PENN ----------

export const zernio = {
  listarPerfis: (externalId) => zernioRequest('GET', '/profiles', { query: { externalId } }),
  criarPerfil: ({ name, externalId }) => zernioRequest('POST', '/profiles', { body: { name, externalId }, idempotencyKey: `perfil-${externalId}` }),
  criarConexao: ({ profileId, platform, redirectUrl, loginMethod }) =>
    zernioRequest('POST', '/connections', { body: { profileId, platform, redirectUrl, hostedSelection: true, ...(loginMethod ? { loginMethod } : {}) }, idempotencyKey: randomUUID() }),
  criarConvite: ({ profileId, platform, loginMethod, expiresInDays }) =>
    zernioRequest('POST', '/connections/invites', { body: { profileId, platform, loginMethod, expiresInDays }, idempotencyKey: randomUUID() }),
  lerConexao: (connectionId) => zernioRequest('GET', `/connections/${encodeURIComponent(connectionId)}`),
  lerConta: (accountId) => zernioRequest('GET', `/accounts/${encodeURIComponent(accountId)}`),
  listarContas: ({ profileId, platform, cursor }) => zernioRequest('GET', '/accounts', { query: { profileId, platform, cursor } }),
  criarPost: (body, idempotencyKey) => zernioRequest('POST', '/posts', { body, idempotencyKey }),
  lerPost: (postId) => zernioRequest('GET', `/posts/${encodeURIComponent(postId)}`),
  listarWebhooks: (cursor) => zernioRequest('GET', '/webhooks', { query: { limit: 100, cursor } }),
  criarWebhook: (body) => zernioRequest('POST', '/webhooks', { body, idempotencyKey: randomUUID() }),
  atualizarWebhook: (id, body) => zernioRequest('PATCH', `/webhooks/${encodeURIComponent(id)}`, { body }),
};

// ---------- Assinatura dos webhooks (Standard Webhooks) ----------
// webhook-signature: "v1,<base64 HMAC-SHA256 de {webhook-id}.{webhook-timestamp}.{corpo cru}>", podendo vir mais de uma.
// O segredo "whsec_<base64>" vira chave pelos bytes decodificados; outro formato vale como texto.
export function chaveDoSegredo(segredo) {
  const s = String(segredo || '');
  if (s.startsWith('whsec_')) {
    const b = Buffer.from(s.slice(6), 'base64');
    if (b.length) return b;
  }
  return Buffer.from(s, 'utf8');
}

export function assinaturaValida(rawBody, header, { segredo = process.env.ZERNIO_WEBHOOK_SECRET, agora = Date.now(), toleranciaS = 300 } = {}) {
  if (!segredo) return false;
  const id = header('webhook-id') || '';
  const ts = header('webhook-timestamp') || '';
  if (!id || !ts || Math.abs(agora / 1000 - Number(ts)) > toleranciaS) return false;
  const esperado = createHmac('sha256', chaveDoSegredo(segredo)).update(`${id}.${ts}.`).update(rawBody || Buffer.alloc(0)).digest();
  return String(header('webhook-signature') || '')
    .split(' ')
    .some((parte) => {
      const recebido = Buffer.from(parte.replace(/^v1,/, ''), 'base64');
      return recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
    });
}
