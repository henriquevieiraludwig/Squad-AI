// Cliente da API do Omie (api.omie.com.br/docs). Cada empresa cria uma integração em "Meus aplicativos":
// token (vale 24 h) e refresh token, renovados por POST no portal com o código do aplicativo (app_hash).
// Os três ficam criptografados na fonte de dados (data_sources.credentials_enc); o par renovado é gravado
// de volta pelo callback onRenovar. Nunca vão para prompt nem log.
// Chamada: POST JSON { call, param: [ {...} ] } no endereço do serviço, com Authorization: Bearer.

const BASE = () => (process.env.OMIE_API_URL || 'https://app.omie.com.br/api/v1').replace(/\/$/, '');
const PORTAL = () => (process.env.OMIE_PORTAL_URL || 'https://app.omie.com.br/api/portal').replace(/\/$/, '');
const POR_PAGINA_MF = 50; // máximo do ListarMovimentos
const POR_PAGINA = 100; // máximo de ListarCategorias e ListarDepartamentos
const MAX_PAGINAS = 400; // 20 mil títulos por mês: acima disso, a leitura para e avisa
const TIMEOUT_MS = 30_000;

export class OmieError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

async function post(url, body, headers = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctrl.signal });
    let json = null;
    try {
      json = await res.json();
    } catch {
      /* resposta sem JSON */
    }
    return { status: res.status, ok: res.ok, json: json || {} };
  } catch (err) {
    throw new OmieError(err.name === 'AbortError' ? 'O Omie demorou demais para responder. Tente de novo.' : 'Não foi possível falar com o Omie agora.');
  } finally {
    clearTimeout(t);
  }
}

// Sessão de leitura: guarda o par de tokens atual e renova uma vez quando o Omie recusa o token.
export function sessaoOmie(cred, onRenovar) {
  const atual = { ...cred };
  let renovado = false;

  async function renovar() {
    if (!atual.appHash || !atual.refreshToken) throw new OmieError('O token do Omie venceu e falta o refresh token para renovar. Conecte de novo.', 400);
    const r = await post(`${PORTAL()}/apps/${encodeURIComponent(atual.appHash)}/refresh-token/`, { token: atual.token, refresh_token: atual.refreshToken });
    const token = r.json.token || r.json.access_token;
    const refresh = r.json.refresh_token || r.json.refreshToken;
    if (!r.ok || !token || !refresh) throw new OmieError('O Omie não renovou o token (a integração pode ter sido revogada). Gere um novo token em Meus aplicativos e conecte de novo.', 400);
    atual.token = token;
    atual.refreshToken = refresh;
    renovado = true;
    if (onRenovar) await onRenovar({ ...atual });
  }

  async function chamar(path, call, param, tentou = false) {
    const r = await post(`${BASE()}${path}`, { call, param: [param] }, { Authorization: `Bearer ${atual.token}` });
    const falha = String(r.json.faultstring || r.json.message || '');
    if (r.status === 401 && !tentou) {
      await renovar();
      return chamar(path, call, param, true);
    }
    if (r.status === 401 || r.status === 403) throw new OmieError('O Omie recusou o acesso: confira o token da integração e se a empresa tem o pacote de APIs.', 400);
    if (r.status === 406) throw new OmieError('O Omie bloqueou o acesso do aplicativo (IP, horário ou MFA). Ajuste em Meus aplicativos.', 400);
    if (r.status === 425 || r.status === 429) throw new OmieError('O Omie limitou as chamadas. Tente de novo em alguns minutos.', 429);
    if (r.status === 503) throw new OmieError('O Omie está ocupado agora. Tente de novo em instantes.', 503);
    // Listagem sem registros volta como erro de negócio; para a leitura, é uma página vazia.
    if (!r.ok && /n[ãa]o existem registros/i.test(falha)) return null;
    if (!r.ok) throw new OmieError(falha ? `O Omie respondeu: ${falha.slice(0, 200)}` : `O Omie respondeu com erro (${r.status}).`, r.status === 500 ? 400 : 502);
    return r.json;
  }

  return { chamar, credenciais: () => ({ ...atual }), renovou: () => renovado };
}

async function listarPaginas(s, path, call, param, chaveLista, { porPagina, campoPagina = 'pagina', campoPorPagina = 'registros_por_pagina', campoTotal = 'total_de_paginas' }) {
  const itens = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    const r = await s.chamar(path, call, { ...param, [campoPagina]: pagina, [campoPorPagina]: porPagina });
    const lista = Array.isArray(r?.[chaveLista]) ? r[chaveLista] : [];
    itens.push(...lista);
    const total = Number(r?.[campoTotal] ?? 0);
    if (!r || !lista.length || pagina >= total) return { itens, completo: true };
  }
  return { itens, completo: false };
}

// Teste de conexão: uma leitura leve (1 categoria).
export async function testarConexao(s) {
  await s.chamar('/geral/categorias/', 'ListarCategorias', { pagina: 1, registros_por_pagina: 1 });
  return true;
}

// Títulos do mês pelo ListarMovimentos (a pagar e a receber), com categorias e departamentos para nomear
// as contas e os centros de custo. Competência filtra pelo vencimento; caixa, pela data de pagamento.
export async function lerFinanceiro(s, { de, ate, regime }) {
  const filtro = regime === 'caixa' ? { dDtPagtoDe: de, dDtPagtoAte: ate } : { dDtVencDe: de, dDtVencAte: ate };
  const mov = await listarPaginas(s, '/financas/mf/', 'ListarMovimentos', { cTpLancamento: 'CPCR', cExibirDepartamentos: 'S', ...filtro }, 'movimentos', {
    porPagina: POR_PAGINA_MF,
    campoPagina: 'nPagina',
    campoPorPagina: 'nRegPorPagina',
    campoTotal: 'nTotPaginas',
  });
  const cat = await listarPaginas(s, '/geral/categorias/', 'ListarCategorias', {}, 'categoria_cadastro', { porPagina: POR_PAGINA });
  const dep = await listarPaginas(s, '/geral/departamentos/', 'ListarDepartamentos', {}, 'departamentos', { porPagina: POR_PAGINA });
  return {
    movimentos: mov.itens,
    categorias: Object.fromEntries(cat.itens.map((c) => [c.codigo, c.descricao])),
    departamentos: Object.fromEntries(dep.itens.map((d) => [d.codigo, d.descricao])),
    completo: mov.completo,
  };
}
