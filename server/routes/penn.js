import { AREA_BY_ID } from '../../shared/catalogoAreas.js';
import { garantirGestores } from '../agent/gestoresProntos.js';
import { interlocutorModelo } from '../estudio.js';
// PENN App, onda 1: mapa de responsáveis, plano de ação (ToDo de 6 estados), diretrizes do dono,
// PENN informal, auditoria e a lista do dia. As regras ficam em domain/ (testadas); aqui só há leitura e gravação.
import { db, json } from '../db.js';
import { requireOrg, can } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { decideRun } from '../agent/runtime.js';
import { ACTION_BY_ID } from '../../shared/catalog.js';
import { newTask, schedule, advanceByDate, confirm, validate, escalation, situation, TaskError, LEVELS, STATES } from '../../domain/tasks.js';
import { completeness, CHAPTERS } from '../../domain/penn.js';

const PENN_ROLE = [
  'Você é o PENN, o interlocutor único do dono e da equipe. Recebe a pergunta, consulta quem sabe (os gestores de IA da empresa, com a ferramenta passar_tarefa), aponta contradições e responde uma vez só.',
  'Quando duas áreas divergirem, mostre as duas posições com os dados de cada uma e pergunte ao dono; nunca esconda a divergência e nunca decida pelo dono.',
  'Nunca invente número: todo número precisa vir de uma ferramenta ou documento, com fonte e período. Se a fonte estiver fora do ar ou faltar dado, diga isso em vez de estimar.',
  'Tom de "papo de dono": português do Brasil, direto, no máximo uma pergunta por mensagem.',
  'Para combinar uma ação com alguém da equipe, proponha a tarefa com criar_tarefa (responsável, o que, por quê e prazo); ela só entra no ToDo da pessoa depois de aprovada.',
].join('\n');

const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const today = () => new Date();

// Linha do banco → objeto do domínio.
const toDomain = (r) => ({
  id: r.id,
  what: r.what,
  why: r.why,
  where: r.where_text,
  how: r.how,
  howMuch: r.how_much,
  responsibleId: r.responsible_id,
  level: r.level,
  state: r.state,
  dueDate: r.due_date instanceof Date ? r.due_date.toISOString().slice(0, 10) : String(r.due_date).slice(0, 10),
  confirmedBy: r.confirmed_by,
  evidence: r.evidence,
  adjustNote: r.adjust_note,
});

function view(r, user) {
  const t = toDomain(r);
  const sit = situation(t, today());
  const esc = escalation(t, today());
  return {
    ...t,
    origin: r.origin,
    agentName: r.agent_name || null,
    responsibleName: r.responsible_name,
    confirmedByName: r.confirmed_name || null,
    validatedByName: r.validated_name || null,
    confirmedAt: r.confirmed_at,
    validatedAt: r.validated_at,
    createdAt: r.created_at,
    levelLabel: LEVELS[t.level].label,
    evidenceRule: LEVELS[t.level].evidence,
    stateLabel: STATES[t.state - 1].label,
    situation: sit,
    escalation: esc,
    canConfirm: t.state < 5 && t.state > 1 && t.responsibleId === user.id,
    canValidate: t.state === 5 && can(user, 'tarefas') && t.confirmedBy !== user.id,
    canSchedule: t.state === 1 && can(user, 'tarefas'),
  };
}

const TASK_SELECT = `SELECT t.*, r.name AS responsible_name, c.name AS confirmed_name, v.name AS validated_name, a.name AS agent_name
  FROM tasks t JOIN users r ON r.id = t.responsible_id
  LEFT JOIN users c ON c.id = t.confirmed_by LEFT JOIN users v ON v.id = t.validated_by LEFT JOIN agents a ON a.id = t.agent_id`;

// Lembrete e execução avançam pela data: atualiza ao ler, sem consulta em loop.
async function refreshByDate(rows) {
  for (const r of rows) {
    if (r.state !== 2 && r.state !== 3) continue;
    let t = toDomain(r);
    let next = advanceByDate(t, today());
    if (next.state !== t.state) next = advanceByDate(next, today());
    if (next.state !== r.state) {
      await db.run('UPDATE tasks SET state = $2, updated_at = now() WHERE id = $1', [r.id, next.state]);
      r.state = next.state;
    }
  }
  return rows;
}

