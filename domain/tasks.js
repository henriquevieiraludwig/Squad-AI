// ToDo individual em 6 estados: a tarefa só fecha com prova.
// 1 Entrada → 2 Agenda → 3 Lembrete → 4 Execução/Confirmação → 5 Validação → 6 Fechamento.
// Regras: RN-05 (confirmar não é validar: atores distintos) e RN-06 (responsável e 5W2H obrigatórios).

export class TaskError extends Error {}

export const STATES = [
  { n: 1, id: 'entrada', label: 'Entrada' },
  { n: 2, id: 'agenda', label: 'Agenda' },
  { n: 3, id: 'lembrete', label: 'Lembrete' },
  { n: 4, id: 'execucao', label: 'Execução' },
  { n: 5, id: 'validacao', label: 'Validação' },
  { n: 6, id: 'fechamento', label: 'Fechamento' },
];

export const LEVELS = {
  critico: { label: 'Crítico', evidence: 'verificável no ERP ou em documento', remind: 1, escalate: 3, escalateTo: 'dono', cyclesTo: 'renegociação' },
  importante: { label: 'Importante', evidence: 'declaração com anexo simples', remind: 1, escalate: 3, escalateTo: 'superior', cyclesTo: 'revisão do plano' },
  rotina: { label: 'Rotina', evidence: 'confirmação prática', remind: 3, escalate: 7, escalateTo: 'superior', cyclesTo: null },
};

const DAY = 86400000;
const dayOf = (d) => {
  const x = new Date(d);
  return Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate());
};
const clean = (v, max = 500) => String(v ?? '').trim().slice(0, max);

// RN-06: toda tarefa tem um nome responsável, o que fazer, por quê e quando.
export function newTask(input) {
  const t = {
    what: clean(input.what, 200),
    why: clean(input.why, 500),
    responsibleId: Number(input.responsibleId) || null,
    dueDate: input.dueDate ? new Date(input.dueDate).toISOString().slice(0, 10) : null,
    level: input.level || 'importante',
    where: clean(input.where, 200),
    how: clean(input.how, 500),
    howMuch: clean(input.howMuch, 100),
  };
  const missing = [];
  if (!t.what) missing.push('o que fazer');
  if (!t.why) missing.push('por quê');
  if (!t.responsibleId) missing.push('responsável');
  if (!t.dueDate) missing.push('prazo');
  if (missing.length) throw new TaskError(`Toda tarefa tem um nome. Falta: ${missing.join(', ')}.`);
  if (!LEVELS[t.level]) throw new TaskError('Nível inválido: use crítico, importante ou rotina.');
  return { ...t, state: 1 };
}

// Agenda (2): a Secretária põe no ToDo da pessoa.
export function schedule(task) {
  if (task.state !== 1) throw new TaskError('Só uma tarefa em Entrada pode ser agendada.');
  return { ...task, state: 2 };
}

// Lembrete (3) e Execução (4) avançam pela data: no dia, lembra; depois do lembrete, está em execução.
export function advanceByDate(task, today = new Date()) {
  if (task.state === 2 && dayOf(today) >= dayOf(task.dueDate) - DAY) return { ...task, state: 3 };
  if (task.state === 3 && dayOf(today) >= dayOf(task.dueDate)) return { ...task, state: 4 };
  return task;
}

// Confirmação: quem executou diz que fez e anexa a evidência. A tarefa vai para Validação (5).
export function confirm(task, { actorId, evidence }) {
  if (task.state >= 5) throw new TaskError(task.state === 6 ? 'A tarefa já foi fechada.' : 'A tarefa já foi confirmada e espera validação.');
  if (Number(actorId) !== Number(task.responsibleId)) throw new TaskError('Só o responsável confirma a própria tarefa.');
  const ev = { note: clean(evidence?.note, 1000), file: clean(evidence?.file, 200) };
  if (task.level !== 'rotina' && !ev.file && !ev.note) throw new TaskError(`Para confirmar, anexe a evidência (${LEVELS[task.level].evidence}).`);
  if (task.level === 'critico' && !ev.file) throw new TaskError(`Tarefa crítica pede evidência verificável: ${LEVELS.critico.evidence}.`);
  return { ...task, state: 5, confirmedBy: Number(actorId), evidence: ev };
}

// Validação: o Gestor de Projetos (ou quem valida) confere a evidência. RN-05: quem confirmou não valida.
export function validate(task, { actorId, approved, note }) {
  if (task.state !== 5) throw new TaskError('Só uma tarefa confirmada pode ser validada.');
  if (Number(actorId) === Number(task.confirmedBy)) throw new TaskError('Confirmar não é validar: quem executou a tarefa não pode validá-la.');
  if (approved === false) {
    // Evidência insuficiente: volta para a execução e a régua continua.
    return { ...task, state: 4, adjustNote: clean(note, 500), confirmedBy: null };
  }
  return { ...task, state: 6, validatedBy: Number(actorId) };
}

// Régua de escalonamento por nível: lembrete em D+x; escala em D+y; ciclos levam à renegociação/revisão.
export function escalation(task, today = new Date()) {
  if (task.state >= 5) return { status: task.state === 6 ? 'fechada' : 'aguarda_validacao', daysLate: 0 };
  const late = Math.floor((dayOf(today) - dayOf(task.dueDate)) / DAY);
  if (late <= 0) return { status: 'em_dia', daysLate: 0 };
  const rule = LEVELS[task.level];
  if (late >= rule.escalate) {
    const cycles = Math.floor(late / rule.escalate);
    return {
      status: rule.cyclesTo && cycles >= 3 ? 'revisar' : 'escalar',
      to: rule.cyclesTo && cycles >= 3 ? rule.cyclesTo : rule.escalateTo,
      daysLate: late,
      cycles,
    };
  }
  if (late >= rule.remind) return { status: 'lembrete', to: 'responsavel', daysLate: late, cycles: 0 };
  return { status: 'em_dia', daysLate: late };
}

// Rótulo da situação, como nas telas ("Atrasada D+3", "Confirmada, falta validar").
export function situation(task, today = new Date()) {
  if (task.state === 6) return { label: 'Validada', tone: 'ok' };
  if (task.state === 5) return { label: 'Confirmada, falta validar', tone: 'info' };
  const e = escalation(task, today);
  if (e.daysLate > 0) return { label: `Atrasada D+${e.daysLate}`, tone: task.level === 'rotina' && e.daysLate < 3 ? 'warn' : e.daysLate >= 3 ? 'danger' : 'warn' };
  return { label: STATES[task.state - 1].label, tone: 'neutral' };
}
