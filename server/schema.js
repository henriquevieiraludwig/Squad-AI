// Migrações do banco, aplicadas em ordem. Nunca altere uma migração já publicada: crie outra.
export const MIGRATIONS = [
  `
  -- Parceiros (white label). O parceiro padrão é a própria plataforma.
  CREATE TABLE partners (
    id SERIAL PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    brand JSONB NOT NULL DEFAULT '{}',
    settings JSONB NOT NULL DEFAULT '{}',
    oauth_enc TEXT,
    is_default BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'suspenso')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  CREATE TABLE partner_domains (
    domain TEXT PRIMARY KEY,
    partner_id INT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  -- Empresas clientes, sempre dentro de um parceiro.
  CREATE TABLE organizations (
    id SERIAL PRIMARY KEY,
    partner_id INT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    limits JSONB NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa', 'suspensa')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX idx_orgs_partner ON organizations (partner_id);

  -- Usuários: membros de uma empresa (org_id) ou equipe do parceiro (org_id nulo, is_partner_admin).
  CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    partner_id INT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    org_id INT REFERENCES organizations(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'approver', 'member')),
    is_partner_admin BOOLEAN NOT NULL DEFAULT false,
    email_verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (partner_id, email)
  );
  CREATE INDEX idx_users_org ON users (org_id);

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
  );

  -- Tokens de uso único: convite, redefinição de senha, verificação de e-mail.
  CREATE TABLE tokens (
    id SERIAL PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('convite', 'senha', 'verificacao')),
    partner_id INT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    org_id INT REFERENCES organizations(id) ON DELETE CASCADE,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    email TEXT,
    role TEXT,
    data JSONB NOT NULL DEFAULT '{}',
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  CREATE TABLE agents (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    area TEXT NOT NULL,
    role_description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'em_treinamento',
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX idx_agents_org ON agents (org_id);

  -- Contexto da empresa: documentos e textos que todos os agentes consultam.
  CREATE TABLE knowledge_docs (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'texto' CHECK (source IN ('texto', 'arquivo')),
    file_name TEXT,
    content TEXT NOT NULL,
    chars INT NOT NULL,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX idx_docs_org ON knowledge_docs (org_id);

  -- Processos passo a passo. agent_id nulo vale para todos os agentes da empresa.
  CREATE TABLE processes (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    agent_id INT REFERENCES agents(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    trigger TEXT NOT NULL DEFAULT '',
    steps JSONB NOT NULL DEFAULT '[]',
    rules TEXT NOT NULL DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT true,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX idx_processes_org ON processes (org_id);

  CREATE TABLE integrations (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    account_label TEXT NOT NULL DEFAULT '',
    credentials_enc TEXT NOT NULL,
    webhook_key TEXT UNIQUE,
    webhook_secret TEXT,
    connected_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, provider)
  );

  CREATE TABLE oauth_states (
    state TEXT PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    return_origin TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );

  CREATE TABLE agent_tools (
    agent_id INT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    action_id TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('auto', 'approval')),
    PRIMARY KEY (agent_id, action_id)
  );

  CREATE TABLE channel_routes (
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    agent_id INT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    PRIMARY KEY (org_id, provider)
  );

  CREATE TABLE conversations (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    agent_id INT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    channel TEXT NOT NULL,
    external_id TEXT,
    contact_label TEXT NOT NULL DEFAULT '',
    handled_by TEXT NOT NULL DEFAULT 'agente' CHECK (handled_by IN ('agente', 'humano')),
    assigned_user INT REFERENCES users(id) ON DELETE SET NULL,
    last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX idx_conv_external ON conversations (org_id, channel, external_id);
  CREATE INDEX idx_conv_recent ON conversations (org_id, last_message_at DESC);

  -- Histórico no formato da API do Claude. author diz quem escreveu, para a caixa de conversas.
  CREATE TABLE messages (
    id SERIAL PRIMARY KEY,
    conversation_id INT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT 'agente' CHECK (author IN ('contato', 'agente', 'humano', 'sistema', 'ferramenta')),
    content JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX idx_messages_conv ON messages (conversation_id, id);

  CREATE TABLE action_runs (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    agent_id INT REFERENCES agents(id) ON DELETE SET NULL,
    conversation_id INT REFERENCES conversations(id) ON DELETE SET NULL,
    action_id TEXT NOT NULL,
    input JSONB NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pendente', 'executada', 'recusada', 'erro')),
    result JSONB,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_by INT REFERENCES users(id) ON DELETE SET NULL,
    decided_at TIMESTAMPTZ,
    notified BOOLEAN NOT NULL DEFAULT true
  );
  CREATE INDEX idx_runs_org ON action_runs (org_id, status);

  -- Uma linha por turno do agente, com os tokens consumidos.
  CREATE TABLE usage_events (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    agent_id INT REFERENCES agents(id) ON DELETE SET NULL,
    conversation_id INT REFERENCES conversations(id) ON DELETE SET NULL,
    channel TEXT NOT NULL DEFAULT 'teste',
    model TEXT NOT NULL DEFAULT '',
    input_tokens INT NOT NULL DEFAULT 0,
    output_tokens INT NOT NULL DEFAULT 0,
    cache_read_tokens INT NOT NULL DEFAULT 0,
    cache_write_tokens INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX idx_usage_org ON usage_events (org_id, created_at);

  -- Fila de tarefas com novas tentativas (webhooks, e-mails, avisos).
  CREATE TABLE jobs (
    id SERIAL PRIMARY KEY,
    kind TEXT NOT NULL,
    payload JSONB NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'executando', 'concluida', 'falhou')),
    attempts INT NOT NULL DEFAULT 0,
    run_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX idx_jobs_due ON jobs (status, run_at);
  `,
  `
  -- Supabase (e outros) expõem o schema public por uma API. Com RLS ligado e sem políticas,
  -- nada fica acessível por esse caminho; o servidor, dono das tabelas, continua lendo normalmente.
  ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY;
  ALTER TABLE partners ENABLE ROW LEVEL SECURITY;
  ALTER TABLE partner_domains ENABLE ROW LEVEL SECURITY;
  ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
  ALTER TABLE users ENABLE ROW LEVEL SECURITY;
  ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
  ALTER TABLE tokens ENABLE ROW LEVEL SECURITY;
  ALTER TABLE agents ENABLE ROW LEVEL SECURITY;
  ALTER TABLE knowledge_docs ENABLE ROW LEVEL SECURITY;
  ALTER TABLE processes ENABLE ROW LEVEL SECURITY;
  ALTER TABLE integrations ENABLE ROW LEVEL SECURITY;
  ALTER TABLE oauth_states ENABLE ROW LEVEL SECURITY;
  ALTER TABLE agent_tools ENABLE ROW LEVEL SECURITY;
  ALTER TABLE channel_routes ENABLE ROW LEVEL SECURITY;
  ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
  ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
  ALTER TABLE action_runs ENABLE ROW LEVEL SECURITY;
  ALTER TABLE usage_events ENABLE ROW LEVEL SECURITY;
  ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Avatar escolhido para o agente (avatar-1 a avatar-8).
  ALTER TABLE agents ADD COLUMN IF NOT EXISTS avatar TEXT;
  `,
  `
  -- Memória dos agentes: fatos gerais (valem para todas as conversas) e fatos sobre um contato
  -- (só aparecem nas conversas com aquela pessoa). Gravados pelo próprio agente ou pela equipe.
  CREATE TABLE IF NOT EXISTS agent_memories (
    id SERIAL PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    contact_key TEXT,
    contact_label TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'agente',
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_memories_agent ON agent_memories (agent_id, contact_key);
  ALTER TABLE agent_memories ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Contexto da conversa (memória, canal e data) gravado como aviso de sistema.
  ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_author_check;
  ALTER TABLE messages ADD CONSTRAINT messages_author_check CHECK (author IN ('contato', 'agente', 'humano', 'sistema', 'ferramenta', 'contexto'));
  `,
  `
  -- Processos com vários agentes: agente responsável por cada etapa (mesma ordem de "steps"; null = quem segue o processo).
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS step_agents JSONB NOT NULL DEFAULT '[]';
  `,
  `
  -- Tarefas agendadas: o agente executa uma instrução sozinho no horário marcado.
  CREATE TABLE IF NOT EXISTS agent_schedules (
    id SERIAL PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    agent_id INTEGER NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    instruction TEXT NOT NULL,
    frequency TEXT NOT NULL CHECK (frequency IN ('uma_vez', 'diario', 'dias_uteis', 'semanal', 'mensal')),
    run_time TEXT NOT NULL DEFAULT '08:00',
    weekdays JSONB NOT NULL DEFAULT '[]',
    day_of_month INTEGER,
    run_date TEXT,
    notify_email BOOLEAN NOT NULL DEFAULT false,
    active BOOLEAN NOT NULL DEFAULT true,
    next_run_at TIMESTAMPTZ,
    last_run_at TIMESTAMPTZ,
    last_status TEXT,
    last_result TEXT,
    conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_schedules_due ON agent_schedules (active, next_run_at);
  CREATE INDEX IF NOT EXISTS idx_schedules_org ON agent_schedules (org_id);
  ALTER TABLE agent_schedules ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Endereço de acesso de cada empresa (/acesso/<slug>), único dentro do parceiro.
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS slug TEXT;
  UPDATE organizations SET slug = trim(both '-' from regexp_replace(lower(translate(name,
      'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN')), '[^a-z0-9]+', '-', 'g'))
   WHERE slug IS NULL;
  UPDATE organizations o SET slug = o.slug || '-' || o.id
   WHERE EXISTS (SELECT 1 FROM organizations x WHERE x.partner_id = o.partner_id AND x.slug = o.slug AND x.id < o.id) OR o.slug = '';
  CREATE UNIQUE INDEX IF NOT EXISTS idx_orgs_slug ON organizations (partner_id, slug);
  `,
  `
  -- A plataforma (Zadok/Squad AI) deixa de ter cadastro aberto no site.
  UPDATE partners SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{allowSignup}', 'false'::jsonb) WHERE is_default;
  `,
  `
  -- Contatos recebidos pelo site da Zadok (formulário "Falar com a Zadok" e lista de espera do ERP).
  CREATE TABLE IF NOT EXISTS leads (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    company TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    interest TEXT NOT NULL DEFAULT 'Zadok',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Dashboards criados pelos agentes (painéis com indicadores, gráficos, tabelas e conclusões).
  CREATE TABLE IF NOT EXISTS dashboards (
    id SERIAL PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    agent_id INTEGER REFERENCES agents(id) ON DELETE SET NULL,
    conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    spec JSONB NOT NULL,
    share_token TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_dashboards_org ON dashboards (org_id, created_at DESC);
  ALTER TABLE dashboards ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Falhas de entrega avisadas pelo WhatsApp depois do envio (ex.: fora da janela de 24 horas).
  CREATE TABLE IF NOT EXISTS delivery_failures (
    id SERIAL PRIMARY KEY,
    org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    provider TEXT NOT NULL,
    recipient TEXT NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_delivery_failures_org ON delivery_failures (org_id, created_at DESC);
  ALTER TABLE delivery_failures ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- PENN App: a plataforma padrão passa a se chamar PENN App (empresa mãe: EC11).
  UPDATE partners SET name = 'PENN App' WHERE is_default AND name IN ('Squad AI', 'Zadok');
  `,
  `
  -- PENN App, onda 1: mapa de responsáveis, plano de ação (ToDo de 6 estados), diretrizes do dono,
  -- PENN informal (9 capítulos), log de auditoria imutável e autonomia com limite por ferramenta.
  ALTER TABLE users ADD COLUMN IF NOT EXISTS job_title TEXT NOT NULL DEFAULT '';
  ALTER TABLE users ADD COLUMN IF NOT EXISTS area TEXT NOT NULL DEFAULT '';
  ALTER TABLE users ADD COLUMN IF NOT EXISTS superior_id INT REFERENCES users(id) ON DELETE SET NULL;

  CREATE TABLE IF NOT EXISTS tasks (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    what TEXT NOT NULL,
    why TEXT NOT NULL,
    where_text TEXT NOT NULL DEFAULT '',
    how TEXT NOT NULL DEFAULT '',
    how_much TEXT NOT NULL DEFAULT '',
    responsible_id INT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    level TEXT NOT NULL CHECK (level IN ('critico', 'importante', 'rotina')),
    state INT NOT NULL CHECK (state BETWEEN 1 AND 6),
    due_date DATE NOT NULL,
    origin TEXT NOT NULL DEFAULT 'manual',
    agent_id INT REFERENCES agents(id) ON DELETE SET NULL,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    evidence JSONB,
    confirmed_by INT REFERENCES users(id) ON DELETE SET NULL,
    confirmed_at TIMESTAMPTZ,
    validated_by INT REFERENCES users(id) ON DELETE SET NULL,
    validated_at TIMESTAMPTZ,
    adjust_note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_org ON tasks (org_id, state, due_date);
  CREATE INDEX IF NOT EXISTS idx_tasks_resp ON tasks (responsible_id, state);
  ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;

  CREATE TABLE IF NOT EXISTS directives (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    scope TEXT NOT NULL DEFAULT 'todos',
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ,
    revoked_by INT REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_directives_org ON directives (org_id);
  ALTER TABLE directives ENABLE ROW LEVEL SECURITY;

  CREATE TABLE IF NOT EXISTS penn_fragments (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    chapter INT NOT NULL CHECK (chapter BETWEEN 1 AND 9),
    text TEXT NOT NULL,
    origin TEXT NOT NULL DEFAULT 'Manual',
    scores BOOLEAN NOT NULL DEFAULT true,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_penn_org ON penn_fragments (org_id, chapter);
  ALTER TABLE penn_fragments ENABLE ROW LEVEL SECURITY;

  -- Log de auditoria imutável (RNF-06): quem, o quê, quando, antes, depois. Sem chave estrangeira
  -- de empresa, para o registro sobreviver a exclusões; alteração e exclusão são negadas pelo banco.
  CREATE TABLE IF NOT EXISTS audit_log (
    id BIGSERIAL PRIMARY KEY,
    org_id INT,
    actor_type TEXT NOT NULL CHECK (actor_type IN ('pessoa', 'agente', 'sistema')),
    actor_id INT,
    actor_label TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT,
    before JSONB,
    after JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_audit_org ON audit_log (org_id, created_at DESC);
  ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
  CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'O log de auditoria é imutável: alteração e exclusão não são permitidas.'; END; $$ LANGUAGE plpgsql;
  DROP TRIGGER IF EXISTS audit_log_no_change ON audit_log;
  CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();

  ALTER TABLE agent_tools ADD COLUMN IF NOT EXISTS autonomy_level INT;
  ALTER TABLE agent_tools ADD COLUMN IF NOT EXISTS limit_text TEXT;
  ALTER TABLE agent_tools ADD COLUMN IF NOT EXISTS policy_version INT NOT NULL DEFAULT 1;
  ALTER TABLE action_runs ADD COLUMN IF NOT EXISTS decision_note TEXT NOT NULL DEFAULT '';
  `,
  `
  -- PENN App: a marca da plataforma volta às cores do tema Papel (as cores verdes salvas do Squad AI cobriam o PENN).
  -- Parceiros de white label mantêm as cores deles.
  UPDATE partners SET brand = COALESCE(brand, '{}'::jsonb) - 'colors' WHERE is_default;
  `,
  `
  -- Limpeza pedida pelo dono em 05/12/2026: o banco recomeça vazio (empresas, pessoas, sessões, conversas,
  -- tarefas, auditoria e parceiros). Roda uma única vez por banco; o parceiro padrão é recriado na partida,
  -- com cadastro aberto no site. RESTART IDENTITY zera os números, por isso a auditoria antiga sai junto
  -- (manter linhas com org_id antigo apontaria para empresas novas).
  DO $$ DECLARE r record; BEGIN FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename <> 'schema_migrations' LOOP EXECUTE 'TRUNCATE TABLE ' || quote_ident(r.tablename) || ' RESTART IDENTITY CASCADE'; END LOOP; END $$;
  `,
  `
  -- Fluxograma de cada processo (quadro no estilo Miro): formas e conectores guardados como dado.
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS diagram JSONB;
  `,
  `
  -- MVP Onda 2: entrada de dados pelas três portas, cargas auditadas, pendências (RN-08) e de-para.
  CREATE TABLE IF NOT EXISTS data_sources (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    port TEXT NOT NULL CHECK (port IN ('api', 'planilha', 'pdf')),
    system TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovada', 'recusada')),
    approved_by INT REFERENCES users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_data_sources_org ON data_sources (org_id);
  ALTER TABLE data_sources ENABLE ROW LEVEL SECURITY;

  CREATE TABLE IF NOT EXISTS account_map (
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    account TEXT NOT NULL,
    category TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, account)
  );
  ALTER TABLE account_map ENABLE ROW LEVEL SECURITY;

  CREATE TABLE IF NOT EXISTS data_loads (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    source_id INT NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
    period TEXT NOT NULL,
    file_name TEXT NOT NULL DEFAULT '',
    original TEXT NOT NULL DEFAULT '',
    declared_total NUMERIC(14,2),
    computed_total NUMERIC(14,2) NOT NULL DEFAULT 0,
    by_center JSONB NOT NULL DEFAULT '{}'::jsonb,
    row_errors JSONB NOT NULL DEFAULT '[]'::jsonb,
    rows JSONB NOT NULL DEFAULT '[]'::jsonb,
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'aprovada', 'recusada')),
    previous_load_id INT REFERENCES data_loads(id) ON DELETE SET NULL,
    reject_reason TEXT NOT NULL DEFAULT '',
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    approved_by INT REFERENCES users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_data_loads_org ON data_loads (org_id, period, status);
  ALTER TABLE data_loads ENABLE ROW LEVEL SECURITY;

  CREATE TABLE IF NOT EXISTS entries (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    load_id INT NOT NULL REFERENCES data_loads(id) ON DELETE CASCADE,
    source_id INT NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
    period TEXT NOT NULL,
    entry_date DATE NOT NULL,
    account TEXT NOT NULL,
    cost_center TEXT NOT NULL,
    amount NUMERIC(14,2) NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    port TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT true
  );
  CREATE INDEX IF NOT EXISTS idx_entries_org ON entries (org_id, period, active);
  ALTER TABLE entries ENABLE ROW LEVEL SECURITY;

  CREATE TABLE IF NOT EXISTS data_pending (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    load_id INT NOT NULL REFERENCES data_loads(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    previous_value NUMERIC(14,2),
    new_value NUMERIC(14,2),
    difference NUMERIC(14,2),
    text TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'decidida')),
    decision TEXT,
    decided_by INT REFERENCES users(id) ON DELETE SET NULL,
    decided_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS idx_data_pending_org ON data_pending (org_id, status);
  ALTER TABLE data_pending ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- MVP Onda 4: Conselho Fiscal mensal e ata. Decisões viram tarefas (origin = 'conselho').
  CREATE TABLE IF NOT EXISTS councils (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    participants JSONB NOT NULL DEFAULT '[]'::jsonb,
    agenda TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    decisions JSONB NOT NULL DEFAULT '[]'::jsonb,
    numbers JSONB,
    status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'fechada')),
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    closed_by INT REFERENCES users(id) ON DELETE SET NULL,
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, month)
  );
  ALTER TABLE councils ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- MVP T-407: horário comercial por empresa (fuso de Brasília). NULL = horário padrão.
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS business_hours JSONB;
  `,
  `
  -- MVP Onda 1 (RNF-04, LGPD): verificação em duas etapas e pedidos do titular.
  ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret_enc TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled_at TIMESTAMPTZ;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ;
  CREATE TABLE IF NOT EXISTS lgpd_requests (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('exportacao', 'exclusao_empresa', 'anonimizacao')),
    subject_user_id INT REFERENCES users(id) ON DELETE SET NULL,
    reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'concluida', 'cancelada')),
    due_at TIMESTAMPTZ,
    requested_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    done_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS idx_lgpd_org ON lgpd_requests (org_id, status);
  ALTER TABLE lgpd_requests ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Gestores prontos da Documentação Técnica: cada agente pode estar ligado a um gestor do catálogo.
  ALTER TABLE agents ADD COLUMN IF NOT EXISTS gestor TEXT;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_org_gestor ON agents (org_id, gestor) WHERE gestor IS NOT NULL;
  `,
  `
  -- Estúdio EC11: os gestores são criados e treinados na empresa da EC11 (modelos) e liberados para cada
  -- cliente como cópias ligadas ao modelo (template_id). Skills são instruções que o gestor carrega quando precisa.
  ALTER TABLE agents ADD COLUMN IF NOT EXISTS template_id INT REFERENCES agents(id) ON DELETE SET NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_org_template ON agents (org_id, template_id) WHERE template_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS agent_skills (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    agent_id INT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    instructions TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT true,
    version INT NOT NULL DEFAULT 1,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (agent_id, name)
  );
  ALTER TABLE agent_skills ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Matriz de permissões do cliente, definida pela EC11 (shared/permissoes.js). Nula = padrão de cada perfil.
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS permissions JSONB;
  -- Sem cadastro aberto: toda empresa nasce pelo console da EC11 (ou do parceiro) com convite ao administrador.
  UPDATE partners SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{allowSignup}', 'false'::jsonb);
  -- Na EC11 todos são proprietários.
  UPDATE users SET role = 'owner' WHERE org_id IN (
    SELECT DISTINCT u.org_id FROM users u JOIN partners p ON p.id = u.partner_id WHERE u.org_id IS NOT NULL AND u.is_partner_admin AND p.is_default
  ) AND role <> 'owner';
  `,
  `
  -- Marca explícita da empresa mãe (EC11): o estúdio não depende só de quem administra a plataforma estar nela.
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS is_studio BOOLEAN NOT NULL DEFAULT false;
  UPDATE organizations o SET is_studio = true
   WHERE o.partner_id IN (SELECT id FROM partners WHERE is_default)
     AND (lower(trim(o.name)) LIKE 'ec11%'
          OR EXISTS (SELECT 1 FROM users u WHERE u.org_id = o.id AND u.is_partner_admin));
  UPDATE users SET role = 'owner' WHERE org_id IN (SELECT id FROM organizations WHERE is_studio) AND role <> 'owner';
  `,
  `
  -- Porta "dado nativo" (ERP): tokens criptografados por fonte e o regime da leitura (domain/erp.js).
  ALTER TABLE data_sources ADD COLUMN IF NOT EXISTS credentials_enc TEXT;
  ALTER TABLE data_sources ADD COLUMN IF NOT EXISTS regime TEXT NOT NULL DEFAULT 'competencia';
  ALTER TABLE data_sources ADD COLUMN IF NOT EXISTS last_sync_at TIMESTAMPTZ;
  `,
  `
  -- O PENN App usa o próprio símbolo: um logotipo antigo (Squad AI) salvo no parceiro padrão trocava o ícone da aba.
  UPDATE partners SET brand = brand - 'logo' WHERE is_default AND brand ? 'logo';
  `,
  `
  -- Cadastro aberto no site volta (pedido do dono em 07/12/2026): quem cria conta nasce como cliente
  -- (Administrador principal da própria empresa), nunca na EC11.
  UPDATE partners SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{allowSignup}', 'true'::jsonb) WHERE is_default;
  `,
  `
  -- Perfis por posição (arquitetura dos três andares, 07/12/2026): Dono, Superior, Responsável de área, Colaborador.
  ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
  UPDATE users SET role = CASE role WHEN 'admin' THEN 'superior' WHEN 'approver' THEN 'responsavel' WHEN 'member' THEN 'colaborador' ELSE role END;
  ALTER TABLE users ALTER COLUMN role SET DEFAULT 'colaborador';
  ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('owner', 'superior', 'responsavel', 'colaborador'));
  UPDATE tokens SET role = CASE role WHEN 'admin' THEN 'superior' WHEN 'approver' THEN 'responsavel' WHEN 'member' THEN 'colaborador' ELSE role END WHERE kind = 'convite' AND used_at IS NULL;
  UPDATE organizations SET permissions = jsonb_strip_nulls(jsonb_build_object(
    'superior', permissions->'admin', 'responsavel', permissions->'approver', 'colaborador', permissions->'member'))
    WHERE permissions IS NOT NULL AND permissions ? 'admin';
  `,
  `
  -- Arquitetura dos três andares: tarefa pertence a uma área (e pode ter sido pedida por outra) e cada área
  -- guarda a própria configuração (rigor de prova, alertas, indicadores livres) sem mexer no piso da EC11.
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS area TEXT;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS requested_by_area TEXT;
  CREATE INDEX IF NOT EXISTS tasks_org_area ON tasks (org_id, area);
  CREATE TABLE IF NOT EXISTS area_settings (
    org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    area TEXT NOT NULL,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, area)
  );
  `,
  `
  -- Habilidades = processos (três andares): ciclo de vida com prova, versão e curadoria humana.
  -- Os processos que já existem foram escritos pela equipe e seguem valendo (aprovada).
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'aprovada';
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS version INT NOT NULL DEFAULT 1;
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS proof TEXT NOT NULL DEFAULT '';
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS curation_note TEXT NOT NULL DEFAULT '';
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS proposed_by_agent INT REFERENCES agents(id) ON DELETE SET NULL;
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS submitted_by INT REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS approved_by INT REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
  ALTER TABLE processes DROP CONSTRAINT IF EXISTS processes_status_check;
  ALTER TABLE processes ADD CONSTRAINT processes_status_check CHECK (status IN ('rascunho', 'em_curadoria', 'aprovada', 'aposentada'));
  `,
  `
  -- Arquitetura organizacional (08/12/2026): planejamento estratégico, departamentos configuráveis,
  -- responsabilidades nos processos e os dois conselhos.
  CREATE TABLE IF NOT EXISTS objectives (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    area TEXT,
    parent_id INT REFERENCES objectives(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    why TEXT NOT NULL DEFAULT '',
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    owner_id INT REFERENCES users(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'concluido', 'cancelado')),
    origin TEXT NOT NULL DEFAULT 'manual',
    origin_id INT,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS objectives_org ON objectives (org_id, area);
  ALTER TABLE objectives ENABLE ROW LEVEL SECURITY;
  CREATE TABLE IF NOT EXISTS goals (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    objective_id INT NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('indicador', 'tarefas')),
    kpi_area TEXT,
    kpi_id TEXT,
    target NUMERIC,
    baseline NUMERIC,
    direction TEXT NOT NULL DEFAULT 'subir' CHECK (direction IN ('subir', 'descer')),
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS goals_org ON goals (org_id, objective_id);
  ALTER TABLE goals ENABLE ROW LEVEL SECURITY;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS goal_id INT REFERENCES goals(id) ON DELETE SET NULL;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS process_id INT REFERENCES processes(id) ON DELETE SET NULL;
  ALTER TABLE area_settings ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT true;
  ALTER TABLE area_settings ADD COLUMN IF NOT EXISTS responsavel_id INT REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS responsibilities TEXT NOT NULL DEFAULT '';
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS area TEXT;
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS executor_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS decisor_id INT REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE processes ADD COLUMN IF NOT EXISTS owner_approval BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE councils ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'fiscal';
  ALTER TABLE councils DROP CONSTRAINT IF EXISTS councils_org_id_month_key;
  CREATE UNIQUE INDEX IF NOT EXISTS councils_org_kind_month ON councils (org_id, kind, month);
  ALTER TABLE councils ADD COLUMN IF NOT EXISTS analysis JSONB NOT NULL DEFAULT '{}'::jsonb;
  `,
  // Arquitetura v2 (08/12/2026): memória única da empresa (lida e escrita por todos os agentes, RN "uma voz")
  // e base compartilhada da EC11 (Constituição, Banco de Críticas, Biblioteca): só leitura para os clientes,
  // com curadoria humana. org_id da base = empresa do estúdio que a mantém.
  `
  CREATE TABLE IF NOT EXISTS company_memories (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    source_agent_id INT REFERENCES agents(id) ON DELETE SET NULL,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS company_memories_org ON company_memories (org_id, id);
  ALTER TABLE company_memories ENABLE ROW LEVEL SECURITY;
  CREATE TABLE IF NOT EXISTS shared_base (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('constituicao', 'criticas', 'biblioteca')),
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'aprovada', 'aposentada')),
    version INT NOT NULL DEFAULT 1,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    approved_by INT REFERENCES users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS shared_base_status ON shared_base (status, kind);
  ALTER TABLE shared_base ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Mapa de responsáveis com mais de um superior por pessoa. users.superior_id continua como o principal
  -- (o primeiro da lista), para a régua e as telas antigas.
  CREATE TABLE IF NOT EXISTS user_superiors (
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    superior_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    position INT NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, superior_id),
    CHECK (user_id <> superior_id)
  );
  CREATE INDEX IF NOT EXISTS user_superiors_org ON user_superiors (org_id);
  ALTER TABLE user_superiors ENABLE ROW LEVEL SECURITY;
  INSERT INTO user_superiors (org_id, user_id, superior_id, position)
    SELECT u.org_id, u.id, u.superior_id, 0 FROM users u JOIN users s ON s.id = u.superior_id AND s.org_id = u.org_id
     WHERE u.org_id IS NOT NULL AND u.superior_id IS NOT NULL AND u.superior_id <> u.id
  ON CONFLICT DO NOTHING;
  `,
  `
  -- Organograma desenhado pela empresa (domain/organograma.js): uma árvore de caixas livres por empresa.
  CREATE TABLE IF NOT EXISTS org_charts (
    org_id INT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    nodes JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_by INT REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE org_charts ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Organograma como quadro livre (domain/organograma.js): blocos com posição e setas entre eles.
  ALTER TABLE org_charts ADD COLUMN IF NOT EXISTS edges JSONB NOT NULL DEFAULT '[]'::jsonb;
  `,
  `
  -- EC11 (estúdio) passa a ser só organizations.is_studio: o código deixou de deduzir o estúdio de um
  -- administrador do parceiro padrão na empresa. Marca no máximo UMA empresa por parceiro padrão, e só se ele
  -- ainda não tem estúdio: a de nome "EC11..." ou, sem ela, a mais antiga com um administrador do parceiro.
  UPDATE organizations SET is_studio = true
   WHERE id IN (
     SELECT DISTINCT ON (c.partner_id) c.id FROM organizations c
      WHERE c.partner_id IN (SELECT id FROM partners WHERE is_default)
        AND NOT EXISTS (SELECT 1 FROM organizations s WHERE s.partner_id = c.partner_id AND s.is_studio)
        AND (lower(trim(c.name)) LIKE 'ec11%'
             OR EXISTS (SELECT 1 FROM users u WHERE u.org_id = c.id AND u.partner_id = c.partner_id AND u.is_partner_admin))
      ORDER BY c.partner_id, (lower(trim(c.name)) LIKE 'ec11%') DESC, c.id);
  `,
  `
  -- Proprietário = perfil 'owner' da EC11. Migrações antigas deram 'owner' a todos da EC11; quem não é
  -- administrador do parceiro padrão volta a 'superior' (menos privilégio; um proprietário promove de novo em
  -- Equipe). Só onde continua ao menos um proprietário que administra o parceiro padrão; senão, nada muda.
  UPDATE users u SET role = 'superior'
   WHERE u.role = 'owner'
     AND u.org_id IN (SELECT id FROM organizations WHERE is_studio)
     AND NOT (u.is_partner_admin AND EXISTS (SELECT 1 FROM partners p WHERE p.id = u.partner_id AND p.is_default))
     AND EXISTS (SELECT 1 FROM users a JOIN partners pa ON pa.id = a.partner_id
                  WHERE a.org_id = u.org_id AND a.role = 'owner' AND a.is_partner_admin AND pa.is_default);
  `,
  `
  -- Leitura automática do ERP: reserva da próxima leitura, último erro e de-para classificado sozinho (revisar).
  ALTER TABLE data_sources ADD COLUMN IF NOT EXISTS sync_attempt_at TIMESTAMPTZ;
  ALTER TABLE data_sources ADD COLUMN IF NOT EXISTS sync_error TEXT;
  ALTER TABLE account_map ADD COLUMN IF NOT EXISTS auto BOOLEAN NOT NULL DEFAULT false;
  `,
  `
  -- Fotos do dia lidas do ERP (caixa = saldo das contas bancárias; inadimplência = títulos vencidos em aberto).
  -- Não são lançamentos: cada leitura grava uma foto com a data e a fonte; o painel mostra a mais recente.
  CREATE TABLE IF NOT EXISTS erp_snapshots (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    source_id INT NOT NULL REFERENCES data_sources(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('caixa', 'inadimplencia')),
    value NUMERIC NOT NULL,
    percent NUMERIC,
    detail JSONB NOT NULL DEFAULT '{}',
    taken_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS erp_snapshots_org ON erp_snapshots (org_id, kind, taken_at DESC);
  ALTER TABLE erp_snapshots ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Três conselhos: o Consultivo antigo (com PESTEL) vira o Consultivo Maior (trimestral); o Menor é mensal com SWOT.
  -- Recomendações da IA ficam no conselho como rascunho até o dono aceitar ou recusar (com motivo).
  UPDATE councils SET kind = 'consultivo_maior' WHERE kind = 'consultivo';
  ALTER TABLE councils ADD COLUMN IF NOT EXISTS recommendations JSONB NOT NULL DEFAULT '[]'::jsonb;
  `,
  `
  -- Planejamento Estratégico (dono + IA): fila de rascunhos da IA com versão. Tudo o que a IA propõe nasce
  -- 'rascunho' e só vale com a aprovação do dono. O rascunho aprovado é o registro do que foi decidido (missão,
  -- visão e diagnóstico vigentes = o último aprovado de cada tipo); "result" guarda o que a aprovação criou.
  CREATE TABLE IF NOT EXISTS ai_drafts (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    area TEXT,
    title TEXT NOT NULL DEFAULT '',
    content JSONB NOT NULL DEFAULT '{}'::jsonb,
    version INT NOT NULL DEFAULT 1,
    group_id INT,
    status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'aprovado', 'recusado', 'substituido')),
    reason TEXT,
    request TEXT,
    origin TEXT NOT NULL DEFAULT 'ia' CHECK (origin IN ('ia', 'conselho', 'dono')),
    origin_id INT,
    result JSONB,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    decided_by INT REFERENCES users(id) ON DELETE SET NULL,
    decided_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS ai_drafts_org ON ai_drafts (org_id, kind, status);
  CREATE INDEX IF NOT EXISTS ai_drafts_group ON ai_drafts (org_id, group_id);
  ALTER TABLE ai_drafts ENABLE ROW LEVEL SECURITY;
  -- Respostas do diagnóstico guiado: cada gravação é uma linha (histórico); a última vale.
  CREATE TABLE IF NOT EXISTS diagnostic_answers (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    questionnaire TEXT NOT NULL,
    answers JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by INT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS diagnostic_answers_org ON diagnostic_answers (org_id, id DESC);
  ALTER TABLE diagnostic_answers ENABLE ROW LEVEL SECURITY;
  `,
  // Planos de ação em cascata (Plano Geral → Setores): a tarefa guarda o objetivo a que serve, mesmo sem meta.
  `
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS objective_id INT REFERENCES objectives(id) ON DELETE SET NULL;
  CREATE INDEX IF NOT EXISTS tasks_objective ON tasks (org_id, objective_id);
  `,
  // "Levar para o plano" dos apontamentos do Conselho Fiscal: { chave do alerta: { draftId, em, por } }.
  `
  ALTER TABLE councils ADD COLUMN IF NOT EXISTS apontamentos_levados JSONB NOT NULL DEFAULT '{}'::jsonb;
  `,
  // Segurança (auditoria de 19/12/2026): último passo TOTP aceito, para o mesmo código não valer duas vezes;
  // data da última troca de senha.
  `
  ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_step BIGINT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
  `,
  // Privacidade (auditoria de 19/12/2026): aceite de documentos, consentimento de cookies, pedidos do titular
  // (dentro da empresa e pelo site). Registros de prova só recebem INSERT; quem é a pessoa fica como hash quando não há conta.
  `
  CREATE TABLE IF NOT EXISTS legal_acceptances (
    id SERIAL PRIMARY KEY,
    partner_id INT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    org_id INT REFERENCES organizations(id) ON DELETE SET NULL,
    user_id INT REFERENCES users(id) ON DELETE SET NULL,
    subject_hash TEXT NOT NULL,
    document TEXT NOT NULL,
    version TEXT NOT NULL,
    context TEXT NOT NULL DEFAULT '',
    ip_hash TEXT,
    user_agent TEXT,
    accepted_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS legal_acceptances_user ON legal_acceptances (user_id, document);
  CREATE INDEX IF NOT EXISTS legal_acceptances_org ON legal_acceptances (org_id);
  ALTER TABLE legal_acceptances ENABLE ROW LEVEL SECURITY;
  CREATE TABLE IF NOT EXISTS consent_records (
    id SERIAL PRIMARY KEY,
    partner_id INT REFERENCES partners(id) ON DELETE CASCADE,
    org_id INT REFERENCES organizations(id) ON DELETE SET NULL,
    user_id INT REFERENCES users(id) ON DELETE SET NULL,
    visitor_hash TEXT NOT NULL,
    version TEXT NOT NULL,
    choices JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_hash TEXT,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS consent_records_visitor ON consent_records (visitor_hash, id DESC);
  CREATE INDEX IF NOT EXISTS consent_records_org ON consent_records (org_id);
  ALTER TABLE consent_records ENABLE ROW LEVEL SECURITY;
  CREATE TABLE IF NOT EXISTS privacy_requests (
    id SERIAL PRIMARY KEY,
    partner_id INT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    kind TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'concluida', 'recusada')),
    response TEXT,
    due_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    done_at TIMESTAMPTZ,
    done_by INT REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS privacy_requests_partner ON privacy_requests (partner_id, status);
  ALTER TABLE privacy_requests ENABLE ROW LEVEL SECURITY;
  ALTER TABLE lgpd_requests DROP CONSTRAINT IF EXISTS lgpd_requests_kind_check;
  ALTER TABLE lgpd_requests ADD CONSTRAINT lgpd_requests_kind_check CHECK (kind IN ('exportacao', 'exclusao_empresa', 'anonimizacao',
    'confirmacao_acesso', 'correcao', 'anonimizacao_bloqueio', 'portabilidade', 'eliminacao', 'compartilhamento', 'revogacao', 'oposicao', 'revisao_automatizada'));
  ALTER TABLE lgpd_requests ADD COLUMN IF NOT EXISTS detail TEXT NOT NULL DEFAULT '';
  ALTER TABLE lgpd_requests ADD COLUMN IF NOT EXISTS response TEXT;
  `,
  // Cancelamento do serviço pelo dono (CDC: cancelar tão fácil quanto contratar).
  `
  CREATE TABLE IF NOT EXISTS cancellation_requests (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    requested_by INT REFERENCES users(id) ON DELETE SET NULL,
    reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'concluida', 'desistiu')),
    response TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    done_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS cancellation_requests_org ON cancellation_requests (org_id, status);
  ALTER TABLE cancellation_requests ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Gestor Comercial IA, fase 1 (20/12/2026). Isolamento imposto pelo banco: o código do módulo só lê e grava estas
  -- tabelas dentro de comOrg() (server/comercial/banco.js), que troca para o papel penn_app (sem BYPASSRLS) e fixa
  -- app.org_id na transação. As políticas comparam org_id com app.org_id; sem empresa fixada, nada aparece.
  -- Modelo de dados provisório: será conferido com a especificação técnica quando ela chegar.
  DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'penn_app') THEN CREATE ROLE penn_app NOLOGIN NOBYPASSRLS; END IF; EXCEPTION WHEN others THEN RAISE NOTICE 'penn_app nao criado: %', SQLERRM; END $$;
  DO $$ BEGIN EXECUTE format('GRANT penn_app TO %I', current_user); EXCEPTION WHEN others THEN RAISE NOTICE 'penn_app nao concedido: %', SQLERRM; END $$;
  CREATE TABLE IF NOT EXISTS com_contatos (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    canal TEXT NOT NULL CHECK (canal IN ('whatsapp', 'email')),
    endereco TEXT NOT NULL,
    nome TEXT NOT NULL DEFAULT '',
    opt_in_em TIMESTAMPTZ,
    opt_out_em TIMESTAMPTZ,
    retencao_ate DATE,
    anonimizado_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, canal, endereco),
    UNIQUE (org_id, id)
  );
  CREATE TABLE IF NOT EXISTS com_leads (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    contato_id INT NOT NULL,
    etapa TEXT NOT NULL DEFAULT 'novo' CHECK (etapa IN ('novo', 'em_qualificacao', 'qualificado', 'reuniao_agendada', 'com_pessoa', 'descartado', 'encerrado')),
    qualificacao JSONB NOT NULL DEFAULT '{}',
    responsavel_id INT REFERENCES users(id) ON DELETE SET NULL,
    origem TEXT NOT NULL DEFAULT '',
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, id),
    FOREIGN KEY (org_id, contato_id) REFERENCES com_contatos (org_id, id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS com_leads_contato ON com_leads (org_id, contato_id);
  CREATE TABLE IF NOT EXISTS com_consentimentos (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    contato_id INT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('opt_in', 'opt_out')),
    origem TEXT NOT NULL,
    ator_id INT REFERENCES users(id) ON DELETE SET NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (org_id, contato_id) REFERENCES com_contatos (org_id, id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS com_consentimentos_contato ON com_consentimentos (org_id, contato_id);
  CREATE TABLE IF NOT EXISTS com_usage_events (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL,
    quantidade INT NOT NULL DEFAULT 1 CHECK (quantidade >= 0),
    custo_micros BIGINT NOT NULL DEFAULT 0 CHECK (custo_micros >= 0),
    referencia TEXT NOT NULL DEFAULT '',
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS com_usage_org ON com_usage_events (org_id, criado_em);
  ALTER TABLE com_contatos ENABLE ROW LEVEL SECURITY;
  ALTER TABLE com_leads ENABLE ROW LEVEL SECURITY;
  ALTER TABLE com_consentimentos ENABLE ROW LEVEL SECURITY;
  ALTER TABLE com_usage_events ENABLE ROW LEVEL SECURITY;
  CREATE POLICY com_contatos_org ON com_contatos USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  CREATE POLICY com_leads_org ON com_leads USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  CREATE POLICY com_consentimentos_org ON com_consentimentos USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  CREATE POLICY com_usage_org ON com_usage_events USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  DO $$ BEGIN GRANT USAGE ON SCHEMA public TO penn_app; GRANT SELECT, INSERT, UPDATE, DELETE ON com_contatos, com_leads TO penn_app; GRANT SELECT, INSERT ON com_consentimentos, com_usage_events TO penn_app; GRANT USAGE ON SEQUENCE com_contatos_id_seq, com_leads_id_seq, com_consentimentos_id_seq, com_usage_events_id_seq TO penn_app; EXCEPTION WHEN others THEN RAISE NOTICE 'penn_app sem permissoes: %', SQLERRM; END $$;
  `,
  `
  -- Gestor Comercial IA, fase 2 (20/12/2026): canais, conversas e caixa. Mesmo isolamento da fase 1 (comOrg + políticas).
  -- com_mensagens tem chave única por mensagem do provedor: reenvio de webhook não duplica nada.
  CREATE TABLE IF NOT EXISTS com_config (
    org_id INT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    modo TEXT NOT NULL DEFAULT 'sombra' CHECK (modo IN ('sombra', 'aprovacao', 'automatico')),
    whatsapp_ativo BOOLEAN NOT NULL DEFAULT false,
    email_ativo BOOLEAN NOT NULL DEFAULT false,
    email_provedor TEXT CHECK (email_provedor IN ('microsoft', 'google')),
    email_cursor TIMESTAMPTZ,
    templates JSONB NOT NULL DEFAULT '[]',
    limite_envios_hora INT NOT NULL DEFAULT 20 CHECK (limite_envios_hora BETWEEN 1 AND 500),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS com_conversas (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    contato_id INT NOT NULL,
    canal TEXT NOT NULL CHECK (canal IN ('whatsapp', 'email')),
    estado TEXT NOT NULL DEFAULT 'aberta' CHECK (estado IN ('aberta', 'com_pessoa', 'encerrada')),
    responsavel_id INT REFERENCES users(id) ON DELETE SET NULL,
    assunto TEXT NOT NULL DEFAULT '',
    fio_externo TEXT,
    ultima_entrada_em TIMESTAMPTZ,
    ultima_mensagem_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    nao_lidas INT NOT NULL DEFAULT 0,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, id),
    FOREIGN KEY (org_id, contato_id) REFERENCES com_contatos (org_id, id) ON DELETE CASCADE
  );
  CREATE UNIQUE INDEX IF NOT EXISTS com_conversas_aberta ON com_conversas (org_id, contato_id, canal) WHERE estado <> 'encerrada';
  CREATE INDEX IF NOT EXISTS com_conversas_recentes ON com_conversas (org_id, ultima_mensagem_em DESC);
  CREATE TABLE IF NOT EXISTS com_mensagens (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    conversa_id INT NOT NULL,
    direcao TEXT NOT NULL CHECK (direcao IN ('entrada', 'saida')),
    autor TEXT NOT NULL CHECK (autor IN ('contato', 'pessoa', 'agente', 'sistema')),
    autor_user_id INT REFERENCES users(id) ON DELETE SET NULL,
    provedor TEXT NOT NULL,
    provedor_msg_id TEXT,
    tipo TEXT NOT NULL DEFAULT 'texto' CHECK (tipo IN ('texto', 'template', 'midia', 'email')),
    texto TEXT NOT NULL DEFAULT '',
    meta JSONB NOT NULL DEFAULT '{}',
    status TEXT NOT NULL CHECK (status IN ('recebida', 'processada', 'pendente', 'enviada', 'falhou', 'bloqueada')),
    motivo TEXT,
    recebida_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (org_id, conversa_id) REFERENCES com_conversas (org_id, id) ON DELETE CASCADE
  );
  CREATE UNIQUE INDEX IF NOT EXISTS com_mensagens_provedor ON com_mensagens (org_id, provedor, provedor_msg_id) WHERE provedor_msg_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS com_mensagens_conversa ON com_mensagens (org_id, conversa_id, id);
  CREATE INDEX IF NOT EXISTS com_mensagens_fila ON com_mensagens (org_id, status) WHERE status = 'recebida';
  CREATE TABLE IF NOT EXISTS com_notas (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    conversa_id INT NOT NULL,
    autor_id INT REFERENCES users(id) ON DELETE SET NULL,
    texto TEXT NOT NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (org_id, conversa_id) REFERENCES com_conversas (org_id, id) ON DELETE CASCADE
  );
  ALTER TABLE com_config ENABLE ROW LEVEL SECURITY;
  ALTER TABLE com_conversas ENABLE ROW LEVEL SECURITY;
  ALTER TABLE com_mensagens ENABLE ROW LEVEL SECURITY;
  ALTER TABLE com_notas ENABLE ROW LEVEL SECURITY;
  CREATE POLICY com_config_org ON com_config USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  CREATE POLICY com_conversas_org ON com_conversas USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  CREATE POLICY com_mensagens_org ON com_mensagens USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  CREATE POLICY com_notas_org ON com_notas USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  DO $$ BEGIN GRANT SELECT, INSERT, UPDATE ON com_config, com_conversas, com_mensagens TO penn_app; GRANT SELECT, INSERT ON com_notas TO penn_app; GRANT USAGE ON SEQUENCE com_conversas_id_seq, com_mensagens_id_seq, com_notas_id_seq TO penn_app; EXCEPTION WHEN others THEN RAISE NOTICE 'penn_app sem permissoes (fase 2): %', SQLERRM; END $$;
  `,
  `
  -- Integrações por pessoa (20/12/2026). WhatsApp, Google Workspace e Microsoft 365 podem ser da empresa (user_id nulo,
  -- ex.: o canal do Comercial IA) ou de uma pessoa (user_id). O Telegram é o bot da empresa, e cada pessoa vincula o
  -- próprio chat a ele (telegram_vinculos). O ERP continua em data_sources, conectado pelo dono.
  ALTER TABLE integrations ADD COLUMN IF NOT EXISTS user_id INT REFERENCES users(id) ON DELETE CASCADE;
  ALTER TABLE integrations DROP CONSTRAINT IF EXISTS integrations_org_id_provider_key;
  CREATE UNIQUE INDEX IF NOT EXISTS integrations_empresa ON integrations (org_id, provider) WHERE user_id IS NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS integrations_pessoa ON integrations (org_id, provider, user_id) WHERE user_id IS NOT NULL;
  ALTER TABLE oauth_states ADD COLUMN IF NOT EXISTS escopo TEXT NOT NULL DEFAULT 'empresa';
  ALTER TABLE action_runs ADD COLUMN IF NOT EXISTS requested_by INT REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE conversations ADD COLUMN IF NOT EXISTS integration_id INT REFERENCES integrations(id) ON DELETE SET NULL;
  CREATE TABLE IF NOT EXISTS telegram_vinculos (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    chat_id TEXT,
    codigo_hash TEXT,
    codigo_expira TIMESTAMPTZ,
    vinculado_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, user_id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS telegram_vinculos_chat ON telegram_vinculos (org_id, chat_id) WHERE chat_id IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS telegram_vinculos_codigo ON telegram_vinculos (codigo_hash) WHERE codigo_hash IS NOT NULL;
  ALTER TABLE telegram_vinculos ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Comercial IA, fase 3: base de conhecimento (documentos, textos, perguntas frequentes e links), dividida em trechos.
  -- Só o que está aprovado entra na busca do agente. Conteúdo da base é dado não confiável: alertas guardam sinais de
  -- instrução escondida para quem aprova revisar. Isolamento por linha, como as demais tabelas com_*.
  CREATE TABLE IF NOT EXISTS com_kb_documentos (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('arquivo', 'texto', 'faq', 'link')),
    titulo TEXT NOT NULL,
    origem TEXT,
    texto TEXT NOT NULL,
    hash TEXT NOT NULL,
    chars INT NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'aprovado')),
    alertas JSONB NOT NULL DEFAULT '[]',
    versao INT NOT NULL DEFAULT 1,
    criado_por INT REFERENCES users(id) ON DELETE SET NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    aprovado_por INT REFERENCES users(id) ON DELETE SET NULL,
    aprovado_em TIMESTAMPTZ,
    indexado_em TIMESTAMPTZ,
    UNIQUE (org_id, id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS com_kb_documentos_hash ON com_kb_documentos (org_id, hash);
  CREATE TABLE IF NOT EXISTS com_kb_trechos (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    documento_id INT NOT NULL,
    ordem INT NOT NULL,
    secao TEXT,
    texto TEXT NOT NULL,
    texto_busca TEXT NOT NULL,
    tsv tsvector GENERATED ALWAYS AS (to_tsvector('portuguese', texto_busca)) STORED,
    alertas JSONB NOT NULL DEFAULT '[]',
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (org_id, documento_id) REFERENCES com_kb_documentos (org_id, id) ON DELETE CASCADE,
    UNIQUE (org_id, documento_id, ordem)
  );
  CREATE INDEX IF NOT EXISTS com_kb_trechos_tsv ON com_kb_trechos USING GIN (tsv);
  CREATE INDEX IF NOT EXISTS com_kb_trechos_doc ON com_kb_trechos (org_id, documento_id);
  ALTER TABLE com_kb_documentos ENABLE ROW LEVEL SECURITY;
  ALTER TABLE com_kb_trechos ENABLE ROW LEVEL SECURITY;
  CREATE POLICY com_kb_documentos_org ON com_kb_documentos USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  CREATE POLICY com_kb_trechos_org ON com_kb_trechos USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  DO $$ BEGIN GRANT SELECT, INSERT, UPDATE, DELETE ON com_kb_documentos, com_kb_trechos TO penn_app; GRANT USAGE ON SEQUENCE com_kb_documentos_id_seq, com_kb_trechos_id_seq TO penn_app; EXCEPTION WHEN others THEN RAISE NOTICE 'penn_app sem permissoes (fase 3): %', SQLERRM; END $$;
  `,
  `
  -- Comercial IA, fase 3.2: vetores dos trechos (pgvector) para a busca por significado. Opcional: sem a extensão
  -- (ou sem permissão para criá-la) a coluna não existe e a busca usa só palavras. Sem índice aproximado: a busca é
  -- exata dentro da empresa (filtro por org_id), o que é preciso e suficiente para o volume de uma PME.
  DO $$ BEGIN CREATE EXTENSION IF NOT EXISTS vector; EXCEPTION WHEN others THEN RAISE NOTICE 'pgvector indisponivel: %', SQLERRM; END $$;
  DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN EXECUTE 'ALTER TABLE com_kb_trechos ADD COLUMN IF NOT EXISTS embedding vector(1024)'; END IF; END $$;
  DO $$ BEGIN GRANT USAGE ON SCHEMA extensions TO penn_app; EXCEPTION WHEN others THEN NULL; END $$;
  ALTER TABLE com_kb_trechos ADD COLUMN IF NOT EXISTS embedding_modelo TEXT;
  `,
  `
  -- Comercial IA, fase 3.3: lacunas (perguntas sem trecho que responda) e avaliação da busca (casos com a resposta
  -- esperada e o resultado de cada rodada). A pergunta da lacuna é guardada sem dado pessoal (mascarado).
  CREATE TABLE IF NOT EXISTS com_kb_lacunas (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    chave TEXT NOT NULL,
    pergunta TEXT NOT NULL,
    origem TEXT NOT NULL DEFAULT 'teste' CHECK (origem IN ('teste', 'conversa')),
    conversa_id INT,
    ocorrencias INT NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'resolvida', 'ignorada')),
    documento_id INT,
    resolvida_por INT REFERENCES users(id) ON DELETE SET NULL,
    resolvida_em TIMESTAMPTZ,
    primeira_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    ultima_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, chave)
  );
  CREATE TABLE IF NOT EXISTS com_kb_avaliacao_casos (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    pergunta TEXT NOT NULL,
    documento_id INT,
    trecho_esperado TEXT,
    sem_resposta BOOLEAN NOT NULL DEFAULT false,
    criado_por INT REFERENCES users(id) ON DELETE SET NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (sem_resposta OR documento_id IS NOT NULL OR trecho_esperado IS NOT NULL)
  );
  CREATE TABLE IF NOT EXISTS com_kb_avaliacoes (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    modo TEXT NOT NULL,
    total INT NOT NULL,
    acertos_top1 INT NOT NULL,
    acertos_top3 INT NOT NULL,
    mrr NUMERIC(6, 4) NOT NULL,
    evidencia_certa INT NOT NULL,
    com_resposta INT NOT NULL DEFAULT 0,
    sem_resposta INT NOT NULL DEFAULT 0,
    detalhes JSONB NOT NULL DEFAULT '[]',
    executada_por INT REFERENCES users(id) ON DELETE SET NULL,
    executada_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE com_kb_lacunas ENABLE ROW LEVEL SECURITY;
  ALTER TABLE com_kb_avaliacao_casos ENABLE ROW LEVEL SECURITY;
  ALTER TABLE com_kb_avaliacoes ENABLE ROW LEVEL SECURITY;
  CREATE POLICY com_kb_lacunas_org ON com_kb_lacunas USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  CREATE POLICY com_kb_avaliacao_casos_org ON com_kb_avaliacao_casos USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  CREATE POLICY com_kb_avaliacoes_org ON com_kb_avaliacoes USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  DO $$ BEGIN GRANT SELECT, INSERT, UPDATE ON com_kb_lacunas TO penn_app; GRANT SELECT, INSERT, DELETE ON com_kb_avaliacao_casos TO penn_app; GRANT SELECT, INSERT ON com_kb_avaliacoes TO penn_app; GRANT USAGE ON SEQUENCE com_kb_lacunas_id_seq, com_kb_avaliacao_casos_id_seq, com_kb_avaliacoes_id_seq TO penn_app; EXCEPTION WHEN others THEN RAISE NOTICE 'penn_app sem permissoes (fase 3.3): %', SQLERRM; END $$;
  `,
  `
  -- Gestor Comercial IA, fase 4.1 (20/12/2026): configuração do agente por empresa (variáveis do prompt versionado,
  -- horário, limites de passos e custo, agenda). Texto da empresa, limpo e validado em domain/agenteComercial.js.
  ALTER TABLE com_config ADD COLUMN IF NOT EXISTS agente JSONB NOT NULL DEFAULT '{}';
  `,
  `
  -- Logo de cada empresa no portal (20/12/2026): imagem PNG, JPG ou WebP (SVG não, por poder levar script), até 300 KB,
  -- conferida pelo conteúdo no servidor. Só o dono troca. Sem logo, o portal mostra o nome (a EC11 tem a marca padrão).
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS logo_dados BYTEA;
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS logo_tipo TEXT;
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS logo_em TIMESTAMPTZ;
  `,
  `
  -- Gestor Comercial IA, fase 4.3 (20/12/2026): orquestrador do agente. Rascunho (modo com aprovação) e descarte
  -- viram estados da mensagem; a conversa guarda o handoff, a pausa do agente, o custo acumulado do modelo, os
  -- horários ofertados e uma trava de processamento. Cada resposta do agente tem registro completo da execução.
  ALTER TABLE com_mensagens DROP CONSTRAINT IF EXISTS com_mensagens_status_check;
  ALTER TABLE com_mensagens ADD CONSTRAINT com_mensagens_status_check CHECK (status IN ('recebida', 'processada', 'pendente', 'enviada', 'falhou', 'bloqueada', 'rascunho', 'descartada'));
  CREATE INDEX IF NOT EXISTS com_mensagens_rascunhos ON com_mensagens (org_id, conversa_id) WHERE status = 'rascunho';
  ALTER TABLE com_conversas ADD COLUMN IF NOT EXISTS handoff JSONB;
  ALTER TABLE com_conversas ADD COLUMN IF NOT EXISTS agente_pausado BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE com_conversas ADD COLUMN IF NOT EXISTS agente_custo_usd NUMERIC(12, 6) NOT NULL DEFAULT 0;
  ALTER TABLE com_conversas ADD COLUMN IF NOT EXISTS horarios_ofertados JSONB NOT NULL DEFAULT '[]';
  ALTER TABLE com_conversas ADD COLUMN IF NOT EXISTS processando_ate TIMESTAMPTZ;
  CREATE TABLE IF NOT EXISTS com_agente_execucoes (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    conversa_id INT NOT NULL,
    mensagem_id INT,
    prompt_versao TEXT,
    prompt_sha TEXT,
    modelo TEXT,
    chamadas JSONB NOT NULL DEFAULT '[]',
    bruto TEXT,
    saida JSONB,
    validacao JSONB,
    falha JSONB,
    decisao TEXT NOT NULL,
    motivo TEXT,
    passos INT NOT NULL DEFAULT 0,
    uso JSONB NOT NULL DEFAULT '{}',
    custo_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
    duracao_ms INT NOT NULL DEFAULT 0,
    resposta_id INT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (org_id, conversa_id) REFERENCES com_conversas (org_id, id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS com_agente_execucoes_conversa ON com_agente_execucoes (org_id, conversa_id, id);
  ALTER TABLE com_agente_execucoes ENABLE ROW LEVEL SECURITY;
  CREATE POLICY com_agente_execucoes_org ON com_agente_execucoes USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  DO $$ BEGIN GRANT SELECT, INSERT ON com_agente_execucoes TO penn_app; GRANT USAGE ON SEQUENCE com_agente_execucoes_id_seq TO penn_app; EXCEPTION WHEN others THEN RAISE NOTICE 'penn_app sem permissoes (fase 4.3): %', SQLERRM; END $$;
  `,
  `
  -- Gestor Comercial IA, fase 4.4 (20/12/2026): reuniões marcadas pelo agente. Uma linha por rascunho aprovado
  -- (o reenvio da aprovação não cria outro evento) e no máximo uma reunião ativa por horário de início na empresa
  -- (dois leads não ficam com o mesmo horário, mesmo antes de a agenda externa mostrar o evento).
  CREATE TABLE IF NOT EXISTS com_reunioes (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    conversa_id INT NOT NULL,
    contato_id INT NOT NULL,
    mensagem_id INT NOT NULL,
    inicio TIMESTAMPTZ NOT NULL,
    fim TIMESTAMPTZ NOT NULL,
    provedor TEXT NOT NULL CHECK (provedor IN ('microsoft', 'google')),
    evento_id TEXT,
    link TEXT,
    status TEXT NOT NULL DEFAULT 'reservando' CHECK (status IN ('reservando', 'criada', 'falhou', 'cancelada')),
    motivo TEXT,
    aprovado_por INT REFERENCES users(id) ON DELETE SET NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, mensagem_id),
    FOREIGN KEY (org_id, conversa_id) REFERENCES com_conversas (org_id, id) ON DELETE CASCADE,
    FOREIGN KEY (org_id, contato_id) REFERENCES com_contatos (org_id, id) ON DELETE CASCADE
  );
  CREATE UNIQUE INDEX IF NOT EXISTS com_reunioes_horario ON com_reunioes (org_id, inicio) WHERE status IN ('reservando', 'criada');
  CREATE INDEX IF NOT EXISTS com_reunioes_periodo ON com_reunioes (org_id, inicio, fim);
  ALTER TABLE com_reunioes ENABLE ROW LEVEL SECURITY;
  CREATE POLICY com_reunioes_org ON com_reunioes USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  DO $$ BEGIN GRANT SELECT, INSERT, UPDATE ON com_reunioes TO penn_app; GRANT USAGE ON SEQUENCE com_reunioes_id_seq TO penn_app; EXCEPTION WHEN others THEN RAISE NOTICE 'penn_app sem permissoes (fase 4.4): %', SQLERRM; END $$;
  `,
  `
  -- Gestor Comercial IA, fase 5.2 (20/12/2026): follow-up com cadência. Uma linha por passo disparado em cada ciclo
  -- (ciclo = última mensagem do lead): a chave única impede lembrete repetido, mesmo com dois servidores.
  CREATE TABLE IF NOT EXISTS com_followups (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    conversa_id INT NOT NULL,
    ciclo INT NOT NULL DEFAULT 0,
    passo INT NOT NULL,
    forma TEXT NOT NULL CHECK (forma IN ('texto', 'modelo')),
    status TEXT NOT NULL DEFAULT 'reservado' CHECK (status IN ('reservado', 'rascunho', 'enviando', 'enviada', 'bloqueada', 'falhou')),
    motivo TEXT,
    mensagem_id INT,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, conversa_id, ciclo, passo),
    FOREIGN KEY (org_id, conversa_id) REFERENCES com_conversas (org_id, id) ON DELETE CASCADE
  );
  ALTER TABLE com_followups ENABLE ROW LEVEL SECURITY;
  CREATE POLICY com_followups_org ON com_followups USING (org_id = NULLIF(current_setting('app.org_id', true), '')::int) WITH CHECK (org_id = NULLIF(current_setting('app.org_id', true), '')::int);
  DO $$ BEGIN GRANT SELECT, INSERT, UPDATE ON com_followups TO penn_app; GRANT USAGE ON SEQUENCE com_followups_id_seq TO penn_app; EXCEPTION WHEN others THEN RAISE NOTICE 'penn_app sem permissoes (fase 5.2): %', SQLERRM; END $$;
  `,
  `
  -- Gestor Comercial IA, fase 5.4 (20/12/2026): retenção configurável pela empresa (dias sem atividade até anonimizar;
  -- nulo = enquanto o contrato durar) e permissões da anonimização por contato. O registro do agente continua sem
  -- UPDATE geral: só as colunas de conteúdo podem ser apagadas.
  ALTER TABLE com_config ADD COLUMN IF NOT EXISTS retencao_dias INT;
  DO $$ BEGIN GRANT UPDATE ON com_notas TO penn_app; GRANT UPDATE (bruto, saida, chamadas, validacao, falha, motivo) ON com_agente_execucoes TO penn_app; EXCEPTION WHEN others THEN RAISE NOTICE 'penn_app sem permissoes (fase 5.4): %', SQLERRM; END $$;
  `,
  `
  -- ERP além do financeiro (21/12/2026): fotos de vendas (pedidos e orçamentos) e de estoque (produtos) lidas do VHSYS.
  ALTER TABLE erp_snapshots DROP CONSTRAINT IF EXISTS erp_snapshots_kind_check;
  ALTER TABLE erp_snapshots ADD CONSTRAINT erp_snapshots_kind_check CHECK (kind IN ('caixa', 'inadimplencia', 'comercial', 'estoque'));
  `,
  `
  -- Método EC11 (22/12/2026): Banco de Críticas mantido pelos proprietários da EC11 no portal dela (org estúdio).
  -- O conteúdo é da EC11 e entra pelo sistema (importação da planilha ou edição), nunca pelo código.
  CREATE TABLE IF NOT EXISTS metodo_criticas (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    codigo TEXT NOT NULL,
    setor TEXT NOT NULL,
    assunto TEXT NOT NULL DEFAULT '',
    critica TEXT NOT NULL,
    sintomas TEXT NOT NULL DEFAULT '',
    perguntas_problema TEXT NOT NULL DEFAULT '',
    implicacoes TEXT NOT NULL DEFAULT '',
    perguntas_implicacao TEXT NOT NULL DEFAULT '',
    beneficios TEXT NOT NULL DEFAULT '',
    perguntas_necessidade TEXT NOT NULL DEFAULT '',
    metricas TEXT NOT NULL DEFAULT '',
    solucoes TEXT NOT NULL DEFAULT '',
    estrutural BOOLEAN NOT NULL DEFAULT false,
    palavras_chave TEXT NOT NULL DEFAULT '',
    ativa BOOLEAN NOT NULL DEFAULT true,
    versao INT NOT NULL DEFAULT 1,
    criado_por INT REFERENCES users(id) ON DELETE SET NULL,
    atualizado_por INT REFERENCES users(id) ON DELETE SET NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, codigo)
  );
  CREATE INDEX IF NOT EXISTS metodo_criticas_setor ON metodo_criticas (org_id, ativa, setor);
  ALTER TABLE metodo_criticas ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Pré-diagnóstico do site (22/12/2026): o lead responde 7 perguntas, recebe 3 pontos cegos e escolhe entre o PENN
  -- e o Diagnóstico Consultivo. Fica na empresa da EC11 (org estúdio); se virar cliente, aponta para a conta criada.
  CREATE TABLE IF NOT EXISTS pre_diagnosticos (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    nome TEXT NOT NULL,
    email TEXT NOT NULL,
    empresa TEXT NOT NULL,
    telefone TEXT NOT NULL DEFAULT '',
    respostas JSONB NOT NULL,
    resultado JSONB NOT NULL,
    versao TEXT NOT NULL,
    recomendado TEXT NOT NULL CHECK (recomendado IN ('penn', 'consultivo')),
    escolha TEXT CHECK (escolha IN ('penn', 'consultivo')),
    escolha_em TIMESTAMPTZ,
    cliente_org_id INT REFERENCES organizations(id) ON DELETE SET NULL,
    convertido_em TIMESTAMPTZ,
    aceite_em TIMESTAMPTZ NOT NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS pre_diagnosticos_org ON pre_diagnosticos (org_id, criado_em DESC);
  ALTER TABLE pre_diagnosticos ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Assinatura pelo site (22/12/2026): plano escolhido no pré-diagnóstico, teste grátis com cartão no Stripe.
  -- assinatura_exigida só vale para quem entrou pelo site com plano; as empresas antigas não mudam.
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plano TEXT CHECK (plano IN ('penn', 'consultivo'));
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS assinatura_exigida BOOLEAN NOT NULL DEFAULT false;
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS assinatura_status TEXT;
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS assinatura_teste_ate TIMESTAMPTZ;
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS assinatura_em TIMESTAMPTZ;
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
  ALTER TABLE organizations ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;
  CREATE TABLE IF NOT EXISTS stripe_eventos (
    id TEXT PRIMARY KEY,
    org_id INT REFERENCES organizations(id) ON DELETE SET NULL,
    tipo TEXT NOT NULL,
    recebido_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE stripe_eventos ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Diagnóstico PENN (22/12/2026): 9 capítulos em sequência, por empresa. Respostas do dono, análise da IA
  -- (insights, confronto, lacunas, síntese proposta) e a síntese confirmada pelo dono.
  CREATE TABLE IF NOT EXISTS penn_capitulos (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    capitulo INT NOT NULL CHECK (capitulo BETWEEN 1 AND 9),
    status TEXT NOT NULL DEFAULT 'em_andamento' CHECK (status IN ('em_andamento', 'em_revisao', 'confirmado')),
    respostas JSONB NOT NULL DEFAULT '{}'::jsonb,
    analise JSONB,
    sintese TEXT NOT NULL DEFAULT '',
    versao INT NOT NULL DEFAULT 1,
    confirmado_por INT REFERENCES users(id) ON DELETE SET NULL,
    confirmado_em TIMESTAMPTZ,
    atualizado_por INT REFERENCES users(id) ON DELETE SET NULL,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, capitulo)
  );
  ALTER TABLE penn_capitulos ENABLE ROW LEVEL SECURITY;
  -- Roteiro do PENN mantido pela EC11 (perguntas-guia e contexto por capítulo), na empresa da EC11.
  CREATE TABLE IF NOT EXISTS penn_roteiro (
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    capitulo INT NOT NULL CHECK (capitulo BETWEEN 1 AND 9),
    contexto TEXT NOT NULL DEFAULT '',
    perguntas JSONB NOT NULL,
    versao INT NOT NULL DEFAULT 1,
    atualizado_por INT REFERENCES users(id) ON DELETE SET NULL,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, capitulo)
  );
  ALTER TABLE penn_roteiro ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Diagnóstico Consultivo (22/12/2026): um por empresa, 7 etapas. Reunião com o dono, coleta, reunião em pé,
  -- entrevistas SPIN por setor; as dores da Matriz ficam em consultivo_dores, cada uma revisada pelo dono.
  CREATE TABLE IF NOT EXISTS consultivos (
    org_id INT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    reuniao JSONB NOT NULL DEFAULT '{}'::jsonb,
    coleta_concluida BOOLEAN NOT NULL DEFAULT false,
    coleta_notas TEXT NOT NULL DEFAULT '',
    em_pe JSONB,
    setores JSONB NOT NULL DEFAULT '{}'::jsonb,
    criticas_em TIMESTAMPTZ,
    atualizado_por INT REFERENCES users(id) ON DELETE SET NULL,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE consultivos ENABLE ROW LEVEL SECURITY;
  CREATE TABLE IF NOT EXISTS consultivo_dores (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    origem TEXT NOT NULL CHECK (origem IN ('banco', 'dono')),
    codigo_critica TEXT,
    setor TEXT NOT NULL,
    dor TEXT NOT NULL,
    implicacao TEXT NOT NULL DEFAULT '',
    urgencia INT NOT NULL DEFAULT 3 CHECK (urgencia BETWEEN 1 AND 5),
    solucao TEXT NOT NULL DEFAULT '',
    gerente TEXT NOT NULL DEFAULT 'dono',
    responsavel TEXT NOT NULL DEFAULT '',
    prazo DATE,
    ancora_trecho TEXT,
    ancora_sobre TEXT,
    status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'confirmada', 'descartada')),
    revisado_por INT REFERENCES users(id) ON DELETE SET NULL,
    revisado_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS consultivo_dores_org ON consultivo_dores (org_id);
  ALTER TABLE consultivo_dores ENABLE ROW LEVEL SECURITY;
  -- Roteiro das entrevistas mantido pela EC11 (perguntas SPIN por setor), na empresa da EC11.
  CREATE TABLE IF NOT EXISTS consultivo_roteiro (
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    setor TEXT NOT NULL,
    blocos JSONB NOT NULL,
    versao INT NOT NULL DEFAULT 1,
    atualizado_por INT REFERENCES users(id) ON DELETE SET NULL,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, setor)
  );
  ALTER TABLE consultivo_roteiro ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- Processos da empresa (22/12/2026): os nove campos em "dados", falado ou confirmado pelo responsável, e as
  -- rodadas geradas pela cadência (uma por período). Cada passo da rodada vira tarefa no ToDo, ligada ao passo.
  CREATE TABLE IF NOT EXISTS processos_empresa (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    titulo TEXT NOT NULL,
    area TEXT NOT NULL,
    dados JSONB NOT NULL,
    origem TEXT NOT NULL DEFAULT 'manual',
    entrevista JSONB,
    status TEXT NOT NULL DEFAULT 'falado' CHECK (status IN ('falado', 'confirmado')),
    ativo BOOLEAN NOT NULL DEFAULT true,
    versao INT NOT NULL DEFAULT 1,
    confirmado_por INT REFERENCES users(id) ON DELETE SET NULL,
    confirmado_em TIMESTAMPTZ,
    criado_por INT REFERENCES users(id) ON DELETE SET NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS processos_empresa_org ON processos_empresa (org_id);
  ALTER TABLE processos_empresa ENABLE ROW LEVEL SECURITY;
  CREATE TABLE IF NOT EXISTS processo_rodadas (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    processo_id INT NOT NULL REFERENCES processos_empresa(id) ON DELETE CASCADE,
    codigo TEXT NOT NULL,
    rotulo TEXT NOT NULL,
    prazo DATE NOT NULL,
    versao INT NOT NULL,
    manual BOOLEAN NOT NULL DEFAULT false,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (processo_id, codigo)
  );
  ALTER TABLE processo_rodadas ENABLE ROW LEVEL SECURITY;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS processo_id INT REFERENCES processos_empresa(id) ON DELETE SET NULL;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS rodada_id INT REFERENCES processo_rodadas(id) ON DELETE SET NULL;
  ALTER TABLE tasks ADD COLUMN IF NOT EXISTS passo INT;
  `,
  `
  -- Consultivo conduzido pelo consultor da EC11 (22/12/2026): só depois que o dono do cliente libera.
  ALTER TABLE consultivos ADD COLUMN IF NOT EXISTS consultor_liberado_em TIMESTAMPTZ;
  ALTER TABLE consultivos ADD COLUMN IF NOT EXISTS consultor_liberado_por INT REFERENCES users(id) ON DELETE SET NULL;
  `,
  `
  -- Dores confirmadas do Consultivo viram tarefas do ToDo (22/12/2026).
  ALTER TABLE consultivo_dores ADD COLUMN IF NOT EXISTS responsavel_id INT REFERENCES users(id) ON DELETE SET NULL;
  ALTER TABLE consultivo_dores ADD COLUMN IF NOT EXISTS task_id INT REFERENCES tasks(id) ON DELETE SET NULL;
  `,
  `
  -- Consultivo segue o método da EC11 (23/12/2026): indicadores pedidos, cinco pilares, parecer, honorários;
  -- dor com impacto, esforço, evidência (hipótese x achado) e a discordância do dono registrada.
  ALTER TABLE consultivos ADD COLUMN IF NOT EXISTS kpis JSONB NOT NULL DEFAULT '{}';
  ALTER TABLE consultivos ADD COLUMN IF NOT EXISTS pilares JSONB NOT NULL DEFAULT '{}';
  ALTER TABLE consultivos ADD COLUMN IF NOT EXISTS parecer TEXT NOT NULL DEFAULT '';
  ALTER TABLE consultivos ADD COLUMN IF NOT EXISTS honorarios JSONB;
  ALTER TABLE consultivo_dores ADD COLUMN IF NOT EXISTS impacto TEXT NOT NULL DEFAULT 'medio';
  ALTER TABLE consultivo_dores ADD COLUMN IF NOT EXISTS esforco TEXT NOT NULL DEFAULT 'medio';
  ALTER TABLE consultivo_dores ADD COLUMN IF NOT EXISTS evidencia TEXT NOT NULL DEFAULT '';
  ALTER TABLE consultivo_dores ADD COLUMN IF NOT EXISTS discordancia TEXT NOT NULL DEFAULT '';
  `,
  `
  -- Diagnóstico PENN: capítulo parado por falta de informação (o que falta e quem decide), 23/12/2026.
  ALTER TABLE penn_capitulos ADD COLUMN IF NOT EXISTS parada JSONB;
  `,
  `
  -- Pré-diagnóstico segue o doc 07: terceira saída "conversa" (apresentação ou café, sem venda), 23/12/2026.
  ALTER TABLE pre_diagnosticos DROP CONSTRAINT IF EXISTS pre_diagnosticos_recomendado_check;
  ALTER TABLE pre_diagnosticos ADD CONSTRAINT pre_diagnosticos_recomendado_check CHECK (recomendado IN ('penn', 'consultivo', 'conversa'));
  ALTER TABLE pre_diagnosticos DROP CONSTRAINT IF EXISTS pre_diagnosticos_escolha_check;
  ALTER TABLE pre_diagnosticos ADD CONSTRAINT pre_diagnosticos_escolha_check CHECK (escolha IN ('penn', 'consultivo', 'conversa'));
  CREATE INDEX IF NOT EXISTS pre_diagnosticos_email ON pre_diagnosticos (org_id, email, criado_em DESC);
  `,
  `
  -- Ficha do pré-diagnóstico presencial (doc 07, seções 11 e 12), na empresa da EC11. 23/12/2026.
  CREATE TABLE IF NOT EXISTS fichas_presenciais (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    consultor_id INT REFERENCES users(id) ON DELETE SET NULL,
    pre_diagnostico_id INT REFERENCES pre_diagnosticos(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'fechada')),
    dados JSONB NOT NULL DEFAULT '{}'::jsonb,
    versao TEXT NOT NULL,
    fechada_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS fichas_presenciais_org ON fichas_presenciais (org_id, atualizado_em DESC);
  ALTER TABLE fichas_presenciais ENABLE ROW LEVEL SECURITY;
  `,
  `
  -- A ficha do pré-diagnóstico presencial saiu do sistema a pedido da EC11 (23/12/2026).
  DROP TABLE IF EXISTS fichas_presenciais;
  `,
  `
  -- Pré-diagnóstico no formato do formulário da EC11: o WhatsApp é obrigatório e o e-mail opcional; a regra de uma
  -- oferta por mês passa a procurar pelo WhatsApp (só dígitos, DDD + número).
  CREATE INDEX IF NOT EXISTS pre_diagnosticos_telefone ON pre_diagnosticos (org_id, telefone, criado_em DESC);
  `,
  // Complementos do pré-diagnóstico (handover 26/12/2026): um bloco só, ligado à empresa pelo nome da empresa.
  // Linha que não é "OK" (aproximada, ambígua, pendente, repetida) aparece na Conferência do console da EC11.
  `CREATE TABLE IF NOT EXISTS pre_diagnostico_complementos (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    pre_diagnostico_id INT REFERENCES pre_diagnosticos(id) ON DELETE SET NULL,
    area TEXT NOT NULL,
    empresa_declarada TEXT NOT NULL DEFAULT '',
    respondente TEXT NOT NULL DEFAULT '',
    respostas JSONB NOT NULL DEFAULT '{}',
    situacao TEXT NOT NULL,
    nota TEXT NOT NULL DEFAULT '',
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS pre_diagnostico_complementos_org ON pre_diagnostico_complementos (org_id, criado_em DESC);
  ALTER TABLE pre_diagnostico_complementos ENABLE ROW LEVEL SECURITY;`,
  // Prompt do pré-diagnóstico PENN (27/12/2026): ramo como filtro mestre das críticas e só crítica "Ativa".
  `ALTER TABLE metodo_criticas ADD COLUMN IF NOT EXISTS ramo_aplicavel TEXT NOT NULL DEFAULT 'Todos';
  ALTER TABLE metodo_criticas ADD COLUMN IF NOT EXISTS status_corte TEXT NOT NULL DEFAULT 'Ativa';`,
  // Linha de aprendizado de cada pré-diagnóstico (aba "Insights e Aprendizado"): sem nome, empresa, contato, valor em
  // reais nem texto livre do cliente. Uma por pré-diagnóstico; o resultado dos 7 dias é preenchido depois pela EC11.
  `CREATE TABLE IF NOT EXISTS pre_diagnostico_aprendizado (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    pre_diagnostico_id INT REFERENCES pre_diagnosticos(id) ON DELETE SET NULL,
    ramo TEXT NOT NULL DEFAULT '',
    faturamento_faixa TEXT NOT NULL DEFAULT '',
    area_declarada TEXT NOT NULL DEFAULT '',
    dor_declarada_padrao TEXT NOT NULL DEFAULT '',
    criticas_confirmadas TEXT NOT NULL DEFAULT '',
    criticas_nao_confirmadas TEXT NOT NULL DEFAULT '',
    objecao_recorrente TEXT NOT NULL DEFAULT '',
    acao_executada TEXT NOT NULL DEFAULT '',
    resultado_7_dias TEXT NOT NULL DEFAULT 'não medido',
    o_que_o_diagnostico_errou TEXT NOT NULL DEFAULT '',
    data DATE NOT NULL DEFAULT CURRENT_DATE,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (pre_diagnostico_id)
  );
  CREATE INDEX IF NOT EXISTS pre_diagnostico_aprendizado_org ON pre_diagnostico_aprendizado (org_id, ramo, data DESC);
  ALTER TABLE pre_diagnostico_aprendizado ENABLE ROW LEVEL SECURITY;`,
  // Instagram pela Zernio (01/01/2027): um profile da Zernio por empresa, as tentativas de conexão (o retorno só vale
  // para a tentativa da mesma empresa e pessoa), as contas ligadas, os posts com o resultado conferido e os eventos
  // de webhook já processados. A chave da API da Zernio fica só no ambiente do servidor.
  `CREATE TABLE IF NOT EXISTS zernio_perfis (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
    zernio_profile_id TEXT NOT NULL UNIQUE,
    external_id TEXT NOT NULL UNIQUE,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE zernio_perfis ENABLE ROW LEVEL SECURITY;
  CREATE TABLE IF NOT EXISTS zernio_conexoes (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id INT REFERENCES users(id) ON DELETE SET NULL,
    connection_id TEXT NOT NULL UNIQUE,
    platform TEXT NOT NULL DEFAULT 'instagram',
    status TEXT NOT NULL DEFAULT 'awaiting_authorization',
    return_origin TEXT NOT NULL DEFAULT '',
    expira_em TIMESTAMPTZ NOT NULL,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS zernio_conexoes_org ON zernio_conexoes (org_id, criado_em DESC);
  ALTER TABLE zernio_conexoes ENABLE ROW LEVEL SECURITY;
  CREATE TABLE IF NOT EXISTS zernio_contas (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    zernio_profile_id TEXT NOT NULL,
    zernio_account_id TEXT NOT NULL UNIQUE,
    platform TEXT NOT NULL,
    username TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'connected',
    platform_status TEXT NOT NULL DEFAULT 'active',
    is_enabled BOOLEAN NOT NULL DEFAULT true,
    needs_reconnection BOOLEAN NOT NULL DEFAULT false,
    token_expires_at TIMESTAMPTZ,
    ativa BOOLEAN NOT NULL DEFAULT true,
    conectada_por INT REFERENCES users(id) ON DELETE SET NULL,
    sincronizada_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS zernio_contas_org ON zernio_contas (org_id, platform);
  ALTER TABLE zernio_contas ENABLE ROW LEVEL SECURITY;
  CREATE TABLE IF NOT EXISTS zernio_posts (
    id SERIAL PRIMARY KEY,
    org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    conta_id INT NOT NULL REFERENCES zernio_contas(id) ON DELETE CASCADE,
    zernio_post_id TEXT UNIQUE,
    idempotency_key TEXT NOT NULL UNIQUE,
    legenda TEXT NOT NULL DEFAULT '',
    midias JSONB NOT NULL DEFAULT '[]',
    agendado_para TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'enviando',
    url_publicada TEXT,
    erro TEXT,
    pedido_por INT REFERENCES users(id) ON DELETE SET NULL,
    verificado_em TIMESTAMPTZ,
    criado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS zernio_posts_org ON zernio_posts (org_id, criado_em DESC);
  ALTER TABLE zernio_posts ENABLE ROW LEVEL SECURITY;
  CREATE TABLE IF NOT EXISTS zernio_eventos (
    event_id TEXT PRIMARY KEY,
    tipo TEXT NOT NULL,
    org_id INT REFERENCES organizations(id) ON DELETE CASCADE,
    recebido_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE zernio_eventos ENABLE ROW LEVEL SECURITY;`,
  // Webhook da Zernio (01/01/2027): um por plataforma, cadastrado pelo próprio servidor. O segredo de assinatura é
  // gerado aqui e guardado criptografado (ninguém copia segredo); a URL acompanha o endereço público do app.
  `CREATE TABLE IF NOT EXISTS zernio_webhook (
    id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    webhook_id TEXT NOT NULL,
    url TEXT NOT NULL,
    segredo_enc TEXT NOT NULL,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE zernio_webhook ENABLE ROW LEVEL SECURITY;`,
];
