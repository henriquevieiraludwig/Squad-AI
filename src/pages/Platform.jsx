import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import Logo, { BrandMark } from '../components/Logo.jsx';
import CreateAgentDialog from '../components/CreateAgentDialog.jsx';
import { IconHome, IconAgent, IconMenu, IconBank, IconListCheck, IconScale, IconBuilding, IconSliders, IconTeam, IconPenn, IconChart, IconCheckCircle, IconInbox } from '../components/Icons.jsx';
import { useAuth } from '../auth.jsx';
import { api } from '../api.js';
import Inicio from './platform/penn/Inicio.jsx';
import Plano from './platform/penn/Plano.jsx';
import MeuTodo from './platform/penn/MeuTodo.jsx';
import PennPage from './platform/penn/PennPage.jsx';
import Fundacao from './platform/penn/Fundacao.jsx';
import Auditoria from './platform/penn/Auditoria.jsx';
import Conselho from './platform/penn/Conselho.jsx';
import Planejamento from './platform/penn/Planejamento.jsx';
import Conta from './platform/penn/Conta.jsx';
import { AreasLista, AreaPage, SalaDoDono } from './platform/penn/Areas.jsx';
import PennConversa from './platform/PennConversa.jsx';
import { ehProprietario } from './platform/perfil.js';
import { menuFor, tabsFor, groupOf, inTab, itemAtivo, podeAbrir } from './platform/menu.js';
import Dashboards from './platform/Dashboards.jsx';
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
import ComercialCaixa, { ComercialConfig } from './platform/penn/Comercial.jsx';
import ComercialConhecimento from './platform/penn/ComercialConhecimento.jsx';
import ComercialAgente from './platform/penn/ComercialAgente.jsx';
import ComercialMetricas from './platform/penn/ComercialMetricas.jsx';
import Marca from './platform/Marca.jsx';
import { logoDoPortal } from './platform/logo.js';
import Clientes from './platform/Clientes.jsx';
import BancoCriticas from './platform/metodo/BancoCriticas.jsx';
import PreDiagnosticos from './platform/metodo/PreDiagnosticos.jsx';
import RoteiroPenn from './platform/metodo/RoteiroPenn.jsx';
import DiagnosticoPenn from './platform/penn/DiagnosticoPenn.jsx';
import Consultivo from './platform/penn/Consultivo.jsx';
import ProcessosEmpresa from './platform/penn/ProcessosEmpresa.jsx';
import RoteiroConsultivo from './platform/metodo/RoteiroConsultivo.jsx';
import ConsultivosEc11 from './platform/metodo/ConsultivosEc11.jsx';
import Assinatura from './platform/conta/Assinatura.jsx';
import { Pessoas } from './partner/EstudioViews.jsx';
import './platform.css';
import { useTema } from '../theme.js';

