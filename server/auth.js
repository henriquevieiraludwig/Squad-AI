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

// Permissões. Na EC11 (estúdio) o proprietário (perfil 'owner' da EC11) pode tudo. Os demais perfis da EC11
// (superior, responsável, colaborador) recebem exatamente o mesmo que o perfil num cliente sem matriz: a coluna
// PADRAO (shared/permissoes.js) e, para o superior, "configurar" (dashboards da empresa). No cliente valem a matriz
// que a EC11 definiu (organizations.permissions) ou o padrão; "configurar" fica com dono e superior.
// "configurar" não dá manutenção da plataforma: treinar gestores passa por requireStudio e o console por
// isPlatformAdmin, os dois só para o proprietário.
export function permissionsFor(role, matriz = null, isStudio = false) {
  if (!role) return [];
  if (isStudio && role === 'owner') return [...IDS, 'configurar'];
  // A matriz é só para clientes: na EC11 vale sempre o padrão.
  const lista = matrizEfetiva(isStudio ? null : matriz)[colunaDo(role)] || [];
  // O dono conduz o planejamento com a IA e é o único que aprova os rascunhos: não depende da matriz.
  const comDono = role === 'owner' && !lista.includes('planejamento') ? [...lista, 'planejamento'] : lista;
  return ['owner', 'superior'].includes(normalizarPerfil(role)) ? [...comDono, 'configurar'] : comDono;
}
export const can = (user, perm) => Boolean(user?.orgId) && (user.permissions || []).includes(perm);

function shapeUser(row) {
  const studio = Boolean(row.org_id && row.org_is_studio);
  // Proprietário: o perfil 'owner' da EC11. Só ele mantém a plataforma (console, clientes, pessoas, matriz,
  // gestores). Os demais perfis da EC11 são colaboradores comuns, com as regras do mesmo perfil num cliente.
  const proprietario = Boolean(studio && row.role === 'owner');
  // Parceiro padrão (a plataforma): console e equipe da plataforma só para o proprietário. Única exceção, a
  // implantação: o administrador do parceiro padrão sem empresa usa o console enquanto não existe a EC11, só para
  // criá-la em /api/platform/my-company. Parceiro white label: o administrador mantém o console do próprio parceiro.
  const ec11 = Boolean(proprietario && row.partner_is_default);
  const implantacao = Boolean(row.is_partner_admin && row.partner_is_default && !row.org_id && !row.studio_exists);
  const adminWhiteLabel = Boolean(row.is_partner_admin && !row.partner_is_default);
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    roleLabel: row.org_id ? rotuloPerfil(row.role, studio) : 'Equipe do parceiro',
    // Área do cadastro (texto livre): o menu usa como reserva quando /api/areas não responde.
    area: row.area || null,
    orgId: row.org_id,
    orgName: row.org_name || null,
    orgSlug: row.org_slug || null,
    orgStatus: row.org_status || null,
    partnerId: row.partner_id,
    isPartnerAdmin: Boolean(adminWhiteLabel || ec11 || implantacao),
    isPlatformAdmin: Boolean(ec11 || implantacao),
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
    // EC11 é só a marca explícita organizations.is_studio (nunca deduzida de quem está na empresa).
    const row = await db.get(
      `SELECT u.*, o.name AS org_name, o.slug AS org_slug, o.status AS org_status, o.permissions AS org_permissions, p.is_default AS partner_is_default, s.expires_at,
              COALESCE(o.is_studio, false) AS org_is_studio,
              EXISTS (SELECT 1 FROM organizations so WHERE so.is_studio) AS studio_exists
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
