import { useCallback, useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import Logo, { BrandMark } from '../components/Logo.jsx';
import CreateAgentDialog from '../components/CreateAgentDialog.jsx';
import {
  IconHome,
  IconAgent,
  IconProcess,
  IconDoc,
  IconPlug,
  IconShield,
  IconChat,
  IconTeam,
  IconMenu,
  IconInbox,
  IconClock,
  IconChart,
  IconCheckCircle,
  IconBank,
  IconTarget,
  IconListCheck,
  IconScale,
  IconMegaphone,
  IconUsers,
  IconBook,
  IconFlag,
  IconLog,
} from '../components/Icons.jsx';
import { can } from '../auth.jsx';
import { useAuth } from '../auth.jsx';
import VerifyBanner from './platform/VerifyBanner.jsx';
import { api } from '../api.js';
import Inicio from './platform/penn/Inicio.jsx';
import Chat from './platform/penn/Chat.jsx';
import Plano from './platform/penn/Plano.jsx';
import MeuTodo from './platform/penn/MeuTodo.jsx';
import PennPage from './platform/penn/PennPage.jsx';
import Fundacao from './platform/penn/Fundacao.jsx';
import Auditoria from './platform/penn/Auditoria.jsx';
import { Financeiro, Metas, Conselho, Marketing, Interessados } from './platform/penn/Ondas.jsx';
import './platform/penn/penn.css';
import Agents from './platform/Agents.jsx';
import AgentDetail from './platform/AgentDetail.jsx';
import Integrations from './platform/Integrations.jsx';
import Approvals from './platform/Approvals.jsx';
import TestChat from './platform/TestChat.jsx';
import Knowledge from './platform/Knowledge.jsx';
import Processes from './platform/Processes.jsx';
import Schedules from './platform/Schedules.jsx';
import Dashboards from './platform/Dashboards.jsx';
import Team from './platform/Team.jsx';
import Conversations from './platform/Conversations.jsx';
import './platform.css';

// Menu do PENN App agrupado por seção. Cada seção abre e fecha; a barra inteira pode ser recolhida
// (fica só com os ícones). As escolhas ficam guardadas neste navegador.
const SECTIONS = [
  {
    id: 'dia',
    label: 'Dia a dia',
    items: [
      { to: '/app', label: 'Início', Icon: IconHome, end: true },
      { to: '/app/chat', label: 'Chat', Icon: IconChat },
      { to: '/app/aprovacoes', label: 'Aprovações', Icon: IconCheckCircle, badge: 'pending', perm: 'aprovar' },
      { to: '/app/todo', label: 'Meu ToDo', Icon: IconListCheck },
    ],
  },
  {
    id: 'gestao',
    label: 'Gestão',
    items: [
      { to: '/app/financeiro', label: 'Financeiro', Icon: IconBank, perm: 'aprovar' },
      { to: '/app/metas', label: 'Metas e OKRs', Icon: IconTarget, perm: 'aprovar' },
      { to: '/app/plano', label: 'Plano de ação', Icon: IconListCheck },
      { to: '/app/processos', label: 'Processos', Icon: IconProcess },
      { to: '/app/conselho', label: 'Conselho Fiscal', Icon: IconScale, perm: 'configurar' },
    ],
  },
  {
    id: 'comercial',
    label: 'Comercial',
    items: [
      { to: '/app/marketing', label: 'Marketing', Icon: IconMegaphone, perm: 'aprovar' },
      { to: '/app/interessados', label: 'Interessados', Icon: IconUsers, perm: 'aprovar' },
    ],
  },
  {
    id: 'empresa',
    label: 'Empresa',
    items: [
      { to: '/app/equipe', label: 'Equipe', Icon: IconTeam },
      { to: '/app/penn', label: 'PENN', Icon: IconBook },
      { to: '/app/fundacao', label: 'Fundação', Icon: IconFlag, perm: 'configurar' },
    ],
  },
  {
    id: 'admin',
    label: 'Administração',
    perm: 'configurar',
    items: [
      { to: '/app/agentes', label: 'Gestores', Icon: IconAgent },
      { to: '/app/conversas', label: 'Conversas', Icon: IconInbox, badge: 'human' },
      { to: '/app/conhecimento', label: 'Contexto da empresa', Icon: IconDoc },
      { to: '/app/integracoes', label: 'Integrações', Icon: IconPlug },
      { to: '/app/agendadas', label: 'Tarefas agendadas', Icon: IconClock },
      { to: '/app/dashboards', label: 'Dashboards', Icon: IconChart },
      { to: '/app/testar', label: 'Testar gestores', Icon: IconShield },
      { to: '/app/auditoria', label: 'Auditoria', Icon: IconLog },
    ],
  },
];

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

// Celular: o chat é a tela principal; barra inferior com Chat, Início e Meu ToDo.
const tabs = [
  { to: '/app/chat', label: 'Chat', Icon: IconChat },
  { to: '/app', label: 'Início', Icon: IconHome, end: true },
  { to: '/app/todo', label: 'Meu ToDo', Icon: IconListCheck },
];


export default function Platform() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => readPref('penn-menu-recolhido', false));
  const [closed, setClosed] = useState(() => readPref('penn-menu-secoes-fechadas', []));
  // Ao abrir uma tela de uma seção fechada, a seção abre para mostrar onde você está.
  useEffect(() => {
    const sec = SECTIONS.find((x) => x.items.some((i) => (i.end ? location.pathname === i.to : location.pathname.startsWith(i.to))));
    if (sec) setClosed((list) => (list.includes(sec.id) ? list.filter((x) => x !== sec.id) : list));
  }, [location.pathname]);
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      savePref('penn-menu-recolhido', !c);
      return !c;
    });
  const toggleSection = (id) =>
    setClosed((list) => {
      const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
      savePref('penn-menu-secoes-fechadas', next);
      return next;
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
    openCreate: () => setDialogOpen(true),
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
        <button
          className="menu-btn"
          onClick={() => setMenuOpen((o) => !o)}
          aria-expanded={menuOpen}
          aria-controls="sidebar"
          aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
        >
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
          <div className="org">
            <span className="org-label">Empresa</span>
            <strong>{user.orgName}</strong>
          </div>
        </div>
        <nav aria-label="Plataforma" className="side-sections">
          {SECTIONS.filter((sec) => !sec.perm || can(user, sec.perm)).map((sec) => {
            const items = sec.items.filter((i) => !i.perm || can(user, i.perm));
            if (!items.length) return null;
            const open = collapsed || !closed.includes(sec.id);
            return (
              <div key={sec.id} className={`side-group ${open ? 'is-open' : ''}`}>
                <button
                  type="button"
                  className="side-section side-section-btn"
                  aria-expanded={open}
                  aria-controls={`sec-${sec.id}`}
                  onClick={() => toggleSection(sec.id)}
                >
                  <span>{sec.label}</span>
                  <svg className="side-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
                {open && (
                  <ul className="side-nav" id={`sec-${sec.id}`}>
                    {items.map((item) => (
                      <SideLink key={item.to} item={item} summary={summary} />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>
        {user.isPlatformAdmin && (
          <NavLink to="/parceiro" className="side-link side-foot">
            <IconAgent />
            <span>Console da plataforma</span>
          </NavLink>
        )}
        <button type="button" className="side-link side-collapse" onClick={toggleCollapsed} aria-pressed={collapsed} aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'} title={collapsed ? 'Expandir menu' : 'Recolher menu'}>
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
          <div className="user-meta">
            <strong>{user.name}</strong>
            <span>{user.roleLabel}</span>
          </div>
          <button className="btn btn-ghost btn-sm logout" onClick={handleLogout}>
            Sair
          </button>
        </div>
      </aside>
      <div className="scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />

      <main className="content">
        {!user.emailVerified && <VerifyBanner email={user.email} notify={notify} />}
        <Routes>
          <Route index element={<Inicio {...shared} />} />
          <Route path="chat" element={<Chat {...shared} />} />
          <Route path="todo" element={<MeuTodo {...shared} />} />
          <Route path="plano" element={<Plano {...shared} />} />
          <Route path="penn" element={<PennPage {...shared} />} />
          <Route path="diretrizes" element={<PennPage {...shared} />} />
          <Route path="fundacao" element={<Fundacao {...shared} />} />
          <Route path="auditoria" element={<Auditoria {...shared} />} />
          <Route path="financeiro" element={<Financeiro />} />
          <Route path="metas" element={<Metas />} />
          <Route path="conselho" element={<Conselho />} />
          <Route path="marketing" element={<Marketing />} />
          <Route path="interessados" element={<Interessados />} />
          <Route path="agentes" element={<Agents {...shared} />} />
          <Route path="agentes/:id" element={<AgentDetail {...shared} />} />
          <Route path="integracoes" element={<Integrations {...shared} />} />
          <Route path="aprovacoes" element={<Approvals {...shared} />} />
          <Route path="testar" element={<TestChat {...shared} />} />
          <Route path="processos" element={<Processes {...shared} />} />
          <Route path="agendadas" element={<Schedules {...shared} />} />
          <Route path="dashboards" element={<Dashboards {...shared} />} />
          <Route path="dashboards/:id" element={<Dashboards {...shared} />} />
          <Route path="conhecimento" element={<Knowledge {...shared} />} />
          <Route path="equipe" element={<Team {...shared} />} />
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

function SideLink({ item: { to, label, Icon, end, badge }, summary }) {
  return (
    <li>
      <NavLink to={to} end={end} className="side-link" title={label}>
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
