import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import Logo, { BrandMark } from '../components/Logo.jsx';
import CreateAgentDialog from '../components/CreateAgentDialog.jsx';
import { IconHome, IconAgent, IconMenu, IconBank, IconListCheck, IconScale, IconBuilding, IconSliders, IconTeam, IconPenn, IconChart, IconCheckCircle } from '../components/Icons.jsx';
import { can } from '../auth.jsx';
import { useAuth } from '../auth.jsx';
import { api } from '../api.js';
import Inicio from './platform/penn/Inicio.jsx';
import Plano from './platform/penn/Plano.jsx';
import MeuTodo from './platform/penn/MeuTodo.jsx';
import PennPage from './platform/penn/PennPage.jsx';
import Fundacao from './platform/penn/Fundacao.jsx';
import Auditoria from './platform/penn/Auditoria.jsx';
import Conselho from './platform/penn/Conselho.jsx';
import Conta from './platform/penn/Conta.jsx';
import { AreasLista, AreaPage, SalaDoDono } from './platform/penn/Areas.jsx';
import PennConversa from './platform/PennConversa.jsx';
import { ehDono, ehProprietario, visaoAmpla, ATUA } from './platform/perfil.js';
import { Estrategia, Departamentos } from './platform/penn/Organizacao.jsx';
import Arquitetura, { BaseCompartilhada } from './platform/penn/Arquitetura.jsx';
import './platform/penn/penn.css';
import Agents from './platform/Agents.jsx';
import AgentDetail from './platform/AgentDetail.jsx';
import Integrations from './platform/Integrations.jsx';
import Approvals from './platform/Approvals.jsx';
import TestChat from './platform/TestChat.jsx';
import Knowledge from './platform/Knowledge.jsx';
import Processes from './platform/Processes.jsx';
import Schedules from './platform/Schedules.jsx';
import Team from './platform/Team.jsx';
import Conversations from './platform/Conversations.jsx';
import Clientes from './platform/Clientes.jsx';
import { Pessoas } from './partner/EstudioViews.jsx';
import './platform.css';
import { useTema } from '../theme.js';

// Menu do PENN App: poucos itens macro, sem rolagem. As telas menos usadas ficam como abas dentro
// do item macro (ex.: Empresa > Equipe, Diretrizes, Fundação). A barra pode ser recolhida (só ícones).
// Marcas de cada aba: perm = capacidade da matriz; amplo = só dono e superior (ou quem tiver ouPerm);
// proprietario = manutenção da plataforma (só os proprietários da EC11); dono = só o perfil 'owner'.
const MENU = [
  {
    label: 'Início',
    Icon: IconHome,
    badge: 'pending',
    tabs: [
      { to: '/app', label: 'Hoje', end: true },
      { to: '/app/aprovacoes', label: 'Aprovações', perm: 'aprovar' },
      { to: '/app/todo', label: 'Meu ToDo' },
      { to: '/app/plano', label: 'Plano de ação', amplo: true, ouPerm: 'tarefas' },
    ],
  },
  // PENN, o interlocutor de IA: a um clique para todo perfil.
  { to: '/app/penn-ia', label: 'PENN', Icon: IconPenn, match: ['/app/penn-ia'] },
  {
    // Sala do Dono: consolidado das áreas, estratégia e departamentos. Só o perfil 'owner'.
    label: 'Sala do Dono',
    Icon: IconChart,
    dono: true,
    tabs: [
      { to: '/app/sala', label: 'Visão geral', end: true, dono: true },
      { to: '/app/sala/estrategia', label: 'Estratégia', dono: true },
      { to: '/app/sala/departamentos', label: 'Departamentos', dono: true },
    ],
  },
  { areas: true }, // Áreas (dono) ou Minha área (demais): montado com /api/areas em itensDeArea()
  {
    label: 'Conselhos',
    Icon: IconScale,
    tabs: [
      { to: '/app/conselho', label: 'Conselho Fiscal', perm: 'conselho' },
      { to: '/app/conselho-consultivo', label: 'Conselho Consultivo', perm: 'conselho' },
    ],
  },
  {
    label: 'Empresa',
    Icon: IconBuilding,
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
    Icon: IconTeam,
    tabs: [
      { to: '/app/clientes', label: 'Clientes', proprietario: true },
      { to: '/app/pessoas', label: 'Pessoas', proprietario: true },
    ],
  },
  {
    label: 'Configurações',
    Icon: IconSliders,
    tabs: [
      { to: '/app/arquitetura', label: 'Como o PENN trabalha', amplo: true },
      { to: '/app/agentes', label: 'Gestores', perm: 'conversar', amplo: true },
      { to: '/app/base', label: 'Base compartilhada', amplo: true },
      { to: '/app/processos', label: 'Processos', proprietario: true },
      { to: '/app/integracoes', label: 'Integrações', perm: 'integracoes' },
      { to: '/app/agendadas', label: 'Tarefas agendadas', perm: 'agendadas' },
      { to: '/app/auditoria', label: 'Auditoria', perm: 'auditoria' },
    ],
  },
];

