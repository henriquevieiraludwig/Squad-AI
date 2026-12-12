// Escopo por área de quem está logado (regra em domain/acesso.js): a API confere aqui, nunca só a tela.
// Número do financeiro exige as duas chaves: a capacidade da matriz ('financeiro') E o escopo sobre a área
// Financeiro (indicadores para os KPIs; registros para DRE, cargas e lançamentos).
import { db } from './db.js';
import { can, permissionsFor } from './auth.js';
import { superioresDa } from './superiores.js';
import { AREAS_PENN, AREA_IDS, areaIdDe } from '../shared/catalogoAreas.js';
import { escopo, pode } from '../domain/acesso.js';
import { normalizarPerfil } from '../shared/permissoes.js';

export const AFETA = Object.fromEntries(AREAS_PENN.map((a) => [a.id, a.afeta]));

export async function escopoDe(user) {
  const [rows, cfg] = await Promise.all([
    db.all('SELECT id, area, superior_id FROM users WHERE org_id = $1', [user.orgId]),
    db.all('SELECT area, active, responsavel_id FROM area_settings WHERE org_id = $1', [user.orgId]),
  ]);
  const sups = await superioresDa(user.orgId);
  const pessoas = rows.map((r) => ({ id: r.id, superiorIds: sups.get(r.id) || (r.superior_id ? [r.superior_id] : []), areaId: areaIdDe(r.area) }));
  const eu = pessoas.find((p) => p.id === user.id);
  // Departamentos configurados pelo dono: responsável nomeado age na área; área desativada some para os outros.
  const responsavelDe = cfg.filter((c) => c.responsavel_id === user.id && c.active !== false).map((c) => c.area);
  const inativas = cfg.filter((c) => c.active === false).map((c) => c.area);
  return escopo({ user: { id: user.id, role: normalizarPerfil(user.role), isStudio: user.isStudio, areaId: eu?.areaId || null }, pessoas, afeta: AFETA, todas: AREA_IDS, responsavelDe, inativas });
}

export const ehDonoDoEscopo = (esc) => esc.posicao === 'dono';

// Números do financeiro: capacidade da matriz e escopo sobre a área. nivel: 'indicadores' (KPIs) ou 'registros'.
export async function veFinanceiro(user, nivel = 'indicadores', esc = null) {
  if (!can(user, 'financeiro')) return false;
  return pode(esc || (await escopoDe(user)), 'financeiro', nivel);
}

// Middleware: exige o nível de acesso a uma área e, se pedida, uma das capacidades da matriz. Sem acesso: 403.
export function requireArea(areaId, nivel, { capacidade = null } = {}) {
  const caps = capacidade ? [].concat(capacidade) : [];
  return async (req, res, next) => {
    try {
      if (caps.length && !caps.some((c) => can(req.user, c))) return res.status(403).json({ error: 'Seu perfil não tem acesso a esta função. Fale com o administrador da empresa.' });
      const esc = await escopoDe(req.user);
      if (!pode(esc, areaId, nivel)) return res.status(403).json({ error: 'Esta informação é de outra área. Fale com o responsável por ela.' });
      req.escopo = esc;
      next();
    } catch (err) {
      next(err);
    }
  };
}

// Visibilidade de uma tarefa: o dono vê todas; quem é responsável por ela, a própria; o colaborador só as próprias;
// os demais, as das áreas em que agem (área da tarefa ou, sem área, a área de quem a executa).
export function tarefaVisivel(esc, userId, t) {
  if (ehDonoDoEscopo(esc)) return true;
  if (t.responsibleId === userId || t.responsible_id === userId) return true;
  if (esc.soPropriasTarefas) return false;
  const area = t.area || areaIdDe(t.responsibleArea ?? t.responsible_area);
  return Boolean(area) && pode(esc, area, 'agir');
}

// Usuário da equipe a partir do id (para quem conversa com um gestor): mesmo cálculo de permissões da sessão.
export async function usuarioDaEquipe(orgId, userId) {
  const r = await db.get(
    `SELECT u.id, u.name, u.role, u.org_id, o.permissions,
            (COALESCE(o.is_studio, false) OR EXISTS (SELECT 1 FROM users x JOIN partners px ON px.id = x.partner_id WHERE x.org_id = u.org_id AND x.is_partner_admin AND px.is_default)) AS studio
       FROM users u JOIN organizations o ON o.id = u.org_id WHERE u.id = $1 AND u.org_id = $2`,
    [userId, orgId],
  );
  if (!r) return null;
  const isStudio = Boolean(r.studio);
  return { id: r.id, name: r.name, role: r.role, orgId: r.org_id, isStudio, permissions: permissionsFor(r.role, r.permissions, isStudio) };
}
