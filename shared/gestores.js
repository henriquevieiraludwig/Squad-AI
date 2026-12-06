// Gestores de IA do PENN App. Na tela aparece o cargo; o identificador estável fica no código.
// Nível máximo de autonomia: 1 recomenda; 2 prepara e põe na fila; 3 executa dentro de limite; 4 decide dentro de política.
export const INTERLOCUTOR = {
  id: 'orquestrador',
  role: 'PENN',
  title: 'PENN, o interlocutor',
  summary: 'Recebe a pergunta, consulta quem sabe, aponta contradições e responde uma vez só. Encaminha com autonomia 3; consolida com autonomia 2 e nunca decide pelo dono.',
  maxLevel: 3,
};

import { FASE1 } from './mvp.js';

const TODOS_GESTORES = [
  { id: 'comercial', role: 'Gestor Comercial e Marketing', summary: 'Vendas, preço, mix, campanhas e calendário. Prepara; o dono aprova.', maxLevel: 2, never: 'publicar ou mandar mensagem a cliente sem aprovação; inventar dado de mercado; dar preço fora da tabela' },
  { id: 'financeiro', role: 'Gestor Financeiro', summary: 'Leitura do mês, DRE, margem, ponto de equilíbrio e alertas. Nunca lança nem paga.', maxLevel: 2, never: 'lançar, pagar ou cobrar' },
  { id: 'projetos', role: 'Gerente de Projetos', summary: 'PDCA, 5W2H, causa raiz e acompanhamento do plano. Confere a evidência.', maxLevel: 3, never: 'validar sem evidência; validar o próprio trabalho; criar tarefa sem responsável' },
  { id: 'secretaria', role: 'Secretária Executiva', summary: 'ToDo, cadência, lembretes e escalonamento.', maxLevel: 4, levelNote: 'só na régua', never: 'validar; mudar a agenda do dono sem confirmação' },
  { id: 'notas', role: 'Notas e Despesas', summary: 'Captura o documento e envia para aprovação.', maxLevel: 2, never: 'lançar sem aprovação' },
  { id: 'ensino', role: 'Ensino', summary: 'Onboarding por papel. Ensina antes da cobrança.', maxLevel: 3, never: 'responder pela área; publicar sem aprovação' },
  { id: 'marketing', role: 'Gerente de Marketing', summary: 'Estratégia, tom de voz e calendário.', maxLevel: null, never: 'publicar sem aprovação; inventar dado de mercado' },
  { id: 'social', role: 'Social Media', summary: 'Cria e publica conteúdo após aprovação.', maxLevel: null, never: 'publicar sem aprovação' },
  { id: 'site', role: 'Site e Páginas', summary: 'Site e páginas de campanha.', maxLevel: null, never: 'gastar verba sem aprovação' },
  { id: 'atendimento', role: 'Atendimento de Interessados', summary: 'Responde interessados e registra no CRM.', maxLevel: null, never: 'dar preço fora da tabela; tratar reclamação grave sozinho' },
];

// MVP: os gestores de Marketing e Atendimento voltam na Fase 1 (shared/mvp.js).
export const GESTORES = TODOS_GESTORES.filter((g) => !FASE1.gestores.includes(g.id));

export const AUTONOMY_LEVELS = [
  { level: 1, label: 'Recomendar' },
  { level: 2, label: 'Preparar' },
  { level: 3, label: 'Executar' },
  { level: 4, label: 'Decidir e executar' },
];

// Associa um agente da plataforma a um gestor pelo identificador, área ou nome.
const AREA_TO_GESTOR = {
  'Comercial e Marketing': 'comercial',
  Financeiro: 'financeiro',
  'Dados e relatórios': 'financeiro',
  Agendamento: 'secretaria',
  Operações: 'projetos',
  'Pessoas e RH': 'ensino',
  Marketing: 'marketing',
  Vendas: 'atendimento',
  Atendimento: 'atendimento',
  'Suporte técnico': 'atendimento',
  Interlocutor: 'orquestrador',
};

export function gestorIdOf(agent) {
  if (!agent) return null;
  if (agent.gestor) return agent.gestor;
  if (agent.name === 'PENN' || agent.area === 'Interlocutor') return 'orquestrador';
  return AREA_TO_GESTOR[agent.area] || null;
}