async function loadTask(req) {
  const r = await db.get(`${TASK_SELECT} WHERE t.id = $1 AND t.org_id = $2`, [Number(req.params.id), req.user.orgId]);
  if (!r) {
    const e = new Error('Tarefa não encontrada.');
    e.status = 404;
    throw e;
  }
  await refreshByDate([r]);
  return r;
}

const fail = (res, err) => {
  if (err instanceof TaskError) return res.status(400).json({ error: err.message });
  if (err.status) return res.status(err.status).json({ error: err.message });
  throw err;
};

export function registerPennRoutes(app) {
  // ---------- Pessoas e mapa de responsáveis ----------
  app.get('/api/people', requireOrg(), h(async (req, res) => {
    const rows = await db.all(
      `SELECT u.id, u.name, u.email, u.role, u.job_title, u.area, u.superior_id, s.name AS superior_name
         FROM users u LEFT JOIN users s ON s.id = u.superior_id WHERE u.org_id = $1 ORDER BY u.name`,
      [req.user.orgId],
    );
    res.json({
      people: rows.map((r) => ({ id: r.id, name: r.name, email: r.email, role: r.role, jobTitle: r.job_title, area: r.area, superiorId: r.superior_id, superiorName: r.superior_name })),
    });
  }));

  app.put('/api/people/:id', requireOrg('equipe'), h(async (req, res) => {
    const id = Number(req.params.id);
    const before = await db.get('SELECT id, job_title, area, superior_id FROM users WHERE id = $1 AND org_id = $2', [id, req.user.orgId]);
    if (!before) return res.status(404).json({ error: 'Pessoa não encontrada.' });
    const superiorId = req.body?.superiorId ? Number(req.body.superiorId) : null;
    if (superiorId === id) return res.status(400).json({ error: 'A pessoa não pode ser superior de si mesma.' });
    if (superiorId && !(await db.get('SELECT 1 FROM users WHERE id = $1 AND org_id = $2', [superiorId, req.user.orgId]))) {
      return res.status(400).json({ error: 'Superior não encontrado na equipe.' });
    }
    const after = { job_title: clean(req.body?.jobTitle, 80), area: clean(req.body?.area, 60), superior_id: superiorId };
    await db.run('UPDATE users SET job_title = $2, area = $3, superior_id = $4 WHERE id = $1', [id, after.job_title, after.area, after.superior_id]);
    await audit({ ...actor(req), action: 'mapa_responsaveis_alterado', entity: 'user', entityId: id, before, after });
    res.json({ ok: true });
  }));

  // ---------- Plano de ação e Meu ToDo ----------
  app.get('/api/tasks', requireOrg(), h(async (req, res) => {
    const mine = req.query.scope === 'mine';
    const rows = await db.all(
      `${TASK_SELECT} WHERE t.org_id = $1 ${mine ? 'AND t.responsible_id = $2' : ''} ORDER BY (t.state = 6), t.due_date ASC, t.id DESC LIMIT 300`,
      mine ? [req.user.orgId, req.user.id] : [req.user.orgId],
    );
    await refreshByDate(rows);
    res.json({ tasks: rows.map((r) => view(r, req.user)), levels: LEVELS, states: STATES });
  }));

  // Tarefa criada por uma pessoa com permissão já é uma ação aprovada: vai direto para a agenda (estado 2).
  app.post('/api/tasks', requireOrg('tarefas'), h(async (req, res) => {
    try {
      const b = req.body || {};
      const t = newTask({ what: b.what, why: b.why, responsibleId: b.responsibleId, dueDate: b.dueDate, level: b.level, where: b.where, how: b.how, howMuch: b.howMuch });
      if (!(await db.get('SELECT 1 FROM users WHERE id = $1 AND org_id = $2', [t.responsibleId, req.user.orgId]))) {
        return res.status(400).json({ error: 'O responsável precisa ser alguém da equipe.' });
      }
      const s = schedule(t);
      const row = await db.get(
        `INSERT INTO tasks (org_id, what, why, where_text, how, how_much, responsible_id, level, state, due_date, origin, created_by, area, requested_by_area)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'manual', $11, $12, $13) RETURNING id`,
        [req.user.orgId, s.what, s.why, s.where, s.how, s.howMuch, s.responsibleId, s.level, s.state, s.dueDate, req.user.id, AREA_BY_ID[b.area] ? b.area : null, AREA_BY_ID[b.requestedByArea] ? b.requestedByArea : null],
      );
      await audit({ ...actor(req), action: 'tarefa_criada', entity: 'task', entityId: row.id, after: s });
      res.status(201).json({ id: row.id });
    } catch (err) {
      fail(res, err);
    }
  }));

  // Tarefa proposta por um gestor (Entrada): uma pessoa aprova e ela entra na agenda.
  app.post('/api/tasks/:id/schedule', requireOrg('tarefas'), h(async (req, res) => {
    try {
      const r = await loadTask(req);
      const next = schedule(toDomain(r));
      await db.run('UPDATE tasks SET state = $2, updated_at = now() WHERE id = $1', [r.id, next.state]);
      await audit({ ...actor(req), action: 'tarefa_agendada', entity: 'task', entityId: r.id, before: { state: r.state }, after: { state: next.state } });
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  }));

  app.post('/api/tasks/:id/confirm', requireOrg(), h(async (req, res) => {
    try {
      const r = await loadTask(req);
      const next = confirm(toDomain(r), { actorId: req.user.id, evidence: { note: req.body?.note, file: req.body?.file } });
      await db.run('UPDATE tasks SET state = 5, confirmed_by = $2, confirmed_at = now(), evidence = $3, updated_at = now() WHERE id = $1', [r.id, req.user.id, json(next.evidence)]);
      await audit({ ...actor(req), action: 'tarefa_confirmada', entity: 'task', entityId: r.id, before: { state: r.state }, after: { state: 5, evidencia: next.evidence } });
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  }));

  app.post('/api/tasks/:id/validate', requireOrg('tarefas'), h(async (req, res) => {
    try {
      const r = await loadTask(req);
      const approved = req.body?.approved !== false;
      if (!approved && !clean(req.body?.note)) return res.status(400).json({ error: 'Diga o que falta na evidência para a pessoa ajustar.' });
      const next = validate(toDomain(r), { actorId: req.user.id, approved, note: req.body?.note });
      if (next.state === 6) await db.run('UPDATE tasks SET state = 6, validated_by = $2, validated_at = now(), updated_at = now() WHERE id = $1', [r.id, req.user.id]);
      else await db.run("UPDATE tasks SET state = 4, confirmed_by = NULL, confirmed_at = NULL, adjust_note = $2, updated_at = now() WHERE id = $1", [r.id, next.adjustNote]);
      await audit({ ...actor(req), action: approved ? 'tarefa_validada' : 'tarefa_ajuste_pedido', entity: 'task', entityId: r.id, before: { state: 5 }, after: { state: next.state, nota: next.adjustNote || undefined } });
      res.json({ ok: true, state: next.state });
    } catch (err) {
      fail(res, err);
    }
  }));

  // ---------- Diretrizes permanentes do dono ----------
  app.get('/api/directives', requireOrg(), h(async (req, res) => {
    const rows = await db.all(
      `SELECT d.*, u.name AS created_by_name FROM directives d LEFT JOIN users u ON u.id = d.created_by WHERE d.org_id = $1 AND d.revoked_at IS NULL ORDER BY d.id DESC`,
      [req.user.orgId],
    );
    res.json({ directives: rows.map((d) => ({ id: d.id, text: d.text, scope: d.scope, createdAt: d.created_at, createdBy: d.created_by_name })) });
  }));

  app.post('/api/directives', requireOrg('diretrizes'), h(async (req, res) => {
    const text = clean(req.body?.text, 300);
    if (text.length < 5) return res.status(400).json({ error: 'Escreva a diretriz.' });
    const scope = clean(req.body?.scope, 60) || 'todos';
    const row = await db.get('INSERT INTO directives (org_id, text, scope, created_by) VALUES ($1, $2, $3, $4) RETURNING id', [req.user.orgId, text, scope, req.user.id]);
    await audit({ ...actor(req), action: 'diretriz_criada', entity: 'directive', entityId: row.id, after: { text, scope } });
    res.status(201).json({ id: row.id });
  }));

  app.put('/api/directives/:id', requireOrg('diretrizes'), h(async (req, res) => {
    const before = await db.get('SELECT text, scope FROM directives WHERE id = $1 AND org_id = $2 AND revoked_at IS NULL', [Number(req.params.id), req.user.orgId]);
    if (!before) return res.status(404).json({ error: 'Diretriz não encontrada.' });
    const text = clean(req.body?.text, 300) || before.text;
    const scope = clean(req.body?.scope, 60) || before.scope;
    await db.run('UPDATE directives SET text = $2, scope = $3 WHERE id = $1', [Number(req.params.id), text, scope]);
    await audit({ ...actor(req), action: 'diretriz_editada', entity: 'directive', entityId: req.params.id, before, after: { text, scope } });
    res.json({ ok: true });
  }));

  app.post('/api/directives/:id/revoke', requireOrg('diretrizes'), h(async (req, res) => {
    const r = await db.get('UPDATE directives SET revoked_at = now(), revoked_by = $3 WHERE id = $1 AND org_id = $2 AND revoked_at IS NULL RETURNING text', [Number(req.params.id), req.user.orgId, req.user.id]);
    if (!r) return res.status(404).json({ error: 'Diretriz não encontrada.' });
    await audit({ ...actor(req), action: 'diretriz_revogada', entity: 'directive', entityId: req.params.id, before: { text: r.text } });
    res.json({ ok: true });
  }));

  // ---------- PENN informal (9 capítulos) ----------
  app.get('/api/penn', requireOrg(), h(async (req, res) => {
    const rows = await db.all('SELECT chapter, origin, scores, text, created_at FROM penn_fragments WHERE org_id = $1 ORDER BY id DESC', [req.user.orgId]);
    res.json({ ...completeness(rows), recent: rows.slice(0, 20).map((r) => ({ chapter: r.chapter, origin: r.origin, text: r.text, createdAt: r.created_at })) });
  }));

  app.post('/api/penn/fragments', requireOrg('diretrizes'), h(async (req, res) => {
    const chapter = Number(req.body?.chapter);
    const text = clean(req.body?.text, 1000);
    if (!Number.isInteger(chapter) || chapter < 1 || chapter > CHAPTERS) return res.status(400).json({ error: 'Escolha um capítulo de 1 a 9.' });
    if (text.length < 5) return res.status(400).json({ error: 'Escreva o conteúdo do fragmento.' });
    await db.run('INSERT INTO penn_fragments (org_id, chapter, text, origin, created_by) VALUES ($1, $2, $3, $4, $5)', [req.user.orgId, chapter, text, clean(req.body?.origin, 60) || 'Manual', req.user.id]);
    await audit({ ...actor(req), action: 'penn_fragmento', entity: 'penn', entityId: chapter, after: { text } });
    res.status(201).json({ ok: true });
  }));

  // ---------- Auditoria (só leitura) ----------
  app.get('/api/audit', requireOrg('auditoria'), h(async (req, res) => {
    const rows = await db.all('SELECT * FROM audit_log WHERE org_id = $1 ORDER BY id DESC LIMIT 200', [req.user.orgId]);
    res.json({ entries: rows.map((r) => ({ id: Number(r.id), actorType: r.actor_type, actorId: r.actor_id, actorLabel: r.actor_label, action: r.action, entity: r.entity, entityId: r.entity_id, before: r.before, after: r.after, at: r.created_at })) });
  }));

  // ---------- Aprovação em lote ----------
  app.post('/api/approvals/batch', requireOrg('aprovar'), h(async (req, res) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Boolean).slice(0, 50);
    if (!ids.length) return res.status(400).json({ error: 'Selecione ao menos um item.' });
    const results = [];
    for (const id of ids) {
      try {
        const r = await decideRun({ orgId: req.user.orgId, runId: id, userId: req.user.id, approve: true });
        results.push({ id, status: r.status });
      } catch (err) {
        results.push({ id, error: err.message });
      }
    }
    res.json({ results });
  }));

  // ---------- Interlocutor único (A0) ----------
  // O chat principal conversa com o PENN. Ele encaminha aos gestores especialistas (passar_tarefa),
  // consolida e mostra divergências, sem decidir pelo dono.
  app.post('/api/penn/agent', requireOrg(), h(async (req, res) => {
    let a = await db.get("SELECT id, name, area FROM agents WHERE org_id = $1 AND area = 'Interlocutor' ORDER BY id LIMIT 1", [req.user.orgId]);
    if (!a) {
      // No cliente, o PENN é uma cópia do PENN treinado pela EC11 (quando a EC11 já tem o dela).
      const modelo = req.user.isStudio ? null : await interlocutorModelo();
      a = await db.get(
        `INSERT INTO agents (org_id, name, area, role_description, avatar, template_id, created_by) VALUES ($1, 'PENN', 'Interlocutor', $2, 'avatar-1', $3, $4) RETURNING id, name, area`,
        [req.user.orgId, PENN_ROLE, modelo?.id ?? null, req.user.id],
      );
      await audit({ ...actor(req), action: 'interlocutor_criado', entity: 'agent', entityId: a.id });
    }
    if (req.user.isStudio) await garantirGestores(req.user.orgId, req.user.id);
    res.json({ agent: a });
  }));

  // ---------- Início: a lista do dia em 4 blocos ----------
  app.get('/api/home', requireOrg(), h(async (req, res) => {
    const o = req.user.orgId;
    const [runs, rows] = await Promise.all([
      can(req.user, 'aprovar')
        ? db.all(`SELECT r.id, r.action_id, r.input, r.requested_at, a.name AS agent_name, a.area AS agent_area FROM action_runs r LEFT JOIN agents a ON a.id = r.agent_id WHERE r.org_id = $1 AND r.status = 'pendente' ORDER BY r.id DESC LIMIT 20`, [o])
        : [],
      db.all(`${TASK_SELECT} WHERE t.org_id = $1 AND t.state < 6 ORDER BY t.due_date ASC LIMIT 200`, [o]),
    ]);
    await refreshByDate(rows);
    const tasks = rows.map((r) => view(r, req.user));
    const todayStr = new Date().toISOString().slice(0, 10);
    const waiting = [
      ...runs.map((r) => ({ kind: 'acao', id: r.id, title: ACTION_BY_ID[r.action_id]?.label || r.action_id, by: r.agent_name, area: r.agent_area, at: r.requested_at })),
      ...tasks.filter((t) => t.canValidate).map((t) => ({ kind: 'validar', id: t.id, title: `Validar: ${t.what}`, by: t.responsibleName, at: t.confirmedAt })),
      ...tasks.filter((t) => t.canSchedule).map((t) => ({ kind: 'agendar', id: t.id, title: `Aprovar tarefa: ${t.what}`, by: t.agentName || 'Gestor', at: t.createdAt })),
    ];
    // Relatórios da operação: só dado do próprio sistema (tarefas e ações dos gestores), com período declarado.
    const [byState, weeks] = await Promise.all([
      db.all('SELECT state, COUNT(*)::int AS n FROM tasks WHERE org_id = $1 GROUP BY state', [o]),
      db.all(
        `SELECT to_char(date_trunc('week', requested_at), 'YYYY-MM-DD') AS week,
                COUNT(*) FILTER (WHERE status = 'executada')::int AS executed,
                COUNT(*) FILTER (WHERE status = 'recusada')::int AS refused,
                COUNT(*) FILTER (WHERE status = 'pendente')::int AS pending
           FROM action_runs WHERE org_id = $1 AND requested_at >= date_trunc('week', now()) - interval '7 weeks'
          GROUP BY 1`,
        [o],
      ),
    ]);
    const weekList = [];
    const monday = new Date();
    monday.setUTCHours(0, 0, 0, 0);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    for (let i = 7; i >= 0; i--) {
      const w = new Date(monday.getTime() - i * 7 * 86_400_000).toISOString().slice(0, 10);
      const row = weeks.find((x) => x.week === w);
      weekList.push({ week: w, executed: row?.executed || 0, refused: row?.refused || 0, pending: row?.pending || 0 });
    }
    const reports = {
      tasksByState: STATES.map((st) => ({ state: st.n, label: st.label, n: byState.find((r) => r.state === st.n)?.n || 0 })),
      actionsByWeek: weekList,
      onTime: { open: tasks.filter((t) => t.state < 5).length, late: tasks.filter((t) => t.escalation.daysLate > 0 && t.state < 5).length },
    };
    res.json({
      reports,
      waiting,
      overdue: tasks.filter((t) => t.escalation.daysLate > 0 && t.state < 5),
      today: tasks.filter((t) => t.dueDate === todayStr && t.state < 5),
      mine: tasks.filter((t) => t.responsibleId === req.user.id && t.state < 6).slice(0, 10),
    });
  }));
}
