// Backend simulado para a versão de demonstração (sem servidor).
// Mesmas rotas e mensagens do servidor real, com dados guardados no navegador.
import { ApiError } from './api.js';
import { PROVIDERS, ACTIONS, ACTION_BY_ID, PROVIDER_BY_ID, connectionFor } from '../shared/catalog.js';

const KEY = 'penn-app-demo-v1';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
import { AREAS } from '../shared/areas.js';
import { FASE1 } from '../shared/mvp.js';
import { validateSchedule, nextRunAt, describeSchedule } from '../shared/schedule.js';
import { normalizeSpec } from '../shared/dashboardSpec.js';
import { SAMPLE_DASHBOARD_INPUT } from '../shared/sampleDashboard.js';
import { cleanDiagram, stepsFromDiagram } from '../shared/fluxograma.js';
import { newTask, schedule, advanceByDate, confirm as confirmTask, validate as validateTask, escalation, situation, LEVELS, STATES } from '../domain/tasks.js';
import { completeness } from '../domain/penn.js';
import { PORTAS, CATEGORIAS, MODELO_LANCAMENTOS, CargaError, checarPeriodo, lerPlanilhaLancamentos, auditarCarga, compararCargas, podeAprovar, lancamentosEfetivos } from '../domain/cargas.js';
import { leituraDoMes } from '../domain/financeiro.js';
import { configAgenteDe, faltandoConfig, camposPermitidos, horarioTexto, DIAS as DIAS_AGENTE, FUSOS, MAX_PERGUNTAS } from '../domain/agenteComercial.js';
import { ConselhoError, checarMes, limparRascunho, fecharAta, tipoConselho, ehConsultivo, TIPOS_CONSELHO, periodoDoConselho, rotuloPeriodo, mesesDoPeriodo, mesAnteriorA, limparAnalise, checarAnalise, consolidarFiscal, decidirRecomendacao, acaoDaRecomendacao, acaoDoApontamento, apontamentoPorChave, mesEmBrasilia, SWOT, PESTEL } from '../domain/conselho.js';
import { planejamentoDemo } from './demoPlanejamento.js';
import { planosDemo, rascunhoDeAcaoDemo } from './demoPlanos.js';
import { CadenciaError, validarHorario, horarioEfetivo, descreverHorario, HORARIO_PADRAO, DIAS } from '../domain/cadencia.js';

let state = null;

function db() {
  if (state) return state;
  try {
    state = JSON.parse(localStorage.getItem(KEY));
  } catch {
    state = null;
  }
  if (!state) state = { seq: 1, orgs: [], users: [], agents: [], sessionUserId: null };
  state.integrations ??= {};
  state.tools ??= {};
  state.routes ??= {};
  state.runs ??= [];
  state.conversations ??= [];
  state.docs ??= [];
  state.processes ??= [];
  state.invites ??= [];
  return state;
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Sem armazenamento disponível: os dados valem só enquanto a página estiver aberta.
  }
}

const nextId = () => db().seq++;
const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);

async function hash(password, salt) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`));
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return `plain:${salt}:${password}`;
  }
}

function currentUser() {
  const s = db();
  const u = s.users.find((x) => x.id === s.sessionUserId);
  if (!u) return null;
  const org = s.orgs.find((o) => o.id === u.orgId);
  const role = u.role === 'admin' ? 'owner' : u.role;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role,
    roleLabel: ROLE_LABELS[role],
    orgId: u.orgId,
    orgName: org?.name ?? '',
    emailVerified: true,
    twoFactor: { enabled: Boolean(u.totpOn), required: role === 'owner' || role === 'admin' },
    isPartnerAdmin: false,
    isPlatformAdmin: false,
    permissions: ['configurar', 'aprovar', 'atender', 'equipe', 'conversar', ...(role === 'owner' ? ['planejamento', 'conselho', 'leads_ver', 'leads_configurar'] : [])],
  };
}

const ROLE_LABELS = { owner: 'Proprietário', admin: 'Administrador', approver: 'Aprovador', member: 'Membro' };
const DEMO_LIMITS = { agents: 5, members: 10, messagesPerMonth: 2000, knowledgeChars: 400000 };

function requireUser() {
  const u = currentUser();
  if (!u) throw new ApiError('Sua sessão expirou. Entre novamente.', 401);
  return u;
}

const publicAgent = (a) => ({
  id: a.id,
  name: a.name,
  area: a.area,
  roleDescription: a.roleDescription,
  status: a.status,
  avatar: a.avatar || 'avatar-1',
  createdAt: a.createdAt,
});

export async function demoApi(path, { method = 'GET', body = {} } = {}) {
  await new Promise((r) => setTimeout(r, 250)); // simula a latência da rede
  const s = db();
  const route = `${method} ${path}`;

  if (route === 'POST /auth/signup') {
    const name = clean(body.name, 120);
    const company = clean(body.company, 120);
    const email = clean(body.email).toLowerCase();
    const password = String(body.password ?? '');
    const fields = {};
    if (!name) fields.name = 'Informe seu nome.';
    if (!company) fields.company = 'Informe o nome da empresa.';
    if (!EMAIL_RE.test(email)) fields.email = 'Use um e-mail válido, como voce@empresa.com.';
    if (password.length < 8) fields.password = 'A senha precisa ter pelo menos 8 caracteres.';
    if (Object.keys(fields).length) throw new ApiError('Revise os campos destacados.', 400, fields);
    if (s.users.some((u) => u.email === email)) {
      throw new ApiError('Já existe uma conta com este e-mail.', 409, {
        email: 'Este e-mail já tem conta. Entre com ele ou use outro.',
      });
    }
    const org = { id: nextId(), name: company };
    const salt = Math.random().toString(36).slice(2);
    const user = { id: nextId(), orgId: org.id, name, email, role: 'admin', salt, hash: await hash(password, salt) };
    s.orgs.push(org);
    s.users.push(user);
    s.sessionUserId = user.id;
    save();
    return { ok: true };
  }

  if (route === 'POST /auth/login') {
    const email = clean(body.email).toLowerCase();
    const password = String(body.password ?? '');
    if (!email || !password) throw new ApiError('Informe e-mail e senha para entrar.', 400);
    const user = s.users.find((u) => u.email === email);
    if (!user || (await hash(password, user.salt)) !== user.hash) {
      throw new ApiError('E-mail ou senha incorretos.', 401);
    }
    s.sessionUserId = user.id;
    save();
    return { ok: true };
  }

  if (route === 'POST /auth/logout') {
    s.sessionUserId = null;
    save();
    return { ok: true };
  }

  if (route === 'GET /auth/me') return { user: currentUser() };

  if (route === 'GET /agents') {
    const u = requireUser();
    const agents = s.agents
      .filter((a) => a.orgId === u.orgId)
      .sort((a, b) => b.id - a.id)
      .map(publicAgent);
    return { agents, areas: AREAS };
  }

  if (route === 'POST /contact') {
    if (!clean(body.name) || !EMAIL_RE.test(clean(body.email))) throw new ApiError('Informe o seu nome e um e-mail válido.', 400);
    return { ok: true };
  }

  if (route === 'POST /agents') {
    const u = requireUser();
    const name = clean(body.name, 80);
    const area = clean(body.area, 40);
    const roleDescription = clean(body.roleDescription, 600);
    const fields = {};
    if (!name) fields.name = 'Dê um nome ao agente.';
    if (!AREAS.includes(area)) fields.area = 'Escolha a área em que o agente vai atuar.';
    if (Object.keys(fields).length) throw new ApiError('Revise os campos destacados.', 400, fields);
    const agent = {
      id: nextId(),
      orgId: u.orgId,
      name,
      area,
      roleDescription,
      status: 'em_treinamento',
      avatar: clean(body.avatar, 20) || 'avatar-1',
      createdAt: now(),
    };
    s.agents.push(agent);
    const tools = (Array.isArray(body.tools) ? body.tools : []).filter((t) => ACTION_BY_ID[t?.actionId] && ['auto', 'approval'].includes(t.mode));
    if (tools.length) (s.tools ??= {})[agent.id] = Object.fromEntries(tools.map((t) => [t.actionId, t.mode]));
    save();
    return { agent: publicAgent(agent) };
  }

  const extra = await integrationRoutes(s, method, path, body);
  if (extra !== undefined) {
    save();
    return extra;
  }
  throw new ApiError('Rota não encontrada.', 404);
}

// ---------- Integrações, ferramentas, aprovações e conversa (simulados) ----------

const orgKey = (u) => String(u.orgId);
const rand = () => Math.random().toString(36).slice(2, 12);

function orgIntegrations(s, u) {
  return (s.integrations[orgKey(u)] ??= {});
}

function serviceFor(id) {
  return { teams: 'Teams', gchat: 'Google Chat' }[id];
}

function listIntegrations(s, u) {
  const conns = orgIntegrations(s, u);
  const routes = (s.routes[orgKey(u)] ??= {});
  const providers = PROVIDERS.map((p) => {
    const c = conns[connectionFor(p.id)];
    const out = {
      ...p,
      connected: Boolean(c),
      accountLabel: c?.accountLabel || '',
      connectedAt: c?.createdAt || null,
      platformReady: true,
      missingEnv: [],
      actionCount: ACTIONS.filter((a) => a.provider === p.id || (p.via && a.provider === p.via && a.service === serviceFor(p.id))).length,
    };
    if (p.channel && c) {
      out.webhookUrl = `https://app.pennapp.exemplo/api/webhooks/${p.id}/${c.webhookKey}`;
      if (p.id === 'whatsapp') out.verifyToken = c.webhookSecret;
      out.routeAgentId = routes[p.id] || null;
    }
    return out;
  });
  const agents = s.agents.filter((a) => a.orgId === u.orgId).map(({ id, name, area }) => ({ id, name, area }));
  return { providers, actions: ACTIONS.map(({ input_schema, ...a }) => a), agents };
}

function runView(s, r) {
  const action = ACTION_BY_ID[r.actionId];
  const agent = s.agents.find((a) => a.id === r.agentId);
  const decider = s.users.find((x) => x.id === r.decidedBy);
  return {
    id: r.id,
    actionId: r.actionId,
    label: action?.label || r.actionId,
    provider: action?.provider,
    risk: action?.risk,
    input: r.input,
    status: r.status,
    result: r.result,
    requestedAt: r.requestedAt,
    decidedAt: r.decidedAt,
    agentName: agent?.name,
    decidedBy: decider?.name,
    channel: 'teste',
    contact: r.contact,
  };
}

const LABELS = Object.fromEntries(ACTIONS.map((a) => [a.id, a.label]));

