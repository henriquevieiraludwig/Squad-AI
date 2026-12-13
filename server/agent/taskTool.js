// Ferramenta dos gestores: propor uma tarefa para o plano de ação.
// A tarefa entra no estado 1 (Entrada) e só vai para o ToDo da pessoa depois que alguém da equipe aprova (agenda).
import { db } from '../db.js';
import { newTask, TaskError, LEVELS } from '../../domain/tasks.js';
import { audit } from '../audit.js';
import { areaIdDe } from '../../shared/catalogoAreas.js';

export const TASK_TOOL = {
  name: 'criar_tarefa',
  description:
    'Propõe uma tarefa para o plano de ação da empresa (ToDo de 6 estados). Toda tarefa precisa de um responsável (pessoa da equipe, pelo nome), o que fazer, por quê e prazo; sem isso ela não é criada. Ela entra como "Entrada" e só vai para o ToDo da pessoa depois que alguém da equipe aprovar. Use para ações combinadas com o dono ou decididas em processos e reuniões. Nunca diga que a tarefa já está na agenda da pessoa.',
  input_schema: {
    type: 'object',
    properties: {
      o_que: { type: 'string', description: 'O que fazer, começando com verbo. Ex.: "Renegociar fornecedor de hortifruti".' },
      por_que: { type: 'string', description: 'Por que a tarefa existe. Ex.: "CMV acima do orçado em novembro".' },
      responsavel: { type: 'string', description: 'Nome (ou e-mail) da pessoa da equipe responsável.' },
      prazo: { type: 'string', description: 'Data limite no formato AAAA-MM-DD.' },
      nivel: { type: 'string', enum: Object.keys(LEVELS), description: 'critico (verificável no ERP ou documento), importante ou rotina.' },
      como: { type: 'string', description: 'Opcional: como fazer.' },
    },
    required: ['o_que', 'por_que', 'responsavel', 'prazo'],
  },
};

export async function runTaskTool(ctx, block) {
  const base = { type: 'tool_result', tool_use_id: block.id };
  const i = block.input || {};
  const who = String(i.responsavel || '').trim().toLowerCase();
  const people = await db.all('SELECT id, name, email FROM users WHERE org_id = $1', [ctx.orgId]);
  const matches = people.filter((p) => p.email.toLowerCase() === who || p.name.toLowerCase() === who || p.name.toLowerCase().split(/\s+/)[0] === who);
  if (matches.length !== 1) {
    const names = people.map((p) => p.name).join(', ');
    return { result: { ...base, is_error: true, content: matches.length ? `Há mais de uma pessoa com esse nome. Use o nome completo. Equipe: ${names}.` : `Não encontrei "${i.responsavel}" na equipe. Pessoas cadastradas: ${names}. Pergunte ao dono quem é o responsável.` } };
  }
  let t;
  try {
    t = newTask({ what: i.o_que, why: i.por_que, responsibleId: matches[0].id, dueDate: i.prazo, level: i.nivel || 'importante', how: i.como });
  } catch (err) {
    if (err instanceof TaskError) return { result: { ...base, is_error: true, content: err.message } };
    throw err;
  }
  // A tarefa fica na área de quem executa (escopo por área: Ações, Planos e quem aprova).
  const resp = await db.get('SELECT area FROM users WHERE id = $1 AND org_id = $2', [t.responsibleId, ctx.orgId]);
  const row = await db.get(
    `INSERT INTO tasks (org_id, what, why, how, responsible_id, level, state, due_date, origin, agent_id, area)
     VALUES ($1, $2, $3, $4, $5, $6, 1, $7, 'agente', $8, $9) RETURNING id`,
    [ctx.orgId, t.what, t.why, t.how, t.responsibleId, t.level, t.dueDate, ctx.agentId, areaIdDe(resp?.area) || null],
  );
  await audit({ orgId: ctx.orgId, actorType: 'agente', actorId: ctx.agentId, action: 'tarefa_proposta', entity: 'task', entityId: row.id, after: t });
  return {
    run: { id: `task-${row.id}`, label: `Tarefa proposta: ${t.what}`, status: 'pendente', link: '/app/plano' },
    result: { ...base, content: `Tarefa #${row.id} proposta para ${matches[0].name}, prazo ${t.dueDate}. Ela aguarda aprovação da equipe em Plano de ação antes de entrar no ToDo da pessoa.` },
  };
}
