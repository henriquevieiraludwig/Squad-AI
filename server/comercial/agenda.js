// Gestor Comercial IA: agenda da empresa para o agente (consultar horários e agendar). Sem agenda configurada, o
// agente recebe essa informação e passa a conversa para uma pessoa marcar. O cálculo dos horários livres e a criação
// do evento sem conflito ficam na fase 4.4.

// ctx: { orgId, cfgAgente, estado }
export async function consultarHorarios(ctx) {
  if (!ctx.cfgAgente.agenda?.provedor) return { disponivel: false, motivo: 'A empresa não tem agenda conectada. Faça o handoff para uma pessoa marcar a reunião.' };
  return { disponivel: false, motivo: 'Agenda indisponível no momento. Faça o handoff para uma pessoa marcar a reunião.' };
}

export async function reservarHorario(ctx, horario) {
  ctx.estado.agendamento = { horario };
  return { reservado: true, horario };
}
