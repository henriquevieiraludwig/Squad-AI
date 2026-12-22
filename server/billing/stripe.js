// Stripe: assinatura com teste grátis. O cartão é digitado na página do Stripe (Checkout hospedado) e nunca passa
// por este servidor. Chaves só nas variáveis de ambiente (cofre): STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET e o preço
// de cada plano (STRIPE_PRICE_PENN, STRIPE_PRICE_CONSULTIVO). Dias de teste: STRIPE_TRIAL_DIAS_PENN (padrão 7) e
// STRIPE_TRIAL_DIAS_CONSULTIVO (padrão 0). Valores e textos de preço ficam no Stripe, não no código.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const PLANOS = ['penn', 'consultivo'];
const base = () => (process.env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/$/, '');
const precoDe = (plano) => (plano === 'penn' ? process.env.STRIPE_PRICE_PENN : plano === 'consultivo' ? process.env.STRIPE_PRICE_CONSULTIVO : '') || '';
export function diasDeTeste(plano) {
  const v = Number(plano === 'penn' ? (process.env.STRIPE_TRIAL_DIAS_PENN ?? 7) : (process.env.STRIPE_TRIAL_DIAS_CONSULTIVO ?? 0));
  return Number.isInteger(v) && v >= 0 && v <= 30 ? v : 0;
}
export const stripeConfigurado = (plano) => Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET && (!plano || precoDe(plano)));

// O que está ligado, sem nenhum valor de chave: só sim/não, o modo (teste ou produção) e os dias de teste.
export function estadoDaConfiguracao() {
  const chave = process.env.STRIPE_SECRET_KEY || '';
  return {
    chave: Boolean(chave),
    modo: chave.startsWith('sk_live_') || chave.startsWith('rk_live_') ? 'producao' : chave ? 'teste' : null,
    webhook: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
    precos: { penn: Boolean(precoDe('penn')), consultivo: Boolean(precoDe('consultivo')) },
    diasDeTeste: { penn: diasDeTeste('penn'), consultivo: diasDeTeste('consultivo') },
    ligado: { penn: stripeConfigurado('penn'), consultivo: stripeConfigurado('consultivo') },
  };
}

export class StripeError extends Error {}

function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null || v === '') continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function chamar(caminho, corpo) {
  let r;
  try {
    r = await fetch(`${base()}${caminho}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form(corpo),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new StripeError('Não consegui falar com o Stripe agora. Tente de novo em instantes.');
  }
  const data = await r.json().catch(() => ({}));
  // A mensagem do Stripe não vai para o cliente (pode citar a conta); só um texto nosso.
  if (!r.ok) throw new StripeError(r.status >= 500 ? 'O Stripe está fora do ar agora. Tente de novo em instantes.' : 'O Stripe recusou o pedido de assinatura. Fale com a EC11.');
  return data;
}

// Sessão de Checkout no modo assinatura, com o cartão obrigatório mesmo no teste grátis.
export async function criarCheckout({ orgId, plano, email, clienteId, urlBase }) {
  const preco = precoDe(plano);
  if (!stripeConfigurado(plano)) throw new StripeError('A assinatura ainda não foi ligada. Fale com a EC11.');
  const dias = diasDeTeste(plano);
  const s = await chamar('/v1/checkout/sessions', {
    mode: 'subscription',
    line_items: { 0: { price: preco, quantity: 1 } },
    payment_method_collection: 'always',
    customer: clienteId || undefined,
    customer_email: clienteId ? undefined : email,
    client_reference_id: String(orgId),
    metadata: { org_id: String(orgId), plano },
    subscription_data: { metadata: { org_id: String(orgId), plano }, trial_period_days: dias || undefined },
    locale: 'pt-BR',
    success_url: `${urlBase}/app/conta/assinatura?ok=1`,
    cancel_url: `${urlBase}/app/conta/assinatura?cancelado=1`,
  });
  return { url: s.url, id: s.id };
}

export async function criarPortal({ clienteId, urlBase }) {
  if (!stripeConfigurado()) throw new StripeError('A assinatura ainda não foi ligada. Fale com a EC11.');
  const s = await chamar('/v1/billing_portal/sessions', { customer: clienteId, return_url: `${urlBase}/app/conta/assinatura` });
  return { url: s.url };
}

// Confere a assinatura do webhook (cabeçalho Stripe-Signature: t=...,v1=...), com tolerância de 5 minutos.
export function verificarWebhook(raw, cabecalho, { agora = Date.now(), tolerancia = 300 } = {}) {
  const segredo = process.env.STRIPE_WEBHOOK_SECRET;
  if (!segredo || !raw || !cabecalho) return false;
  const partes = String(cabecalho).split(',').map((p) => p.split('='));
  const t = partes.find(([k]) => k === 't')?.[1];
  const v1 = partes.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !v1.length || Math.abs(agora / 1000 - Number(t)) > tolerancia) return false;
  const esperado = Buffer.from(createHmac('sha256', segredo).update(`${t}.${raw}`).digest('hex'));
  return v1.some((v) => {
    const b = Buffer.from(String(v));
    return b.length === esperado.length && timingSafeEqual(b, esperado);
  });
}

// Estado da assinatura no Stripe -> estado no PENN. "trialing" e "active" liberam o acesso.
export const LIBERA = new Set(['trialing', 'active']);
export function estadoDe(status) {
  return ['trialing', 'active', 'past_due', 'unpaid', 'canceled', 'incomplete', 'incomplete_expired', 'paused'].includes(status) ? status : 'pendente';
}
