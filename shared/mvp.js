// Recorte do MVP "Financeiro executado" (Documentação técnica do MVP e Roteiro, 05/12/2026).
// O que está aqui como Fase 1 sai do app por enquanto. O código continua no repositório:
// para trazer de volta, tire o item da lista.
// PENN_FASE1=1 (só no servidor) traz tudo de volta; os testes antigos usam isso para continuar cobrindo o código da Fase 1.
const env = typeof process !== 'undefined' && process.env ? process.env : {};
export const FASE1_LIGADA = env.PENN_FASE1 === '1';

const RECORTE = {
  // Gestores que voltam com Marketing e CRM.
  gestores: ['marketing', 'social', 'site', 'atendimento'],
  // Módulos e conselhos do plano fora do MVP.
  modulos: ['marketing', 'comercial', 'conselho_consultivo'],
  // Telas fora do MVP (/app/...). Dashboards livres saem porque todo número do MVP vem de skill de cálculo (RN-01).
  telas: ['marketing', 'interessados', 'metas', 'dashboards'],
  // Áreas de agente que pertencem a esses gestores.
  areas: ['Atendimento', 'Vendas', 'Marketing', 'Suporte técnico'],
};
export const FASE1 = FASE1_LIGADA ? { gestores: [], modulos: [], telas: [], areas: [] } : RECORTE;

// Canais e conectores do MVP: chat do sistema, Google (Gmail, Agenda, Drive, Planilhas), WhatsApp, Telegram
// e e-mail transacional (o e-mail é do próprio sistema). Microsoft, Slack, Teams e Google Chat voltam na Fase 1.
export const MVP_PROVIDERS = FASE1_LIGADA ? null : ['google', 'whatsapp', 'telegram'];
export const inMvpProvider = (id) => !MVP_PROVIDERS || MVP_PROVIDERS.includes(id);
// Aparecem na tela de Integrações como "em breve": não conectam e não dão ferramentas aos gestores.
export const MVP_EM_BREVE = FASE1_LIGADA ? [] : ['microsoft'];

export const inMvpTela = (slug) => !FASE1.telas.includes(slug);