// Simula o agente: escolhe uma ação liberada pelo assunto da mensagem.
function simulateChat(s, u, agent, text) {
  const tools = s.tools[agent.id] || {};
  const conns = orgIntegrations(s, u);
  const can = (ids) => ids.find((id) => tools[id] && conns[connectionFor(ACTION_BY_ID[id].provider)]);
  const t = text.toLowerCase();
  const runs = [];
  const record = (actionId, input) => {
    const mode = tools[actionId];
    const run = {
      id: nextId(),
      orgId: u.orgId,
      agentId: agent.id,
      actionId,
      input,
      status: mode === 'auto' ? 'executada' : 'pendente',
      result: mode === 'auto' ? { simulado: true } : null,
      requestedAt: now(),
      decidedAt: null,
      decidedBy: null,
      contact: u.name,
    };
    s.runs.push(run);
    runs.push({ id: run.id, actionId, label: LABELS[actionId], status: run.status, input });
    return run;
  };

  if (/e-?mail/.test(t)) {
    const id = can(['outlook_send_email', 'gmail_send_email']);
    if (!id) return { reply: 'Ainda não posso enviar e-mails. Conecte o Microsoft 365 ou o Google Workspace e libere a ação Enviar e-mail nas ferramentas deste agente.', actions: [] };
    const to = text.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0] || 'financeiro@empresa.com';
    const run = record(id, { to, subject: 'Pedido de reembolso', body: `Olá,\n\nSegue o pedido: ${text}\n\nAtenciosamente,\n${agent.name}` });
    return {
      reply:
        run.status === 'pendente'
          ? `Preparei o e-mail para ${to}. Ele foi para a fila de aprovação (pedido #${run.id}) e será enviado assim que alguém da equipe aprovar.`
          : `Pronto, enviei o e-mail para ${to}.`,
      actions: runs,
    };
  }
  if (/agenda|compromisso|reuni|calend/.test(t)) {
    const id = can(['outlook_list_events', 'gcal_list_events']);
    if (!id) return { reply: 'Ainda não consigo consultar a agenda. Libere a ação Consultar agenda nas ferramentas deste agente.', actions: [] };
    const run = record(id, { start: 'amanhã 00:00', end: 'amanhã 23:59' });
    if (run.status === 'pendente') return { reply: `Pedi aprovação para consultar a agenda (pedido #${run.id}).`, actions: runs };
    return { reply: 'Amanhã você tem 3 compromissos (dados simulados):\n9h, reunião de status com Operações\n11h30, visita técnica na Casa Aurora Centro\n16h, revisão de reembolsos com o Financeiro', actions: runs };
  }
  if (/avis|canal|teams|slack|chat|mensagem/.test(t)) {
    const id = can(['teams_send_message', 'slack_send_message', 'gchat_send_message', 'telegram_send_message', 'whatsapp_send_message']);
    if (!id) return { reply: 'Ainda não posso enviar mensagens em canais. Libere uma ação de mensagem (Teams, Slack, Google Chat) nas ferramentas deste agente.', actions: [] };
    const run = record(id, { channel: 'operacoes', text: 'Atenção: a visita técnica das 14h foi remarcada para quinta-feira, 10h.' });
    return {
      reply: run.status === 'pendente' ? `Preparei o aviso. Ele aguarda aprovação (pedido #${run.id}).` : 'Aviso publicado no canal de operações.',
      actions: runs,
    };
  }
  return {
    reply: `Entendi. Sou ${agent.name} e cuido de ${agent.area.toLowerCase()}. Na demonstração eu reconheço pedidos de e-mail, agenda e avisos em canais. Na versão completa, respondo qualquer pedido seguindo os processos da empresa.`,
    actions: [],
  };
}