// Ícones do menu por nome (as regras e a montagem do menu ficam em platform/menu.js, testadas sem JSX).
const ICONES = { home: IconHome, penn: IconPenn, chart: IconChart, bank: IconBank, scale: IconScale, building: IconBuilding, team: IconTeam, sliders: IconSliders, check: IconCheckCircle, list: IconListCheck, inbox: IconInbox };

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
  const [areasErro, setAreasErro] = useState(false);
  const menu = menuFor(user, areasInfo, { erro: areasErro });
  const group = groupOf(menu, location.pathname);
  // Grupos abertos na barra lateral (menus retráteis). O grupo da tela atual abre sozinho.
  const [abertos, setAbertos] = useState(() => new Set(readPref('penn-menu-abertos', [])));
  const alternar = (label) =>
    setAbertos((s) => {
      const n = new Set(s);
      if (n.has(label)) n.delete(label);
      else n.add(label);
      savePref('penn-menu-abertos', [...n]);
      return n;
    });
  useEffect(() => {
    if (group && !abertos.has(group.label)) alternar(group.label);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [group?.label]);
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
  // Falhou: tenta de novo uma vez; se falhar outra vez, o menu usa a área do cadastro (nunca some calado).
  useEffect(() => {
    let vivo = true;
    let espera;
    const carregar = (tentativa) =>
      api('/areas')
        .then((d) => {
          if (!vivo) return;
          setAreasInfo(d);
          setAreasErro(false);
        })
        .catch((err) => {
          handleAuthError(err);
          if (!vivo || err.status === 401) return;
          if (tentativa === 0) espera = setTimeout(() => carregar(1), 1500);
          else setAreasErro(true);
        });
    carregar(0);
    return () => {
      vivo = false;
      clearTimeout(espera);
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
  // Rota com aba no menu (ou regra equivalente): quem não pode abrir volta para o Início.
  const guarda = (to, el) => (podeAbrir(user, to, areasInfo) ? el : <Navigate to="/app" replace />);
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
        {user.orgName && (
          <span className={`topbar-org ${user.isStudio ? 'is-ec11' : ''}`} title={user.orgName}>
            <strong>{user.orgName}</strong>
            <small>{user.isStudio ? 'EC11 · proprietária' : 'Portal do cliente'}</small>
          </span>
        )}
        {summary?.pending > 0 && podeAbrir(user, '/app/aprovacoes', areasInfo) && (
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
          <Portal user={user} />
        </div>
        <nav aria-label="Plataforma" className="side-sections">
          <ul className="side-nav">
            {menu.map((item) =>
              item.tabs && item.tabs.length > 1 ? (
                <SideGroup key={item.label} item={item} summary={summary} ativo={group === item} aberto={abertos.has(item.label)} onAlternar={() => alternar(item.label)} path={location.pathname} />
              ) : (
                <SideLink key={item.to} item={item} summary={summary} active={item.tabs ? group === item : item.match ? itemAtivo(item, location.pathname) : undefined} />
              ),
            )}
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
        {/* Empresa que entrou pelo site sem assinatura ativa: só a tela de assinatura. */}
        {user.assinatura?.bloqueada && location.pathname !== '/app/conta/assinatura' && <Navigate to="/app/conta/assinatura" replace />}
        <Routes>
          <Route index element={<Inicio {...shared} />} />
          <Route path="conta/assinatura" element={<Assinatura {...shared} />} />
          <Route path="penn-ia" element={<PennConversa {...shared} />} />
          <Route path="chat" element={<ChatAntigo {...shared} />} />
          <Route path="testar" element={<ChatAntigo {...shared} />} />
          <Route path="todo" element={<MeuTodo {...shared} />} />
          <Route path="plano" element={guarda('/app/plano', <Plano {...shared} />)} />
          {/* /app/penn era o PENN informal: agora se chama Diretrizes. */}
          <Route path="penn" element={<Navigate to="/app/diretrizes" replace />} />
          <Route path="diretrizes" element={guarda('/app/diretrizes', <PennPage {...shared} />)} />
          <Route path="fundacao" element={guarda('/app/fundacao', <Fundacao {...shared} />)} />
          <Route path="auditoria" element={guarda('/app/auditoria', <Auditoria {...shared} />)} />
          <Route path="financeiro" element={<Navigate to="/app/area/financeiro/bi" replace />} />
          <Route path="areas" element={<AreasLista {...shared} />} />
          <Route path="area/:areaId" element={<AreaPage {...shared} />} />
          <Route path="area/:areaId/:aba" element={<AreaPage {...shared} />} />
          {/* Sala do Dono: só o perfil 'owner' (proprietário na EC11, dono no cliente). */}
          <Route path="sala" element={guarda('/app/sala', <SalaDoDono {...shared} />)} />
          <Route path="sala/estrategia" element={guarda('/app/sala/estrategia', <Estrategia notify={notify} />)} />
          <Route path="sala/departamentos" element={guarda('/app/sala/departamentos', <Departamentos notify={notify} />)} />
          <Route path="sala/penn" element={<Navigate to="/app/penn-ia" replace />} />
          <Route path="conselho-menor" element={guarda('/app/conselho-menor', <Conselho {...shared} kind="consultivo_menor" key="consultivo_menor" />)} />
          <Route path="conselho-consultivo" element={guarda('/app/conselho-consultivo', <Conselho {...shared} kind="consultivo_maior" key="consultivo_maior" />)} />
          <Route path="conselho" element={guarda('/app/conselho', <Conselho {...shared} key="fiscal" />)} />
          <Route path="planejamento" element={guarda('/app/planejamento', <Planejamento {...shared} />)} />
          <Route path="planejamento/:aba" element={guarda('/app/planejamento', <Planejamento {...shared} />)} />
          <Route path="comercial" element={guarda('/app/comercial', <ComercialCaixa {...shared} />)} />
          <Route path="comercial/c/:id" element={guarda('/app/comercial', <ComercialCaixa {...shared} />)} />
          <Route path="comercial/conhecimento" element={guarda('/app/comercial/conhecimento', <ComercialConhecimento {...shared} />)} />
          <Route path="comercial/conhecimento/:docId" element={guarda('/app/comercial/conhecimento', <ComercialConhecimento {...shared} />)} />
          <Route path="comercial/agente" element={guarda('/app/comercial/agente', <ComercialAgente {...shared} />)} />
          <Route path="comercial/metricas" element={guarda('/app/comercial/metricas', <ComercialMetricas {...shared} />)} />
          <Route path="comercial/configurar" element={guarda('/app/comercial/configurar', <ComercialConfig {...shared} />)} />
          <Route path="conta" element={<Conta {...shared} />} />
          <Route path="arquitetura" element={guarda('/app/arquitetura', <Arquitetura {...shared} />)} />
          <Route path="base" element={guarda('/app/base', <BaseCompartilhada {...shared} />)} />
          <Route path="agentes" element={guarda('/app/agentes', <Agents {...shared} />)} />
          <Route path="agentes/:id" element={guarda('/app/agentes', <AgentDetail {...shared} />)} />
          <Route path="marca" element={guarda('/app/marca', <Marca {...shared} />)} />
          <Route path="integracoes" element={guarda('/app/integracoes', <Integrations {...shared} />)} />
          <Route path="aprovacoes" element={guarda('/app/aprovacoes', <Approvals {...shared} />)} />
          <Route path="processos" element={guarda('/app/processos', <Processes {...shared} />)} />
          <Route path="agendadas" element={guarda('/app/agendadas', <Schedules {...shared} />)} />
          <Route path="conhecimento" element={guarda('/app/conhecimento', <Knowledge {...shared} />)} />
          <Route path="equipe" element={guarda('/app/equipe', <Team {...shared} />)} />
          {proprietario && user.isPlatformAdmin && <Route path="clientes" element={<Clientes {...shared} />} />}
          {proprietario && user.isPlatformAdmin && <Route path="pessoas" element={<Pessoas {...shared} />} />}
          <Route path="metodo/criticas" element={guarda('/app/metodo/criticas', <BancoCriticas {...shared} />)} />
          <Route path="metodo/pre-diagnosticos" element={guarda('/app/metodo/pre-diagnosticos', <PreDiagnosticos {...shared} />)} />
          <Route path="metodo/penn-roteiro" element={guarda('/app/metodo/penn-roteiro', <RoteiroPenn {...shared} />)} />
          <Route path="penn-diagnostico" element={guarda('/app/penn-diagnostico', <DiagnosticoPenn {...shared} />)} />
          <Route path="consultivo" element={guarda('/app/consultivo', <Consultivo {...shared} />)} />
          <Route path="processos-empresa" element={guarda('/app/processos-empresa', <ProcessosEmpresa {...shared} />)} />
          <Route path="metodo/consultivo-roteiro" element={guarda('/app/metodo/consultivo-roteiro', <RoteiroConsultivo {...shared} />)} />
          <Route path="metodo/consultivos" element={guarda('/app/metodo/consultivos', <ConsultivosEc11 {...shared} />)} />
          <Route path="metodo/consultivos/:orgId" element={guarda('/app/metodo/consultivos', <ConsultivosEc11 {...shared} />)} />
          <Route path="conversas" element={guarda('/app/conversas', <Conversations {...shared} />)} />
          <Route path="conversas/:id" element={guarda('/app/conversas', <Conversations {...shared} />)} />
          {/* Painéis montados pelos gestores (o link vem da conversa); cada empresa só lê os seus. */}
          <Route path="dashboards" element={<Dashboards {...shared} />} />
          <Route path="dashboards/:id" element={<Dashboards {...shared} />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </main>

      <nav className="tabbar" aria-label="Atalhos" style={{ '--tabs': mobileTabs.length }}>
        {mobileTabs.map(({ to, label, icon, end, match }) => {
          const Icon = ICONES[icon];
          return (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `tabbar-link ${(match ? itemAtivo({ match }, location.pathname) : isActive) ? 'active' : ''}`}>
            <Icon />
            <span>{label}</span>
          </NavLink>
          );
        })}
      </nav>

      <CreateAgentDialog open={dialogOpen} onClose={() => setDialogOpen(false)} onCreated={handleCreated} areas={areas} />

      <div className="toast-region" role="status" aria-live="polite">
        {toast && <div className={`toast toast-${toast.kind}`}>{toast.text}</div>}
      </div>
    </div>
  );
}

// Grupo do menu com telas: o item pai leva à primeira tela; a seta abre e fecha a lista. Com a barra recolhida, só o
// ícone do pai aparece (a lista some pelo CSS).
function SideGroup({ item, summary, ativo, aberto, onAlternar, path }) {
  const Icon = ICONES[item.icon];
  const id = `side-sub-${item.label.normalize('NFD').replace(/[^\w]+/g, '-').toLowerCase()}`;
  return (
    <li className={`side-grp ${aberto ? 'is-open' : ''}`}>
      <div className="side-grp-row">
        <NavLink to={item.to} className={() => `side-link side-parent ${ativo ? 'has-active' : ''}`} title={item.label} onClick={() => !aberto && onAlternar()}>
          <Icon />
          <span>{item.label}</span>
          {item.badge === 'pending' && summary?.pending > 0 && (
            <span className="side-badge tabular" aria-label={`${summary.pending} pendentes`}>
              {summary.pending}
            </span>
          )}
        </NavLink>
        <button type="button" className="side-grp-toggle" aria-expanded={aberto} aria-controls={id} aria-label={`${aberto ? 'Fechar' : 'Abrir'} ${item.label}`} onClick={onAlternar}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </div>
      <ul id={id} className="side-sub" hidden={!aberto}>
        {item.tabs.map((t) => (
          <li key={t.to}>
            <NavLink to={t.to} className={() => `side-sublink ${inTab(path, t) ? 'active' : ''}`} aria-current={inTab(path, t) ? 'page' : undefined}>
              {t.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </li>
  );
}

function SideLink({ item: { to, label, sub, icon, end, badge }, summary, active }) {
  const Icon = ICONES[icon];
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
function Portal({ user }) {
  if (!user.orgName) return null;
  const ec11 = Boolean(user.isStudio);
  const logo = logoDoPortal(user);
  return (
    <div className={`portal-id ${logo ? 'has-logo' : ''} ${ec11 ? 'is-ec11' : ''}`} role="group" aria-label={`Portal de ${user.orgName}`}>
      {/* Barra recolhida: só o monograma da empresa (contorno em ouro no portal da EC11). */}
      <span className="portal-mono" aria-hidden="true" title={user.orgName}>
        {monograma(user.orgName)}
      </span>
      {logo ? (
        // A logo da empresa substitui o rótulo e o nome (o nome fica no texto alternativo e no título).
        <span className="portal-logo" title={user.orgName}>
          <img src={logo.claro} alt={user.orgName} className="portal-logo-claro" />
          <img src={logo.escuro} alt="" aria-hidden="true" className="portal-logo-escuro" />
        </span>
      ) : (
        <>
          <span className="portal-kicker">{ec11 ? 'Empresa proprietária da plataforma' : 'Portal da empresa'}</span>
          <strong className="portal-name" title={user.orgName}>
            {user.orgName}
          </strong>
        </>
      )}
      {/* Com logo, o bloco mostra só a logo. Sem logo, o nome; "proprietário" não aparece aqui. */}
    </div>
  );
}

const monograma = (nome = '') =>
  nome
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
