import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import Logo, { BrandMark } from '../components/Logo.jsx';
import CreateAgentDialog from '../components/CreateAgentDialog.jsx';
import { IconHome, IconAgent, IconChat, IconMenu, IconBank, IconListCheck, IconScale, IconBuilding, IconSliders, IconTeam } from '../components/Icons.jsx';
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
import { AreasLista, AreaPage, SalaDoDono, SalaPenn } from './platform/penn/Areas.jsx';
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
// do item macro (ex.: Empresa > Equipe, PENN, Fundação, Contexto). A barra pode ser recolhida (só ícones).
const MENU = [
  {
    label: 'Início',
    Icon: IconHome,
    badge: 'pending',
    tabs: [
      { to: '/app', label: 'Hoje', end: true },
      { to: '/app/aprovacoes', label: 'Aprovações', perm: 'aprovar' },
      { to: '/app/todo', label: 'Meu ToDo' },
      { to: '/app/plano', label: 'Plano de ação' },
    ],
  },
  {
    // Sala do Dono: consolidado das áreas e a conversa com o PENN.
    label: 'Sala do Dono',
    Icon: IconChat,
    dono: true,
    tabs: [
      { to: '/app/sala', label: 'Visão geral', end: true },
      { to: '/app/sala/estrategia', label: 'Estratégia' },
      { to: '/app/sala/departamentos', label: 'Departamentos' },
      { to: '/app/sala/penn', label: 'Conversa com o PENN' },
    ],
  },
  { to: '/app/areas', label: 'Áreas', Icon: IconBank, match: ['/app/areas', '/app/area/'] },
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
      { to: '/app/equipe', label: 'Equipe' },
      { to: '/app/penn', label: 'PENN' },
      { to: '/app/fundacao', label: 'Fundação', perm: 'dados' },
      { to: '/app/conhecimento', label: 'Contexto da empresa', perm: 'configurar', studio: true },
    ],
  },
  {
    // Só no app da EC11: gestão dos clientes (acessos, matriz, plano) e das pessoas entre empresas.
    label: 'Clientes',
    Icon: IconTeam,
    ec11: true,
    tabs: [
      { to: '/app/clientes', label: 'Clientes', ec11: true },
      { to: '/app/pessoas', label: 'Pessoas', ec11: true },
    ],
  },
  {
    label: 'Configurações',
    Icon: IconSliders,
    tabs: [
      { to: '/app/arquitetura', label: 'Como o PENN trabalha' },
      { to: '/app/agentes', label: 'Gestores', perm: 'conversar' },
      { to: '/app/base', label: 'Base compartilhada' },
      { to: '/app/processos', label: 'Processos', studio: true },
      { to: '/app/integracoes', label: 'Integrações', perm: 'integracoes' },
      { to: '/app/agendadas', label: 'Tarefas agendadas', perm: 'agendadas' },
      { to: '/app/auditoria', label: 'Auditoria', perm: 'auditoria' },
    ],
  },
];

// O que a pessoa pode ver: abas sem permissão somem; item macro sem nenhuma aba some.
function menuFor(user) {
  // Treino (processos, contexto) é da EC11: só aparece no estúdio.
  const dono = user.role === 'owner' || user.isStudio;
  return MENU.filter((m) => !m.dono || dono)
    .map((m) => (m.tabs ? { ...m, tabs: m.tabs.filter((t) => (!t.perm || can(user, t.perm)) && (!t.studio || user.isStudio) && (!t.ec11 || (user.isStudio && user.isPlatformAdmin))) } : m))
    .filter((m) => (m.tabs ? m.tabs.length > 0 : !m.perm || can(user, m.perm)))
    .map((m) => (m.tabs ? { ...m, to: m.tabs[0].to } : m));
}
const inTab = (path, t) => path === t.to || (!t.end && path.startsWith(`${t.to}/`));
const groupOf = (menu, path) => menu.find((m) => m.tabs?.some((t) => inTab(path, t)));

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

// Celular: barra inferior com Início, Meu ToDo, Áreas e Chat (o colaborador conversa pelo Início).
const tabs = [
  { to: '/app', label: 'Início', Icon: IconHome, end: true },
  { to: '/app/todo', label: 'Meu ToDo', Icon: IconListCheck },
  { to: '/app/areas', label: 'Áreas', Icon: IconBank },
  { to: '/app/chat', label: 'Chat', Icon: IconChat },
];