// A pessoa vê a aba? (vale para o menu e para a guarda das rotas)
function podeVer(user, t) {
  if (t.dono && !ehDono(user)) return false;
  if (t.proprietario && !ehProprietario(user)) return false;
  if (t.amplo && !visaoAmpla(user) && !(t.ouPerm && can(user, t.ouPerm))) return false;
  if (t.perm && !can(user, t.perm)) return false;
  return true;
}

// Áreas no menu. Dono: a lista de todas. Demais: só as áreas a que têm acesso (nível vindo de /api/areas);
// quem responde por uma área só ganha o atalho direto "Minha área".
function itensDeArea(user, areasInfo) {
  if (ehDono(user)) return [{ to: '/app/areas', label: 'Áreas', Icon: IconBank, area: true, match: ['/app/areas', '/app/area/'] }];
  if (!areasInfo) return [];
  const acessiveis = areasInfo.areas.filter((a) => a.ativa !== false && a.acesso && a.acesso !== 'nada');
  const minhas = acessiveis.filter((a) => ATUA.includes(a.acesso));
  const outras = acessiveis.filter((a) => !ATUA.includes(a.acesso) && a.contratada);
  const rota = (a) => `/app/area/${a.id}`;
  // Superior com mais de uma área abaixo dele (ou quem atua em muitas): a lista, só com as áreas dele.
  if ((visaoAmpla(user) && minhas.length > 1) || minhas.length > 2)
    return [{ to: '/app/areas', label: 'Áreas', Icon: IconBank, area: true, match: ['/app/areas', ...acessiveis.map(rota)] }];
  const itens = minhas.map((a) =>
    minhas.length === 1
      ? { to: rota(a), label: 'Minha área', sub: a.label, Icon: IconBank, area: true, match: [rota(a)] }
      : { to: rota(a), label: a.label, Icon: IconBank, area: true, match: [rota(a)] },
  );
  // Áreas que afetam a sua: só indicadores, numa lista à parte.
  if (outras.length) itens.push({ to: '/app/areas', label: minhas.length ? 'Outras áreas' : 'Áreas', Icon: minhas.length ? IconChart : IconBank, area: !minhas.length, match: ['/app/areas', ...outras.map(rota)] });
  return itens;
}

// O que a pessoa pode ver: abas sem permissão somem; item macro sem nenhuma aba some.
function menuFor(user, areasInfo) {
  return MENU.flatMap((m) => (m.areas ? itensDeArea(user, areasInfo) : [m]))
    .filter((m) => podeVer(user, m))
    .map((m) => (m.tabs ? { ...m, tabs: m.tabs.filter((t) => podeVer(user, t)) } : m))
    .filter((m) => !m.tabs || m.tabs.length > 0)
    .map((m) => (m.tabs ? { ...m, to: m.tabs[0].to } : m));
}
const inTab = (path, t) => path === t.to || (!t.end && path.startsWith(`${t.to}/`)) || Boolean(t.match?.some((m) => path === m || path.startsWith(`${m}/`)));
const groupOf = (menu, path) => menu.find((m) => m.tabs?.some((t) => inTab(path, t)));
const itemAtivo = (item, path) => item.match.some((m) => (m.endsWith('/') ? path.startsWith(m) : path === m || path.startsWith(`${m}/`)));
// Aba guardada: quem não pode ver a aba volta para o Início.
const abaDe = (to) => MENU.flatMap((m) => m.tabs || []).find((t) => t.to === to);

const readPref = (key, fallback) => {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
};
const savePref = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* sem armazenamento: a escolha vale só nesta visita */
  }
};

