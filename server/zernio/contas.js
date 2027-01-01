// Instagram das empresas pela Zernio: um profile por empresa (externalId = penn_org_<id>), a conexão OAuth, as contas
// ligadas e a publicação. Regra de isolamento: ninguém de fora (tela ou gestor de IA) escolhe o accountId da Zernio.
// O servidor resolve empresa -> conta no banco, relê a conta na Zernio e confere o profile antes de qualquer chamada.
// Toda escrita termina relendo o resultado na Zernio (o post criado); o webhook fecha o status final.
import { randomUUID } from 'node:crypto';
import { db } from '../db.js';
import { audit } from '../audit.js';
import { saveIntegration, getIntegration } from '../connectors/index.js';
import { PUBLIC_URL } from '../connectors/http.js';
import { zernio, ZernioError, semSegredo } from './client.js';

export const PLATAFORMA = 'instagram';
const VALIDADE_CONEXAO_MIN = 30;
export const externalIdDaEmpresa = (orgId) => `penn_org_${orgId}`;
export const urlDeRetorno = () => `${PUBLIC_URL}/api/instagram/retorno`;

const erro = (message, status = 400, code = 'invalido') => new ZernioError(message, { status, code });

// ---------- Profile da empresa ----------

export async function perfilDaEmpresa(orgId) {
  const salvo = await db.get('SELECT * FROM zernio_perfis WHERE org_id = $1', [orgId]);
  if (salvo) return salvo.zernio_profile_id;
  const externalId = externalIdDaEmpresa(orgId);
  const org = await db.get('SELECT name FROM organizations WHERE id = $1', [orgId]);
  if (!org) throw erro('Empresa não encontrada.', 404, 'sem_empresa');
  // Procura antes de criar: um profile perdido (ex.: banco restaurado) é reaproveitado, nunca duplicado.
  const lista = await zernio.listarPerfis(externalId);
  let perfil = (lista?.data || []).find((p) => p.externalId === externalId);
  if (!perfil) perfil = await zernio.criarPerfil({ name: `${org.name} · PENN ${orgId}`.slice(0, 100), externalId });
  if (!perfil?.id || perfil.externalId !== externalId) throw erro('A Zernio devolveu um profile que não é desta empresa.', 502, 'perfil_divergente');
  await db.run('INSERT INTO zernio_perfis (org_id, zernio_profile_id, external_id) VALUES ($1, $2, $3) ON CONFLICT (org_id) DO NOTHING', [orgId, perfil.id, externalId]);
  return (await db.get('SELECT zernio_profile_id FROM zernio_perfis WHERE org_id = $1', [orgId])).zernio_profile_id;
}

// ---------- Contas ----------

// A conta só é gravada se o profile dela for o da empresa. Uma conta já ligada a outra empresa nunca muda de dono aqui.
async function gravarConta(orgId, profileId, a, { userId = null } = {}) {
  if (!a?.id || a.profileId !== profileId || a.platform !== PLATAFORMA) throw erro('A conta devolvida pela Zernio não pertence ao profile desta empresa.', 502, 'conta_divergente');
  const row = await db.get(
    `INSERT INTO zernio_contas (org_id, zernio_profile_id, zernio_account_id, platform, username, status, platform_status, is_enabled,
       needs_reconnection, token_expires_at, conectada_por, ativa, sincronizada_em)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true, now())
     ON CONFLICT (zernio_account_id) DO UPDATE SET username = EXCLUDED.username, status = EXCLUDED.status,
       platform_status = EXCLUDED.platform_status, is_enabled = EXCLUDED.is_enabled, needs_reconnection = EXCLUDED.needs_reconnection,
       token_expires_at = EXCLUDED.token_expires_at, ativa = true, sincronizada_em = now()
     WHERE zernio_contas.org_id = EXCLUDED.org_id
     RETURNING *`,
    [orgId, profileId, a.id, a.platform, a.username || '', a.status || 'connected', a.platformStatus || 'active', a.isEnabled !== false, Boolean(a.needsReconnection), a.tokenExpiresAt || null, userId],
  );
  if (!row) throw erro('Esta conta do Instagram já está ligada a outra empresa.', 409, 'conta_de_outra_empresa');
  return row;
}