async function integrationRoutes(s, method, path, body) {
  let m;
  if (path === '/brand') {
    return {
      brand: { name: 'PENN App', isPlatform: true, logo: null, colors: { action: '#0B0F14', dark: '#0B0F14', accent: '#8A6A12' }, showPoweredBy: true, allowSignup: true },
    };
  }
  if (path === '/auth/forgot' || path === '/auth/resend-verification') return { ok: true };
  const extra = await companyRoutes(s, method, path, body);
  if (extra !== undefined) return extra;
  // Comercial IA: a demonstração não tem canal conectado; mostra a caixa vazia em modo sombra.
  if (path.startsWith('/comercial')) {
    requireUser();
    if (method === 'GET' && path.split('?')[0] === '/comercial/config') {
      return {
        config: { modo: 'sombra', whatsappAtivo: false, emailAtivo: false, emailProvedor: null, limiteEnviosHora: 20, templates: [] },
        canais: { whatsapp: { conectado: false, assinatura: false, conta: null }, microsoft: { conectado: false, conta: null }, google: { suportado: false, motivo: 'Ler a caixa do Gmail exige escopo restrito do Google, com auditoria anual de segurança. Use uma caixa do Microsoft 365 por enquanto.' } },
        modosLiberados: ['sombra'],
        podeConfigurar: false,
      };
    }
    if (method === 'GET' && path.split('?')[0] === '/comercial/conversas') return { conversas: [], equipe: [], modo: 'sombra' };
    const kb = path.split('?')[0];
    if (kb === '/comercial/metricas') throw new ApiError('Na demonstração não há conversas reais, então o painel do Comercial fica vazio. Na plataforma, ele mostra o funil, as conversas, o trabalho do agente e o custo por conversa.', 400);
    if (method === 'GET' && kb === '/comercial/agente') {
      // Exemplo fictício, só leitura: mostra o assistente preenchido.
      const config = configAgenteDe({
        empresaDescricao: 'Escola de idiomas com turmas para empresas, presenciais em Campinas e online.',
        perfilClienteIdeal: 'Empresas de 20 a 500 funcionários que querem inglês ou espanhol para a equipe.',
        perguntas: [
          { campo: 'tamanho_equipe', pergunta: 'Quantas pessoas da equipe fariam o curso?' },
          { campo: 'objetivo', pergunta: 'Qual o objetivo principal com o idioma?' },
          { campo: 'formato', pergunta: 'Vocês preferem aulas presenciais ou online?' },
        ],
        criterios: 'Equipe de 5 pessoas ou mais e objetivo definido.',
        tomDeVoz: 'Cordial e direto, tratando por você, sem emojis.',
        horario: { dias: [1, 2, 3, 4, 5], inicio: '09:00', fim: '18:00', fuso: 'America/Sao_Paulo' },
        regrasHandoff: 'Pedido de visita à empresa.',
        regrasExtras: 'Não atendemos pessoa física.',
        agenda: { provedor: 'microsoft' },
      });
      return { config, faltando: faltandoConfig(config), camposPermitidos: camposPermitidos(config), horarioTexto: horarioTexto(config.horario), modo: 'sombra', prompt: { versao: 'agente.v1' }, opcoes: { dias: DIAS_AGENTE, fusos: FUSOS, maxPerguntas: MAX_PERGUNTAS }, equipe: [], podeEditar: false };
    }
    if (method === 'GET' && kb === '/comercial/conhecimento') return { documentos: [], limite: { usado: 0, maximo: 3_000_000, porDocumento: 200_000 }, busca: { significado: false, chave: false, pgvector: false }, podeEditar: false };
    if (method === 'GET' && kb === '/comercial/conhecimento/lacunas') return { lacunas: [], podeEditar: false };
    if (method === 'GET' && kb === '/comercial/conhecimento/avaliacao') return { casos: [], rodadas: [], maxCasos: 100, podeEditar: false };
    if (kb.startsWith('/comercial/conhecimento')) throw new ApiError('Na demonstração a base de conhecimento fica vazia. Na plataforma, inclua perguntas frequentes, textos, arquivos e páginas da empresa.', 400);
    throw new ApiError('Na demonstração não há canal conectado. Conecte o WhatsApp ou o Microsoft 365 na plataforma.', 400);
  }
  if (method === 'GET' && path === '/integrations') return listIntegrations(s, requireUser());

  if (method === 'GET' && path === '/summary') {
    const u = requireUser();
    const agentIds = new Set(s.agents.filter((a) => a.orgId === u.orgId).map((a) => a.id));
    const runs = s.runs.filter((r) => r.orgId === u.orgId);
    return {
      agents: agentIds.size,
      integrations: Object.keys(orgIntegrations(s, u)).length,
      pending: runs.filter((r) => r.status === 'pendente').length,
      executedWeek: runs.filter((r) => r.status === 'executada').length,
      toolsEnabled: [...agentIds].reduce((n, id) => n + Object.keys(s.tools[id] || {}).length, 0),
      conversations: s.conversations.filter((c) => c.orgId === u.orgId && c.messages?.length).length,
      docs: s.docs.filter((d) => d.orgId === u.orgId).length,
      processes: s.processes.filter((p) => p.orgId === u.orgId).length,
      humanConversations: 0,
    };
  }

  if ((m = path.match(/^\/integrations\/(\w+)\/oauth$/)) && method === 'POST') {
    const u = requireUser();
    const p = PROVIDER_BY_ID[m[1]];
    const domain = (s.users.find((x) => x.id === u.id)?.email.split('@')[1]) || 'empresa.com';
    const label = m[1] === 'slack' ? `Workspace ${u.orgName}` : `${u.email.split('@')[0]}@${domain}`;
    orgIntegrations(s, u)[m[1]] = { accountLabel: label, createdAt: now() };
    return { connected: true, provider: p.id };
  }

  if ((m = path.match(/^\/integrations\/(\w+)$/))) {
    const u = requireUser();
    const id = m[1];
    if (method === 'DELETE') {
      delete orgIntegrations(s, u)[id];
      delete (s.routes[orgKey(u)] ??= {})[id];
      return { ok: true };
    }
    if (method === 'POST') {
      let accountLabel;
      if (id === 'telegram') {
        if (!/^\d+:[\w-]{20,}$/.test(String(body.botToken || '').trim())) {
          throw new ApiError('O token não parece um token de bot. Ele tem o formato 123456789:ABC-DEF...', 400, { botToken: 'Formato inválido.' });
        }
        accountLabel = `@${u.orgName.toLowerCase().replace(/[^a-z0-9]/g, '')}_bot`;
      } else if (id === 'whatsapp') {
        if (!/^\d{5,}$/.test(String(body.phoneNumberId || '').trim())) {
          throw new ApiError('O ID do número de telefone tem só dígitos. Copie do painel da Meta.', 400, { phoneNumberId: 'Use só dígitos.' });
        }
        if (!String(body.accessToken || '').trim()) throw new ApiError('Informe o token de acesso.', 400, { accessToken: 'Campo obrigatório.' });
        accountLabel = `${u.orgName} (+55 11 4000-0000)`;
      } else throw new ApiError('Esta integração não aceita conexão por token.', 404);
      orgIntegrations(s, u)[id] = { accountLabel, createdAt: now(), webhookKey: rand(), webhookSecret: rand() + rand() };
      return { ok: true, accountLabel, warning: null };
    }
  }

  if ((m = path.match(/^\/channels\/(\w+)$/)) && method === 'PUT') {
    const u = requireUser();
    if (!orgIntegrations(s, u)[m[1]]) throw new ApiError('Conecte o canal antes de escolher o agente.', 409);
    const routes = (s.routes[orgKey(u)] ??= {});
    if (body.agentId) routes[m[1]] = Number(body.agentId);
    else delete routes[m[1]];
    return { ok: true, agentId: body.agentId || null };
  }

  if ((m = path.match(/^\/agents\/(\d+)\/memories(?:\/(\d+))?$/))) {
    const u = requireUser();
    const agent = s.agents.find((a) => a.id === Number(m[1]) && a.orgId === u.orgId);
    if (!agent) throw new ApiError('Agente não encontrado.', 404);
    const list = ((s.memories ??= {})[agent.id] ??= []);
    if (method === 'GET') return { memories: [...list].reverse(), maxChars: 300 };
    if (method === 'POST') {
      const content = clean(body.content, 300);
      if (!content) throw new ApiError('Escreva o que o agente deve lembrar.', 400, { content: 'Escreva o que o agente deve lembrar.' });
      const id = nextId();
      list.push({ id, content, scope: 'geral', contact: null, source: 'equipe', createdBy: u.name, createdAt: now() });
      save();
      return { id };
    }
    if (method === 'DELETE') {
      s.memories[agent.id] = list.filter((x) => x.id !== Number(m[2]));
      save();
      return { ok: true };
    }
  }
  if ((m = path.match(/^\/agents\/(\d+)(\/tools|\/chat)?$/))) {
    const u = requireUser();
    const agent = s.agents.find((a) => a.id === Number(m[1]) && a.orgId === u.orgId);
    if (!agent) throw new ApiError('Agente não encontrado.', 404);
    const routes = (s.routes[orgKey(u)] ??= {});
    if (!m[2] && method === 'GET') {
      return {
        agent: publicAgent(agent),
        tools: s.tools[agent.id] || {},
        channels: Object.entries(routes).filter(([, v]) => v === agent.id).map(([k]) => k),
        areas: AREAS,
      };
    }
    if (!m[2] && method === 'PUT') {
      const fields = {};
      if ('name' in body) {
        const name = clean(body.name, 80);
        if (!name) fields.name = 'Dê um nome ao agente.';
        else agent.name = name;
      }
      if ('area' in body) {
        if (!AREAS.includes(body.area)) fields.area = 'Escolha a área em que o agente vai atuar.';
        else agent.area = body.area;
      }
      if ('roleDescription' in body) agent.roleDescription = clean(body.roleDescription, 600);
      if ('status' in body && ['em_treinamento', 'publicado'].includes(body.status)) agent.status = body.status;
      if ('avatar' in body) agent.avatar = body.avatar;
      if (Object.keys(fields).length) throw new ApiError('Revise os campos destacados.', 400, fields);
      save();
      return { agent: publicAgent(agent) };
    }
    if (m[2] === '/tools' && method === 'PUT') {
      if (!ACTION_BY_ID[body.actionId]) throw new ApiError('Ação desconhecida.', 400);
      const tools = (s.tools[agent.id] ??= {});
      if (body.mode === 'off') delete tools[body.actionId];
      else tools[body.actionId] = body.mode;
      return { ok: true, tools };
    }
    if (m[2] === '/chat' && method === 'GET') {
      const conv = [...s.conversations].reverse().find((c) => c.agentId === agent.id && c.userId === u.id && c.channel !== 'whatsapp');
      if (!conv) return { conversationId: null, messages: [] };
      return {
        conversationId: conv.id,
        messages: (conv.messages || []).map((x) => ({ id: x.id, role: x.author === 'contato' ? 'user' : 'agent', text: x.text })),
      };
    }
    if (m[2] === '/chat' && method === 'POST') {
      const files = Array.isArray(body.attachments) ? body.attachments.map((a) => a.name) : [];
      let text = clean(body.message, 4000);
      if (!text && !files.length) throw new ApiError('Escreva uma mensagem.', 400);
      if (files.length) text = `${text}${text ? '\n' : ''}📎 ${files.join(', ')}`;
      let conversationId = Number(body.conversationId) || null;
      if (!conversationId && !body.newConversation) {
        conversationId = [...s.conversations].reverse().find((c) => c.agentId === agent.id && c.userId === u.id)?.id || null;
      }
      if (!conversationId) {
        conversationId = nextId();
        s.conversations.push({ id: conversationId, orgId: u.orgId, agentId: agent.id, userId: u.id });
      }
      await new Promise((r) => setTimeout(r, 700));
      // Pedido de dashboard: na demonstração, o agente monta o exemplo com os dados da planilha de vendas.
      if (!FASE1.telas.includes('dashboards') && !files.length && /dashboard|painel|gr[aá]fico/i.test(text)) {
        s.dashboards ??= [];
        const dash = { id: nextId(), orgId: u.orgId, agentId: agent.id, spec: normalizeSpec(SAMPLE_DASHBOARD_INPUT), createdAt: now() };
        s.dashboards.push(dash);
        save();
        const conv0 = s.conversations.find((c) => c.id === conversationId);
        if (conv0) {
          conv0.messages ??= [];
          conv0.messages.push({ id: nextId(), author: 'contato', text, at: now() }, { id: nextId(), author: 'agente', text: 'Pronto! Montei o dashboard **Performance comercial e financeira** com faturamento, vendas, ticket médio e conclusões 📊', at: now() });
          conv0.lastMessageAt = now();
        }
        return {
          conversationId,
          reply: 'Pronto! Montei o dashboard **Performance comercial e financeira** com faturamento, vendas, ticket médio e conclusões 📊\n\nNa demonstração uso dados de exemplo; na plataforma, eu leio a sua planilha.',
          actions: [{ id: `dash-${dash.id}`, label: `Dashboard: ${dash.spec.title}`, status: 'executada', link: `/app/dashboards/${dash.id}` }],
        };
      }
      const out = files.length
        ? { reply: `Recebi ${files.length === 1 ? 'o arquivo' : 'os arquivos'} **${files.join(', ')}** 📎\n\nNa demonstração eu não leio o conteúdo; na plataforma de verdade, eu leio imagens, PDFs, Word, TXT e CSV e respondo sobre eles.`, actions: [] }
        : simulateChat(s, u, agent, text);
      const conv = s.conversations.find((c) => c.id === conversationId);
      if (conv) {
        conv.messages ??= [];
        conv.messages.push({ id: nextId(), author: 'contato', text, at: now() }, { id: nextId(), author: 'agente', text: out.reply, at: now() });
        conv.lastMessageAt = now();
        conv.contact = u.name;
      }
      save();
      return { conversationId, ...out };
    }
  }

  // ---------- Dados e financeiro (mesmas regras de domain/cargas.js e domain/financeiro.js) ----------
  let dadosOut;
  try {
    dadosOut = dadosDemo(s, path, method, body);
  } catch (e) {
    if (e instanceof CargaError) throw new ApiError(e.message, 400);
    throw e;
  }
  if (dadosOut !== undefined) {
    save();
    return dadosOut;
  }

  // ---------- Duas etapas e LGPD (simulado: na demonstração, qualquer código de 6 dígitos vale) ----------
  if (path.startsWith('/auth/2fa') || path.startsWith('/lgpd')) {
    const me = requireUser();
    const raw = s.users.find((x) => x.id === me.id);
    s.lgpd ??= [];
    const fail = (msg, st = 400) => {
      throw new ApiError(msg, st);
    };
    const seis = (c) => /^\d{6}$/.test(String(c || ''));
    let out;
    let mm;
    if (path === '/auth/2fa/setup') out = { secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', otpauth: `otpauth://totp/PENN%20App:${encodeURIComponent(me.email)}?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=PENN%20App` };
    else if (path === '/auth/2fa/enable') {
      if (!seis(body.code)) fail('Código incorreto. Confira o aplicativo e digite os 6 dígitos de agora.');
      raw.totpOn = true;
      out = { ok: true };
    } else if (path === '/auth/2fa/disable') {
      if (!seis(body.code) || !body.password) fail('Senha ou código incorreto.');
      raw.totpOn = false;
      out = { ok: true };
    } else if (path === '/lgpd/me') out = { geradoEm: new Date().toISOString(), titular: { id: me.id, name: me.name, email: me.email, role: me.role }, tarefas: (s.tasks || []).filter((t) => t.orgId === me.orgId && t.responsibleId === me.id) };
    else if (path === '/lgpd/export') out = { geradoEm: new Date().toISOString(), empresa: { name: me.orgName }, pessoas: s.users.filter((x) => x.orgId === me.orgId).map((x) => ({ id: x.id, name: x.name, email: x.email, role: x.role })), tasks: (s.tasks || []).filter((t) => t.orgId === me.orgId), directives: (s.directives || []).filter((d) => d.orgId === me.orgId) };
    else if (path === '/lgpd/requests') out = { requests: s.lgpd.filter((r) => r.orgId === me.orgId).slice().reverse() };
    else if ((mm = path.match(/^\/lgpd\/anonymize\/(\d+)$/))) {
      const p = s.users.find((x) => x.id === Number(mm[1]) && x.orgId === me.orgId) || fail('Pessoa não encontrada.', 404);
      if (body.confirm !== 'ANONIMIZAR') fail('Para confirmar, digite ANONIMIZAR.');
      Object.assign(p, { name: 'Pessoa removida', email: `removida-${p.id}@anonimo.invalid` });
      s.lgpd.push({ id: nextId(), orgId: me.orgId, kind: 'anonimizacao', status: 'concluida', createdAt: new Date().toISOString() });
      out = { ok: true };
    } else if (path === '/lgpd/deletion') {
      if (body.confirm !== 'EXCLUIR') fail('Para confirmar, digite EXCLUIR.');
      if (s.lgpd.some((r) => r.orgId === me.orgId && r.kind === 'exclusao_empresa' && r.status === 'pendente')) fail('Já existe um pedido de exclusão em andamento.');
      const r = { id: nextId(), orgId: me.orgId, kind: 'exclusao_empresa', status: 'pendente', createdAt: new Date().toISOString(), dueAt: new Date(Date.now() + 15 * 86400000).toISOString() };
      s.lgpd.push(r);
      out = { request: r };
    } else if ((mm = path.match(/^\/lgpd\/deletion\/(\d+)\/cancel$/))) {
      const r = s.lgpd.find((x) => x.id === Number(mm[1]) && x.orgId === me.orgId) || fail('Pedido não encontrado.', 404);
      r.status = 'cancelada';
      out = { ok: true };
    }
    if (out !== undefined) {
      save();
      return out;
    }
  }

  // ---------- Planejamento Estratégico e rascunhos da IA (src/demoPlanejamento.js) ----------
  // Planos em cascata (src/demoPlanos.js): /planos e a aprovação/ajuste dos rascunhos de plano e de ação.
  const planosOut = planosDemo(s, path, method, body, { requireUser, nextId });
  if (planosOut !== undefined) {
    save();
    return planosOut;
  }
  const planOut = planejamentoDemo(s, path, method, body, { requireUser, nextId });
  if (planOut !== undefined) {
    save();
    return planOut;
  }

  // ---------- PENN App (simulado com o mesmo núcleo de regras) ----------
  const pennOut = pennDemo(s, path, method, body);
  if (pennOut !== undefined) {
    save();
    return pennOut;
  }

  if (path.startsWith('/approvals')) {
    const u = requireUser();
    if (method === 'GET') {
      const status = new URLSearchParams(path.split('?')[1] || '').get('status') || 'pendente';
      const runs = s.runs
        .filter((r) => r.orgId === u.orgId && (status === 'todas' || r.status === status))
        .sort((a, b) => b.id - a.id)
        .map((r) => runView(s, r));
      return { runs };
    }
    if (path === '/approvals/batch' && method === 'POST') {
      const results = (body.ids || []).map((id) => {
        const run = s.runs.find((r) => r.id === Number(id) && r.orgId === u.orgId && r.status === 'pendente');
        if (!run) return { id, error: 'Já decidido.' };
        Object.assign(run, { status: 'executada', result: { simulado: true }, decidedAt: now(), decidedBy: u.id });
        return { id, status: 'executada' };
      });
      save();
      return { results };
    }
    if ((m = path.match(/^\/approvals\/(\d+)$/)) && method === 'POST') {
      if (!body.approve && !String(body.note || '').trim()) throw new ApiError('Escreva o motivo da recusa. O agente aprende com ele.', 400);
      const run = s.runs.find((r) => r.id === Number(m[1]) && r.orgId === u.orgId);
      if (!run) throw new ApiError('Pedido não encontrado.', 404);
      if (run.status !== 'pendente') throw new ApiError('Este pedido já foi decidido.', 400);
      run.status = body.approve ? 'executada' : 'recusada';
      run.result = body.approve ? { simulado: true } : null;
      run.decidedAt = now();
      run.decidedBy = u.id;
      return { status: run.status, result: run.result };
    }
  }
  return undefined;
}

// ---------- Contexto, processos, equipe, conversas e uso (simulados) ----------

const docView = (d) => ({ id: d.id, title: d.title, source: d.source, fileName: d.fileName, chars: d.content.length, createdAt: d.createdAt, createdBy: d.createdBy });

function decodeUpload(fileName, data) {
  const ext = String(fileName).toLowerCase().split('.').pop();
  if (['txt', 'md', 'csv'].includes(ext)) {
    try {
      return new TextDecoder().decode(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
    } catch {
      return '';
    }
  }
  if (['pdf', 'docx'].includes(ext)) return `(Na versão completa, o texto de ${fileName} é extraído e enviado aos agentes.)`;
  throw new ApiError('Formato não suportado. Envie PDF, DOCX, TXT, MD ou CSV.', 400);
}

async function companyRoutes(s, method, path, body) {
  let m;
  const u = () => requireUser();

  if (path.startsWith('/usage/report') && method === 'GET') {
    requireUser();
    const days = Number(new URLSearchParams(path.split('?')[1] || '').get('days')) || 30;
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });
    const series = Array.from({ length: days }, (_, i) => {
      const turns = Math.round(8 + 6 * Math.sin(i / 2.3) + (i % 7 === 5 ? -6 : 3));
      return { day: fmt.format(new Date(Date.now() - (days - 1 - i) * 86400000)), turns, tokens: turns * 9200, cost: turns * 0.031 };
    });
    const turns = series.reduce((a, x) => a + x.turns, 0);
    const cost = series.reduce((a, x) => a + x.cost, 0);
    return {
      days,
      currency: 'USD',
      total: { turns, input: turns * 2100, output: turns * 900, cacheRead: turns * 6000, cacheWrite: turns * 200, cost },
      series,
      byAgent: s.agents.slice(0, 3).map((a, i) => ({ agentId: a.id, name: a.name, turns: Math.round(turns / (i + 1.6)), tokens: 0, cost: cost / (i + 1.6) })),
      byChannel: [
        { channel: 'telegram', turns: Math.round(turns * 0.6), tokens: 0, cost: cost * 0.6 },
        { channel: 'teste', turns: Math.round(turns * 0.3), tokens: 0, cost: cost * 0.3 },
        { channel: 'agendada', turns: Math.round(turns * 0.1), tokens: 0, cost: cost * 0.1 },
      ],
    };
  }

  if (path === '/usage' && method === 'GET') {
    const me = u();
    const used = s.docs.filter((d) => d.orgId === me.orgId).reduce((n, d) => n + d.content.length, 0);
    return {
      limits: DEMO_LIMITS,
      month: { messages: s.conversations.filter((c) => c.orgId === me.orgId).reduce((n, c) => n + (c.messages?.length || 0) / 2, 0), inputTokens: 0, outputTokens: 0 },
      counts: { agents: s.agents.filter((a) => a.orgId === me.orgId).length, members: 1 + s.invites.filter((i) => i.orgId === me.orgId).length, knowledgeChars: used },
    };
  }

  if (path === '/knowledge') {
    const me = u();
    if (method === 'GET') {
      const docs = s.docs.filter((d) => d.orgId === me.orgId).sort((a, b) => b.id - a.id);
      return { docs: docs.map(docView), budget: { used: docs.reduce((n, d) => n + d.content.length, 0), max: DEMO_LIMITS.knowledgeChars } };
    }
    if (method === 'POST') {
      const content = body.data ? decodeUpload(body.fileName, body.data) : String(body.text || '').trim();
      const title = clean(body.title, 160) || String(body.fileName || '').replace(/\.[^.]+$/, '');
      if (!title) throw new ApiError('Dê um título ao conteúdo.', 400, { title: 'Informe um título.' });
      if (!content) throw new ApiError('O conteúdo está vazio.', 400);
      const d = { id: nextId(), orgId: me.orgId, title, source: body.data ? 'arquivo' : 'texto', fileName: body.fileName || null, content, createdAt: now(), createdBy: me.name };
      s.docs.push(d);
      return { doc: docView(d) };
    }
  }
  if ((m = path.match(/^\/knowledge\/(\d+)$/))) {
    const me = u();
    const d = s.docs.find((x) => x.id === Number(m[1]) && x.orgId === me.orgId);
    if (!d) throw new ApiError('Documento não encontrado.', 404);
    if (method === 'DELETE') {
      s.docs = s.docs.filter((x) => x !== d);
      return { ok: true };
    }
    return { doc: { ...docView(d), preview: d.content.slice(0, 6000), truncated: d.content.length > 6000 } };
  }

  if (path === '/dashboards' || (m = path.match(/^\/dashboards\/(\d+)(\/share|\/export\/\w+)?$/))) {
    const me = u();
    s.dashboards ??= [];
    const mine = s.dashboards.filter((d) => d.orgId === me.orgId);
    const agentOf = (d) => s.agents.find((a) => a.id === d.agentId);
    const view = (d) => ({ id: d.id, title: d.spec.title, agentId: d.agentId, agentName: agentOf(d)?.name, agentAvatar: agentOf(d)?.avatar, shared: Boolean(d.shareToken), shareToken: d.shareToken || null, createdAt: d.createdAt });
    if (path === '/dashboards') return { dashboards: mine.map((d) => ({ ...view(d), kpis: d.spec.kpis.slice(0, 3), charts: d.spec.charts.length })) };
    const d = mine.find((x) => x.id === Number(m[1]));
    if (!d) throw new ApiError('Dashboard não encontrado.', 404);
    if (m[2]?.startsWith('/export')) {
      throw new ApiError('Na demonstração não há conta Google conectada. Na plataforma, conecte o Google em Integrações e o painel vai para o seu Drive.', 400);
    }
    if (m[2] === '/share') {
      d.shareToken = body.enabled === false ? null : d.shareToken || `demo${rand()}${rand()}`;
      save();
      return { shareToken: d.shareToken };
    }
    if (method === 'DELETE') {
      s.dashboards = s.dashboards.filter((x) => x !== d);
      save();
      return { ok: true };
    }
    return { dashboard: { ...view(d), spec: d.spec } };
  }

  if (path === '/schedules' || (m = path.match(/^\/schedules\/(\d+)(\/run)?$/))) {
    const me = u();
    s.schedules ??= [];
    const toRule = (x) => ({ frequency: x.frequency, run_time: x.runTime, weekdays: x.weekdays, day_of_month: x.dayOfMonth, run_date: x.runDate });
    const view = (x) => {
      const ag = s.agents.find((a) => a.id === x.agentId);
      const next = x.active ? nextRunAt(toRule(x)) : null;
      return { ...x, agentName: ag?.name, agentAvatar: ag?.avatar || 'avatar-1', description: describeSchedule(toRule(x)), nextRunAt: next ? next.toISOString() : null, createdBy: me.name };
    };
    const mine = s.schedules.filter((x) => x.orgId === me.orgId);
    if (path === '/schedules' && method === 'GET') return { schedules: mine.map(view) };
    const found = m ? mine.find((x) => x.id === Number(m[1])) : null;
    if (m && !found) throw new ApiError('Tarefa não encontrada.', 404);
    if (m?.[2] === '/run') {
      found.lastRunAt = new Date().toISOString();
      found.lastStatus = 'ok';
      found.lastResult = 'Na demonstração a tarefa não chama a IA. Na plataforma, o agente executa a instrução com as ferramentas dele e o resultado aparece em Conversas.';
      save();
      return { ok: true };
    }
    if (method === 'DELETE') {
      s.schedules = s.schedules.filter((x) => x !== found);
      save();
      return { ok: true };
    }
    const src = found && Object.keys(body).length === 1 && 'active' in body ? { ...found, active: body.active } : body;
    const { fields, data } = validateSchedule(src);
    const agentId = Number(src.agentId ?? found?.agentId);
    if (!s.agents.some((a) => a.id === agentId && a.orgId === me.orgId)) fields.agentId = 'Escolha o agente.';
    if (Object.keys(fields).length) throw new ApiError('Revise os campos destacados.', 400, fields);
    if (found) {
      Object.assign(found, data, { agentId });
      save();
      return { schedule: view(found) };
    }
    const x = { id: nextId(), orgId: me.orgId, agentId, ...data, lastRunAt: null, lastStatus: null, lastResult: null, conversationId: null };
    s.schedules.push(x);
    save();
    return { schedule: view(x) };
  }

  if ((m = path.match(/^\/processes\/(\d+)\/diagram$/)) && method === 'PUT') {
    const me = u();
    const p = s.processes.find((x) => x.id === Number(m[1]) && x.orgId === me.orgId);
    if (!p) throw new ApiError('Processo não encontrado.', 404);
    try {
      p.diagram = cleanDiagram(body.diagram);
    } catch (err) {
      throw new ApiError(err.message, 400);
    }
    if (p.diagram) {
      const st = stepsFromDiagram(p.diagram);
      p.steps = st.map((x) => x.text);
      p.stepAgents = st.map((x) => x.agentId || null);
      p.updatedAt = now();
    }
    save();
    return { diagram: p.diagram, process: { ...p, agentName: s.agents.find((a) => a.id === p.agentId)?.name || null } };
  }
  if (path === '/processes' || (m = path.match(/^\/processes\/(\d+)$/))) {
    const me = u();
    const view = (p) => ({ ...p, agentName: s.agents.find((a) => a.id === p.agentId)?.name || null });
    if (method === 'GET') return { processes: s.processes.filter((p) => p.orgId === me.orgId).map(view) };
    if (method === 'DELETE') {
      s.processes = s.processes.filter((p) => !(p.id === Number(m[1]) && p.orgId === me.orgId));
      return { ok: true };
    }
    const steps = (body.steps || []).map((x) => clean(x, 1000)).filter(Boolean);
    const fields = {};
    if (!clean(body.title)) fields.title = 'Dê um nome ao processo.';
    if (Object.keys(fields).length) throw new ApiError('Revise os campos destacados.', 400, fields);
    const stepAgents = (body.steps || [])
      .map((x, i) => [clean(x, 1000), (body.stepAgents || [])[i]])
      .filter(([x]) => x)
      .map(([, a]) => (a ? Number(a) : null));
    const data = { title: clean(body.title, 160), agentId: body.agentId ? Number(body.agentId) : null, trigger: clean(body.trigger, 400), steps, stepAgents, rules: clean(body.rules, 2000), active: body.active !== false, updatedAt: now() };
    if (method === 'POST') {
      const p = { id: nextId(), orgId: me.orgId, ...data };
      s.processes.push(p);
      return { process: view(p) };
    }
    const p = s.processes.find((x) => x.id === Number(m[1]) && x.orgId === me.orgId);
    if (!p) throw new ApiError('Processo não encontrado.', 404);
    Object.assign(p, data);
    return { process: view(p) };
  }

  if (path === '/team' && method === 'GET') {
    const me = u();
    return {
      members: [{ id: me.id, name: me.name, email: me.email, role: me.role, roleLabel: me.roleLabel, verified: true, createdAt: now() }],
      invites: s.invites.filter((i) => i.orgId === me.orgId).map((i) => ({ ...i, roleLabel: ROLE_LABELS[i.role] })),
      roles: ROLE_LABELS,
    };
  }
  if (path === '/team/invites' && method === 'POST') {
    const me = u();
    const email = clean(body.email).toLowerCase();
    if (!EMAIL_RE.test(email)) throw new ApiError('Use um e-mail válido.', 400, { email: 'E-mail inválido.' });
    s.invites.push({ id: nextId(), orgId: me.orgId, email, role: body.role, createdAt: now(), expiresAt: new Date(Date.now() + 7 * 864e5).toISOString() });
    return { ok: true };
  }
  if ((m = path.match(/^\/team\/invites\/(\d+)$/)) && method === 'DELETE') {
    s.invites = s.invites.filter((i) => i.id !== Number(m[1]));
    return { ok: true };
  }

  if (path.startsWith('/conversations')) {
    const me = u();
    const convs = s.conversations.filter((c) => c.orgId === me.orgId && c.messages?.length);
    const agentName = (id) => s.agents.find((a) => a.id === id)?.name;
    const agentAvatar = (id) => s.agents.find((a) => a.id === id)?.avatar || 'avatar-1';
    if ((m = path.match(/^\/conversations\/(\d+)$/))) {
      const c = convs.find((x) => x.id === Number(m[1]));
      if (!c) throw new ApiError('Conversa não encontrada.', 404);
      return {
        conversation: { id: c.id, channel: 'teste', contact: c.contact, handledBy: 'agente', agentName: agentName(c.agentId), agentAvatar: agentAvatar(c.agentId), canReply: false, agentId: c.agentId, canContinue: !c.userId || c.userId === me.id },
        messages: c.messages,
        actions: [],
      };
    }
    if (method === 'GET') {
      return {
        conversations: convs
          .sort((a, b) => (b.lastMessageAt > a.lastMessageAt ? 1 : -1))
          .map((c) => ({ id: c.id, agentId: c.agentId, channel: 'teste', contact: c.contact, handledBy: 'agente', agentName: agentName(c.agentId), agentAvatar: agentAvatar(c.agentId), lastMessageAt: c.lastMessageAt, preview: c.messages.at(-1)?.text.slice(0, 140), pending: 0 })),
      };
    }
  }
  return undefined;
}


