// Menu do PENN App por perfil (funções puras, sem JSX; testadas em test/mvp/menu.test.js).
// Poucos itens macro, sem rolagem. As telas menos usadas ficam como abas dentro do item macro
// (ex.: Empresa > Equipe, Diretrizes, Fundação). Os ícones vêm por nome (icon) e o Platform.jsx desenha.
// Marcas de cada aba (valem para o menu e para a guarda das rotas):
//   perm = capacidade da matriz · amplo = só dono e superior (ou quem tiver ouPerm)
//   proprietario = manutenção da plataforma (só os proprietários da EC11) · dono = só o perfil 'owner'
//   soPlano = só a empresa com esse plano de assinatura vê (o Consultivo é uma assinatura à parte)
//   soProprietarioNaEc11 = no portal da EC11 só o proprietário (ex.: curadoria da base compartilhada)
import { areaIdDe, AREA_BY_ID } from '../../../shared/catalogoAreas.js';
import { ATUA, amplo, can, ehDono, ehProprietario } from './perfil.js';

export const MENU = [
  {
    label: 'Início',
    icon: 'home',
    badge: 'pending',
    tabs: [
      { to: '/app', label: 'Hoje', end: true },
      { to: '/app/aprovacoes', label: 'Aprovações', perm: 'aprovar' },
      { to: '/app/todo', label: 'Meu ToDo' },
      { to: '/app/plano', label: 'Plano de ação', amplo: true, ouPerm: 'tarefas' },
      // Processos: quem planeja vê todos; os demais veem os processos de que são responsáveis (regra no servidor).
      { to: '/app/processos-empresa', label: 'Processos' },
    ],
  },
  // PENN, o interlocutor de IA: a um clique para todo perfil.
  { to: '/app/penn-ia', label: 'PENN', icon: 'penn', match: ['/app/penn-ia'] },
  {
    // Sala do Dono: consolidado das áreas, estratégia e departamentos. Só o perfil 'owner'.
    label: 'Sala do Dono',
    icon: 'chart',
    dono: true,
    tabs: [
      { to: '/app/sala', label: 'Visão geral', end: true, dono: true },
      { to: '/app/sala/estrategia', label: 'Estratégia', dono: true },
      { to: '/app/sala/departamentos', label: 'Departamentos', dono: true },
    ],
  },
  {
    // Planejamento Estratégico com a IA: diagnóstico, estratégia, planos em cascata e a fila de rascunhos da IA.
    // Todos com a função 'planejamento' veem; só o dono aprova (regra no servidor).
    label: 'Planejamento',
    icon: 'list',
    tabs: [
      { to: '/app/penn-diagnostico', label: 'Diagnóstico PENN', perm: 'planejamento' },
      { to: '/app/consultivo', label: 'Diagnóstico Consultivo', perm: 'planejamento', soPlano: 'consultivo' },
      { to: '/app/planejamento', label: 'Diagnóstico', end: true, perm: 'planejamento' },
      { to: '/app/planejamento/estrategia', label: 'Estratégia', perm: 'planejamento' },
      { to: '/app/planejamento/plano-geral', label: 'Plano geral', perm: 'planejamento' },
      { to: '/app/planejamento/setores', label: 'Setores', perm: 'planejamento' },
      { to: '/app/planejamento/rascunhos', label: 'Rascunhos da IA', perm: 'planejamento' },
    ],
  },
  { areas: true }, // Áreas (dono) ou Minha área (demais): montado com /api/areas em itensDeArea()
  {
    // Gestor Comercial IA: caixa de WhatsApp e e-mail dos interessados. Quem tem alguma função do módulo na matriz e
    // acesso à área Comercial (o servidor aplica a mesma regra).
    label: 'Comercial IA',
    icon: 'inbox',
    tabs: [
      { to: '/app/comercial', label: 'Caixa', end: true, match: ['/app/comercial/c'], algumPerm: ['leads_ver', 'atender', 'leads_configurar'], areaMin: 'comercial' },
      { to: '/app/comercial/conhecimento', label: 'Conhecimento', algumPerm: ['leads_ver', 'atender', 'leads_configurar'], areaMin: 'comercial' },
      { to: '/app/comercial/agente', label: 'Agente', algumPerm: ['leads_ver', 'atender', 'leads_configurar'], areaMin: 'comercial' },
      { to: '/app/comercial/metricas', label: 'Métricas', algumPerm: ['leads_ver', 'atender', 'leads_configurar'], areaMin: 'comercial' },
      { to: '/app/comercial/configurar', label: 'Configurar', perm: 'leads_configurar', areaMin: 'comercial' },
    ],
  },
  {
    label: 'Conselhos',
    icon: 'scale',
    tabs: [
      { to: '/app/conselho', label: 'Conselho Fiscal', perm: 'conselho' },
      { to: '/app/conselho-menor', label: 'Consultivo Menor', perm: 'conselho' },
      { to: '/app/conselho-consultivo', label: 'Consultivo Maior', perm: 'conselho' },
    ],
  },
  {
    label: 'Empresa',
    icon: 'building',
    tabs: [
      { to: '/app/equipe', label: 'Equipe', amplo: true, ouPerm: 'equipe' },
      // PENN informal e diretrizes (não é o PENN de IA).
      { to: '/app/diretrizes', label: 'Diretrizes', amplo: true, ouPerm: 'diretrizes' },
      { to: '/app/fundacao', label: 'Fundação', perm: 'dados' },
      { to: '/app/conhecimento', label: 'Contexto da empresa', proprietario: true },
    ],
  },
  {
    // Só no portal da EC11 e só para os proprietários: clientes (acessos, matriz, plano) e pessoas entre empresas.
    label: 'Clientes',
    icon: 'team',
    tabs: [
      { to: '/app/clientes', label: 'Clientes', proprietario: true },
      { to: '/app/pessoas', label: 'Pessoas', proprietario: true },
    ],
  },
  {
    // Método EC11: só no portal da EC11 e só para os proprietários (sócios). Conteúdo da EC11, mantido pelo sistema.
    label: 'Método EC11',
    icon: 'check',
    tabs: [
      { to: '/app/metodo/criticas', label: 'Banco de críticas', proprietario: true },
      { to: '/app/metodo/pre-diagnosticos', label: 'Pré-diagnósticos', proprietario: true },
      // A visita é feita pelo consultor: qualquer pessoa da EC11 (regra no servidor).
      { to: '/app/metodo/fichas-presenciais', label: 'Fichas presenciais', ec11: true },
      { to: '/app/metodo/penn-roteiro', label: 'Roteiro do PENN', proprietario: true },
      { to: '/app/metodo/consultivo-roteiro', label: 'Roteiro do Consultivo', proprietario: true },
      // Consultor da EC11 conduz o Consultivo de quem liberou (qualquer pessoa da EC11; regra no servidor).
      { to: '/app/metodo/consultivos', label: 'Consultivos', ec11: true },
    ],
  },
  {
    label: 'Configurações',
    icon: 'sliders',
    tabs: [
      { to: '/app/arquitetura', label: 'Como o PENN trabalha', amplo: true },
      { to: '/app/agentes', label: 'Gestores', perm: 'conversar', amplo: true },
      { to: '/app/base', label: 'Base compartilhada', amplo: true, soProprietarioNaEc11: true },
      { to: '/app/processos', label: 'Processos', proprietario: true },
      { to: '/app/integracoes', label: 'Integrações', perm: 'integracoes' },
      { to: '/app/marca', label: 'Marca', dono: true },
      { to: '/app/agendadas', label: 'Tarefas agendadas', perm: 'agendadas' },
      { to: '/app/auditoria', label: 'Auditoria', perm: 'auditoria' },
    ],
  },
];