export const contaView = (r) => ({
  id: r.id,
  plataforma: r.platform,
  usuario: r.username ? `@${r.username}` : '',
  status: r.status,
  situacaoNaPlataforma: r.platform_status,
  precisaReconectar: r.needs_reconnection || r.status === 'disconnected',
  podePublicar: podePublicar(r),
  tokenExpiraEm: r.token_expires_at,
  sincronizadaEm: r.sincronizada_em,
});

const podePublicar = (r) => r.ativa && r.status === 'connected' && r.is_enabled && !r.needs_reconnection && r.platform_status === 'active';

export const contasDaEmpresa = (orgId) => db.all('SELECT * FROM zernio_contas WHERE org_id = $1 AND platform = $2 AND ativa ORDER BY id', [orgId, PLATAFORMA]);

// Mantém a linha da tela de Integrações (provider 'instagram') em dia: é ela que libera a ferramenta para os gestores.
async function atualizarIntegracao(orgId, userId = null) {
  const contas = await contasDaEmpresa(orgId);
  const profileId = (await db.get('SELECT zernio_profile_id FROM zernio_perfis WHERE org_id = $1', [orgId]))?.zernio_profile_id;
  if (!contas.length) {
    await db.run("DELETE FROM integrations WHERE org_id = $1 AND provider = 'instagram' AND user_id IS NULL", [orgId]);
    return;
  }
  const rotulo = contas.map((c) => (c.username ? `@${c.username}` : 'conta sem nome')).join(', ');
  const atual = await getIntegration(orgId, PLATAFORMA);
  await saveIntegration(orgId, PLATAFORMA, { creds: { zernioProfileId: profileId }, accountLabel: rotulo, userId: userId ?? atual?.connected_by ?? null });
}

// Relê na Zernio todas as contas do profile da empresa. Conta que sumiu do profile deixa de valer aqui.
export async function sincronizarEmpresa(orgId) {
  const perfil = await db.get('SELECT zernio_profile_id FROM zernio_perfis WHERE org_id = $1', [orgId]);
  if (!perfil) return [];
  const profileId = perfil.zernio_profile_id;
  const vistas = [];
  let cursor;
  do {
    const page = await zernio.listarContas({ profileId, platform: PLATAFORMA, cursor });
    for (const a of page?.data || []) {
      if (a.profileId !== profileId) continue;
      vistas.push((await gravarConta(orgId, profileId, a)).zernio_account_id);
    }
    cursor = page?.pagination?.hasMore ? page.pagination.nextCursor : null;
  } while (cursor);
  await db.run(
    `UPDATE zernio_contas SET ativa = false, status = 'disconnected', sincronizada_em = now()
      WHERE org_id = $1 AND platform = $2 AND ativa AND NOT (zernio_account_id = ANY($3::text[]))`,
    [orgId, PLATAFORMA, vistas],
  );
  await atualizarIntegracao(orgId);
  return contasDaEmpresa(orgId);
}

// ---------- Conexão (OAuth do Instagram pela Zernio) ----------

// Como a pessoa entra: 'instagram' (Instagram Login, usa a conta aberta no navegador) ou 'facebook' (Facebook Login:
// escolhe qualquer conta do Instagram ligada às Páginas que ela administra).
export const LOGIN = { instagram: 'instagram_login', facebook: 'facebook_login' };
const loginDe = (metodo) => LOGIN[metodo] || LOGIN.instagram;

export async function iniciarConexao({ orgId, userId, returnOrigin, metodo = 'instagram' }) {
  const profileId = await perfilDaEmpresa(orgId);
  const login = await zernio.criarConexao({ profileId, platform: PLATAFORMA, redirectUrl: urlDeRetorno(), loginMethod: loginDe(metodo) });
  if (!login?.id || login.profileId !== profileId) throw erro('A Zernio abriu a conexão em outro profile. Nada foi ligado.', 502, 'perfil_divergente');
  const expira = Date.parse(login.expiresAt) || Date.now() + VALIDADE_CONEXAO_MIN * 60_000;
  await db.run(
    'INSERT INTO zernio_conexoes (org_id, user_id, connection_id, platform, status, return_origin, expira_em) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [orgId, userId, login.id, PLATAFORMA, login.status || 'awaiting_authorization', returnOrigin || PUBLIC_URL, new Date(expira)],
  );
  if (login.status === 'connected') {
    await concluirConexao(await db.get('SELECT * FROM zernio_conexoes WHERE connection_id = $1', [login.id]));
    return { conectado: true };
  }
  if (!login.authUrl) throw erro('A Zernio não devolveu o endereço de autorização.', 502, 'sem_auth_url');
  return { url: login.authUrl };
}

