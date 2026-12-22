// Assinatura da empresa (plano escolhido no pré-diagnóstico): teste grátis com cartão no Stripe, portal do Stripe
// para trocar cartão ou cancelar, e o webhook que mantém o estado. Só o dono da empresa mexe na assinatura.
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { partnerBaseUrl } from '../brand.js';
import { PLANOS, criarCheckout, criarPortal, verificarWebhook, estadoDe, stripeConfigurado, diasDeTeste, StripeError } from '../billing/stripe.js';
import { OPCOES } from './preDiagnostico.js';

const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const daEmpresa = (req, res, next) => {
  if (!req.user.orgId) return res.status(403).json({ error: 'A assinatura é da empresa.' });
  next();
};
const soDono = (req, res, next) => (req.user.role === 'owner' ? next() : res.status(403).json({ error: 'Só o dono da empresa cuida da assinatura.' }));
const hs = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof StripeError) return res.status(502).json({ error: err.message });
      throw err;
    }
  });

export function registerAssinaturaRoutes(app) {
  app.get('/api/assinatura', requireAuth, daEmpresa, h(async (req, res) => {
    const o = await db.get('SELECT plano, assinatura_exigida, assinatura_status, assinatura_teste_ate, assinatura_em, stripe_customer_id FROM organizations WHERE id = $1', [req.user.orgId]);
    res.json({
      plano: o.plano,
      exigida: o.assinatura_exigida,
      status: o.assinatura_status,
      testeAte: o.assinatura_teste_ate,
      desde: o.assinatura_em,
      temPortal: Boolean(o.stripe_customer_id) && stripeConfigurado(),
      podeMexer: req.user.role === 'owner',
      opcoes: PLANOS.map((p) => ({ ...OPCOES[p], disponivel: stripeConfigurado(p), diasDeTeste: diasDeTeste(p) })),
    });
  }));

  app.post('/api/assinatura/checkout', requireAuth, daEmpresa, soDono, hs(async (req, res) => {
    const plano = req.body?.plano;
    if (!PLANOS.includes(plano)) return res.status(400).json({ error: 'Escolha o PENN ou o Diagnóstico Consultivo.' });
    const o = await db.get('SELECT stripe_customer_id, assinatura_status FROM organizations WHERE id = $1', [req.user.orgId]);
    if (['trialing', 'active'].includes(o.assinatura_status)) return res.status(409).json({ error: 'A empresa já tem assinatura ativa. Use "Gerenciar assinatura".' });
    const { url } = await criarCheckout({ orgId: req.user.orgId, plano, email: req.user.email, clienteId: o.stripe_customer_id, urlBase: await partnerBaseUrl(req.partner) });
    await audit({ ...actor(req), action: 'abriu o pagamento da assinatura', entity: 'assinatura', after: { plano } });
    res.json({ url });
  }));

  app.post('/api/assinatura/portal', requireAuth, daEmpresa, soDono, hs(async (req, res) => {
    const o = await db.get('SELECT stripe_customer_id FROM organizations WHERE id = $1', [req.user.orgId]);
    if (!o.stripe_customer_id) return res.status(400).json({ error: 'A empresa ainda não tem assinatura no Stripe.' });
    res.json(await criarPortal({ clienteId: o.stripe_customer_id, urlBase: await partnerBaseUrl(req.partner) }));
  }));

  // Webhook do Stripe (sem sessão, sem origem: a prova é a assinatura HMAC). Idempotente pelo id do evento.
  app.post('/api/webhooks/stripe', h(async (req, res) => {
    const raw = req.rawBody ? req.rawBody.toString('utf8') : '';
    if (!verificarWebhook(raw, req.get('stripe-signature'))) return res.status(400).json({ error: 'Assinatura inválida.' });
    const ev = req.body || {};
    const obj = ev.data?.object || {};
    const orgIdMeta = Number(obj.metadata?.org_id || obj.client_reference_id) || null;
    let org = null;
    if (orgIdMeta) org = await db.get('SELECT id, assinatura_status FROM organizations WHERE id = $1', [orgIdMeta]);
    if (!org && obj.object === 'subscription') org = await db.get('SELECT id, assinatura_status FROM organizations WHERE stripe_subscription_id = $1', [obj.id]);
    if (!org && obj.customer) org = await db.get('SELECT id, assinatura_status FROM organizations WHERE stripe_customer_id = $1', [obj.customer]);
    const novo = await db.get('INSERT INTO stripe_eventos (id, org_id, tipo) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING RETURNING id', [String(ev.id || ''), org?.id || null, String(ev.type || '').slice(0, 80)]);
    if (!novo || !org) return res.json({ recebido: true });

    let status = null;
    let extra = {};
    if (ev.type === 'checkout.session.completed') {
      status = diasDeTeste(obj.metadata?.plano) > 0 ? 'trialing' : 'active';
      extra = { stripe_customer_id: obj.customer || null, stripe_subscription_id: obj.subscription || null, plano: PLANOS.includes(obj.metadata?.plano) ? obj.metadata.plano : null };
    } else if (['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted'].includes(ev.type)) {
      status = ev.type === 'customer.subscription.deleted' ? 'canceled' : estadoDe(obj.status);
      extra = { stripe_subscription_id: obj.id, assinatura_teste_ate: obj.trial_end ? new Date(obj.trial_end * 1000).toISOString() : null };
    }
    if (!status) return res.json({ recebido: true });
    await db.run(
      `UPDATE organizations SET assinatura_status = $2, assinatura_em = COALESCE(assinatura_em, now()),
              stripe_customer_id = COALESCE($3, stripe_customer_id), stripe_subscription_id = COALESCE($4, stripe_subscription_id),
              plano = COALESCE($5, plano), assinatura_teste_ate = COALESCE($6, assinatura_teste_ate)
        WHERE id = $1`,
      [org.id, status, extra.stripe_customer_id || null, extra.stripe_subscription_id || null, extra.plano || null, extra.assinatura_teste_ate || null],
    );
    if (status !== org.assinatura_status) {
      await audit({ orgId: org.id, actorType: 'sistema', actorLabel: 'Stripe', action: 'assinatura mudou de estado', entity: 'assinatura', before: { status: org.assinatura_status }, after: { status } });
    }
    res.json({ recebido: true });
  }));
}

// No cadastro vindo do site: grava o plano e, com o Stripe ligado, exige a assinatura (o teste começa com o cartão).
export async function planoNoCadastro(t, orgId, plano) {
  if (!PLANOS.includes(plano)) return;
  const exigir = stripeConfigurado(plano);
  await t.run('UPDATE organizations SET plano = $2, assinatura_exigida = $3, assinatura_status = $4 WHERE id = $1', [orgId, plano, exigir, exigir ? 'pendente' : null]);
}
