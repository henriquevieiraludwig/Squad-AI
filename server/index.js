import express from 'express';
import cookieParser from 'cookie-parser';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb, db } from './db.js';
import { loadUser } from './auth.js';
import { resolvePartner, ensureDefaultPartner } from './brand.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerOrgRoutes } from './routes/org.js';
import { registerIntegrationRoutes } from './routes/integrations.js';
import { registerInstagramRoutes } from './routes/instagram.js';
import { startZernioSync } from './zernio/sync.js';
import { iniciarWebhook } from './zernio/webhook.js';
import { registerScheduleRoutes } from './routes/schedules.js';
import { registerDashboardRoutes } from './routes/dashboards.js';
import { registerPennRoutes } from './routes/penn.js';
import { registerDadosRoutes } from './routes/dados.js';
import { registerAreaRoutes } from './routes/areas.js';
import { registerOrganizacaoRoutes } from './routes/organizacao.js';
import { registerArquiteturaRoutes } from './routes/arquitetura.js';
import { registerOrganogramaRoutes } from './routes/organograma.js';
import { registerConselhoRoutes } from './routes/conselho.js';
import { registerPlanejamentoRoutes } from './routes/planejamento.js';
import { registerPlanosRoutes } from './routes/planos.js';
import { registerCadenciaRoutes } from './routes/cadencia.js';
import { registerSegurancaRoutes } from './routes/seguranca.js';
import { registerConexoesRoutes } from './routes/conexoes.js';
import { registerComercialRoutes } from './routes/comercial.js';
import { registerComercialCaixaRoutes } from './routes/comercial-caixa.js';
import { registerComercialConhecimentoRoutes } from './routes/comercial-conhecimento.js';
import { registerComercialAgenteRoutes } from './routes/comercial-agente.js';
import { registerComercialMetricasRoutes } from './routes/comercial-metricas.js';
import { registerMarcaRoutes } from './routes/marca.js';
import { registerPrivacidadeRoutes } from './routes/privacidade.js';
import { startRetencao } from './retencao.js';
import { startFollowup } from './comercial/followup.js';
import { registerEstudioRoutes } from './routes/estudio.js';
import { registerMetodoRoutes } from './routes/metodo.js';
import { registerPreDiagnosticoRoutes } from './routes/preDiagnostico.js';
import { registerAssinaturaRoutes } from './routes/assinatura.js';
import { registerPennDiagnosticoRoutes } from './routes/pennDiagnostico.js';
import { registerConsultivoRoutes } from './routes/consultivo.js';
import { registerProcessosEmpresaRoutes } from './routes/processosEmpresa.js';
import { registerPartnerRoutes } from './routes/partner.js';
import { registerJobHandlers } from './job-handlers.js';
import { startWorker } from './jobs.js';
import { startEmailComercial } from './comercial/email.js';
import { startScheduler } from './schedules.js';
import { startErpSync } from './erp-sync.js';
import { startProcessos } from './processos.js';
import { startConselhosAuto } from './conselhos-auto.js';
import { createToken } from './routes/auth.js';
import { partnerBaseUrl } from './brand.js';
import { securityHeaders, httpsOnly, csrfGuard, corsDoSite, apiRateLimit, inlineScriptHashes, limparEventoSentry } from './security.js';

