// Plano do PENN App: a unidade de venda é a empresa, não o processo nem o número de agentes.
// Base (sempre) + módulos por área + conselhos. Cada gestor pertence à base ou a um módulo.
// A composição exata de cada módulo ainda depende da tabela comercial da EC11; esta é a divisão
// por área usada no produto até lá.
export const BASE = {
  id: 'base',
  label: 'Base',
  text: 'PENN, o interlocutor, Meu ToDo, plano de ação com régua, PENN informal, aprovações e auditoria.',
  gestores: ['orquestrador', 'comercial', 'secretaria', 'projetos', 'ensino'],
};

import { FASE1 } from './mvp.js';

const TODOS_MODULOS = [
  { id: 'financeiro', label: 'Financeiro', text: 'Painel, DRE, tesouraria, notas e despesas.', gestores: ['financeiro', 'notas'] },
  { id: 'marketing', label: 'Marketing', text: 'Estratégia, calendário, conteúdo e páginas.', gestores: ['marketing', 'social', 'site'] },
  { id: 'comercial', label: 'Comercial', text: 'Atendimento de interessados e funil no CRM.', gestores: ['atendimento'] },
];

const TODOS_CONSELHOS = [
  { id: 'conselho_fiscal', label: 'Conselho Fiscal', text: 'Fechamento do mês com relatório, Ishikawa e ata que vira tarefa.' },
  { id: 'conselho_consultivo', label: 'Conselho Consultivo', text: 'Estratégia com SWOT e PESTEL.' },
];

// MVP: Marketing, Comercial e Conselho Consultivo voltam na Fase 1 (shared/mvp.js).
export const MODULOS = TODOS_MODULOS.filter((m) => !FASE1.modulos.includes(m.id));
export const CONSELHOS = TODOS_CONSELHOS.filter((m) => !FASE1.modulos.includes(m.id));

export const MODULE_IDS = [...MODULOS, ...CONSELHOS].map((m) => m.id);

// Plano padrão: tudo contratado (empresas antigas não perdem nada). O parceiro restringe por cliente.
export const DEFAULT_MODULES = MODULE_IDS;

export function cleanModules(input) {
  if (!Array.isArray(input)) return null;
  return MODULE_IDS.filter((id) => input.includes(id));
}

// Módulo exigido por um gestor (null = base, sempre incluída).
export function moduleOfGestor(gestorId) {
  if (!gestorId || BASE.gestores.includes(gestorId)) return null;
  return MODULOS.find((m) => m.gestores.includes(gestorId)) || null;
}

export function hasModule(modules, id) {
  return (modules || DEFAULT_MODULES).includes(id);
}
