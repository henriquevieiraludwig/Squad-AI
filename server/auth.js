import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { IDS, matrizEfetiva, colunaDo, rotuloPerfil, normalizarPerfil } from '../shared/permissoes.js';
import { promisify } from 'node:util';
import { db } from './db.js';

const scryptAsync = promisify(scrypt);
const SESSION_DAYS = 30;
export const COOKIE_NAME = 'penn_session';
// Nome antigo do cookie: ainda aceito na leitura para ninguém perder a sessão na troca.
const LEGACY_COOKIE = 'squadai_session';
const sessionToken = (req) => req.cookies?.[COOKIE_NAME] || req.cookies?.[LEGACY_COOKIE];

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, saltHex, keyHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const key = await scryptAsync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(key, expected);
}

export const sha256 = (v) => createHash('sha256').update(v).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

// persistent=false: cookie de sessão do navegador (some ao fechar), para "Manter conectado" desmarcado.
export async function createSession(res, userId, { persistent = true } = {}) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [sha256(token), userId, expiresAt]);
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    ...(persistent ? { expires: expiresAt } : {}),
    path: '/',
  });
}

export async function destroySession(req, res) {
  const token = sessionToken(req);
  if (token) await db.run('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
  res.clearCookie(COOKIE_NAME, { path: '/' });
  res.clearCookie(LEGACY_COOKIE, { path: '/' });
}

export async function destroyUserSessions(userId) {
  await db.run('DELETE FROM sessions WHERE user_id = $1', [userId]);
}

// ---------- Papéis e permissões ----------

export const ROLES = {
  owner: 'Dono',
  superior: 'Superior',
  responsavel: 'Responsável de área',
  colaborador: 'Colaborador',
};

// Permissões. Na EC11 (estúdio) só o proprietário (perfil 'owner' da EC11) mantém a plataforma: pode tudo e
// "configurar" (gestores, treino, console, matriz dos clientes). Os demais perfis da EC11 (superior, responsável,
// colaborador) seguem exatamente o padrão do perfil (shared/permissoes.js PADRAO), sem "configurar": usam a
// plataforma como o mesmo perfil num cliente, sem manutenção. No cliente valem a matriz que a EC11 definiu para a
// empresa (organizations.permissions) ou o padrão; "configurar" (dashboards da empresa) fica com dono e superior.
// O treino dos gestores ainda passa por requireStudio (só proprietário).
export function permissionsFor(role, matriz = null, isStudio = false) {
  if (!role) return [];
  if (isStudio && role === 'owner') return [...IDS, 'configurar'];
  if (isStudio) return [...(matrizEfetiva(null)[colunaDo(role)] || [])];
  const lista = matrizEfetiva(matriz)[colunaDo(role)] || [];
  return ['owner', 'superior'].includes(normalizarPerfil(role)) ? [...lista, 'configurar'] : lista;
}
export const can = (user, perm) => Boolean(user?.orgId) && (user.permissions || []).includes(perm);

function shapeUser(row) {
  const studio = Boolean(row.org_id && row.org_is_studio);
  // Proprietário: o perfil 'owner' da EC11. Só ele mantém a plataforma (console, clientes, pessoas, matriz,
  // gestores). Os demais perfis da EC11 são colaboradores comuns, com as regras do mesmo perfil num cliente.
  const proprietario = Boolean(studio && row.role === 'owner');
  // Equipe da plataforma: o proprietário da EC11 (parceiro padrão) ou o administrador do parceiro padrão ainda sem
  // empresa. Um administrador do parceiro que está na EC11 com outro perfil não leva o console junto.
  const ec11 = Boolean(proprietario && row.partner_is_default);
  const adminParceiro = Boolean(row.is_partner_admin && (!studio || proprietario));
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    roleLabel: row.org_id ? rotuloPerfil(row.role, studio) : 'Equipe do parceiro',
    orgId: row.org_id,
    orgName: row.org_name || null,
    orgSlug: row.org_slug || null,
    orgStatus: row.org_status || null,
    partnerId: row.partner_id,
    isPartnerAdmin: Boolean(adminParceiro || ec11),
    isPlatformAdmin: Boolean((adminParceiro && row.partner_is_default) || ec11),
    // Estúdio: a empresa da EC11 (portal da empresa proprietária da plataforma). Não dá privilégio sozinho.
    isStudio: studio,
    isProprietario: proprietario,
    emailVerified: Boolean(row.email_verified_at),
    twoFactor: { enabled: Boolean(row.totp_enabled_at), required: Boolean(row.org_id && ['owner', 'superior'].includes(row.role)) },
    permissions: row.org_id ? permissionsFor(row.role, row.org_permissions, studio) : [],
  };
}

export async function loadUser(req, _res, next) {
  req.user = null;
  const token = sessionToken(req);
  if (!token) return next();
  try {
    const row = await db.get(
      `SELECT u.*, o.name AS org_name, o.slug AS org_slug, o.status AS org_status, o.permissions AS org_permissions, p.is_default AS partner_is_default, s.expires_at,
              (COALESCE(o.is_studio, false) OR EXISTS (SELECT 1 FROM users x JOIN partners px ON px.id = x.partner_id WHERE x.org_id = u.org_id AND x.is_partner_admin AND px.is_default)) AS org_is_studio
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         JOIN partners p ON p.id = u.partner_id
         LEFT JOIN organizations o ON o.id = u.org_id
        WHERE s.token_hash = $1`,
      [sha256(token)],
    );
    if (row && new Date(row.expires_at) > new Date() && row.partner_id === req.partner?.id) {
      req.user = shapeUser(row);
    } else if (row && new Date(row.expires_at) <= new Date()) {
      await db.run('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sua sessão expirou. Entre novamente.' });
  next();
}

// Rotas da empresa: exige usuário de uma empresa ativa (e, opcionalmente, uma permissão).
export function requireOrg(perm) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Sua sessão expirou. Entre novamente.' });
    if (!req.user.orgId) return res.status(403).json({ error: 'Esta área é das empresas clientes. Use o painel do parceiro.' });
    if (req.user.orgStatus === 'suspensa') return res.status(403).json({ error: 'O acesso desta empresa está suspenso. Fale com o suporte.' });
    // RNF-04: com EXIGIR_2FA=1, dono e administrador só configuram ou aprovam depois de ativar as duas etapas.
    if (perm && process.env.EXIGIR_2FA === '1' && req.user.twoFactor?.required && !req.user.twoFactor.enabled && perm !== 'conversar') {
      return res.status(403).json({ error: 'Ative a verificação em duas etapas em Minha conta para continuar.', code: '2fa_obrigatorio' });
    }
    if (perm && !can(req.user, perm)) {
      const msg = {
        configurar: 'Só administradores podem alterar esta configuração.',
        aprovar: 'Só aprovadores e administradores podem decidir pedidos.',
        atender: 'Só aprovadores e administradores podem atender conversas.',
        equipe: 'Só administradores podem gerenciar a equipe.',
      }[perm];
      return res.status(403).json({ error: msg || 'Seu perfil não tem acesso a esta função. Fale com o administrador da empresa.' });
    }
    next();
  };
}

// ---------- Limite simples de tentativas (em memória) ----------

const buckets = new Map();

export function rateLimit({ key, max, windowMs }) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now - b.start > windowMs) {
    buckets.set(key, { start: now, count: 1 });
    return true;
  }
  b.count += 1;
  return b.count <= max;
}

export function resetRateLimit(key) {
  buckets.delete(key);
}

// Limpa entradas antigas de tempos em tempos.
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now - b.start > 3_600_000) buckets.delete(k);
}, 600_000).unref();
