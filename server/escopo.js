// Escopo por área de quem está logado (regra em domain/acesso.js): a API confere aqui, nunca só a tela.
// - Número em dinheiro (financeiro) exige a capacidade da matriz ('financeiro') E 'registros' na área Financeiro:
//   o dono, quem é do Financeiro ou o superior acima dele. "Afeta" não abre faturamento nem margem.
// - Tarefas, conversas, aprovações e dashboards: o dono vê tudo da empresa; os demais, o que é deles e das áreas
//   em que agem. O filtro vai no SQL (nada de LIMIT antes de recortar).
import { db } from './db.js';
import { can, permissionsFor } from './auth.js';
import { superioresDa } from './superiores.js';
import { AREAS_PENN, AREA_IDS, areaIdDe, areasDoAgente } from '../shared/catalogoAreas.js';
import { TRANSVERSAIS } from '../shared/gestores.js';
import { escopo, pode, descendentes } from '../domain/acesso.js';
import { normalizarPerfil } from '../shared/permissoes.js';
import { agenteNoMvp } from '../shared/mvp.js';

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
  const esc = escopo({ user: { id: user.id, role: normalizarPerfil(user.role), isStudio: user.isStudio, areaId: eu?.areaId || null }, pessoas, afeta: AFETA, todas: AREA_IDS, responsavelDe, inativas });
  // Para recortar tarefas: quem está abaixo da pessoa no mapa (qualquer área) e quem é de cada área.
  esc.userId = user.id;
  esc.abaixo = [...descendentes(user.id, pessoas)];
  esc.pessoasDaArea = (areaId) => pessoas.filter((p) => p.areaId === areaId).map((p) => p.id);
  esc.areaDaPessoa = (id) => pessoas.find((p) => p.id === id)?.areaId || null;
  return esc;
}

export const ehDonoDoEscopo = (esc) => esc.posicao === 'dono';
const areasQueAge = (esc) => Object.keys(esc.nivel).filter((a) => esc.nivel[a] === 'agir');

// Número em dinheiro do financeiro (KPIs, DRE, BI, ler_financeiro, conselho, painel): capacidade da matriz e
// 'registros' na área Financeiro.
export async function veFinanceiro(user, esc = null) {
  if (!can(user, 'financeiro')) return false;
  return pode(esc || (await escopoDe(user)), 'financeiro', 'registros');
}

// Quem vê números do planejamento, dos planos, da estratégia, da fila de rascunhos e dos conselhos (regra única): a
// matriz, para todos, inclusive o dono (a EC11 define a matriz de cada cliente). É o mesmo que veFinanceiro.
export async function podeVerNumeros(user, esc = null) {
  return veFinanceiro(user, esc);
}

// Recusa a quem decide sem ver: ninguém aprova nem decide o que não consegue ver.
export const SEM_ACESSO_FINANCEIRO = 'Este rascunho tem números do financeiro, e o seu perfil não tem acesso ao financeiro (a EC11 define isso). Peça à EC11 para liberar.';

