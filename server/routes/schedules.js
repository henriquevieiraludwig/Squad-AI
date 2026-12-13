// Tarefas agendadas dos agentes: listar, criar, editar, pausar, apagar e executar agora.
import { db, json } from '../db.js';
import { requireOrg } from '../auth.js';
import { enqueue } from '../jobs.js';
import { h } from './org.js';
import { validateSchedule, scheduleView, nextRunAt, createSchedule } from '../schedules.js';
import { escopoDe, ehDonoDoEscopo, podeConversarCom } from '../escopo.js';

const SELECT = `SELECT s.*, a.name AS agent_name, a.avatar AS agent_avatar, a.area AS agent_area, a.gestor AS agent_gestor, u.name AS created_by_name
                  FROM agent_schedules s JOIN agents a ON a.id = s.agent_id LEFT JOIN users u ON u.id = s.created_by`;

// Escopo das tarefas agendadas: o dono vê todas; os demais, as que criaram e as dos gestores com quem conversam.
// Mexer (editar, apagar, executar) só quem criou ou o dono. Instrução e último resultado: só quem criou e o dono.
const agenteDa = (r) => ({ area: r.agent_area, gestor: r.agent_gestor });
const ehCriador = (req, r) => r.created_by === req.user.id;
const visivel = (req, esc, r) => ehDonoDoEscopo(esc) || ehCriador(req, r) || podeConversarCom(esc, agenteDa(r));
const verAgendada = (req, esc, r) => {
  const v = scheduleView(r);
  if (ehDonoDoEscopo(esc) || ehCriador(req, r)) return { ...v, podeMexer: true };
  return { ...v, instruction: null, lastResult: null, conversationId: null, podeMexer: false };
};
// A agendada que a pessoa pode mexer, ou null (a rota responde 404).
async function agendadaDoCriador(req, esc) {
  const r = await db.get('SELECT * FROM agent_schedules WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
  if (!r) return null;
  return ehDonoDoEscopo(esc) || ehCriador(req, r) ? r : null;
}
const agenteDaEmpresa = (orgId, id) => db.get('SELECT id, area, gestor FROM agents WHERE id = $1 AND org_id = $2', [Number(id), orgId]);

export function registerScheduleRoutes(app) {
  app.get('/api/schedules', requireOrg(), h(async (req, res) => {
    const agentId = Number(req.query.agente) || null;
    const rows = await db.all(`${SELECT} WHERE s.org_id = $1 ${agentId ? 'AND s.agent_id = $2' : ''} ORDER BY s.active DESC, s.next_run_at NULLS LAST, s.id DESC`, agentId ? [req.user.orgId, agentId] : [req.user.orgId]);
    const esc = await escopoDe(req.user);
    res.json({ schedules: rows.filter((r) => visivel(req, esc, r)).map((r) => verAgendada(req, esc, r)) });
  }));

  app.post('/api/schedules', requireOrg('agendadas'), h(async (req, res) => {
    const agent = await agenteDaEmpresa(req.user.orgId, req.body?.agentId);
    const { fields, data } = validateSchedule(req.body);
    if (!agent) fields.agentId = 'Escolha o agente.';
    else if (!podeConversarCom(await escopoDe(req.user), agent)) return res.status(403).json({ error: 'Você não conversa com este gestor.' });
    if (Object.keys(fields).length) return res.status(400).json({ error: 'Revise os campos destacados.', fields });
    const row = await createSchedule(req.user.orgId, agent.id, data, req.user.id);
    res.status(201).json({ schedule: { ...scheduleView(await db.get(`${SELECT} WHERE s.id = $1`, [row.id])), podeMexer: true } });
  }));

  app.put('/api/schedules/:id', requireOrg('agendadas'), h(async (req, res) => {
    const esc = await escopoDe(req.user);
    const current = await agendadaDoCriador(req, esc);
    if (!current) return res.status(404).json({ error: 'Tarefa não encontrada.' });
    // Pausar/retomar sem mandar o resto.
    const body = Object.keys(req.body || {}).length === 1 && 'active' in req.body
      ? {
          title: current.title,
          instruction: current.instruction,
          frequency: current.frequency,
          runTime: current.run_time,
          weekdays: current.weekdays,
          dayOfMonth: current.day_of_month,
          runDate: current.run_date,
          notifyEmail: current.notify_email,
          agentId: current.agent_id,
          active: req.body.active,
        }
      : req.body;
    const agent = await agenteDaEmpresa(req.user.orgId, body.agentId ?? current.agent_id);
    const { fields, data } = validateSchedule(body);
    // Reativar uma tarefa "uma vez" que já passou exige uma data nova.
    if (!agent) fields.agentId = 'Escolha o agente.';
    else if (!podeConversarCom(esc, agent)) return res.status(403).json({ error: 'Você não conversa com este gestor.' });
    if (Object.keys(fields).length) return res.status(400).json({ error: 'Revise os campos destacados.', fields });
    const next = data.active ? nextRunAt({ frequency: data.frequency, run_time: data.runTime, weekdays: data.weekdays, day_of_month: data.dayOfMonth, run_date: data.runDate }) : null;
    await db.run(
      `UPDATE agent_schedules SET agent_id = $3, title = $4, instruction = $5, frequency = $6, run_time = $7, weekdays = $8, day_of_month = $9,
              run_date = $10, notify_email = $11, active = $12, next_run_at = $13 WHERE id = $1 AND org_id = $2`,
      [current.id, req.user.orgId, agent.id, data.title, data.instruction, data.frequency, data.runTime, json(data.weekdays), data.dayOfMonth, data.runDate, data.notifyEmail, data.active, next],
    );
    res.json({ schedule: verAgendada(req, esc, await db.get(`${SELECT} WHERE s.id = $1`, [current.id])) });
  }));

  app.delete('/api/schedules/:id', requireOrg('agendadas'), h(async (req, res) => {
    const s = await agendadaDoCriador(req, await escopoDe(req.user));
    if (!s) return res.status(404).json({ error: 'Tarefa não encontrada.' });
    await db.run('DELETE FROM agent_schedules WHERE id = $1 AND org_id = $2', [s.id, req.user.orgId]);
    res.json({ ok: true });
  }));

  // Executa agora, sem mudar o próximo horário.
  app.post('/api/schedules/:id/run', requireOrg('agendadas'), h(async (req, res) => {
    const s = await agendadaDoCriador(req, await escopoDe(req.user));
    if (!s) return res.status(404).json({ error: 'Tarefa não encontrada.' });
    await enqueue('tarefa_agendada', { scheduleId: s.id });
    res.json({ ok: true });
  }));
}