// Celular: barra inferior com Início, PENN, Meu ToDo e a área (Áreas para o dono, Minha área para os demais).
function tabsFor(user, menu) {
  const area = menu.find((m) => m.area);
  const quarto = area
    ? { to: area.to, label: area.sub ? 'Minha área' : area.label, Icon: IconBank, match: area.match }
    : can(user, 'aprovar')
      ? { to: '/app/aprovacoes', label: 'Aprovações', Icon: IconCheckCircle }
      : null;
  return [
    { to: '/app', label: 'Início', Icon: IconHome, end: true },
    { to: '/app/penn-ia', label: 'PENN', Icon: IconPenn },
    { to: '/app/todo', label: 'Meu ToDo', Icon: IconListCheck },
    ...(quarto ? [quarto] : []),
  ];
}

// Rotas antigas do chat: com ?agente= abre a conversa com aquele gestor; sem, vai para o PENN.
function ChatAntigo(shared) {
  const [params] = useSearchParams();
  if (!params.get('agente')) return <Navigate to={`/app/penn-ia${params.toString() ? `?${params}` : ''}`} replace />;
  return <TestChat {...shared} title="Chat" />;
}

export default function Platform() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const { setTema, escuro } = useTema();
  const [collapsed, setCollapsed] = useState(() => readPref('penn-menu-recolhido', false));
  const [areasInfo, setAreasInfo] = useState(null);
  const menu = menuFor(user, areasInfo);
  const group = groupOf(menu, location.pathname);
  const proprietario = ehProprietario(user);
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      savePref('penn-menu-recolhido', !c);
      return !c;
    });
  const [agents, setAgents] = useState(null);
  const [areas, setAreas] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toast, setToast] = useState(null);

  const handleAuthError = useCallback(
    (err) => {
      if (err.status === 401) navigate('/entrar', { replace: true });
    },
    [navigate],
  );

  const loadAgents = useCallback(async () => {
    setLoadError('');
    try {
      const data = await api('/agents');
      setAgents(data.agents);
      setAreas(data.areas);
    } catch (err) {
      handleAuthError(err);
      setLoadError(err.message);
    }
  }, [handleAuthError]);

  const refreshSummary = useCallback(async () => {
    try {
      setSummary(await api('/summary'));
    } catch (err) {
      handleAuthError(err);
    }
  }, [handleAuthError]);

  useEffect(() => {
    loadAgents();
    refreshSummary();
  }, [loadAgents, refreshSummary]);

  // Áreas a que a pessoa tem acesso (monta "Minha área" no menu e filtra os gestores no chat).
  useEffect(() => {
    let vivo = true;
    api('/areas')
      .then((d) => vivo && setAreasInfo(d))
      .catch(handleAuthError);
    return () => {
      vivo = false;
    };
  }, [handleAuthError, user.id, user.role]);

  useEffect(() => setMenuOpen(false), [location.pathname]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const notify = useCallback((text, kind = 'success') => setToast({ text, kind }), []);

  async function handleLogout() {
    await logout();
    navigate('/', { replace: true });
  }

  function handleCreated(agent) {
    setAgents((list) => [agent, ...(list || [])]);
    setDialogOpen(false);
    refreshSummary();
    notify(`${agent.name} criado. Converse com ele em Testar gestores para ver como responde.`);
    navigate(`/app/agentes/${agent.id}`);
  }

  const shared = {
    user,
    agents,
    areas,
    summary,
    loadError,
    reloadAgents: loadAgents,
    refreshSummary,
    // Nível de acesso por área ('nada' | 'indicadores' | 'registros' | 'agir'), para filtrar gestores no chat.
    areaAcesso: areasInfo ? Object.fromEntries(areasInfo.areas.map((a) => [a.id, a.acesso])) : null,
    // Criar e treinar gestor é só dos proprietários da EC11. Para os demais o botão nem aparece.
    openCreate: proprietario ? () => setDialogOpen(true) : null,
    notify,
  };
  const mobileTabs = tabsFor(user, menu);
  const guarda = (to, el) => (podeVer(user, abaDe(to)) ? el : <Navigate to="/app" replace />);
  const initials = user.name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  return (
    <div className={`platform ${menuOpen ? 'menu-open' : ''} ${collapsed ? 'side-collapsed' : ''}`}>
      <header className="topbar">
        <button className="menu-btn" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen} aria-controls="sidebar" aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}>
          <IconMenu />
        </button>
        <Logo to="/app" />
        <span className="topbar-org" title={user.orgName || ''}>
          {user.orgName}
        </span>
        {summary?.pending > 0 && (
          <NavLink to="/app/aprovacoes" className="topbar-pending">
            {summary.pending} pendente{summary.pending > 1 ? 's' : ''}
          </NavLink>
        )}
      </header>

      <aside id="sidebar" className="sidebar">
        <div className="sidebar-top">
          <div className="sidebar-brand">
            <span className="sidebar-logo-full">
              <Logo to="/app" />
            </span>
            <NavLink to="/app" className="sidebar-logo-mark" aria-label="Início" title="Início">
              <BrandMark size={28} />
            </NavLink>
          </div>
          <Portal user={user} proprietario={proprietario} />
        </div>
        <nav aria-label="Plataforma" className="side-sections">
          <ul className="side-nav">
            {menu.map((item) => (
              <SideLink key={item.to} item={item} summary={summary} active={item.tabs ? group === item : item.match ? itemAtivo(item, location.pathname) : undefined} />
            ))}
          </ul>
        </nav>
        <div className="side-bottom">
          {proprietario && user.isPlatformAdmin && (
            <NavLink to="/parceiro" className="side-link side-foot">
              <IconAgent />
              <span>Console da plataforma</span>
            </NavLink>
          )}
          <button
            type="button"
            className="side-link side-theme"
            onClick={() => setTema(escuro ? 'claro' : 'escuro')}
            aria-label={escuro ? 'Usar modo claro' : 'Usar modo escuro'}
            title={escuro ? 'Modo claro' : 'Modo escuro'}
          >
            {escuro ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
              </svg>
            )}
            <span>{escuro ? 'Modo claro' : 'Modo escuro'}</span>
          </button>
          <button
            type="button"
            className="side-link side-collapse"
            onClick={toggleCollapsed}
            aria-pressed={collapsed}
            aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
            title={collapsed ? 'Expandir menu' : 'Recolher menu'}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <path d="M9 4v16" />
              <path d={collapsed ? 'M13 10l2 2-2 2' : 'M16 10l-2 2 2 2'} />
            </svg>
            <span>Recolher menu</span>
          </button>
          <div className="sidebar-user">
            <span className="avatar" aria-hidden="true">
              {initials}
            </span>
            <Link to="/app/conta" className="user-meta" title="Minha conta" onClick={() => setMenuOpen(false)}>
              <strong>{user.name}</strong>
              <span>{user.roleLabel}</span>
            </Link>
            <button className="btn btn-ghost btn-sm logout" onClick={handleLogout}>
              Sair
            </button>
          </div>
        </div>
      </aside>
      <div className="scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />

      <main className="content">
        {group && group.tabs.length > 1 && (
          <nav className="subnav" aria-label={group.label}>
            {group.tabs.map((t) => (
              <NavLink key={t.to} to={t.to} className={() => `subnav-tab ${inTab(location.pathname, t) ? 'is-active' : ''}`}>
                {t.label}
              </NavLink>
            ))}
          </nav>
        )}
        <Routes>
          <Route index element={<Inicio {...shared} />} />
          <Route path="penn-ia" element={<PennConversa {...shared} />} />
          <Route path="chat" element={<ChatAntigo {...shared} />} />
          <Route path="testar" element={<ChatAntigo {...shared} />} />
          <Route path="todo" element={<MeuTodo {...shared} />} />
          <Route path="plano" element={<Plano {...shared} />} />
          {/* /app/penn era o PENN informal: agora se chama Diretrizes. */}
          <Route path="penn" element={<Navigate to="/app/diretrizes" replace />} />
          <Route path="diretrizes" element={guarda('/app/diretrizes', <PennPage {...shared} />)} />
          <Route path="fundacao" element={<Fundacao {...shared} />} />
          <Route path="auditoria" element={<Auditoria {...shared} />} />
          <Route path="financeiro" element={<Navigate to="/app/area/financeiro/bi" replace />} />
          <Route path="areas" element={<AreasLista {...shared} />} />
          <Route path="area/:areaId" element={<AreaPage {...shared} />} />
          <Route path="area/:areaId/:aba" element={<AreaPage {...shared} />} />
          {/* Sala do Dono: só o perfil 'owner' (proprietário na EC11, dono no cliente). */}
          <Route path="sala" element={guarda('/app/sala', <SalaDoDono {...shared} />)} />
          <Route path="sala/estrategia" element={guarda('/app/sala/estrategia', <Estrategia notify={notify} />)} />
          <Route path="sala/departamentos" element={guarda('/app/sala/departamentos', <Departamentos notify={notify} />)} />
          <Route path="sala/penn" element={<Navigate to="/app/penn-ia" replace />} />
          <Route path="conselho-consultivo" element={<Conselho {...shared} kind="consultivo" key="consultivo" />} />
          <Route path="conselho" element={<Conselho {...shared} key="fiscal" />} />
          <Route path="conta" element={<Conta {...shared} />} />
          <Route path="arquitetura" element={guarda('/app/arquitetura', <Arquitetura {...shared} />)} />
          <Route path="base" element={guarda('/app/base', <BaseCompartilhada {...shared} />)} />
          <Route path="agentes" element={guarda('/app/agentes', <Agents {...shared} />)} />
          <Route path="agentes/:id" element={<AgentDetail {...shared} />} />
          <Route path="integracoes" element={<Integrations {...shared} />} />
          <Route path="aprovacoes" element={<Approvals {...shared} />} />
          <Route path="processos" element={guarda('/app/processos', <Processes {...shared} />)} />
          <Route path="agendadas" element={<Schedules {...shared} />} />
          <Route path="conhecimento" element={guarda('/app/conhecimento', <Knowledge {...shared} />)} />
          <Route path="equipe" element={guarda('/app/equipe', <Team {...shared} />)} />
          {proprietario && user.isPlatformAdmin && <Route path="clientes" element={<Clientes {...shared} />} />}
          {proprietario && user.isPlatformAdmin && <Route path="pessoas" element={<Pessoas {...shared} />} />}
          <Route path="conversas" element={<Conversations {...shared} />} />
          <Route path="conversas/:id" element={<Conversations {...shared} />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </main>

      <nav className="tabbar" aria-label="Atalhos" style={{ '--tabs': mobileTabs.length }}>
        {mobileTabs.map(({ to, label, Icon, end, match }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `tabbar-link ${(match ? itemAtivo({ match }, location.pathname) : isActive) ? 'active' : ''}`}>
            <Icon />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <CreateAgentDialog open={dialogOpen} onClose={() => setDialogOpen(false)} onCreated={handleCreated} areas={areas} />

      <div className="toast-region" role="status" aria-live="polite">
        {toast && <div className={`toast toast-${toast.kind}`}>{toast.text}</div>}
      </div>
    </div>
  );
}

function SideLink({ item: { to, label, sub, Icon, end, badge }, summary, active }) {
  return (
    <li>
      <NavLink to={to} end={end} className={({ isActive }) => `side-link ${sub ? 'side-link-2' : ''} ${(active ?? isActive) ? 'active' : ''}`} title={sub ? `${label}: ${sub}` : label}>
        <Icon />
        {sub ? (
          <span className="side-link-text">
            {label}
            <small>{sub}</small>
          </span>
        ) : (
          <span>{label}</span>
        )}
        {badge === 'pending' && summary?.pending > 0 && (
          <span className="side-badge tabular" aria-label={`${summary.pending} pendentes`}>
            {summary.pending}
          </span>
        )}
        {badge === 'human' && summary?.humanConversations > 0 && (
          <span className="side-badge side-badge-soft tabular" aria-label={`${summary.humanConversations} com atendimento humano`}>
            {summary.humanConversations}
          </span>
        )}
      </NavLink>
    </li>
  );
}

// De qual portal é esta tela: cada empresa (a EC11 inclusive) tem o seu, separado dos outros.
function Portal({ user, proprietario }) {
  if (!user.orgName) return null;
  const ec11 = Boolean(user.isStudio);
  return (
    <div className={`portal-id ${ec11 ? 'is-ec11' : ''}`} aria-label={`Portal de ${user.orgName}`}>
      <span className="portal-kicker">{ec11 ? 'Empresa proprietária da plataforma' : 'Portal da empresa'}</span>
      <strong className="portal-name" title={user.orgName}>
        {user.orgName}
      </strong>
      {proprietario && <span className="portal-role">Você é proprietário</span>}
    </div>
  );
}
