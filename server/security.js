// Camada de segurança HTTP (auditoria de 19/12/2026, itens 4, 7, 8, 9 e 33).
// - Cabeçalhos: CSP, HSTS (produção), Permissions-Policy, COOP, no-store na API.
// - HTTPS: em produção, requisição em http vira redirecionamento (o Render termina o TLS e avisa por X-Forwarded-Proto).
// - CSRF: requisição que muda estado só vale vinda da própria plataforma (Origin / Sec-Fetch-Site). Webhooks ficam
//   de fora: não usam cookie e são autenticados pela chave e pela assinatura do provedor.
// - Limite geral de requisições na API, por sessão (ou por IP sem sessão).
// - Eventos de segurança em JSON, sem e-mail, IP ou token em claro.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { rateLimit, COOKIE_NAME } from './auth.js';

const PROD = () => process.env.NODE_ENV === 'production';
const hash = (v) => createHash('sha256').update(String(v)).digest('hex').slice(0, 16);

// Hashes dos scripts inline do index.html gerado (o único é o que aplica o tema escuro antes de pintar a tela).
export function inlineScriptHashes(indexHtmlPath) {
  if (!indexHtmlPath || !existsSync(indexHtmlPath)) return [];
  const html = readFileSync(indexHtmlPath, 'utf8');
  const out = [];
  for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
    out.push(`'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`);
  }
  return out;
}

