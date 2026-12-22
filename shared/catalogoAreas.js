// Catálogo das áreas (arquitetura dos três andares, docs/arquitetura-tres-andares.md).
// Toda área usa a mesma tela de 5 abas (BI, Ações, Planos, Pessoas e Agentes, Configurações); só os dados mudam.
// Área não contratada não some do menu: aparece bloqueada, mostrando o que entregaria.
// "piso": indicadores obrigatórios do BI, definidos pela EC11 (o cliente não remove; só acrescenta).
// "afeta": de quais áreas o responsável desta consulta indicadores (nunca registros).
import { hasModule, MODULE_IDS } from './planos.js';
import { TRANSVERSAIS } from './gestores.js';
import { GESTORES_MVP, AREA_DO_GESTOR_MVP } from './mvp.js';

export const AREAS_PENN = [
  {
    id: 'financeiro',
    label: 'Financeiro',
    modulo: 'financeiro',
    gestores: ['financeiro', 'notas'],
    piso: [
      { id: 'faturamento', label: 'Faturamento', unidade: 'brl' },
      { id: 'margemContribuicao', label: 'Margem de contribuição', unidade: 'brl' },
      { id: 'pontoEquilibrio', label: 'Ponto de equilíbrio', unidade: 'brl' },
      { id: 'resultado', label: 'Resultado', unidade: 'brl' },
      { id: 'custoFixo', label: 'Custo fixo', unidade: 'brl' },
    ],
    afeta: ['comercial', 'pessoas', 'estoque', 'fiscal'],
    valor: 'DRE, margem, ponto de equilíbrio e resultado do mês, com a origem de cada número e o Conselho Fiscal.',
    entregas: ['Leitura do mês com fonte aprovada', 'DRE e margem de contribuição', 'Alertas de caixa e ponto de equilíbrio'],
  },
  {
    id: 'comercial',
    label: 'Comercial',
    modulo: 'comercial',
    gestores: ['comercial', 'atendimento'],
    piso: [
      { id: 'vendas', label: 'Vendas do mês', unidade: 'brl' },
      { id: 'ticketMedio', label: 'Ticket médio', unidade: 'brl' },
      { id: 'conversao', label: 'Conversão do funil', unidade: 'pct' },
    ],
    afeta: ['financeiro', 'marketing', 'estoque'],
    valor: 'Funil, conversão e ticket médio, com os interessados atendidos e registrados.',
    entregas: ['Atendimento de interessados', 'Funil e conversão', 'Preço e mix com aprovação'],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    modulo: 'marketing',
    // O Gestor Comercial e Marketing cobre as duas áreas (shared/gestores.js).
    gestores: ['especialista_marketing', 'marketing', 'social', 'site', 'comercial'],
    piso: [
      { id: 'leads', label: 'Interessados gerados', unidade: 'qtd' },
      { id: 'custoPorLead', label: 'Custo por interessado', unidade: 'brl' },
      { id: 'publicacoes', label: 'Publicações no calendário', unidade: 'qtd' },
    ],
    afeta: ['comercial', 'financeiro'],
    valor: 'Estratégia, calendário e conteúdo, com publicação só depois da aprovação.',
    entregas: ['Calendário de conteúdo', 'Campanhas com verba aprovada', 'Páginas e site'],
  },
  {
    id: 'operacoes',
    label: 'Operações',
    modulo: null,
    gestores: ['projetos'],
    piso: [
      { id: 'entregasNoPrazo', label: 'Entregas no prazo', unidade: 'pct' },
      { id: 'retrabalho', label: 'Retrabalho', unidade: 'pct' },
    ],
    afeta: ['estoque', 'comercial'],
    valor: 'Processos da operação com prazo, prova de conclusão e indicadores de qualidade.',
    entregas: ['Processos com prova', 'Prazo e retrabalho medidos'],
  },
  {
    id: 'pessoas',
    label: 'Pessoas',
    modulo: null,
    gestores: ['pessoas', 'ensino'],
    piso: [
      { id: 'gastoPessoal', label: 'Gasto total com pessoal', unidade: 'brl' },
      { id: 'rotatividade', label: 'Rotatividade', unidade: 'pct' },
    ],
    afeta: ['financeiro'],
    valor: 'Equipe, onboarding e gasto com pessoal, com dados individuais protegidos (LGPD).',
    entregas: ['Onboarding por papel', 'Gasto com pessoal consolidado'],
  },
  {
    id: 'estoque',
    label: 'Estoque',
    modulo: null,
    gestores: ['estoque'],
    piso: [
      { id: 'giro', label: 'Giro de estoque', unidade: 'vezes' },
      { id: 'ruptura', label: 'Ruptura', unidade: 'pct' },
    ],
    afeta: ['financeiro', 'comercial'],
    valor: 'Giro, ruptura e compras ligados à venda e ao caixa.',
    entregas: ['Giro e ruptura', 'Compras com aprovação'],
  },
  {
    id: 'fiscal',
    label: 'Fiscal',
    modulo: null,
    gestores: ['fiscal'],
    piso: [{ id: 'cargaTributaria', label: 'Carga tributária', unidade: 'pct', financeiro: true }],
    afeta: ['financeiro'],
    valor: 'Obrigações e carga tributária acompanhadas, com prazo e prova.',
    entregas: ['Calendário de obrigações', 'Carga tributária do mês'],
  },
  {
    id: 'juridico',
    label: 'Jurídico',
    modulo: null,
    gestores: ['juridico'],
    piso: [{ id: 'contratosVencendo', label: 'Contratos a vencer', unidade: 'qtd' }],
    afeta: [],
    valor: 'Contratos, prazos e pendências jurídicas, com responsável e evidência.',
    entregas: ['Contratos e prazos', 'Pendências com responsável'],
  },
];

