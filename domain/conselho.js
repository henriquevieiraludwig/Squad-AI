// Conselho Fiscal mensal e ata (Onda 4). A ata só fecha com cada decisão virando tarefa com
// responsável, prazo e 5W2H (RN-06). Ata fechada não muda. Sem dependência de server/.
import { newTask, schedule, TaskError } from './tasks.js';

export class ConselhoError extends Error {}

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);

export function checarMes(mes) {
  if (!MES.test(String(mes || ''))) throw new ConselhoError('Informe o mês no formato AAAA-MM.');
  return mes;
}

// Rascunho: limpa os campos, sem exigir nada ainda.
export function limparRascunho({ participantes = [], pauta = '', notas = '', decisoes = [] } = {}) {
  return {
    participantes: (Array.isArray(participantes) ? participantes : []).map((p) => clean(p, 80)).filter(Boolean).slice(0, 30),
    pauta: clean(pauta, 4000),
    notas: clean(notas, 8000),
    decisoes: (Array.isArray(decisoes) ? decisoes : []).slice(0, 40).map((d) => ({
      what: clean(d.what, 200),
      why: clean(d.why, 500),
      where: clean(d.where, 200),
      how: clean(d.how, 500),
      howMuch: clean(d.howMuch, 100),
      responsibleId: Number(d.responsibleId) || null,
      dueDate: d.dueDate ? clean(d.dueDate, 10) : null,
      level: d.level || 'importante',
    })),
  };
}

// Fechamento: valida a ata e devolve as tarefas já agendadas (estado 2), uma por decisão.
export function fecharAta({ status, participantes, decisoes }, { equipe = [] } = {}) {
  if (status === 'fechada') throw new ConselhoError('Esta ata já foi fechada e não muda mais.');
  if (!participantes?.length) throw new ConselhoError('Registre quem participou do Conselho.');
  if (!decisoes?.length) throw new ConselhoError('Registre ao menos uma decisão. Se o mês não pede ação, escreva isso como decisão de rotina com responsável.');
  const ids = new Set(equipe.map(Number));
  return decisoes.map((d, i) => {
    try {
      const t = schedule(newTask(d));
      if (ids.size && !ids.has(t.responsibleId)) throw new TaskError('o responsável precisa ser alguém da equipe');
      return t;
    } catch (e) {
      if (e instanceof TaskError) throw new ConselhoError(`Decisão ${i + 1}: ${e.message}`);
      throw e;
    }
  });
}