// Rotas fora do menu que seguem a mesma regra de uma aba (a guarda usa as duas listas).
const EXTRAS = [
  // Conversas de atendimento: quem assume conversas ou tem visão ampla.
  { to: '/app/conversas', amplo: true, ouPerm: 'atender' },
];

// A pessoa vê a aba? ctx = { posicao } de /api/areas, quando já chegou.
export function podeVer(user, t, ctx) {
  if (!t) return true;
  if (t.dono && !ehDono(user)) return false;
  if (t.proprietario && !ehProprietario(user)) return false;
  if (t.ec11 && !user?.isStudio) return false;
  if (t.soProprietarioNaEc11 && user?.isStudio && !ehProprietario(user)) return false;
  if (t.amplo && !amplo(user, ctx) && !(t.ouPerm && can(user, t.ouPerm))) return false;
  if (t.perm && !can(user, t.perm)) return false;
  if (t.soPlano && user?.assinatura?.plano !== t.soPlano) return false;
  if (t.algumPerm && !t.algumPerm.some((p) => can(user, p))) return false;
  if (t.areaMin && !temArea(user, ctx, t.areaMin)) return false;
  return true;
}

// Acesso à área (registros ou agir), pelo nível que /api/areas mandou; sem ele, pelo perfil e pela área do cadastro.
function temArea(user, ctx, areaId) {
  if (ehDono(user)) return true;
  const a = ctx?.areas?.find((x) => x.id === areaId);
  if (a) return ATUA.includes(a.acesso);
  if (ctx?.areas) return false;
  return amplo(user, ctx) || areaIdDe(user?.area) === areaId;
}

