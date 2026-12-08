// Áreas em que um agente pode atuar (servidor, site e demonstração usam a mesma lista).
import { FASE1 } from './mvp.js';

// MVP: Atendimento, Vendas, Marketing e Suporte técnico voltam na Fase 1 (shared/mvp.js).

const TODAS_AREAS = [
  'Comercial e Marketing',
  'Atendimento',
  'Agendamento',
  'Vendas',
  'Marketing',
  'Suporte técnico',
  'Financeiro',
  'Pessoas e RH',
  'Operações',
  'Dados e relatórios',
  'Jurídico',
  'Transversal',
  'Outra',
];

export const AREAS = TODAS_AREAS.filter((a) => !FASE1.areas.includes(a));