export const AREA_BY_ID = Object.fromEntries(AREAS_PENN.map((a) => [a.id, a]));

// Indicador com número do financeiro (quem não vê o financeiro não vê alvo nem ponto de partida): todo o Financeiro,
// os em reais (unidade 'brl') de qualquer área e os percentuais financeiros marcados (financeiro: true).
// Unidades: brl (reais), pct (percentual), qtd (contagem), vezes (giro).
export function indicadorFinanceiro(area, id) {
  if (area === 'financeiro') return true;
  const p = AREA_BY_ID[area]?.piso.find((x) => x.id === id);
  return Boolean(p && (p.unidade === 'brl' || p.financeiro));
}
export const AREA_IDS = AREAS_PENN.map((a) => a.id);

// Mapa de responsáveis grava a área como texto livre ("Operação", "RH"…): traduz para o id do catálogo.
const ALIAS = { operacao: 'operacoes', operacional: 'operacoes', producao: 'operacoes', rh: 'pessoas', 'recursos humanos': 'pessoas', vendas: 'comercial', financas: 'financeiro', contabil: 'fiscal', contabilidade: 'fiscal', compras: 'estoque', legal: 'juridico',
  // Áreas da lista da Equipe (shared/cargos.js) que caem numa das oito.
  atendimento: 'comercial', 'sucesso do cliente': 'comercial', 'pos-venda': 'comercial', controladoria: 'financeiro', tesouraria: 'financeiro', expedicao: 'estoque', logistica: 'operacoes', manutencao: 'operacoes', qualidade: 'operacoes', engenharia: 'operacoes', facilities: 'operacoes', 'seguranca do trabalho': 'pessoas',
  // Rótulos de área dos gestores (shared/gestores.js e gestores prontos).
  'comercial e marketing': 'comercial', 'pessoas e rh': 'pessoas', 'dados e relatorios': 'financeiro', 'suporte tecnico': 'comercial' };
const chave = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export function areaIdDe(texto) {
  const k = chave(texto);
  if (!k) return null;
  const direto = AREAS_PENN.find((a) => a.id === k || chave(a.label) === k);
  return direto?.id || ALIAS[k] || null;
}

// Rótulo de área que cobre mais de uma área do catálogo.
const ALIAS_VARIAS = { 'comercial e marketing': ['comercial', 'marketing'] };
// Rótulos de área que não são de nenhuma área de propósito: o PENN e os agentes transversais.
export const ROTULOS_TRANSVERSAIS = ['Interlocutor', 'Transversal', 'Agendamento'];

// Áreas do catálogo de um gestor: pelo identificador do gestor (o "gestores" de cada área) e, sem gestor conhecido,
// pelo rótulo da área. O PENN e os transversais não têm área ([]): o dono e quem começou a conversa os veem.
export function areasDoAgente(agent) {
  if (!agent) return [];
  if (agent.gestor === 'orquestrador' || agent.area === 'Interlocutor' || TRANSVERSAIS.includes(agent.gestor)) return [];
  // No MVP cada gerente é de uma área só: o Comercial não aparece no Marketing, nem o contrário.
  if (GESTORES_MVP && AREA_DO_GESTOR_MVP[agent.gestor]) return [AREA_DO_GESTOR_MVP[agent.gestor]];
  const porGestor = agent.gestor ? AREAS_PENN.filter((a) => a.gestores.includes(agent.gestor)).map((a) => a.id) : [];
  if (porGestor.length) return porGestor;
  const k = chave(agent.area);
  if (ALIAS_VARIAS[k]) return ALIAS_VARIAS[k];
  const id = areaIdDe(agent.area);
  return id ? [id] : [];
}

// Liberada = a área não depende de módulo vendido à parte, ou o módulo está no plano da empresa.
// Áreas sem módulo (e Comercial/Marketing, cujos módulos ainda não estão à venda) ficam liberadas para todos
// (pedido do dono em 07/12/2026). Só o Financeiro segue o plano contratado.
export const areaContratada = (area, modules) => Boolean(area) && (!area.modulo || !MODULE_IDS.includes(area.modulo) || hasModule(modules, area.modulo));