// Link de uso único para o dono da conta conectar no aparelho dele. A conta cai no profile da empresa e chega aqui
// pelo webhook account.connected (e pela releitura periódica), sempre conferida contra o profile.
export const VALIDADE_CONVITE_DIAS = 7;
export async function criarConvite({ orgId, userId, metodo = 'instagram' }) {
  const profileId = await perfilDaEmpresa(orgId);
  const c = await zernio.criarConvite({ profileId, platform: PLATAFORMA, loginMethod: loginDe(metodo), expiresInDays: VALIDADE_CONVITE_DIAS });
  if (!c?.inviteUrl || c.profileId !== profileId) throw erro('A Zernio criou o link em outro profile. Nada foi enviado.', 502, 'perfil_divergente');
  await audit({ orgId, actorType: 'pessoa', actorId: userId, action: 'gerou um link de conexão do Instagram', entity: 'integracao', after: { provider: 'instagram', login: loginDe(metodo), expiraEm: c.expiresAt } });
  return { url: c.inviteUrl, expiraEm: c.expiresAt };
}

// Lê a conexão na Zernio (nunca os parâmetros da URL de retorno) e grava as contas que ela ligou.
async function concluirConexao(row) {
  const profileId = await perfilDaEmpresa(row.org_id);
  const login = await zernio.lerConexao(row.connection_id);
  if (login?.id !== row.connection_id || login.profileId !== profileId) throw erro('Esta conexão não é do profile desta empresa.', 403, 'perfil_divergente');
  if (login.status !== 'connected') {
    await db.run('UPDATE zernio_conexoes SET status = $2 WHERE id = $1', [row.id, login.status || '']);
    const motivo = login.status === 'expired' ? 'A autorização expirou. Clique em Conectar de novo.' : semSegredo(login.error?.message) || 'O Instagram não confirmou a conexão.';
    throw erro(motivo, 400, `conexao_${login.status || 'falhou'}`);
  }
  const contas = [];
  for (const accountId of login.accountIds || []) contas.push(await gravarConta(row.org_id, profileId, await zernio.lerConta(accountId), { userId: row.user_id }));
  if (!contas.length) throw erro('O Instagram não devolveu nenhuma conta para ligar.', 400, 'sem_conta');
  // Só marca como concluída depois de gravar as contas: um retorno recusado pode ser tentado de novo.
  await db.run("UPDATE zernio_conexoes SET status = 'connected' WHERE id = $1", [row.id]);
  await atualizarIntegracao(row.org_id, row.user_id);
  await audit({
    orgId: row.org_id,
    actorType: 'pessoa',
    actorId: row.user_id,
    action: 'conectou o Instagram da empresa',
    entity: 'integracao',
    after: { provider: 'instagram', contas: contas.map((c) => `@${c.username}`) },
  });
  return contas;
}

