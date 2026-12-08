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
      // Conselho Consultivo: a decisão também vira objetivo da empresa no planejamento estratégico.
      virarObjetivo: Boolean(d.virarObjetivo),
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

// Conselho Fiscal (números do mês) e Conselho Consultivo (estratégia: SWOT e PESTEL).
export const TIPOS_CONSELHO = {
  fiscal: { id: 'fiscal', label: 'Conselho Fiscal' },
  consultivo: { id: 'consultivo', label: 'Conselho Consultivo' },
};
export const tipoConselho = (k) => (TIPOS_CONSELHO[k] ? k : 'fiscal');

export const SWOT = [
  ['forcas', 'Forças'],
  ['fraquezas', 'Fraquezas'],
  ['oportunidades', 'Oportunidades'],
  ['ameacas', 'Ameaças'],
];
export const PESTEL = [
  ['politico', 'Político'],
  ['economico', 'Econômico'],
  ['social', 'Social'],
  ['tecnologico', 'Tecnológico'],
  ['ambiental', 'Ambiental'],
  ['legal', 'Legal'],
];

// Análise do Consultivo: só texto escrito pelas pessoas (nada inventado), com limite de tamanho.
export function limparAnalise(a = {}) {
  const bloco = (src, chaves) => Object.fromEntries(chaves.map(([k]) => [k, clean(src?.[k], 2000)]));
  return { swot: bloco(a?.swot, SWOT), pestel: bloco(a?.pestel, PESTEL) };
}

// Decisões marcadas para virar objetivo: período do fechamento até o prazo da decisão.
export function objetivosDaAta(decisoes = [], { hoje }) {
  return decisoes
    .map((d, i) => ({ d, i }))
    .filter(({ d }) => d.virarObjetivo)
    .map(({ d, i }) => ({ indice: i, title: d.what, why: d.why, start: hoje, end: d.dueDate && d.dueDate > hoje ? d.dueDate : hoje, ownerId: d.responsibleId }));
}