// Regra de um caminho: a aba (ou rota extra) de prefixo mais longo. '/app' só vale exato.
const REGRAS = [...MENU.flatMap((m) => m.tabs || (m.to ? [m] : [])), ...EXTRAS];
export function regraDe(path) {
  const p = String(path || '').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  let achada = null;
  for (const r of REGRAS) {
    const casa = p === r.to || (r.to !== '/app' && p.startsWith(`${r.to}/`));
    if (casa && (!achada || r.to.length > achada.to.length)) achada = r;
  }
  return achada;
}
// A pessoa consegue abrir este caminho? Caminho sem regra (ex.: /app/area/x, /app/conta) fica com a própria tela.
export const podeAbrir = (user, path, ctx) => podeVer(user, regraDe(path), ctx);

const rota = (id) => `/app/area/${id}`;
const minhaArea = (id, label) => ({ to: rota(id), label: 'Minha área', sub: label, icon: 'bank', area: true, match: [rota(id)] });

// Áreas no menu. Dono: a lista de todas. Demais: só as áreas a que têm acesso (nível vindo de /api/areas);
// quem atua numa área só ganha o atalho direto "Minha área". Se /api/areas falhou (opts.erro), usa a área do
// cadastro da pessoa (user.area) ou, sem ela, a lista; nunca deixa o menu reduzido sem aviso.
export function itensDeArea(user, areasInfo, opts = {}) {
  if (ehDono(user)) return [{ to: '/app/areas', label: 'Áreas', icon: 'bank', area: true, match: ['/app/areas', '/app/area/'] }];
  if (!areasInfo) {
    if (!opts.erro) return [];
    const id = areaIdDe(user?.area);
    return id ? [minhaArea(id, AREA_BY_ID[id]?.label || user.area)] : [{ to: '/app/areas', label: 'Áreas', icon: 'bank', area: true, match: ['/app/areas', '/app/area/'] }];
  }
  const acessiveis = (areasInfo.areas || []).filter((a) => a.ativa !== false && a.acesso && a.acesso !== 'nada');
  const minhas = acessiveis.filter((a) => ATUA.includes(a.acesso));
  const outras = acessiveis.filter((a) => !ATUA.includes(a.acesso) && a.contratada);
  // Superior com mais de uma área abaixo dele (ou quem atua em muitas): a lista, só com as áreas dele.
  if ((amplo(user, areasInfo) && minhas.length > 1) || minhas.length > 2)
    return [{ to: '/app/areas', label: 'Áreas', icon: 'bank', area: true, match: ['/app/areas', ...acessiveis.map((a) => rota(a.id))] }];
  const itens = minhas.map((a) => (minhas.length === 1 ? minhaArea(a.id, a.label) : { to: rota(a.id), label: a.label, icon: 'bank', area: true, match: [rota(a.id)] }));
  // Áreas que afetam a sua: só indicadores, numa lista à parte.
  if (outras.length)
    itens.push({ to: '/app/areas', label: minhas.length ? 'Outras áreas' : 'Áreas', icon: minhas.length ? 'chart' : 'bank', area: !minhas.length, match: ['/app/areas', ...outras.map((a) => rota(a.id))] });
  return itens;
}

// O que a pessoa pode ver: abas sem permissão somem; item macro sem nenhuma aba some.
export function menuFor(user, areasInfo, opts = {}) {
  return MENU.flatMap((m) => (m.areas ? itensDeArea(user, areasInfo, opts) : [m]))
    .filter((m) => podeVer(user, m, areasInfo))
    .map((m) => (m.tabs ? { ...m, tabs: m.tabs.filter((t) => podeVer(user, t, areasInfo)) } : m))
    .filter((m) => !m.tabs || m.tabs.length > 0)
    .map((m) => (m.tabs ? { ...m, to: m.tabs[0].to } : m));
}

// Celular: barra inferior com Início, PENN, Meu ToDo e a área (Áreas para o dono, Minha área para os demais).
export function tabsFor(user, menu) {
  const area = menu.find((m) => m.area);
  const quarto = area
    ? { to: area.to, label: area.sub ? 'Minha área' : area.label, icon: 'bank', match: area.match }
    : can(user, 'aprovar')
      ? { to: '/app/aprovacoes', label: 'Aprovações', icon: 'check' }
      : null;
  return [
    { to: '/app', label: 'Início', icon: 'home', end: true },
    { to: '/app/penn-ia', label: 'PENN', icon: 'penn' },
    { to: '/app/todo', label: 'Meu ToDo', icon: 'list' },
    ...(quarto ? [quarto] : []),
  ];
}

export const inTab = (path, t) => path === t.to || (!t.end && path.startsWith(`${t.to}/`)) || Boolean(t.match?.some((m) => path === m || path.startsWith(`${m}/`)));
export const groupOf = (menu, path) => menu.find((m) => m.tabs?.some((t) => inTab(path, t)));
export const itemAtivo = (item, path) => (item.match || []).some((m) => (m.endsWith('/') ? path.startsWith(m) : path === m || path.startsWith(`${m}/`)));
