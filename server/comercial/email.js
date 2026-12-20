// Gestor Comercial IA: entrada de e-mail pela caixa da empresa no Microsoft 365 (Graph, permissão Mail.Read).
// Gmail fica de fora por enquanto: ler a caixa exige escopo restrito do Google e auditoria anual de segurança (CASA).
// Leitura periódica e idempotente: o cursor avança pela data de recebimento, e a chave única da mensagem
// (internetMessageId) faz uma leitura repetida não duplicar nada. O HTML vira texto; trechos escondidos saem e
// ficam sinalizados; a parte citada da resposta é cortada. O conteúdo é dado não confiável: só é guardado.
import { db } from '../db.js';
import { comOrg, configDe } from './banco.js';
import { registrarEntrada } from './entrada.js';
import { enqueue } from '../jobs.js';
import { credentialsFor, getIntegration } from '../connectors/index.js';
import { g as graph } from '../connectors/microsoft.js';
import { htmlParaTexto, semCitacao, limparTextoEntrada } from '../../domain/comercial.js';

const AUTOMATICO = /^(mailer-daemon|postmaster|no-?reply|nao-?responda)@/i;

export async function lerEmails(orgId) {
  const cfg = await comOrg(orgId, (t) => configDe(t, orgId));
  if (!cfg.email_ativo || cfg.email_provedor !== 'microsoft') return { lidas: 0 };
  // Primeira leitura: começa de agora, sem importar a caixa antiga.
  if (!cfg.email_cursor) {
    await comOrg(orgId, (t) => t.run('UPDATE com_config SET email_cursor = now() WHERE org_id = $1', [orgId]));
    return { lidas: 0 };
  }
  const integ = await getIntegration(orgId, 'microsoft');
  const creds = await credentialsFor(orgId, 'microsoft');
  const propria = String(integ?.account_label || '').toLowerCase();
  const desde = new Date(cfg.email_cursor).toISOString();
  const q = `$filter=${encodeURIComponent(`receivedDateTime ge ${desde}`)}&$orderby=receivedDateTime%20asc&$top=50&$select=id,internetMessageId,subject,from,receivedDateTime,body,conversationId`;
  const data = await graph(`/me/mailFolders/inbox/messages?${q}`, creds.access_token);
  let cursor = new Date(cfg.email_cursor);
  let lidas = 0;
  for (const m of data.value || []) {
    const de = String(m.from?.emailAddress?.address || '').toLowerCase();
    const quando = new Date(m.receivedDateTime);
    if (!Number.isNaN(quando.getTime()) && quando > cursor) cursor = quando;
    if (!de || de === propria || AUTOMATICO.test(de)) continue;
    const html = m.body?.contentType === 'html';
    const { texto, oculto } = html ? htmlParaTexto(m.body?.content) : { texto: limparTextoEntrada(m.body?.content), oculto: false };
    const r = await registrarEntrada(orgId, {
      canal: 'email',
      provedor: 'microsoft',
      msgId: m.internetMessageId || m.id,
      endereco: de,
      nome: m.from?.emailAddress?.name || '',
      texto: semCitacao(texto),
      tipo: 'email',
      recebidaEm: quando,
      assunto: limparTextoEntrada(m.subject, 200),
      fio: m.conversationId,
      meta: { graphId: m.id, assunto: limparTextoEntrada(m.subject, 200), ...(oculto ? { conteudoOculto: true } : {}) },
    });
    if (r.mensagemId) lidas++;
  }
  await comOrg(orgId, (t) => t.run('UPDATE com_config SET email_cursor = GREATEST(email_cursor, $2) WHERE org_id = $1', [orgId, cursor]));
  return { lidas };
}

// Agenda a leitura das empresas com e-mail ligado no Comercial. Consulta do servidor (sem empresa de usuário): lista
// só os ids, e cada leitura roda isolada pela empresa (comOrg). Uma leitura por empresa na fila de cada vez.
export async function enfileirarLeiturasDeEmail() {
  const orgs = await db.all("SELECT org_id FROM com_config WHERE email_ativo AND email_provedor = 'microsoft' ORDER BY org_id LIMIT 500");
  let n = 0;
  for (const { org_id: orgId } of orgs) {
    const fila = await db.get("SELECT 1 FROM jobs WHERE kind = 'comercial_email_ler' AND status IN ('pendente', 'executando') AND payload->>'orgId' = $1", [String(orgId)]);
    if (fila) continue;
    await enqueue('comercial_email_ler', { orgId });
    n++;
  }
  return n;
}

let timer = null;
export function startEmailComercial(intervalMs = 2 * 60_000) {
  const tick = () => enfileirarLeiturasDeEmail().catch((err) => console.error('[comercial] erro ao agendar leitura de e-mail:', err.message));
  timer = setInterval(tick, intervalMs);
  timer.unref();
  tick();
}