export default function Platform() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const { setTema, escuro } = useTema();
  const [collapsed, setCollapsed] = useState(() => readPref('penn-menu-recolhido', false));
  const menu = menuFor(user);
  const group = groupOf(menu, location.pathname);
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
    // Criar gestor é só da EC11 (estúdio). Nos clientes o botão nem aparece.
    openCreate: user.isStudio && can(user, 'configurar') ? () => setDialogOpen(true) : null,
    notify,
  };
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
        </div>
        <nav aria-label="Plataforma" className="side-sections">
          <ul className="side-nav">
            {menu.map((item) => (
              <SideLink key={item.label} item={item} summary={summary} active={item.tabs ? group === item : item.match ? item.match.some((m) => location.pathname.startsWith(m)) : undefined} />
            ))}
          </ul>
        </nav>
        <div className="side-bottom">
          {user.isPlatformAdmin && (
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
          <Route path="chat" element={<TestChat {...shared} title="Chat" />} />
          <Route path="todo" element={<MeuTodo {...shared} />} />
          <Route path="plano" element={<Plano {...shared} />} />
          <Route path="penn" element={<PennPage {...shared} />} />
          <Route path="diretrizes" element={<PennPage {...shared} />} />
          <Route path="fundacao" element={<Fundacao {...shared} />} />
          <Route path="auditoria" element={<Auditoria {...shared} />} />
          <Route path="financeiro" element={<Navigate to="/app/area/financeiro/bi" replace />} />
          <Route path="areas" element={<AreasLista {...shared} />} />
          <Route path="area/:areaId" element={<AreaPage {...shared} />} />
          <Route path="area/:areaId/:aba" element={<AreaPage {...shared} />} />
          <Route path="sala" element={user.role === 'owner' || user.isStudio ? <SalaDoDono {...shared} /> : <Navigate to="/app" replace />} />
          <Route path="sala/estrategia" element={user.role === 'owner' || user.isStudio ? <Estrategia notify={notify} /> : <Navigate to="/app" replace />} />
          <Route path="sala/departamentos" element={user.role === 'owner' || user.isStudio ? <Departamentos notify={notify} /> : <Navigate to="/app" replace />} />
          <Route path="sala/penn" element={user.role === 'owner' || user.isStudio ? <SalaPenn {...shared} /> : <Navigate to="/app/chat" replace />} />
          <Route path="conselho-consultivo" element={<Conselho {...shared} kind="consultivo" key="consultivo" />} />
          <Route path="conselho" element={<Conselho {...shared} key="fiscal" />} />
          <Route path="conta" element={<Conta {...shared} />} />
          <Route path="arquitetura" element={<Arquitetura {...shared} />} />
          <Route path="base" element={<BaseCompartilhada {...shared} />} />
          <Route path="agentes" element={<Agents {...shared} />} />
          <Route path="agentes/:id" element={<AgentDetail {...shared} />} />
          <Route path="integracoes" element={<Integrations {...shared} />} />
          <Route path="aprovacoes" element={<Approvals {...shared} />} />
          <Route path="testar" element={<TestChat {...shared} title="Chat" />} />
          <Route path="processos" element={<Processes {...shared} />} />
          <Route path="agendadas" element={<Schedules {...shared} />} />
          <Route path="conhecimento" element={<Knowledge {...shared} />} />
          <Route path="equipe" element={<Team {...shared} />} />
          {user.isStudio && user.isPlatformAdmin && <Route path="clientes" element={<Clientes {...shared} />} />}
          {user.isStudio && user.isPlatformAdmin && <Route path="pessoas" element={<Pessoas {...shared} />} />}
          <Route path="conversas" element={<Conversations {...shared} />} />
          <Route path="conversas/:id" element={<Conversations {...shared} />} />
        </Routes>
      </main>

      <nav className="tabbar" aria-label="Atalhos">
        {tabs.map(({ to, label, Icon, end }) => (
          <NavLink key={to} to={to} end={end} className="tabbar-link">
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

function SideLink({ item: { to, label, Icon, end, badge }, summary, active }) {
  return (
    <li>
      <NavLink to={to} end={end} className={({ isActive }) => `side-link ${(active ?? isActive) ? 'active' : ''}`} title={label}>
        <Icon />
        <span>{label}</span>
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