// Retorno do navegador. Vale só para uma tentativa aberta por esta empresa; com sessão aberta, pela mesma pessoa.
export async function concluirRetorno(query, sessao = null) {
  const connectionId = String(query.connectionId || '');
  const row = connectionId ? await db.get('SELECT * FROM zernio_conexoes WHERE connection_id = $1', [connectionId]) : null;
  if (!row) throw erro('Pedido de conexão não encontrado. Clique em Conectar de novo.', 400, 'sem_tentativa');
  const voltar = row.return_origin || PUBLIC_URL;
  if (sessao && (sessao.orgId !== row.org_id || sessao.id !== row.user_id)) throw Object.assign(erro('Esta conexão foi aberta por outra pessoa.', 403, 'outra_pessoa'), { voltar });
  if (row.status === 'connected') return { voltar, contas: await contasDaEmpresa(row.org_id) };
  if (new Date(row.expira_em).getTime() < Date.now()) throw Object.assign(erro('O pedido de conexão expirou. Clique em Conectar de novo.', 400, 'expirada'), { voltar });
  if (query.error) {
    await db.run("UPDATE zernio_conexoes SET status = 'failed' WHERE id = $1", [row.id]);
    throw Object.assign(erro(`A conexão foi cancelada: ${semSegredo(query.error_message || query.error)}`, 400, 'cancelada'), { voltar });
  }
  // O navegador pode chegar duas vezes ao mesmo tempo: só um pedido conclui a conexão; o outro só volta para a tela.
  const reservado = await db.get("UPDATE zernio_conexoes SET status = 'concluindo' WHERE id = $1 AND status NOT IN ('connected', 'concluindo') RETURNING id", [row.id]);
  if (!reservado) return { voltar, contas: await contasDaEmpresa(row.org_id) };
  try {
    return { voltar, contas: await concluirConexao(row) };
  } catch (err) {
    await db.run("UPDATE zernio_conexoes SET status = 'awaiting_authorization' WHERE id = $1 AND status = 'concluindo'", [row.id]);
    throw Object.assign(err, { voltar });
  }
}

export async function desligarConta(orgId, contaId, userId) {
  const c = await db.get('UPDATE zernio_contas SET ativa = false WHERE id = $1 AND org_id = $2 AND ativa RETURNING *', [contaId, orgId]);
  if (!c) return null;
  await atualizarIntegracao(orgId);
  await audit({ orgId, actorType: 'pessoa', actorId: userId, action: 'desligou uma conta do Instagram', entity: 'zernio_conta', entityId: c.id, before: { usuario: `@${c.username}` } });
  return c;
}

export async function desligarTodas(orgId, userId) {
  const contas = await contasDaEmpresa(orgId);
  for (const c of contas) await desligarConta(orgId, c.id, userId);
  await db.run("DELETE FROM integrations WHERE org_id = $1 AND provider = 'instagram' AND user_id IS NULL", [orgId]);
  return contas.length;
}

// ---------- Publicação ----------

// Escolhe a conta da empresa. "conta" é o id interno ou o @usuário, sempre procurado só entre as contas desta empresa.
export async function resolverConta(orgId, conta) {
  const contas = await contasDaEmpresa(orgId);
  if (!contas.length) throw erro('A empresa ainda não conectou o Instagram. Peça para um administrador conectar em Integrações.', 409, 'sem_conta');
  const alvo = String(conta ?? '').trim().replace(/^@/, '').toLowerCase();
  let c;
  if (!alvo) {
    if (contas.length > 1) throw erro(`A empresa tem mais de uma conta do Instagram. Diga qual: ${contas.map((x) => `@${x.username}`).join(', ')}.`, 400, 'escolher_conta');
    [c] = contas;
  } else {
    c = contas.find((x) => String(x.id) === alvo || x.username.toLowerCase() === alvo);
  }
  if (!c) throw erro('Esta conta do Instagram não é da empresa.', 404, 'conta_nao_encontrada');
  // Relê na Zernio antes de usar: a conta ainda é do profile da empresa e pode publicar?
  const a = await zernio.lerConta(c.zernio_account_id);
  if (a?.id !== c.zernio_account_id) throw erro('A Zernio devolveu outra conta. Nada foi publicado.', 502, 'conta_divergente');
  const atual = await gravarConta(orgId, c.zernio_profile_id, a);
  if (!podePublicar(atual)) {
    throw erro(`A conta @${atual.username} precisa ser reconectada antes de publicar (situação: ${atual.status}${atual.needs_reconnection ? ', reconexão pedida' : ''}).`, 409, 'reconectar');
  }
  return atual;
}