// Áreas cujos planos de setor e ações (rascunhos 'plano_setor' e 'acao' com área) a pessoa vê: as mesmas em que
// /api/tasks mostra as tarefas da área (onde ela age; colaborador, nenhuma). null = o dono, tudo.
export function areasDosPlanos(esc) {
  if (ehDonoDoEscopo(esc)) return null;
  return esc.soPropriasTarefas ? [] : areasQueAge(esc);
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

// ---------- Tarefas ----------
// Área efetiva da tarefa: a gravada ou, sem ela, a de quem executa.
const areaDaTarefa = (esc, t) => t.area || areaIdDe(t.responsible_area ?? t.responsibleArea) || esc.areaDaPessoa?.(t.responsible_id ?? t.responsibleId) || null;
const executores = (t) => (t.process_executor_ids || t.processExecutorIds || []).map(Number);

// Quem pode agir na tarefa (agendar, validar): o dono; quem age na área dela (salvo colaborador); o superior de quem
// a executa; o decisor do processo.
export function tarefaAgivel(esc, userId, t) {
  if (ehDonoDoEscopo(esc)) return true;
  const resp = t.responsible_id ?? t.responsibleId;
  if (esc.abaixo?.includes(resp)) return true;
  if ((t.process_decisor_id ?? t.processDecisorId) === userId) return true;
  if (esc.soPropriasTarefas) return false;
  const area = areaDaTarefa(esc, t);
  return Boolean(area) && pode(esc, area, 'agir');
}

// Quem vê a tarefa: quem pode agir, quem a executa, os executores do processo e quem a criou (só leitura).
export function tarefaVisivel(esc, userId, t) {
  if (tarefaAgivel(esc, userId, t)) return true;
  if ((t.responsible_id ?? t.responsibleId) === userId) return true;
  if ((t.created_by ?? t.createdBy) === userId) return true;
  return executores(t).includes(userId);
}

// O mesmo recorte em SQL. Espera os apelidos t (tasks), r (users: o responsável) e p (processes, LEFT JOIN).
// Devolve null para o dono (sem filtro). `n` é o próximo número de parâmetro ($n).
export function filtroTarefasSql(esc, n) {
  if (ehDonoDoEscopo(esc)) return null;
  const me = esc.userId;
  const areas = esc.soPropriasTarefas ? [] : areasQueAge(esc);
  const pessoasNasAreas = [...new Set(areas.flatMap((a) => esc.pessoasDaArea(a)))];
  const params = [me, esc.abaixo || [], areas, pessoasNasAreas];
  const [pMe, pAbaixo, pAreas, pPessoas] = [n, n + 1, n + 2, n + 3].map((i) => `$${i}`);
  const sql = `(t.responsible_id = ${pMe} OR t.created_by = ${pMe} OR p.decisor_id = ${pMe}
      OR COALESCE(p.executor_ids, '[]'::jsonb) @> to_jsonb(ARRAY[${pMe}::int]) OR COALESCE(p.executor_ids, '[]'::jsonb) @> to_jsonb(ARRAY[${pMe}::text])
      OR t.responsible_id = ANY(${pAbaixo}::int[])
      OR t.area = ANY(${pAreas}::text[])
      OR (t.area IS NULL AND t.responsible_id = ANY(${pPessoas}::int[])))`;
  return { sql, params };
}

// ---------- Conversas ----------
// Ids das conversas que a pessoa vê (null = dono, vê todas). Conversa de teste: a dela. Agendada: a da tarefa que ela
// agendou. Entre agentes: a que nasceu de uma conversa que ela vê. Canal externo (WhatsApp, Telegram): só com 'atender'
// (e nunca em `iniciadas`, que são só as conversas que a própria pessoa começou).
export async function conversasVisiveis(user, esc, { iniciadas = false } = {}) {
  if (ehDonoDoEscopo(esc)) return null;
  const externos = !iniciadas && can(user, 'atender');
  const rows = await db.all(
    `WITH RECURSIVE vis(id) AS (
       SELECT c.id FROM conversations c
        WHERE c.org_id = $1 AND (
          (c.channel = 'teste' AND c.external_id = $2)
          OR (c.channel = 'agendada' AND EXISTS (SELECT 1 FROM agent_schedules s WHERE s.org_id = c.org_id AND c.external_id = 'schedule:' || s.id AND s.created_by = $3))
          OR ($4 AND c.channel NOT IN ('teste', 'agendada', 'interno')))
       UNION
       SELECT c.id FROM conversations c JOIN vis v ON c.channel = 'interno' AND split_part(c.external_id, ':', 2) = v.id::text
        WHERE c.org_id = $1 AND split_part(c.external_id, ':', 1) IN ('handoff', 'consulta')
     ) SELECT id FROM vis`,
    [user.orgId, `user:${user.id}`, user.id, externos],
  );
  return rows.map((r) => r.id);
}

// ---------- Ações dos gestores (aprovações) ----------
// Gestor de área: quem age na área. PENN e transversais: o dono e quem começou a conversa.
export { areasDoAgente };
// A pessoa tem o nível em alguma das áreas do gestor (o Comercial e Marketing vale nas duas).
export const agenteNoNivel = (esc, agent, nivel) => areasDoAgente(agent).some((a) => pode(esc, a, nivel));
export function runVisivel(esc, run, iniciadas) {
  if (ehDonoDoEscopo(esc)) return true;
  const agente = { area: run.agent_area, gestor: run.agent_gestor };
  if (areasDoAgente(agente).length) return agenteNoNivel(esc, agente, 'agir');
  return Boolean(run.conversation_id) && (iniciadas || []).includes(run.conversation_id);
}

// O mesmo recorte de ações em SQL (apelido r = action_runs). null para o dono.
export async function filtroRunsSql(user, esc, n) {
  if (ehDonoDoEscopo(esc)) return null;
  const agentes = await db.all('SELECT id, area, gestor FROM agents WHERE org_id = $1', [user.orgId]);
  const daArea = agentes.filter((a) => agenteNoNivel(esc, a, 'agir'));
  const semArea = agentes.filter((a) => !areasDoAgente(a).length).map((a) => a.id);
  const iniciadas = await conversasVisiveis(user, esc, { iniciadas: true });
  return {
    sql: `(r.agent_id = ANY($${n}::int[]) OR (r.agent_id = ANY($${n + 1}::int[]) AND r.conversation_id = ANY($${n + 2}::int[])))`,
    params: [daArea.map((a) => a.id), semArea, iniciadas],
  };
}

// A ação do gestor, se estiver no escopo da pessoa (senão null: a rota responde 404).
export async function runNoEscopo(user, esc, runId) {
  const r = await db.get(
    `SELECT r.id, r.conversation_id, a.area AS agent_area, a.gestor AS agent_gestor FROM action_runs r LEFT JOIN agents a ON a.id = r.agent_id
      WHERE r.id = $1 AND r.org_id = $2`,
    [runId, user.orgId],
  );
  if (!r) return null;
  const iniciadas = ehDonoDoEscopo(esc) ? null : await conversasVisiveis(user, esc, { iniciadas: true });
  return runVisivel(esc, r, iniciadas) ? r : null;
}

// Gestor com quem a pessoa pode conversar: o PENN e os gestores das áreas em que ela tem registros.
export function podeConversarCom(esc, agent) {
  // Fora do MVP (só Financeiro, Comercial e Marketing): ninguém conversa, nem o dono.
  if (!agenteNoMvp(agent)) return false;
  if (ehDonoDoEscopo(esc)) return true;
  if (agent.area === 'Interlocutor' || agent.gestor === 'orquestrador') return true;
  return agenteNoNivel(esc, agent, 'registros');
}

// Usuário da equipe a partir do id (para quem conversa com um gestor): mesmo cálculo de permissões da sessão.
export async function usuarioDaEquipe(orgId, userId) {
  const r = await db.get(
    `SELECT u.id, u.name, u.role, u.org_id, o.permissions, COALESCE(o.is_studio, false) AS studio
       FROM users u JOIN organizations o ON o.id = u.org_id WHERE u.id = $1 AND u.org_id = $2`,
    [userId, orgId],
  );
  if (!r) return null;
  const isStudio = Boolean(r.studio);
  return { id: r.id, name: r.name, role: r.role, orgId: r.org_id, isStudio, permissions: permissionsFor(r.role, r.permissions, isStudio) };
}

// Cadastro de pessoas: área, superiores e responsabilidades definem o escopo, então só o dono muda. Quem tem a função
// Equipe mexe nos demais campos (cargo) de quem está abaixo dela ou é de uma área em que age, nunca em si mesmo.
export function pessoaEditavel(esc, alvo) {
  if (ehDonoDoEscopo(esc)) return true;
  if (!alvo || alvo.id === esc.userId) return false;
  if (esc.abaixo.includes(alvo.id)) return true;
  const area = areaIdDe(alvo.area);
  return Boolean(area) && pode(esc, area, 'agir');
}
