// Webhook da Zernio cadastrado pelo próprio servidor, ao subir: cria o endpoint /api/webhooks/zernio com um segredo
// gerado aqui (guardado criptografado no banco) e, se o endereço público mudar, move o webhook para o novo endereço.
// ZERNIO_WEBHOOK_SECRET no ambiente, se existir, tem prioridade (segredo definido à mão).
import { randomBytes } from 'node:crypto';
import { db } from '../db.js';
import { encrypt, decrypt } from '../crypto.js';
import { PUBLIC_URL } from '../connectors/http.js';
import { zernio, zernioConfigurada } from './client.js';

export const EVENTOS = ['post.published', 'post.failed', 'post.partial', 'account.connected', 'account.disconnected'];
const NOME = 'PENN App';
export const urlDoWebhook = () => `${PUBLIC_URL}/api/webhooks/zernio`;

let cache = null;
export async function segredoDoWebhook() {
  if (process.env.ZERNIO_WEBHOOK_SECRET) return process.env.ZERNIO_WEBHOOK_SECRET;
  if (cache) return cache;
  const row = await db.get('SELECT segredo_enc FROM zernio_webhook WHERE id = 1');
  cache = row ? decrypt(row.segredo_enc).segredo : null;
  return cache;
}

async function todosOsWebhooks() {
  const lista = [];
  let cursor;
  do {
    const page = await zernio.listarWebhooks(cursor);
    lista.push(...(page?.data || []));
    cursor = page?.pagination?.hasMore ? page.pagination.nextCursor : null;
  } while (cursor);
  return lista;
}

async function gravar(webhookId, url, segredo) {
  await db.run(
    `INSERT INTO zernio_webhook (id, webhook_id, url, segredo_enc, atualizado_em) VALUES (1, $1, $2, $3, now())
     ON CONFLICT (id) DO UPDATE SET webhook_id = EXCLUDED.webhook_id, url = EXCLUDED.url, segredo_enc = EXCLUDED.segredo_enc, atualizado_em = now()`,
    [webhookId, url, encrypt({ segredo })],
  );
  cache = segredo;
}

// Devolve o que fez: 'criado', 'atualizado', 'ok' ou o motivo de não ter feito nada.
export async function garantirWebhook({ url = urlDoWebhook() } = {}) {
  if (!zernioConfigurada()) return { acao: 'sem_chave' };
  if (!url.startsWith('https://')) return { acao: 'sem_https', url };
  const salvo = await db.get('SELECT * FROM zernio_webhook WHERE id = 1');
  const remotos = await todosOsWebhooks();
  // Um webhook v1 no mesmo endereço (criado à mão no painel) é desligado: este endpoint só entende o formato v2.
  for (const w of remotos.filter((x) => x.url === url && x.payloadVersion !== 2 && x.isActive)) {
    await zernio.atualizarWebhook(w.id, { isActive: false });
    console.info('[zernio] webhook v1 no mesmo endereço foi desligado');
  }
  const v2 = remotos.filter((w) => w.payloadVersion === 2);
  const remoto = v2.find((w) => salvo && w.id === salvo.webhook_id) || v2.find((w) => w.url === url);
  const segredoManual = process.env.ZERNIO_WEBHOOK_SECRET || null;

  // Sem registro nosso (ou o webhook sumiu na Zernio): gera segredo novo e cria ou assume o webhook do mesmo endereço.
  if (!salvo || !remoto || remoto.id !== salvo.webhook_id) {
    const segredo = segredoManual || `whsec_${randomBytes(32).toString('base64')}`;
    const corpo = { name: NOME, url, events: EVENTOS, secret: segredo, isActive: true };
    const w = remoto ? await zernio.atualizarWebhook(remoto.id, corpo) : await zernio.criarWebhook(corpo);
    if (!w?.id) throw new Error('A Zernio não devolveu o webhook.');
    await gravar(w.id, url, segredo);
    console.info(`[zernio] webhook ${remoto ? 'assumido' : 'criado'} para ${url}`);
    return { acao: remoto ? 'atualizado' : 'criado', url };
  }
  // Já é nosso: acerta endereço, eventos e ativação se algo mudou (ex.: app mudou de endereço).
  const faltaEvento = EVENTOS.some((e) => !(remoto.events || []).includes(e));
  if (remoto.url !== url || faltaEvento || !remoto.isActive || !remoto.hasSecret) {
    const corpo = { url, events: [...new Set([...(remoto.events || []), ...EVENTOS])], isActive: true };
    if (!remoto.hasSecret) corpo.secret = segredoManual || (await segredoDoWebhook());
    await zernio.atualizarWebhook(remoto.id, corpo);
    await db.run('UPDATE zernio_webhook SET url = $1, atualizado_em = now() WHERE id = 1', [url]);
    console.info(`[zernio] webhook atualizado para ${url}`);
    return { acao: 'atualizado', url };
  }
  return { acao: 'ok', url };
}

export function iniciarWebhook() {
  if (process.env.NODE_ENV === 'test') return;
  garantirWebhook().catch((err) => console.error('[zernio] não foi possível cadastrar o webhook:', err.message));
}