// ---------- PENN App na demonstração: equipe, plano de ação, diretrizes e PENN informal (dados fictícios) ----------
// Ondas 2 e 3 na demonstração: fonte de dados, cargas auditadas, pendências, de-para e leitura do mês.
function dadosDemo(s, path, method, body) {
  if (!/^\/(data-|account-map|fundacao|finance|councils|business-hours)/.test(path.split('?')[0])) return undefined;
  const u = requireUser();
  const [p, q = ''] = path.split('?');
  const qs = new URLSearchParams(q);
  s.dataSources ??= [];
  s.dataLoads ??= [];
  s.dataPending ??= [];
  s.accountMap ??= [];
  s.entries ??= [];
  s.audit ??= [];
  const org = u.orgId;
  const log = (action, after) => s.audit.unshift({ id: nextId(), orgId: org, actorType: 'pessoa', actorLabel: u.name, action, entity: 'dados', after, at: new Date().toISOString() });
  const fail = (msg, status = 400) => {
    throw new ApiError(msg, status);
  };
  const dePara = () => Object.fromEntries(s.accountMap.filter((x) => x.orgId === org).map((x) => [x.account, x.category]));
  const src = (id) => s.dataSources.find((x) => x.id === Number(id) && x.orgId === org);
  const loadV = (l) => ({ ...l, sourceName: src(l.sourceId)?.name, port: src(l.sourceId)?.port, rows: undefined, rowCount: l.rows.length, pendingOpen: s.dataPending.filter((x) => x.loadId === l.id && x.status === 'aberta').length });
  const liberada = () => s.dataLoads.some((l) => l.orgId === org && l.status === 'aprovada' && src(l.sourceId)?.status === 'aprovada');
  const leitura = (period) => {
    if (!liberada()) return { status: 'sem_fonte', periodo: period, kpis: {}, dre: [], avisos: ['Sem fonte de dados aprovada: nenhum número financeiro é gerado (RN-14).'] };
    const rows = s.entries.filter((e) => e.orgId === org && e.period === period && e.active);
    if (!rows.length) return { status: 'sem_carga', periodo: period, kpis: {}, dre: [], avisos: [`Nenhuma carga aprovada para ${period}.`] };
    const loads = s.dataLoads.filter((l) => l.orgId === org && l.period === period && l.status === 'aprovada' && rows.some((e) => e.loadId === l.id)).sort((a, b) => (b.approvedAt > a.approvedAt ? 1 : -1));
    const fonte = { porta: 'planilha', rotulo: PORTAS.planilha.label, cargas: loads.map((l) => ({ id: l.id, arquivo: l.fileName, fonte: src(l.sourceId)?.name, porta: 'planilha', rotulo: PORTAS.planilha.label, aprovadaEm: l.approvedAt })) };
    return { status: 'ok', ...leituraDoMes({ lancamentos: rows, dePara: dePara(), periodo: period, fonte }) };
  };

  if (p === '/data-model') return { portas: PORTAS, categorias: CATEGORIAS, modelo: MODELO_LANCAMENTOS };
  if (p === '/account-map' && method === 'GET') return { map: s.accountMap.filter((x) => x.orgId === org), categorias: CATEGORIAS };
  if (p === '/account-map' && method === 'PUT') {
    const items = (body.map || []).map((x) => ({ orgId: org, account: clean(x.account, 60), category: clean(x.category, 30), label: clean(x.label, 120) })).filter((x) => x.account);
    if (items.some((x) => !(x.category in CATEGORIAS))) fail('Categoria inválida.');
    s.accountMap = [...s.accountMap.filter((x) => x.orgId !== org), ...items];
    log('atualizou o de-para', items.length);
    return { map: items };
  }
  if (p === '/data-sources' && method === 'GET') return { sources: s.dataSources.filter((x) => x.orgId === org).map((x) => ({ ...x, portLabel: PORTAS[x.port].label })) };
  if (p === '/data-sources' && method === 'POST') {
    if (body.port !== 'planilha') fail('No MVP, a entrada é a planilha padronizada.');
    const x = { id: nextId(), orgId: org, name: clean(body.name, 80) || 'Planilha padronizada', port: 'planilha', system: 'Planilha', status: 'pendente', createdAt: new Date().toISOString() };
    s.dataSources.push(x);
    log('cadastrou fonte de dados', x.name);
    return { source: x };
  }
  let m;
  if ((m = p.match(/^\/data-sources\/(\d+)\/approve$/))) {
    const x = src(m[1]) || fail('Fonte não encontrada.', 404);
    Object.assign(x, { status: 'aprovada', approvedAt: new Date().toISOString() });
    log('aprovou fonte de dados', x.name);
    return { source: x };
  }
  if ((m = p.match(/^\/data-sources\/(\d+)\/loads$/)) && method === 'GET') return { loads: s.dataLoads.filter((l) => l.orgId === org && l.sourceId === Number(m[1])).sort((a, b) => b.id - a.id).map(loadV) };
  if ((m = p.match(/^\/data-sources\/(\d+)\/loads$/)) && method === 'POST') {
    const x = src(m[1]) || fail('Fonte não encontrada.', 404);
    const period = checarPeriodo(clean(body.period, 7));
    if (!String(body.content || '').trim()) fail('Envie o arquivo da planilha.');
    const { lancamentos, erros } = lerPlanilhaLancamentos(body.content);
    const a = auditarCarga({ lancamentos, periodo: period, totalInformado: body.declaredTotal, dePara: dePara() });
    const validos = lancamentos.filter((l) => l.data.startsWith(period));
    const prev = s.dataLoads.filter((l) => l.orgId === org && l.sourceId === x.id && l.period === period && l.status === 'aprovada').sort((a2, b2) => (b2.approvedAt > a2.approvedAt ? 1 : -1))[0];
    const pend = prev ? [...a.pendencias, ...compararCargas(s.entries.filter((e) => e.loadId === prev.id && e.active), validos)] : a.pendencias;
    const l = { id: nextId(), orgId: org, sourceId: x.id, period, fileName: clean(body.fileName, 160) || 'planilha.csv', declaredTotal: a.totalInformado, computedTotal: a.total, byCenter: a.porCentro, rowErrors: erros.slice(0, 200), rows: validos, status: 'pendente', previousLoadId: prev?.id || null, createdAt: new Date().toISOString() };
    s.dataLoads.push(l);
    for (const d of pend) s.dataPending.push({ id: nextId(), orgId: org, loadId: l.id, kind: d.tipo, key: d.chave, previousValue: d.valorAnterior, newValue: d.valorNovo, difference: d.diferenca, text: d.texto, status: 'aberta' });
    log('enviou carga', { period, total: a.total, pendencias: pend.length });
    return { load: loadV(l), pending: pend.length, rowErrors: erros };
  }
  if ((m = p.match(/^\/data-loads\/(\d+)\/(approve|reject)$/))) {
    const l = s.dataLoads.find((x) => x.id === Number(m[1]) && x.orgId === org) || fail('Carga não encontrada.', 404);
    if (l.status !== 'pendente') fail('Esta carga já foi decidida.');
    if (m[2] === 'reject') {
      if (!clean(body.reason)) fail('Escreva o motivo da recusa.');
      Object.assign(l, { status: 'recusada', rejectReason: clean(body.reason, 300) });
      log('recusou carga', l.fileName);
      return { ok: true };
    }
    if (src(l.sourceId)?.status !== 'aprovada') fail('Aprove a fonte de dados antes da carga.');
    const pend = s.dataPending.filter((x) => x.loadId === l.id).map((x) => ({ tipo: x.kind, chave: x.key, status: x.status === 'aberta' ? 'aberta' : 'decidida', decisao: x.decision }));
    const gate = podeAprovar(pend);
    if (!gate.ok) fail(gate.motivo);
    const anteriores = l.previousLoadId ? s.entries.filter((e) => e.loadId === l.previousLoadId && e.active) : [];
    const efetivos = lancamentosEfetivos({ novos: l.rows, anteriores, pendencias: pend });
    s.entries.forEach((e) => {
      if (e.orgId === org && e.sourceId === l.sourceId && e.period === l.period) e.active = false;
    });
    for (const e of efetivos) s.entries.push({ ...e, orgId: org, loadId: l.id, sourceId: l.sourceId, period: l.period, active: true });
    Object.assign(l, { status: 'aprovada', approvedAt: new Date().toISOString() });
    log('aprovou carga', { period: l.period, lancamentos: efetivos.length });
    return { ok: true, entries: efetivos.length };
  }
  if (p === '/data-pending') {
    return { pending: s.dataPending.filter((x) => x.orgId === org && x.status === 'aberta' && s.dataLoads.find((l) => l.id === x.loadId)?.status === 'pendente').map((x) => ({ ...x, period: s.dataLoads.find((l) => l.id === x.loadId)?.period, fileName: s.dataLoads.find((l) => l.id === x.loadId)?.fileName })) };
  }
  if ((m = p.match(/^\/data-pending\/(\d+)\/decide$/))) {
    const x = s.dataPending.find((y) => y.id === Number(m[1]) && y.orgId === org) || fail('Pendência não encontrada.', 404);
    if (!['aceitar', 'manter'].includes(body.decision)) fail('Decida entre aceitar o valor novo ou manter o anterior.');
    if (x.kind === 'de_para' && !dePara()[x.key]) fail(`Inclua a conta ${x.key} no de-para antes de decidir.`);
    if (body.decision === 'manter' && x.kind !== 'diferenca') fail('Só a diferença entre cargas permite manter o valor anterior.');
    Object.assign(x, { status: 'decidida', decision: body.decision, decidedAt: new Date().toISOString() });
    log('decidiu pendência de dado', { key: x.key, decision: body.decision });
    return { ok: true };
  }
  if (p === '/fundacao/status') {
    const people = s.users.filter((x) => x.orgId === org);
    const semCargo = people.filter((x) => !x.jobTitle).length;
    const semSuperior = people.filter((x) => x.role !== 'owner' && x.role !== 'admin' && !x.superiorId).length;
    const mapa = { ok: people.length > 1 && !semCargo && !semSuperior, pessoas: people.length, semCargo, semSuperior };
    const fonte = liberada();
    return {
      travas: { fonte, mapa: mapa.ok },
      liberado: fonte && mapa.ok,
      mapa,
      fontes: { total: s.dataSources.filter((x) => x.orgId === org).length, aprovadas: s.dataSources.filter((x) => x.orgId === org && x.status === 'aprovada').length },
      dePara: s.accountMap.filter((x) => x.orgId === org).length,
      pendenciasAbertas: s.dataPending.filter((x) => x.orgId === org && x.status === 'aberta' && s.dataLoads.find((l) => l.id === x.loadId)?.status === 'pendente').length,
    };
  }
  if (p === '/business-hours') {
    s.businessHours ??= {};
    if (method === 'PUT') {
      try {
        s.businessHours[org] = validarHorario(body.hours);
      } catch (e) {
        if (e instanceof CadenciaError) fail(e.message);
        throw e;
      }
      log('mudou o horário comercial', s.businessHours[org]);
    }
    const cad = s.businessHours[org] || null;
    const ef = horarioEfetivo(cad, (s.directives || []).filter((d) => d.orgId === org && !d.revokedAt).map((d) => d.text));
    return { hours: cad || HORARIO_PADRAO, padrao: !cad, efetivo: ef.dias, fechadosPorDiretriz: ef.fechadosPorDiretriz.map((d) => DIAS[d]), descricao: descreverHorario(ef) };
  }
  if (p.startsWith('/councils')) {
    s.councils ??= [];
    const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const get = (id) => s.councils.find((c) => c.id === Number(id) && c.orgId === org) || fail('Conselho não encontrado.', 404);
    const kindDe = (c) => tipoConselho(c.kind);
    const fiscal = (mes) => {
      const atual = leitura(mes);
      return { ...atual, consolidacao: consolidarFiscal({ mes, atual, anterior: atual.status === 'ok' ? leitura(mesAnteriorA(mes)) : null, metas: [] }) };
    };
    // Estado do item levado ao plano, lido da fila da demonstração (último rascunho do grupo).
    const estado = (mk) => {
      if (!mk) return mk;
      const d0 = (s.drafts || []).find((d) => d.id === mk.draftId && d.orgId === org);
      const d = d0 && [...s.drafts].filter((x) => x.orgId === org && x.groupId === d0.groupId).sort((a, b) => b.version - a.version)[0];
      return d ? { ...mk, estado: { status: d.status, motivo: d.reason || '', tarefa: d.result?.tarefas?.[0] || null, rascunho: d.id } } : mk;
    };
    const view = (c) => ({
      ...c,
      kind: kindDe(c),
      label: TIPOS_CONSELHO[kindDe(c)].label,
      periodLabel: rotuloPeriodo(kindDe(c), c.month),
      recommendations: (c.recommendations || []).map((r) => (r.levadaAoPlano ? { ...r, levadaAoPlano: estado(r.levadaAoPlano) } : r)),
      apontamentosLevados: Object.fromEntries(Object.entries(c.apontamentosLevados || {}).map(([k, mk]) => [k, estado(mk)])),
      analysis: ehConsultivo(c.kind) ? c.analysis || {} : null,
    });
    const dono = u.role === 'owner'; // só o dono decide recomendações da IA
    try {
      if (p === '/councils' && method === 'GET') {
        const kind = tipoConselho(qs.get('kind'));
        return { councils: s.councils.filter((c) => c.orgId === org && kindDe(c) === kind).sort((a, b) => (a.month < b.month ? 1 : -1)).map(view) };
      }
      if (p === '/councils' && method === 'POST') {
        const kind = tipoConselho(body.kind);
        const month = periodoDoConselho(kind, checarMes(String(body.month || '')));
        if (kind === 'fiscal' && month >= mesEmBrasilia()) fail('O Conselho Fiscal olha um mês já fechado. Escolha um mês anterior ao atual.');
        const meses = mesesDoPeriodo(kind, month);
        if (s.councils.some((c) => c.orgId === org && kindDe(c) === kind && meses.includes(c.month))) fail(`Já existe o ${TIPOS_CONSELHO[kind].label} de ${rotuloPeriodo(kind, month)}.`);
        const c = { id: nextId(), orgId: org, kind, month, participants: [u.name], agenda: '', notes: '', decisions: [], numbers: null, analysis: {}, recommendations: [], status: 'aberta', createdAt: new Date().toISOString() };
        s.councils.push(c);
        log(`abriu ${TIPOS_CONSELHO[kind].label}`, { month, kind });
        return { council: view(c) };
      }
      if ((m = p.match(/^\/councils\/(\d+)$/)) && method === 'GET') {
        const c = get(m[1]);
        return { council: { ...view(c), numbers: kindDe(c) !== 'fiscal' ? null : c.status === 'fechada' ? c.numbers : fiscal(c.month) } };
      }
      if ((m = p.match(/^\/councils\/(\d+)$/)) && method === 'PUT') {
        const c = get(m[1]);
        if (c.status === 'fechada') fail('Esta ata já foi fechada e não muda mais.');
        const d = limparRascunho({ participantes: body.participants, pauta: body.agenda, notas: body.notes, decisoes: body.decisions });
        Object.assign(c, { participants: d.participantes, agenda: d.pauta, notes: d.notas, decisions: d.decisoes });
        if (ehConsultivo(c.kind) && body.analysis) c.analysis = limparAnalise(body.analysis, c.kind);
        return { council: view(c) };
      }
      // Demonstração: sem modelo de IA. As recomendações saem dos alertas do mês (Fiscal) ou da análise (Consultivos).
      if ((m = p.match(/^\/councils\/(\d+)\/recommendations$/))) {
        if (!dono) fail('Só o dono pede recomendações ao PENN.', 403);
        const c = get(m[1]);
        if (c.status === 'fechada') fail('Esta ata já foi fechada e não muda mais.');
        let base = [];
        if (kindDe(c) === 'fiscal') {
          const n = fiscal(c.month);
          if (n.status !== 'ok') fail('Sem números aprovados do mês: o PENN não recomenda sem fonte. Aprove a carga do mês na Fundação.');
          base = n.consolidacao.alertas.filter((a) => a.tom !== 'neutral').map((a) => ({ texto: 'Investigar a causa e definir um responsável para corrigir', porque: a.texto }));
          if (!base.length) base = [{ texto: 'Manter o ritmo e revisar as metas do próximo mês', porque: `Sem alertas em ${c.month}.` }];
        } else {
          const a = c.analysis || {};
          base = [...SWOT.filter(([k]) => a.swot?.[k]).map(([k, l]) => ({ texto: `Transformar "${l}" em uma ação do mês`, porque: a.swot[k] })), ...PESTEL.filter(([k]) => a.pestel?.[k]).map(([k, l]) => ({ texto: `Preparar a empresa para o fator ${l.toLowerCase()}`, porque: a.pestel[k] }))];
          if (!base.length) fail(`Escreva a análise ${kindDe(c) === 'consultivo_menor' ? 'SWOT' : 'PESTAL'} ou a discussão antes de pedir recomendações.`);
        }
        let prox = (c.recommendations || []).reduce((mx, r) => Math.max(mx, r.id), 0);
        c.recommendations = [...(c.recommendations || []).filter((r) => r.status !== 'rascunho' || r.levadaAoPlano), ...base.slice(0, 5).map((r) => ({ id: ++prox, ...r, status: 'rascunho', motivo: '', origem: 'ia' }))];
        log(`PENN propôs recomendações ao ${TIPOS_CONSELHO[kindDe(c)].label}`, { quantidade: base.length });
        return { recommendations: c.recommendations, barradas: 0 };
      }
      // Levar para o plano: rascunho de ação na fila do Planejamento (mesmas regras do servidor). Sem tarefa ainda.
      if ((m = p.match(/^\/councils\/(\d+)\/recommendations\/(\d+)\/levar-ao-plano$/))) {
        if (!dono) fail('Só o dono leva recomendações para o plano.', 403);
        const c = get(m[1]);
        const rid = Number(m[2]);
        const cv = view(c);
        const draft = rascunhoDeAcaoDemo(s, { u, nextId, ...acaoDaRecomendacao(cv.recommendations.find((r) => r.id === rid), body, { conselho: cv }), originId: c.id });
        c.recommendations = c.recommendations.map((r) => (r.id === rid ? { ...r, levadaAoPlano: { draftId: draft.id, em: new Date().toISOString(), por: u.id } } : r));
        log(`levou recomendação do ${cv.label} para o plano`, { recomendacao: rid, rascunho: draft.id });
        return { draft, council: view(c) };
      }
      // Apontamento do Fiscal pela chave: o alerta é relido aqui (o texto do cliente não vale).
      if ((m = p.match(/^\/councils\/(\d+)\/apontamentos\/levar-ao-plano$/))) {
        if (!dono) fail('Só o dono leva itens do conselho para o plano.', 403);
        const c = get(m[1]);
        if (kindDe(c) !== 'fiscal') fail('Apontamentos de números são do Conselho Fiscal.');
        const cv = view(c);
        const numeros = c.status === 'fechada' ? c.numbers : fiscal(c.month);
        const chave = String(body.chave || '');
        const ap = apontamentoPorChave(numeros?.consolidacao, chave);
        const draft = rascunhoDeAcaoDemo(s, { u, nextId, ...acaoDoApontamento(ap, body, { conselho: cv, marca: cv.apontamentosLevados[chave] }), originId: c.id });
        c.apontamentosLevados = { ...(c.apontamentosLevados || {}), [chave]: { draftId: draft.id, em: new Date().toISOString(), por: u.id } };
        log(`levou apontamento do ${cv.label} para o plano`, { apontamento: chave, rascunho: draft.id });
        return { draft, council: { ...view(c), numbers: numeros } };
      }
      if ((m = p.match(/^\/councils\/(\d+)\/recommendations\/(\d+)\/decide$/))) {
        if (!dono) fail('Só o dono aceita ou recusa recomendações da IA.', 403);
        const c = get(m[1]);
        if (c.status === 'fechada') fail('Esta ata já foi fechada e não muda mais.');
        const rid = Number(m[2]);
        const depois = decidirRecomendacao(view(c).recommendations.find((r) => r.id === rid), { aceitar: Boolean(body.aceitar), motivo: body.motivo });
        if (depois.levadaAoPlano) delete depois.levadaAoPlano; // recusada na fila: decidida aqui agora
        c.recommendations = c.recommendations.map((r) => (r.id === rid ? depois : r));
        if (depois.status === 'aceita') c.decisions = limparRascunho({ decisoes: [...c.decisions.filter((d) => d.what || d.why), { what: depois.texto, why: depois.porque, level: 'importante', recomendacaoId: rid }] }).decisoes;
        log(depois.status === 'aceita' ? 'aceitou recomendação da IA' : 'recusou recomendação da IA', { recomendacao: rid, motivo: depois.motivo || undefined });
        return { recommendation: depois, council: view(c) };
      }
      if ((m = p.match(/^\/councils\/(\d+)\/close$/))) {
        const c = get(m[1]);
        const kind = kindDe(c);
        if (c.status === 'fechada') fail('Esta ata já foi fechada e não muda mais.');
        checarAnalise(kind, c.analysis);
        const equipe = s.users.filter((x) => x.orgId === org).map((x) => x.id);
        const tarefas = fecharAta({ status: c.status, participantes: c.participants, decisoes: c.decisions }, { equipe });
        s.tasks ??= [];
        const ids = tarefas.map((t) => {
          const id = nextId();
          s.tasks.push({ ...t, id, orgId: org, origin: 'conselho', createdAt: new Date().toISOString() });
          return id;
        });
        Object.assign(c, { status: 'fechada', numbers: kind === 'fiscal' ? fiscal(c.month) : null, decisions: c.decisions.map((d, i) => ({ ...d, taskId: ids[i] })), closedAt: new Date().toISOString() });
        log(`fechou a ata do ${TIPOS_CONSELHO[kind].label}`, { month: c.month, tarefas: ids });
        return { ok: true, tasks: ids, objectives: [] };
      }
      if ((m = p.match(/^\/councils\/(\d+)\/minutes$/))) {
        const c = view(get(m[1]));
        const nome = (id) => s.users.find((x) => x.id === id && x.orgId === org)?.name || '—';
        const l = [`Ata do ${c.label} · ${c.periodLabel}`, '', `Participantes: ${c.participants.join(', ')}`];
        if (ehConsultivo(c.kind)) {
          for (const [titulo, obj, lista] of [['SWOT', c.analysis?.swot, SWOT], ['PESTAL', c.analysis?.pestel, PESTEL]]) {
            const itens = lista.filter(([k]) => obj?.[k]);
            if (itens.length) l.push('', `${titulo}:`, ...itens.map(([k, label]) => `- ${label}: ${obj[k]}`));
          }
        } else if (c.numbers?.status === 'ok') {
          l.push('', `Números de ${c.month} (fonte: cargas aprovadas):`);
          for (const [k, v] of Object.entries(c.numbers.kpis)) l.push(`- ${k}: ${brl(v.valor)} (${v.formula})`);
          const al = c.numbers.consolidacao?.alertas || [];
          if (al.length) l.push('', 'Alertas:', ...al.map((x) => `- ${x.texto}`));
        } else l.push('', 'Números do mês: sem fonte de dados aprovada para o período.');
        if (c.agenda) l.push('', `Pauta: ${c.agenda}`);
        if (c.notes) l.push('', `Discussão: ${c.notes}`);
        const decididas = c.recommendations.filter((r) => r.status !== 'rascunho');
        const levadas = c.recommendations.filter((r) => r.levadaAoPlano);
        const ESTADOS = { rascunho: 'aguarda aprovação na fila', aprovado: 'aprovada', recusado: 'recusada na fila' };
        const tl = (mk) => `rascunho nº ${mk.estado?.rascunho || mk.draftId} · ${ESTADOS[mk.estado?.status] || 'aguarda aprovação na fila'}${mk.estado?.tarefa ? ` · tarefa nº ${mk.estado.tarefa}` : ''}${mk.estado?.status === 'recusado' && mk.estado.motivo ? `: ${mk.estado.motivo}` : ''}`;
        if (levadas.length || Object.keys(c.apontamentosLevados).length) l.push('', 'Levados para o plano de ação:', ...levadas.map((r) => `- Recomendação: ${r.texto} · ${tl(r.levadaAoPlano)}`), ...Object.entries(c.apontamentosLevados).map(([k, mk]) => `- Apontamento: ${k} · ${tl(mk)}`));
        if (decididas.length) l.push('', 'Recomendações da IA (decididas pelo dono):', ...decididas.map((r) => `- ${r.texto} · ${r.status === 'aceita' ? 'aceita' : `recusada: ${r.motivo}`}`));
        l.push('', 'Decisões:');
        c.decisions.forEach((d, i) => l.push(`${i + 1}. ${d.what}. Por quê: ${d.why}. Responsável: ${nome(d.responsibleId)}. Prazo: ${d.dueDate}.${d.taskId ? ` Tarefa nº ${d.taskId}.` : ''}`));
        return { status: c.status, text: l.join('\n') };
      }
    } catch (e) {
      if (e instanceof ConselhoError) fail(e.message, e.status || 400);
      throw e;
    }
    return undefined;
  }
  if (p === '/finance/periods') return { periods: [...new Set(s.dataLoads.filter((l) => l.orgId === org && l.status === 'aprovada').map((l) => l.period))].sort().reverse() };
  if (p === '/finance/kpis' || p === '/finance/dre') return leitura(qs.get('period') ? checarPeriodo(qs.get('period')) : new Date().toISOString().slice(0, 7));
  return undefined;
}