const PORT = Number(process.env.PORT) || 3001;
const VERSION = process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || 'dev';
let Sentry = null;

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Atrás de um proxy (Render, Railway, Fly), confia no cabeçalho de host e protocolo originais.
  if (process.env.NODE_ENV === 'production' || process.env.TRUST_PROXY) app.set('trust proxy', 1);

  const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
  app.use(httpsOnly);
  app.use(securityHeaders({ scriptHashes: inlineScriptHashes(join(dist, 'index.html')) }));

  // Upload de documentos usa um limite maior; o resto, 1 MB. rawBody confere a assinatura do WhatsApp.
  const keepRaw = (req, _res, buf) => {
    req.rawBody = buf;
  };
  app.use('/api/knowledge', express.json({ limit: '15mb' }));
  app.use('/api/metodo/criticas/importar', express.json({ limit: '15mb' }));
  app.use('/api/estudio/skills/importar', express.json({ limit: '15mb' }));
  app.use('/api/comercial/conhecimento', express.json({ limit: '15mb' }));
  // Mensagens com anexos (até 5 arquivos de 10 MB, em base64).
  app.use(/^\/api\/agents\/\d+\/chat$/, express.json({ limit: '70mb' }));
  app.use(express.json({ limit: '1mb', verify: keepRaw }));
  app.use(cookieParser());
  app.use(corsDoSite);
  app.use(csrfGuard);
  app.use(apiRateLimit());

  app.get('/api/health', async (_req, res) => {
    try {
      await db.get('SELECT 1 AS ok');
      const has = (...names) => names.every((n) => Boolean(process.env[n]));
      res.json({
        ok: true,
        db: db.kind,
        version: VERSION,
        ai: has('ANTHROPIC_API_KEY'),
        email: has('RESEND_API_KEY'),
        // Apps OAuth da plataforma (só diz se existem; nunca mostra valores).
        google: has('GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'),
        microsoft: has('MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET'),
        slack: has('SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET'),
      });
    } catch (err) {
      res.status(503).json({ ok: false, error: err.message });
    }
  });

  app.use(resolvePartner);
  app.use(loadUser);

  registerPartnerRoutes(app);
  registerAuthRoutes(app);
  // Antes das rotas da organização: /api/approvals/batch não pode cair em /api/approvals/:id.
  registerPennRoutes(app);
  registerDadosRoutes(app);
  registerConselhoRoutes(app);
  registerPlanejamentoRoutes(app);
  registerPlanosRoutes(app);
  registerAreaRoutes(app);
  registerOrganizacaoRoutes(app);
  registerArquiteturaRoutes(app);
  registerOrganogramaRoutes(app);
  registerCadenciaRoutes(app);
  registerSegurancaRoutes(app);
  registerPrivacidadeRoutes(app);
  registerComercialRoutes(app);
  registerComercialCaixaRoutes(app);
  registerComercialConhecimentoRoutes(app);
  registerComercialAgenteRoutes(app);
  registerComercialMetricasRoutes(app);
  registerMarcaRoutes(app);
  registerEstudioRoutes(app);
  registerMetodoRoutes(app);
  registerPreDiagnosticoRoutes(app);
  registerAssinaturaRoutes(app);
  registerPennDiagnosticoRoutes(app);
  registerConsultivoRoutes(app);
  registerProcessosEmpresaRoutes(app);
  registerOrgRoutes(app);
  registerConexoesRoutes(app);
  registerInstagramRoutes(app); // antes das rotas genéricas de /api/integrations/:provider
  registerIntegrationRoutes(app);
  registerScheduleRoutes(app);
  registerDashboardRoutes(app);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

  // O site institucional e o pré-diagnóstico ficam no site oficial: com SITE_URL, as páginas antigas levam para lá.
  if (process.env.SITE_URL) {
    const site = process.env.SITE_URL.replace(/\/$/, '');
    app.get(['/pre-diagnostico', '/pre-diagnostico/*'], (req, res) => res.redirect(302, site + req.originalUrl));
  }

  if (existsSync(dist)) {
    app.use(express.static(dist, { maxAge: '1h', index: false }));
    app.get('*', (_req, res) => res.sendFile(join(dist, 'index.html')));
  }

  if (Sentry) Sentry.setupExpressErrorHandler(app);
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    console.error(err);
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'O conteúdo enviado é grande demais.' });
    res.status(500).json({ error: 'Algo deu errado no servidor. Tente de novo em instantes.' });
  });
  return app;
}

// Endereço antigo (ex.: squad-ai-gjtt.onrender.com): com REDIRECIONAR_PARA definido, o serviço só redireciona para o
// endereço novo, mantendo caminho e consulta (308 preserva o método, para POST e webhooks). Não abre o banco nem roda
// tarefas: assim dois serviços no mesmo banco não executam nada em dobro. /api/health responde para o Render.
export function appDeRedirecionamento(destino) {
  const alvo = String(destino).replace(/\/$/, '');
  const app = express();
  app.disable('x-powered-by');
  app.get('/api/health', (req, res) => res.json({ ok: true, version: VERSION, redireciona: alvo }));
  app.use((req, res) => res.redirect(308, alvo + req.originalUrl));
  return app;
}

export async function start() {
  if (process.env.REDIRECIONAR_PARA) {
    const app = appDeRedirecionamento(process.env.REDIRECIONAR_PARA);
    return app.listen(PORT, () => console.log(`Endereço antigo: redirecionando para ${process.env.REDIRECIONAR_PARA}`));
  }
  if (process.env.SENTRY_DSN) {
    Sentry = await import('@sentry/node');
    Sentry.init({
      dsn: process.env.SENTRY_DSN,
      environment: process.env.NODE_ENV || 'development',
      release: VERSION,
      tracesSampleRate: 0.1,
      // Nada de dado pessoal ou segredo no Sentry (item 32): sem IP, cookie, corpo ou cabeçalho de autenticação.
      sendDefaultPii: false,
      beforeSend: limparEventoSentry,
      beforeSendTransaction: limparEventoSentry,
    });
  }
  await initDb();
  const platform = await ensureDefaultPartner();
  await bootstrapAdmin(platform);
  registerJobHandlers();
  await startWorker();
  startScheduler();
  startErpSync();
  startZernioSync();
  iniciarWebhook();
  startProcessos();
  startConselhosAuto();
  startRetencao();
  startFollowup();
  startEmailComercial();
  const app = createApp();
  return app.listen(PORT, () => {
    console.log(`PENN App ouvindo em http://localhost:${PORT} (banco: ${db.kind})`);
    if (!process.env.RESEND_API_KEY) console.warn('[aviso] RESEND_API_KEY não definida: e-mails (redefinir senha, convites, confirmação) não são entregues (em produção o conteúdo não vai para o log).');
  });
}

// Hospedagens sem terminal (ex.: Render grátis): com BOOTSTRAP_ADMIN_EMAIL definido e nenhum
// administrador da plataforma ainda, cria um convite e mostra o link no log do servidor.
async function bootstrapAdmin(platform) {
  const email = String(process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  if (!email) return;
  const admin = await db.get('SELECT 1 FROM users WHERE partner_id = $1 AND is_partner_admin', [platform.id]);
  if (admin) return;
  const raw = await createToken({ kind: 'convite', partnerId: platform.id, email, role: 'partner_admin', ttlMs: 7 * 86_400_000 });
  console.log(`\n[primeiro acesso] Abra este link para criar o administrador da plataforma (${email}):\n${await partnerBaseUrl(platform)}/convite?token=${raw}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  start().catch((err) => {
    console.error('Falha ao iniciar:', err);
    process.exit(1);
  });
}