const EXT_VIDEO = /\.(mp4|mov|m4v|webm)(\?|#|$)/i;
export function lerMidias(midias) {
  const lista = (Array.isArray(midias) ? midias : String(midias || '').split(/[\s,|]+/)).map((m) => (typeof m === 'string' ? { url: m } : m)).filter((m) => m?.url);
  if (!lista.length) throw erro('O Instagram exige pelo menos uma imagem ou vídeo (endereço público https).', 400, 'sem_midia');
  if (lista.length > 10) throw erro('O Instagram aceita até 10 mídias por post.', 400, 'midias_demais');
  return lista.map((m) => {
    let u;
    try {
      u = new URL(String(m.url));
    } catch {
      throw erro(`Endereço de mídia inválido: ${String(m.url).slice(0, 80)}`, 400, 'midia_invalida');
    }
    if (u.protocol !== 'https:') throw erro('A mídia precisa estar num endereço público https.', 400, 'midia_invalida');
    const tipo = m.tipo === 'video' || m.type === 'video' || EXT_VIDEO.test(u.pathname) ? 'video' : 'image';
    return { type: tipo, url: u.toString() };
  });
}

const STATUS_DA_PERNA = { pending: 'agendado', processing: 'publicando', uploading: 'publicando', published: 'publicado', failed: 'falhou', cancelled: 'cancelado' };

// Confere o post na Zernio: tem de ir para esta conta, e só para ela. Devolve o status da perna da conta.
export function conferirPost(post, conta) {
  const pernas = post?.platforms || [];
  const minha = pernas.find((p) => p.accountId === conta.zernio_account_id);
  if (!minha) return { ok: false, motivo: 'O post da Zernio não tem esta conta como destino.' };
  if (pernas.some((p) => p.accountId !== conta.zernio_account_id)) return { ok: false, motivo: 'O post da Zernio tem destinos que não são desta conta.' };
  return {
    ok: true,
    status: post.status === 'draft' ? 'rascunho' : STATUS_DA_PERNA[minha.status] || minha.status,
    url: minha.platformPostUrl || null,
    erro: minha.status === 'failed' ? semSegredo(minha.error?.message || minha.platformError?.message || 'O Instagram recusou o post.') : null,
  };
}

async function gravarConferencia(row, conferido) {
  return db.get(
    `UPDATE zernio_posts SET status = $2, url_publicada = COALESCE($3, url_publicada), erro = $4, verificado_em = now(), atualizado_em = now()
      WHERE id = $1 RETURNING *`,
    [row.id, conferido.ok ? conferido.status : 'divergente', conferido.url || null, conferido.ok ? conferido.erro : conferido.motivo],
  );
}

export const postView = (r, conta) => ({
  id: r.id,
  conta: conta ? `@${conta.username}` : undefined,
  status: r.status,
  agendadoPara: r.agendado_para,
  url: r.url_publicada,
  erro: r.erro,
  conferidoEm: r.verificado_em,
});

export async function publicar(orgId, { conta, legenda = '', midias, agendarPara = null, pedidoPor = null }) {
  const c = await resolverConta(orgId, conta);
  const mediaItems = lerMidias(midias);
  const texto = String(legenda || '').slice(0, 2200);
  let quando = null;
  if (agendarPara) {
    quando = new Date(agendarPara);
    if (Number.isNaN(quando.getTime())) throw erro('Data de agendamento inválida. Use o formato 2027-01-10T09:00:00-03:00.', 400, 'data_invalida');
  }
  const chave = randomUUID();
  const row = await db.get(
    'INSERT INTO zernio_posts (org_id, conta_id, idempotency_key, legenda, midias, agendado_para, pedido_por) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *',
    [orgId, c.id, chave, texto, JSON.stringify(mediaItems), quando, pedidoPor],
  );
  const body = { content: texto, mediaItems, platforms: [{ platform: PLATAFORMA, accountId: c.zernio_account_id }] };
  if (quando && quando.getTime() > Date.now()) body.scheduledFor = quando.toISOString();
  else body.publishNow = true;
  let criado;
  try {
    criado = await zernio.criarPost(body, chave);
  } catch (err) {
    await db.run("UPDATE zernio_posts SET status = 'falhou', erro = $2, atualizado_em = now() WHERE id = $1", [row.id, semSegredo(err.message)]);
    throw err;
  }
  if (!criado?.id) throw erro('A Zernio não devolveu o post criado.', 502, 'sem_post');
  await db.run('UPDATE zernio_posts SET zernio_post_id = $2, atualizado_em = now() WHERE id = $1', [row.id, criado.id]);
  // Quem envia não confere: o resultado vale o que a Zernio mostra ao reler o post.
  const lido = await zernio.lerPost(criado.id);
  const conferido = conferirPost(lido, c);
  const final = await gravarConferencia(row, conferido);
  await audit({ orgId, actorType: pedidoPor ? 'pessoa' : 'sistema', actorId: pedidoPor, action: 'enviou um post ao Instagram', entity: 'zernio_post', entityId: row.id, after: { conta: `@${c.username}`, status: final.status, agendadoPara: quando } });
  if (!conferido.ok) throw erro(`${conferido.motivo} O post ficou marcado como divergente (#${row.id}) para revisão.`, 502, 'post_divergente');
  return postView(final, c);
}

export async function conferirPostDaEmpresa(orgId, postId) {
  const row = await db.get('SELECT * FROM zernio_posts WHERE id = $1 AND org_id = $2', [postId, orgId]);
  if (!row) throw erro('Post não encontrado nesta empresa.', 404, 'post_nao_encontrado');
  const c = await db.get('SELECT * FROM zernio_contas WHERE id = $1 AND org_id = $2', [row.conta_id, orgId]);
  if (!row.zernio_post_id) return postView(row, c);
  const final = await gravarConferencia(row, conferirPost(await zernio.lerPost(row.zernio_post_id), c));
  return postView(final, c);
}

// ---------- Webhook ----------

// Um evento por id (retentativas e reenvios da Zernio não repetem o efeito). Devolve false se já foi processado.
export async function aplicarEvento(evento) {
  const id = String(evento?.id || '');
  const tipo = String(evento?.type || '');
  if (!id || !tipo) return false;
  const obj = evento.data?.object || {};
  let orgId = null;
  if (tipo.startsWith('account.')) orgId = (await db.get('SELECT org_id FROM zernio_contas WHERE zernio_account_id = $1', [obj.id]))?.org_id
    || (await db.get('SELECT org_id FROM zernio_perfis WHERE zernio_profile_id = $1', [obj.profileId]))?.org_id || null;
  if (tipo.startsWith('post.')) orgId = (await db.get('SELECT org_id FROM zernio_posts WHERE zernio_post_id = $1', [obj.id]))?.org_id || null;
  const novo = await db.get('INSERT INTO zernio_eventos (event_id, tipo, org_id) VALUES ($1, $2, $3) ON CONFLICT (event_id) DO NOTHING RETURNING event_id', [id, tipo, orgId]);
  if (!novo || !orgId) return Boolean(novo);

  if (tipo === 'account.disconnected') {
    await db.run("UPDATE zernio_contas SET needs_reconnection = true, status = 'disconnected', sincronizada_em = now() WHERE zernio_account_id = $1 AND org_id = $2", [obj.id, orgId]);
    await atualizarIntegracao(orgId);
  } else if (tipo.startsWith('account.') && obj.platform === PLATAFORMA) {
    // Relê a conta em vez de confiar no corpo do evento; grava só se o profile for o da empresa.
    const profileId = (await db.get('SELECT zernio_profile_id FROM zernio_perfis WHERE org_id = $1', [orgId]))?.zernio_profile_id;
    if (profileId) {
      const antes = await db.get('SELECT ativa FROM zernio_contas WHERE zernio_account_id = $1 AND org_id = $2', [obj.id, orgId]);
      const conta = await gravarConta(orgId, profileId, await zernio.lerConta(obj.id)).catch((err) => console.warn('[zernio] evento de conta ignorado:', err.code));
      await atualizarIntegracao(orgId);
      // Conta nova pelo link do dono (ou pelo painel da Zernio): fica registrada na auditoria.
      if (conta && !antes?.ativa) await audit({ orgId, actorType: 'sistema', actorLabel: 'Zernio (webhook)', action: 'conectou o Instagram da empresa', entity: 'integracao', after: { provider: 'instagram', contas: [`@${conta.username}`], via: 'link de conexão' } });
    }
  } else if (tipo === 'post.published' || tipo === 'post.failed' || tipo === 'post.partial') {
    const row = await db.get('SELECT * FROM zernio_posts WHERE zernio_post_id = $1 AND org_id = $2', [obj.id, orgId]);
    const c = row && (await db.get('SELECT * FROM zernio_contas WHERE id = $1 AND org_id = $2', [row.conta_id, orgId]));
    if (row && c) await gravarConferencia(row, conferirPost(await zernio.lerPost(obj.id), c));
  }
  return true;
}