function pennSeed(s, u) {
  s.pennSeeded ??= {};
  if (s.pennSeeded[u.orgId]) return;
  s.pennSeeded[u.orgId] = true;
  const owner = s.users.find((x) => x.id === u.id);
  Object.assign(owner, { jobTitle: owner.jobTitle || 'Dona', area: owner.area || 'Direção' });
  const mk = (name, jobTitle, area) => {
    const p = { id: nextId(), orgId: u.orgId, name, email: `${name.toLowerCase()}@exemplo.com`, role: 'member', jobTitle, area, superiorId: u.id, demo: true };
    s.users.push(p);
    return p;
  };
  const rafael = mk('Rafael', 'Gerente de cozinha', 'Operação');
  const julia = mk('Júlia', 'Assistente financeira', 'Financeiro');
  const caio = mk('Caio', 'Líder de entregas', 'Delivery');
  caio.superiorId = rafael.id;
  const day = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
  s.tasks ??= [];
  const add = (t, extra = {}) => s.tasks.push({ ...schedule(newTask(t)), id: nextId(), orgId: u.orgId, origin: 'manual', createdAt: now(), ...extra });
  add({ what: 'Renovar alvará sanitário', why: 'Vence em dezembro', responsibleId: rafael.id, dueDate: day(-3), level: 'critico' }, { state: 4 });
  add({ what: 'Conciliar extrato de novembro', why: 'Fechamento do mês', responsibleId: julia.id, dueDate: day(-1), level: 'importante' }, { state: 4 });
  add({ what: 'Renegociar fornecedor de hortifruti', why: 'CMV acima do orçado', responsibleId: rafael.id, dueDate: day(0), level: 'importante' }, { state: 5, confirmedBy: rafael.id, evidence: { file: 'proposta.pdf', note: 'Proposta com 8% de desconto' } });
  add({ what: 'Treinar equipe no fechamento de caixa', why: 'Diferenças no caixa', responsibleId: caio.id, dueDate: day(7), level: 'rotina' });
  add({ what: 'Revisar preço de 4 itens com margem baixa', why: 'Margem de contribuição caiu', responsibleId: u.id, dueDate: day(0), level: 'importante' }, { state: 4 });
  s.directives ??= [];
  s.directives.push({ id: nextId(), orgId: u.orgId, text: 'Nunca dar desconto acima de 10% sem falar comigo', scope: 'Todos', createdAt: now() });
  s.directives.push({ id: nextId(), orgId: u.orgId, text: 'Compras acima de R$ 2.000 pedem duas cotações', scope: 'Operação', createdAt: now() });
  s.penn ??= [];
  [[1, 12, 'Triagem'], [2, 9, 'Triagem'], [3, 7, 'Conversas'], [4, 5, 'Conselho Fiscal'], [5, 4, 'Conversas'], [6, 2, 'Processos']].forEach(([c, n, o]) => {
    for (let i = 0; i < n; i++) s.penn.push({ orgId: u.orgId, chapter: c, origin: o, text: `Fragmento ${i + 1}` });
  });
}