export function contentSecurityPolicy(scriptHashes = []) {
  return [
    "default-src 'self'",
    `script-src 'self' ${scriptHashes.join(' ')}`.trim(),
    // React usa atributos style; as fontes vêm do Google Fonts.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    // Logos de parceiros e avatares podem vir de endereço https externo.
    "img-src 'self' data: blob: https:",
    "connect-src 'self'",
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(PROD() ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

export function securityHeaders({ scriptHashes = [] } = {}) {
  const csp = contentSecurityPolicy(scriptHashes);
  return (req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('X-Frame-Options', 'SAMEORIGIN');
    res.set('Cross-Origin-Opener-Policy', 'same-origin');
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
    res.set('Content-Security-Policy', csp);
    if (PROD()) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    // Respostas da API têm dado de empresa: nada de cache intermediário nem do navegador.
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  };
}

export function httpsOnly(req, res, next) {
  if (!PROD() || req.secure || req.path === '/api/health') return next();
  if (req.method === 'GET' || req.method === 'HEAD') return res.redirect(301, `https://${req.get('host')}${req.originalUrl}`);
  return res.status(400).json({ error: 'Use o endereço com https.' });
}

const INSEGUROS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// Chamadas de servidor para servidor, autenticadas pela chave e pela assinatura (sem cookie de sessão).
const SEM_ORIGEM = [/^\/api\/webhooks\//];

const origemDe = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
};

// Origens aceitas: o próprio host da requisição (cada parceiro tem o seu domínio) e os endereços configurados.
export function origemPermitida(req, origin) {
  const proto = req.secure || PROD() ? 'https' : req.protocol;
  const proprios = new Set([`${proto}://${req.get('host')}`, `https://${req.get('host')}`]);
  for (const v of [process.env.APP_URL, process.env.PUBLIC_URL]) {
    const o = v && origemDe(v);
    if (o) proprios.add(o);
  }
  return proprios.has(origin);
}

// Site oficial (outro endereço) usa a API pública do pré-diagnóstico: só essas rotas, só as origens do site.
// SITE_ORIGINS: lista separada por vírgula; o site no Render já vem incluído. Sem cookie (o token vai na URL).
const ROTAS_DO_SITE = /^\/api\/pre-diagnostico(\/|$)/;
export const origensDoSite = () =>
  new Set(['https://penn-app-site.onrender.com', ...String(process.env.SITE_ORIGINS || '').split(',')].map((x) => origemDe(x.trim())).filter(Boolean));
export function corsDoSite(req, res, next) {
  const origin = req.get('origin');
  if (!origin || !ROTAS_DO_SITE.test(req.path) || !origensDoSite().has(origin)) return next();
  res.set('Access-Control-Allow-Origin', origin);
  res.set('Vary', 'Origin');
  res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type');
  res.set('Access-Control-Max-Age', '600');
  req.origemDoSite = true;
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
}

export function csrfGuard(req, res, next) {
  if (!INSEGUROS.has(req.method) || !req.path.startsWith('/api/') || SEM_ORIGEM.some((r) => r.test(req.path)) || req.origemDoSite) return next();
  const site = req.get('sec-fetch-site');
  const origin = req.get('origin');
  // Navegadores mandam Origin em todo POST entre sites; clientes sem navegador (testes, scripts) não mandam.
  const cruzado = (origin && origin !== 'null' && !origemPermitida(req, origin)) || origin === 'null' || site === 'cross-site';
  if (cruzado) {
    eventoSeguranca(req, 'csrf_bloqueado', { origem: origin || null, site: site || null });
    return res.status(403).json({ error: 'Pedido recusado: origem não reconhecida.' });
  }
  next();
}

// Limite geral da API. Com sessão, conta por sessão (escritório inteiro atrás do mesmo IP não se atrapalha);
// sem sessão, por IP. Os limites específicos (login, cadastro, chat) continuam valendo por cima deste.
export function apiRateLimit({ windowMs = 60_000 } = {}) {
  return (req, res, next) => {
    if (!req.path.startsWith('/api/') || req.path === '/api/health' || SEM_ORIGEM.some((r) => r.test(req.path))) return next();
    const token = req.cookies?.[COOKIE_NAME] || req.cookies?.squadai_session;
    const max = Number(token ? process.env.API_RATE_MAX_SESSAO || 1200 : process.env.API_RATE_MAX_IP || 300);
    const key = token ? `api:s:${hash(token)}` : `api:ip:${req.ip}`;
    if (!rateLimit({ key, max, windowMs })) {
      eventoSeguranca(req, 'limite_api', {});
      res.set('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: 'Muitas requisições em pouco tempo. Aguarde um minuto e tente de novo.' });
    }
    next();
  };
}

// Evento de segurança: JSON de uma linha, com IP e identificadores só como hash curto (correlaciona sem expor).
// Vai para o log do servidor (Render) e, se houver Sentry, como breadcrumb.
const ouvintes = new Set();
export const aoEventoSeguranca = (fn) => (ouvintes.add(fn), () => ouvintes.delete(fn));
export function eventoSeguranca(req, tipo, dados = {}) {
  const ev = { evento: 'seguranca', tipo, em: new Date().toISOString(), rota: req?.path || null, ip: req?.ip ? hash(req.ip) : null, ...dados };
  for (const fn of ouvintes) fn(ev);
  if (process.env.NODE_ENV !== 'test') console.warn(JSON.stringify(ev));
}
export const hashCurto = hash;

// Limpa o evento antes de ir para o Sentry: tira cookie, cabeçalhos de autenticação, corpo, query string com token,
// usuário (fica só o id) e mascara e-mails e tokens que apareçam nas mensagens.
const SEGREDO_RE = /(token|senha|password|secret|code|key)=[^&\s]+/gi;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const limparTexto = (t) => (typeof t === 'string' ? t.replace(SEGREDO_RE, '$1=[removido]').replace(EMAIL_RE, '[e-mail]') : t);
export function limparEventoSentry(event) {
  if (!event) return event;
  if (event.request) {
    const r = event.request;
    delete r.cookies;
    delete r.data;
    if (r.headers) for (const k of Object.keys(r.headers)) if (/cookie|authorization|x-.*(key|token|signature)/i.test(k)) delete r.headers[k];
    if (r.query_string) r.query_string = '[removido]';
    if (r.url) r.url = limparTexto(String(r.url).split('?')[0]);
  }
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
  if (event.message) event.message = limparTexto(event.message);
  for (const ex of event.exception?.values || []) ex.value = limparTexto(ex.value);
  for (const b of event.breadcrumbs || []) {
    b.message = limparTexto(b.message);
    if (b.data?.url) b.data.url = String(b.data.url).split('?')[0];
  }
  return event;
}
