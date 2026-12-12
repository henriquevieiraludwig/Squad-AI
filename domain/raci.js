// Responsabilidades de um processo: quem executa, quem decide e se depende do dono.
// Regra aplicada às tarefas ligadas ao processo (o sistema obriga, não só mostra).
// Sem processo, valem as regras gerais do ToDo (domain/tasks.js).

export class RaciError extends Error {}

const ids = (xs) => (Array.isArray(xs) ? xs.map(Number).filter(Boolean) : []);
// Dono é o perfil 'owner' da empresa (na EC11, o proprietário); os demais perfis da EC11 não decidem como dono.
const ehDono = (user) => user?.role === 'owner';

// processo: { executorIds, decisorId, ownerApproval, title }
export function podeExecutar(processo, responsibleId) {
  if (!processo) return true;
  const exec = ids(processo.executorIds);
  return !exec.length || exec.includes(Number(responsibleId));
}

// Quem aprova a tarefa proposta (Entrada → agenda).
export function podeAgendar(processo, user) {
  if (!processo) return true;
  if (processo.ownerApproval) return ehDono(user);
  if (processo.decisorId) return ehDono(user) || Number(processo.decisorId) === Number(user?.id);
  return true;
}

// Quem valida a evidência. Quem executou nunca valida (RN-05 continua em domain/tasks.js).
export const podeValidar = podeAgendar;

export function motivo(processo, acao) {
  if (processo?.ownerApproval) return `O processo "${processo.title}" depende da aprovação do dono para ${acao}.`;
  return `Quem decide no processo "${processo?.title}" é a pessoa definida como decisora; só ela (ou o dono) pode ${acao}.`;
}

export function exigirExecutor(processo, responsibleId) {
  if (!podeExecutar(processo, responsibleId)) {
    throw new RaciError(`O responsável precisa ser um dos executores do processo "${processo.title}".`);
  }
}
