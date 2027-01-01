// Recorte do MVP "Financeiro executado" (Documentação técnica do MVP e Roteiro, 05/12/2026).
// O que está aqui como Fase 1 sai do app por enquanto. O código continua no repositório:
// para trazer de volta, tire o item da lista.
// PENN_FASE1=1 (só no servidor) traz tudo de volta; os testes antigos usam isso para continuar cobrindo o código da Fase 1.
const env = typeof process !== 'undefined' && process.env ? process.env : {};
export const FASE1_LIGADA = env.PENN_FASE1 === '1';

const RECORTE = {
  // Arquitetura v2 (08/12/2026, acordada pelos sócios): os agentes do bloco Marketing voltaram (A20, A5, A8, Atendimento).
  gestores: [],
  // Módulos e conselhos do plano fora do MVP.
  modulos: ['marketing', 'comercial', 'conselho_consultivo'],
  // Telas fora do MVP (/app/...). Dashboards livres saem porque todo número do MVP vem de skill de cálculo (RN-01).
  telas: ['marketing', 'interessados', 'metas', 'dashboards'],
  // Áreas de agente: voltaram junto com os agentes do bloco Marketing.
  areas: [],
};
export const FASE1 = FASE1_LIGADA ? { gestores: [], modulos: [], telas: [], areas: [] } : RECORTE;

// Canais e conectores do MVP: chat do sistema, Google (Gmail, Agenda, Drive, Planilhas), WhatsApp, Telegram
// e e-mail transacional (o e-mail é do próprio sistema). Microsoft, Slack, Teams e Google Chat voltam na Fase 1.
export const MVP_PROVIDERS = FASE1_LIGADA ? null : ['google', 'whatsapp', 'telegram', 'instagram'];
export const inMvpProvider = (id) => !MVP_PROVIDERS || MVP_PROVIDERS.includes(id);
// Aparecem na tela de Integrações como "em breve": não conectam e não dão ferramentas aos gestores.
export const MVP_EM_BREVE = FASE1_LIGADA ? [] : ['microsoft'];

export const inMvpTela = (slug) => !FASE1.telas.includes(slug);

// Gerentes do MVP (22/12/2026, pedido dos sócios): só Financeiro, Comercial e Marketing, as áreas mais críticas para
// PME. Os demais gestores saem de "Pessoas e Agentes" e do chat (o histórico continua guardado). O PENN (interlocutor)
// segue para todos. Cada gerente atende só a própria área; só o dono vê os três.
// PENN_TODOS_GESTORES=1 (servidor) traz de volta todos os gestores sem ligar a Fase 1 inteira.
export let GESTORES_MVP = FASE1_LIGADA || env.PENN_TODOS_GESTORES === '1' ? null : ['financeiro', 'comercial', 'marketing'];
// Só para testes da arquitetura completa (o código dos demais gestores continua no repositório).
export function todosOsGestores(ligar = true) {
  GESTORES_MVP = ligar ? null : ['financeiro', 'comercial', 'marketing'];
}
// Áreas do MVP (23/12/2026, pedido dos sócios): por ora só Financeiro, Comercial e Marketing na tela Áreas.
// As demais (Operações, Pessoas, Estoque, Fiscal, Jurídico) saem da lista; o código e os dados continuam.
// PENN_TODAS_AREAS=1 (servidor) ou a Fase 1 ligada trazem todas de volta.
export let AREAS_MVP = FASE1_LIGADA || env.PENN_TODAS_AREAS === '1' ? null : ['financeiro', 'comercial', 'marketing'];
export const areaNoMvp = (id) => !AREAS_MVP || AREAS_MVP.includes(id);
// Só para testes da arquitetura completa (as demais áreas continuam no código).
export function todasAsAreas(ligar = true) {
  AREAS_MVP = ligar ? null : ['financeiro', 'comercial', 'marketing'];
}
export const AREA_DO_GESTOR_MVP = { financeiro: 'financeiro', comercial: 'comercial', marketing: 'marketing' };
export function agenteNoMvp(agent) {
  if (!GESTORES_MVP || !agent) return true;
  if (agent.gestor === 'orquestrador' || agent.area === 'Interlocutor') return true;
  return GESTORES_MVP.includes(agent.gestor);
}
