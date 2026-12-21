// Cliente da API v2 do VHSYS (developers.vhsys.com.br/api). Cada empresa gera os próprios tokens no VHSYS;
// eles ficam criptografados na fonte de dados (data_sources.credentials_enc) e nunca vão para prompt nem log.
// Autenticação por cabeçalho: access-token, secret-access-token e User-Agent (obrigatório pela documentação).
// Paginação: limit (máx. 250) e offset; a resposta traz { code, status, paging: { total, ... }, data: [...] }.

const BASE = () => (process.env.VHSYS_API_URL || 'https://api.vhsys.com/v2').replace(/\/$/, '');
const USER_AGENT = 'PENNApp/1.0';
const POR_PAGINA = 250;
const MAX_PAGINAS = 80; // 20 mil registros por recurso: acima disso, a leitura para e avisa
const TIMEOUT_MS = 20_000;

export class VhsysError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

async function chamar(cred, path, query = {}) {
  const url = new URL(BASE() + path);
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, {
      headers: {
        'access-token': cred.accessToken,
        'secret-access-token': cred.secretToken,
        'User-Agent': USER_AGENT,
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
      },
      signal: ctrl.signal,
    });
  } catch (err) {
    throw new VhsysError(err.name === 'AbortError' ? 'O VHSYS demorou demais para responder. Tente de novo.' : 'Não foi possível falar com o VHSYS agora.');
  } finally {
    clearTimeout(t);
  }
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* resposta sem JSON */
  }
  // A API responde erros de negócio com HTTP 200 e o erro no corpo ({ code: 401, status: 'error' }): confere os dois.
  const codigo = Number(body?.code ?? res.status);
  const erroNoCorpo = body && (body.status === 'error' || (Number.isFinite(codigo) && codigo >= 400));
  const cod = erroNoCorpo ? codigo : res.status;
  if (cod === 401 || cod === 403 || res.status === 401 || res.status === 403) throw new VhsysError('O VHSYS recusou os tokens. Confira o access token e o secret access token gerados no VHSYS (no app "Integração via API").', 400);
  if (cod === 429 || res.status === 429) throw new VhsysError('O VHSYS limitou as requisições. Tente de novo em alguns minutos.', 429);
  if (!res.ok || erroNoCorpo) throw new VhsysError(`O VHSYS respondeu com erro (${cod}).`);
  return body || {};
}

// Lê todas as páginas de um recurso de listagem.
export async function listarTudo(cred, path, query = {}) {
  const itens = [];
  let offset = 0;
  for (let p = 0; p < MAX_PAGINAS; p++) {
    const r = await chamar(cred, path, { ...query, limit: POR_PAGINA, offset });
    const data = Array.isArray(r.data) ? r.data : [];
    itens.push(...data);
    const total = Number(r.paging?.total ?? r.paging?.total_count ?? NaN);
    offset += data.length;
    if (!data.length || data.length < POR_PAGINA || (Number.isFinite(total) && offset >= total)) return { itens, completo: true };
  }
  return { itens, completo: false };
}

// Teste de conexão: uma leitura leve (contas bancárias, 1 registro).
export async function testarConexao(cred) {
  await chamar(cred, '/contas-bancarias', { limit: 1, offset: 0 });
  return true;
}

// Títulos do financeiro (fora da lixeira). O filtro do mês é feito depois, no domínio.
export async function lerFinanceiro(cred) {
  const [rec, pag] = await Promise.all([listarTudo(cred, '/contas-receber', { lixeira: 'Nao' }), listarTudo(cred, '/contas-pagar', { lixeira: 'Nao' })]);
  return { receitas: rec.itens, despesas: pag.itens, completo: rec.completo && pag.completo };
}

// Saldo de cada conta bancária (GET /saldo-bancos). O campo "saldo" é o saldo calculado pelo VHSYS;
// "saldo_atual" vem do Open Finance e fica 0,00 sem essa integração, por isso não é usado.
export async function lerSaldos(cred) {
  const r = await listarTudo(cred, '/saldo-bancos', { lixeira: 'Nao' });
  return r.itens;
}

// Vendas: pedidos e orçamentos fora da lixeira. Só os modificados no último ano e pouco (a foto cobre 12 meses).
export async function lerVendas(cred, { desde } = {}) {
  const q = { lixeira: 'Nao', ...(desde ? { data_modificacao: desde } : {}) };
  const [ped, orc] = await Promise.all([listarTudo(cred, '/pedidos', q), listarTudo(cred, '/orcamentos', q)]);
  return { pedidos: ped.itens, orcamentos: orc.itens, completo: ped.completo && orc.completo };
}

// Produtos fora da lixeira, com o saldo de estoque de cada um.
export async function lerProdutos(cred) {
  const r = await listarTudo(cred, '/produtos', { lixeira: 'Nao' });
  return { produtos: r.itens, completo: r.completo };
}
