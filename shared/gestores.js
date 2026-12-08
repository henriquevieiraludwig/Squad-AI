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
  { id: 'secretaria', role: 'Secretária Executiva', summary: 'ToDo, cadência, lembretes, relatório do dia e escalonamento; comunica as áreas.', maxLevel: 4, levelNote: 'só na régua', transversal: true, never: 'validar; mudar a agenda do dono sem confirmação' },
  { id: 'notas', role: 'Notas e Despesas', summary: 'A4 · Captura o documento no dia e envia para aprovação.', maxLevel: 2, never: 'lançar sem aprovação' },
  { id: 'ensino', role: 'Ensino', summary: 'A15 · Onboarding e adoção por papel. Ensina antes da cobrança.', maxLevel: 2, never: 'responder pela área; publicar sem aprovação' },
  { id: 'marketing', role: 'Gerente de Marketing', summary: 'A20 · Estratégia, tom de voz e calendário; coordena Social Media e Site.', maxLevel: 2, never: 'publicar sem aprovação; inventar dado de mercado' },
  { id: 'social', role: 'Social Media', summary: 'A5 · Cria o conteúdo das redes; publica só depois da aprovação.', maxLevel: 2, never: 'publicar sem aprovação' },
  { id: 'site', role: 'Site e Páginas', summary: 'A8 · Textos e estrutura do site e das páginas de campanha, como rascunho para aprovar.', maxLevel: 2, never: 'gastar verba sem aprovação' },
  // Especialistas das áreas (três andares): ainda sem retrato.
  { id: 'especialista_marketing', role: 'Especialista de Marketing', summary: 'Calendário, conteúdo e campanhas como rascunho para aprovar.', maxLevel: 2, never: 'publicar ou gastar verba sem aprovação; inventar dado de mercado' },
  { id: 'pessoas', role: 'Especialista de Pessoas', summary: 'Onboarding por papel, mapa de responsáveis e gasto com pessoal.', maxLevel: 2, never: 'expor dado pessoal (LGPD); decidir contratação, demissão ou aumento' },
  { id: 'estoque', role: 'Especialista de Estoque', summary: 'Giro, ruptura, inventário e compras ligados à venda e ao caixa.', maxLevel: 2, never: 'comprar sem aprovação; ajustar saldo sozinho' },
  { id: 'fiscal', role: 'Especialista Fiscal', summary: 'Calendário de obrigações, carga tributária e contabilidade.', maxLevel: 2, never: 'emitir, pagar ou transmitir guia; dar parecer como definitivo' },
  { id: 'juridico', role: 'Especialista Jurídico', summary: 'Contratos, prazos e pendências jurídicas com evidência.', maxLevel: 1, never: 'assinar ou enviar contrato; dar parecer como definitivo' },
  // Agentes transversais: atendem todas as áreas, configurados no estúdio da EC11 (sem retrato por enquanto).
  { id: 'processos', role: 'Especialista em Processos', summary: 'Ajuda cada área a documentar e padronizar processos, com quem executa, decide e aprova.', maxLevel: 2, transversal: true, never: 'aprovar processo; mudar processo de uma área sem o responsável dela' },
  { id: 'compliance', role: 'Compliance', summary: 'Confere se atividades e decisões seguem as diretrizes e os valores da empresa.', maxLevel: 1, transversal: true, never: 'bloquear ou aprovar sozinho; acusar sem citar a diretriz e o fato' },
  { id: 'comunicacao', role: 'Comunicação e Integração', summary: 'Envia e-mails, mensagens e planilhas pelas ferramentas conectadas, sempre com aprovação.', maxLevel: 2, transversal: true, never: 'enviar sem aprovação; usar ferramenta não conectada' },
  { id: 'atendimento', role: 'Atendimento de Interessados', summary: 'Responde interessados e registra cada um para o Comercial.', maxLevel: 2, never: 'dar preço fora da tabela; tratar reclamação grave sozinho' },
];

// MVP: os gestores de Marketing e Atendimento voltam na Fase 1 (shared/mvp.js).
export const GESTORES = TODOS_GESTORES.filter((g) => !FASE1.gestores.includes(g.id));

// Agentes transversais: não pertencem a nenhuma área, não aparecem como departamento nem na lista de conversa
// do dia a dia dos clientes; o PENN e os gestores os acionam (passar_tarefa). A Secretária executiva é um deles.
export const TRANSVERSAIS = ['secretaria', 'processos', 'compliance', 'comunicacao'];
export const ehTransversal = (agent) => TRANSVERSAIS.includes(agent?.gestor);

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