function pennDemo(s, path, method, body) {
  if (!/^\/(people|tasks|directives|penn|audit|home)/.test(path)) return undefined;
  const u = requireUser();
  pennSeed(s, u);
  s.tasks ??= [];
  s.directives ??= [];
  s.penn ??= [];
  s.audit ??= [];
  const log = (action, after) => s.audit.unshift({ id: nextId(), orgId: u.orgId, actorType: 'pessoa', actorLabel: u.name, action, entity: 'demo', after, at: new Date().toISOString() });
  const people = s.users.filter((x) => x.orgId === u.orgId);
  const nameOf = (id) => people.find((p) => p.id === id)?.name || '—';
  const view = (t) => {
    const cur = advanceByDate(advanceByDate(t));
    Object.assign(t, { state: cur.state });
    return {
      ...t,
      responsibleName: nameOf(t.responsibleId),
      confirmedByName: t.confirmedBy ? nameOf(t.confirmedBy) : null,
      levelLabel: LEVELS[t.level].label,
      evidenceRule: LEVELS[t.level].evidence,
      stateLabel: STATES[t.state - 1].label,
      situation: situation(t),
      escalation: escalation(t),
      canConfirm: t.state > 1 && t.state < 5 && t.responsibleId === u.id,
      canValidate: t.state === 5 && t.confirmedBy !== u.id,
      canSchedule: t.state === 1,
    };
  };
  const mine = s.tasks.filter((t) => t.orgId === u.orgId);
  let m;
  if (path === '/people' && method === 'GET') {
    return { people: people.map((p) => ({ id: p.id, name: p.name, email: p.email, role: p.role === 'admin' ? 'owner' : p.role, jobTitle: p.jobTitle || '', area: p.area || '', superiorId: p.superiorId || null, superiorName: p.superiorId ? nameOf(p.superiorId) : null })) };
  }
  if ((m = path.match(/^\/people\/(\d+)$/)) && method === 'PUT') {
    const p = people.find((x) => x.id === Number(m[1]));
    if (!p) throw new ApiError('Pessoa não encontrada.', 404);
    Object.assign(p, { jobTitle: body.jobTitle || '', area: body.area || '', superiorId: body.superiorId || null });
    log('mapa_responsaveis_alterado', { text: p.name });
    return { ok: true };
  }
  if (path.startsWith('/tasks') && method === 'GET') {
    const scope = path.includes('scope=mine');
    return { tasks: mine.filter((t) => !scope || t.responsibleId === u.id).map(view).sort((a, b) => (a.state === 6) - (b.state === 6) || a.dueDate.localeCompare(b.dueDate)), levels: LEVELS, states: STATES };
  }
  if (path === '/tasks' && method === 'POST') {
    const t = schedule(newTask({ ...body }));
    s.tasks.push({ ...t, id: nextId(), orgId: u.orgId, origin: 'manual', createdAt: now() });
    log('tarefa_criada', { what: t.what });
    return { id: s.tasks.at(-1).id };
  }
  if ((m = path.match(/^\/tasks\/(\d+)\/(schedule|confirm|validate)$/)) && method === 'POST') {
    const t = mine.find((x) => x.id === Number(m[1]));
    if (!t) throw new ApiError('Tarefa não encontrada.', 404);
    try {
      if (m[2] === 'schedule') Object.assign(t, schedule(t));
      if (m[2] === 'confirm') Object.assign(t, confirmTask(t, { actorId: u.id, evidence: { note: body.note, file: body.file } }));
      if (m[2] === 'validate') {
        if (body.approved === false && !String(body.note || '').trim()) throw new Error('Diga o que falta na evidência para a pessoa ajustar.');
        Object.assign(t, validateTask(t, { actorId: u.id, approved: body.approved !== false, note: body.note }));
      }
    } catch (err) {
      throw new ApiError(err.message, 400);
    }
    log(`tarefa_${m[2] === 'schedule' ? 'agendada' : m[2] === 'confirm' ? 'confirmada' : t.state === 6 ? 'validada' : 'ajuste_pedido'}`, { what: t.what });
    return { ok: true, state: t.state };
  }
  if (path === '/directives' && method === 'GET') return { directives: s.directives.filter((d) => d.orgId === u.orgId && !d.revokedAt).reverse() };
  if (path === '/directives' && method === 'POST') {
    if (String(body.text || '').trim().length < 5) throw new ApiError('Escreva a diretriz.', 400);
    s.directives.push({ id: nextId(), orgId: u.orgId, text: body.text.trim(), scope: body.scope || 'Todos', createdAt: now() });
    log('diretriz_criada', { text: body.text });
    return { ok: true };
  }
  if ((m = path.match(/^\/directives\/(\d+)(\/revoke)?$/))) {
    const d = s.directives.find((x) => x.id === Number(m[1]) && x.orgId === u.orgId);
    if (!d) throw new ApiError('Diretriz não encontrada.', 404);
    if (m[2]) {
      d.revokedAt = now();
      log('diretriz_revogada', { text: d.text });
    } else {
      d.text = body.text || d.text;
      log('diretriz_editada', { text: d.text });
    }
    return { ok: true };
  }
  if (path === '/penn' && method === 'GET') {
    const rows = s.penn.filter((f) => f.orgId === u.orgId);
    return { ...completeness(rows), recent: [] };
  }
  if (path === '/penn/fragments' && method === 'POST') {
    s.penn.push({ orgId: u.orgId, chapter: Number(body.chapter), text: body.text, origin: 'Manual' });
    log('penn_fragmento', { text: body.text });
    return { ok: true };
  }
  if (path === '/penn/agent' && method === 'POST') {
    let a = s.agents.find((x) => x.orgId === u.orgId && x.area === 'Interlocutor');
    if (!a) {
      a = { id: nextId(), orgId: u.orgId, name: 'PENN', area: 'Interlocutor', roleDescription: 'Interlocutor único', status: 'publicado', createdAt: now() };
      s.agents.push(a);
    }
    return { agent: { id: a.id, name: a.name, area: a.area } };
  }
  if (path === '/audit') return { entries: s.audit.filter((e) => e.orgId === u.orgId).slice(0, 200) };
  if (path === '/home') {
    const tasks = mine.map(view);
    const todayStr = new Date().toISOString().slice(0, 10);
    const runs = s.runs.filter((r) => r.orgId === u.orgId && r.status === 'pendente');
    const all = s.tasks ? s.tasks.filter((t) => t.orgId === u.orgId) : mine;
    const weeks = [];
    const monday = new Date();
    monday.setHours(0, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const orgRuns = s.runs.filter((r) => r.orgId === u.orgId);
    for (let i = 7; i >= 0; i--) {
      const start = new Date(monday.getTime() - i * 7 * 86400000);
      const end = new Date(start.getTime() + 7 * 86400000);
      const inWeek = orgRuns.filter((r) => { const t = new Date(r.requestedAt || r.createdAt || Date.now()); return t >= start && t < end; });
      weeks.push({ week: start.toISOString().slice(0, 10), executed: inWeek.filter((r) => r.status === 'executada').length, refused: inWeek.filter((r) => r.status === 'recusada').length, pending: inWeek.filter((r) => r.status === 'pendente').length });
    }
    const open = tasks.filter((t) => t.state < 5);
    return {
      reports: {
        tasksByState: STATES.map((st) => ({ state: st.n, label: st.label, n: all.filter((t) => t.state === st.n).length })),
        actionsByWeek: weeks,
        onTime: { open: open.length, late: open.filter((t) => t.escalation.daysLate > 0).length },
      },
      waiting: [
        ...runs.map((r) => ({ kind: 'acao', id: r.id, title: ACTION_BY_ID[r.actionId]?.label || r.actionId, by: s.agents.find((a) => a.id === r.agentId)?.name })),
        ...tasks.filter((t) => t.canValidate).map((t) => ({ kind: 'validar', id: t.id, title: `Validar: ${t.what}`, by: t.responsibleName })),
        ...tasks.filter((t) => t.canSchedule).map((t) => ({ kind: 'agendar', id: t.id, title: `Aprovar tarefa: ${t.what}`, by: 'Gestor' })),
      ],
      overdue: tasks.filter((t) => t.escalation.daysLate > 0 && t.state < 5),
      today: tasks.filter((t) => t.dueDate === todayStr && t.state < 5),
      mine: tasks.filter((t) => t.responsibleId === u.id && t.state < 6),
    };
  }
  return undefined;
}
