// Instagram pela Zernio (01/01/2027): profile por empresa, conexão OAuth conferida na Zernio, isolamento entre empresas
// (ninguém de fora escolhe o accountId), post conferido depois do envio, webhook assinado e sem efeito repetido,
// e o gestor de IA publicando só pelo gateway (aprovação e log). A chave da Zernio não aparece em resposta nem log.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { startPlatform } from './helpers.js';

const CHAVE = 'sk_test_zernio_123456';
const SEGREDO = `whsec_${Buffer.alloc(32, 9).toString('base64')}`;

// Zernio falsa (API v2): profiles, conexões, contas e posts em memória.
function zernioFalsa() {
  const z = { pedidos: [], convites: [], webhooks: {}, perfis: [], conexoes: {}, contas: {}, posts: {}, seq: 0, extraDestino: false };
  const id = (p) => `${p}${++z.seq}`;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : null;
      const url = new URL(req.url, 'http://z');
      const path = url.pathname.replace(/^\/v2/, '');
      z.pedidos.push({ method: req.method, path, auth: req.headers.authorization, idem: req.headers['idempotency-key'], body });
      const send = (status, data) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(data));
      };
      if (req.headers.authorization !== `Bearer ${CHAVE}`) return send(401, { error: { code: 'unauthorized', message: 'Invalid API key' } });
      let m;
      if (req.method === 'GET' && path === '/profiles') return send(200, { data: z.perfis.filter((p) => p.externalId === url.searchParams.get('externalId')), pagination: { hasMore: false } });
      if (req.method === 'POST' && path === '/profiles') {
        const p = { id: id('prof_'), name: body.name, externalId: body.externalId };
        z.perfis.push(p);
        return send(201, p);
      }
      if (req.method === 'POST' && path === '/connections') {
        const c = { id: id('conn_'), platform: body.platform, profileId: body.profileId, loginMethod: body.loginMethod, status: 'awaiting_authorization', accountIds: [], authUrl: 'https://www.instagram.com/oauth/authorize?client_id=x', redirectUrl: body.redirectUrl };
        z.conexoes[c.id] = c;
        return send(201, c);
      }
      if (req.method === 'POST' && path === '/connections/invites') {
        const c = { id: id('inv_'), platform: body.platform, profileId: body.profileId, loginMethod: body.loginMethod, status: 'pending', inviteUrl: `https://zernio.com/connect/invite/${z.seq}`, expiresAt: '2027-01-08T00:00:00.000Z' };
        z.convites.push(c);
        return send(201, c);
      }
      if (req.method === 'GET' && (m = path.match(/^\/connections\/(.+)$/))) return z.conexoes[m[1]] ? send(200, z.conexoes[m[1]]) : send(404, { error: { code: 'not_found', message: 'Not found' } });
      if (req.method === 'GET' && path === '/accounts') {
        const data = Object.values(z.contas).filter((a) => a.profileId === url.searchParams.get('profileId') && a.platform === url.searchParams.get('platform'));
        return send(200, { data, pagination: { hasMore: false, nextCursor: null } });
      }
      if (req.method === 'GET' && (m = path.match(/^\/accounts\/(.+)$/))) return z.contas[m[1]] ? send(200, z.contas[m[1]]) : send(404, { error: { code: 'not_found', message: 'Not found' } });
      if (req.method === 'POST' && path === '/posts') {
        const pernas = body.platforms.map((p) => ({ platform: p.platform, accountId: p.accountId, status: body.scheduledFor ? 'pending' : 'processing', platformPostUrl: null, error: null }));
        if (z.extraDestino) pernas.push({ platform: 'instagram', accountId: 'acc_intruso', status: 'pending' });
        const p = { id: id('post_'), status: body.scheduledFor ? 'scheduled' : 'publishing', content: body.content, mediaItems: body.mediaItems, platforms: pernas };
        z.posts[p.id] = p;
        return send(body.scheduledFor ? 201 : 202, p);
      }
      if (req.method === 'GET' && path === '/webhooks') return send(200, { data: Object.values(z.webhooks).map(({ secret, ...w }) => ({ ...w, hasSecret: Boolean(secret) })), pagination: { hasMore: false } });
      if (req.method === 'POST' && path === '/webhooks') {
        const w = { id: id('wh_'), payloadVersion: 2, isActive: true, ...body };
        z.webhooks[w.id] = w;
        const { secret, ...pub } = w;
        return send(201, { ...pub, hasSecret: Boolean(secret), secret });
      }
      if (req.method === 'PATCH' && (m = path.match(/^\/webhooks\/(.+)$/))) {
        Object.assign(z.webhooks[m[1]], body);
        const { secret, ...pub } = z.webhooks[m[1]];
        return send(200, { ...pub, hasSecret: Boolean(secret) });
      }
      if (req.method === 'GET' && (m = path.match(/^\/posts\/(.+)$/))) return z.posts[m[1]] ? send(200, z.posts[m[1]]) : send(404, { error: { code: 'not_found', message: 'Not found' } });
      send(404, { error: { code: 'not_found', message: `Sem rota ${req.method} ${path}` } });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ z, url: `http://127.0.0.1:${server.address().port}/v2`, stop: () => server.close() })));
}

// O usuário autoriza na Meta: a Zernio liga a conta ao profile da conexão.
function autorizar(z, connectionId, username, extra = {}) {
  const c = z.conexoes[connectionId];
  const acc = { id: `acc_${username}`, profileId: c.profileId, platform: 'instagram', username, status: 'connected', platformStatus: 'active', isEnabled: true, needsReconnection: false, tokenExpiresAt: '2027-03-01T00:00:00.000Z', ...extra };
  z.contas[acc.id] = acc;
  Object.assign(c, { status: 'connected', accountIds: [acc.id] });
  return acc;
}

const assinar = (corpo, { id = 'evt_1', ts = Math.floor(Date.now() / 1000), segredo = SEGREDO } = {}) => {
  const chave = Buffer.from(segredo.replace(/^whsec_/, ''), 'base64');
  return { 'webhook-id': id, 'webhook-timestamp': String(ts), 'webhook-signature': `v1,${createHmac('sha256', chave).update(`${id}.${ts}.${corpo}`).digest('base64')}` };
};

describe('Instagram pela Zernio', () => {
  let P;
  let Z;
  let ana;
  let beto;
  let orgA;
  let orgB;
  let anaId;
  const logs = [];
  const origLog = { info: console.info, warn: console.warn, error: console.error };

  before(async () => {
    Z = await zernioFalsa();
    process.env.ZERNIO_API_URL = Z.url;
    process.env.ZERNIO_API_KEY = CHAVE;
    process.env.ZERNIO_WEBHOOK_SECRET = SEGREDO;
    for (const k of ['info', 'warn', 'error']) {
      console[k] = (...a) => {
        logs.push(a.map(String).join(' '));
        origLog[k](...a);
      };
    }
    P = await startPlatform();
    ana = P.client();
    assert.equal((await ana.post('/api/auth/signup', { name: 'Ana Acme', company: 'Acme Loja', email: 'ana@acme.test', password: 'senhaforte1' })).status, 201);
    beto = P.client();
    assert.equal((await beto.post('/api/auth/signup', { name: 'Beto Willow', company: 'Willow Café', email: 'beto@willow.test', password: 'senhaforte1' })).status, 201);
    ({ org_id: orgA, id: anaId } = await P.db.get("SELECT id, org_id FROM users WHERE email = 'ana@acme.test'"));
    ({ org_id: orgB } = await P.db.get("SELECT org_id FROM users WHERE email = 'beto@willow.test'"));
  });
  after(async () => {
    Object.assign(console, origLog);
    await P.stop();
    Z.stop();
  });

  const conectar = async (cliente) => {
    const r = await cliente.post('/api/integrations/instagram/oauth');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.url, /^https:\/\/www\.instagram\.com\/oauth/);
    return Object.values(Z.z.conexoes).at(-1);
  };

  it('sem a chave da Zernio no servidor, o Instagram não conecta', async () => {
    delete process.env.ZERNIO_API_KEY;
    const lista = (await ana.get('/api/integrations')).body.providers.find((p) => p.id === 'instagram');
    assert.equal(lista.platformReady, false);
    assert.equal((await ana.post('/api/integrations/instagram/oauth')).status, 409);
    process.env.ZERNIO_API_KEY = CHAVE;
  });

  it('conecta: um profile por empresa e a conta gravada a partir da Zernio, não da URL de retorno', async () => {
    const conn = await conectar(ana);
    const perfil = Z.z.perfis.find((p) => p.externalId === `penn_org_${orgA}`);
    assert.ok(perfil, 'profile com externalId da empresa');
    assert.equal(conn.profileId, perfil.id);
    assert.equal(conn.redirectUrl, 'http://plataforma.test/api/instagram/retorno');
    autorizar(Z.z, conn.id, 'acme_shop');
    // A URL traz um accountId falso: é ignorado; vale o que a Zernio diz da conexão.
    const r = await ana.get(`/api/instagram/retorno?connectionId=${conn.id}&connected=instagram&accountId=acc_falso&username=hacker`);
    assert.equal(r.status, 302);
    assert.match(r.headers.location, /\/app\/integracoes\?conectado=instagram$/);
    const contas = await P.db.all('SELECT * FROM zernio_contas WHERE org_id = $1', [orgA]);
    assert.deepEqual(contas.map((c) => [c.zernio_account_id, c.username, c.zernio_profile_id]), [['acc_acme_shop', 'acme_shop', perfil.id]]);
    assert.equal(String(contas[0].token_expires_at.toISOString()), '2027-03-01T00:00:00.000Z');
    // Retorno repetido ao mesmo tempo (o navegador às vezes chega duas vezes): conclui uma vez só.
    const conn1 = await conectar(ana);
    autorizar(Z.z, conn1.id, 'acme_shop');
    const duplos = await Promise.all([1, 2].map(() => ana.get(`/api/instagram/retorno?connectionId=${conn1.id}`)));
    assert.ok(duplos.every((d) => /conectado=instagram/.test(d.headers.location)));
    assert.equal((await P.db.get("SELECT count(*)::int AS n FROM audit_log WHERE org_id = $1 AND action = 'conectou o Instagram da empresa'", [orgA])).n, 2, 'uma auditoria por conexão, não por retorno');
    const card = (await ana.get('/api/integrations')).body.providers.find((p) => p.id === 'instagram');
    assert.equal(card.connected, true);
    assert.equal(card.accountLabel, '@acme_shop');
    // Segunda conexão reaproveita o profile (procura pelo externalId antes de criar).
    await conectar(ana);
    assert.equal(Z.z.perfis.filter((p) => p.externalId === `penn_org_${orgA}`).length, 1);
    // A API nunca devolve o id da Zernio para o navegador.
    const lista = (await ana.get('/api/instagram/contas')).body;
    assert.equal(lista.contas[0].usuario, '@acme_shop');
    assert.ok(!JSON.stringify(lista).includes('acc_acme_shop'));
  });

  it('retorno de conexão desconhecida, de outra pessoa ou cancelado não grava nada', async () => {
    const r1 = await ana.get('/api/instagram/retorno?connectionId=conn_inexistente');
    assert.match(decodeURIComponent(r1.headers.location).replace(/\+/g, ' '), /erro=Pedido de conexão não encontrado/);

    const conn = await conectar(ana);
    autorizar(Z.z, conn.id, 'acme_segunda');
    const r2 = await beto.get(`/api/instagram/retorno?connectionId=${conn.id}`);
    assert.match(decodeURIComponent(r2.headers.location).replace(/\+/g, ' '), /aberta por outra pessoa/);
    assert.equal((await P.db.get("SELECT count(*)::int AS n FROM zernio_contas WHERE username = 'acme_segunda'")).n, 0);

    const conn2 = await conectar(beto);
    const r3 = await beto.get(`/api/instagram/retorno?connectionId=${conn2.id}&error=oauth_denied&error_message=User%20denied`);
    assert.match(decodeURIComponent(r3.headers.location).replace(/\+/g, ' '), /A conexão foi cancelada: User denied/);
    assert.equal((await P.db.get('SELECT count(*)::int AS n FROM zernio_contas WHERE org_id = $1', [orgB])).n, 0);
  });

  it('conta de outro profile nunca entra na empresa, e uma empresa não enxerga nem usa a conta da outra', async () => {
    const conn = await conectar(beto);
    const acc = autorizar(Z.z, conn.id, 'willow_cafe');
    // A Zernio devolve a conta com o profile da Acme: recusada.
    acc.profileId = Z.z.perfis.find((p) => p.externalId === `penn_org_${orgA}`).id;
    const r = await beto.get(`/api/instagram/retorno?connectionId=${conn.id}`);
    assert.match(decodeURIComponent(r.headers.location).replace(/\+/g, ' '), /não pertence ao profile desta empresa/);
    assert.equal((await P.db.get('SELECT count(*)::int AS n FROM zernio_contas WHERE org_id = $1', [orgB])).n, 0);

    acc.profileId = conn.profileId;
    assert.match((await beto.get(`/api/instagram/retorno?connectionId=${conn.id}`)).headers.location, /conectado=instagram/);
    const contaA = await P.db.get('SELECT id FROM zernio_contas WHERE org_id = $1', [orgA]);
    assert.deepEqual((await beto.get('/api/instagram/contas')).body.contas.map((c) => c.usuario), ['@willow_cafe']);
    assert.equal((await beto.del(`/api/instagram/contas/${contaA.id}`)).status, 404);
    const tentativa = await beto.post('/api/instagram/posts', { contaId: contaA.id, legenda: 'Oi', midias: ['https://cdn.test/a.jpg'] });
    assert.equal(tentativa.status, 404);
    assert.match(tentativa.body.error, /não é da empresa/);
    const porNome = await beto.post('/api/instagram/posts', { conta: '@acme_shop', legenda: 'Oi', midias: ['https://cdn.test/a.jpg'] });
    assert.equal(porNome.status, 404, 'o @ da outra empresa também não vale');
    assert.ok(!Z.z.pedidos.some((p) => p.method === 'POST' && p.path === '/posts'), 'nada foi enviado à Zernio');
  });

  it('publica com Idempotency-Key, só para a conta da empresa, e confere o post depois do envio', async () => {
    assert.equal((await ana.post('/api/instagram/posts', { legenda: 'Sem mídia', midias: [] })).status, 400);
    assert.equal((await ana.post('/api/instagram/posts', { legenda: 'Inseguro', midias: ['http://cdn.test/a.jpg'] })).status, 400);
    const quando = new Date(Date.now() + 86_400_000).toISOString();
    const r = await ana.post('/api/instagram/posts', { legenda: 'Lançamento #acme', midias: ['https://cdn.test/a.jpg', 'https://cdn.test/b.mp4'], agendarPara: quando });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.post.status, 'agendado');
    assert.equal(r.body.post.conta, '@acme_shop');
    const envio = Z.z.pedidos.find((p) => p.method === 'POST' && p.path === '/posts');
    assert.ok(envio.idem, 'Idempotency-Key enviada');
    assert.deepEqual(envio.body.platforms, [{ platform: 'instagram', accountId: 'acc_acme_shop' }]);
    assert.deepEqual(envio.body.mediaItems.map((m) => m.type), ['image', 'video']);
    assert.equal(envio.body.scheduledFor, quando);
    const i = Z.z.pedidos.indexOf(envio);
    assert.ok(Z.z.pedidos.slice(i + 1).some((p) => p.method === 'GET' && p.path.startsWith('/posts/')), 'o post foi relido depois do envio');
    const row = await P.db.get('SELECT * FROM zernio_posts WHERE id = $1', [r.body.post.id]);
    assert.ok(row.verificado_em);
    assert.equal(row.org_id, orgA);
  });

  it('post com destino a mais na Zernio fica marcado como divergente; conta a reconectar não publica', async () => {
    Z.z.extraDestino = true;
    const r = await ana.post('/api/instagram/posts', { legenda: 'Teste', midias: ['https://cdn.test/c.jpg'] });
    Z.z.extraDestino = false;
    assert.equal(r.status, 502);
    assert.match(r.body.error, /destinos que não são desta conta/);
    assert.equal((await P.db.get('SELECT status FROM zernio_posts ORDER BY id DESC LIMIT 1')).status, 'divergente');

    Z.z.contas.acc_acme_shop.needsReconnection = true;
    const antes = Z.z.pedidos.filter((p) => p.path === '/posts').length;
    const r2 = await ana.post('/api/instagram/posts', { legenda: 'Teste', midias: ['https://cdn.test/d.jpg'] });
    assert.equal(r2.status, 409);
    assert.match(r2.body.error, /precisa ser reconectada/);
    assert.equal(Z.z.pedidos.filter((p) => p.path === '/posts').length, antes, 'nada foi enviado');
    Z.z.contas.acc_acme_shop.needsReconnection = false;
  });

  it('webhook: assinatura obrigatória, evento processado uma vez, conta desconectada pede reconexão', async () => {
    const post = await P.db.get("SELECT * FROM zernio_posts WHERE org_id = $1 AND status = 'agendado' LIMIT 1", [orgA]);
    const zp = Z.z.posts[post.zernio_post_id];
    Object.assign(zp, { status: 'published' });
    Object.assign(zp.platforms[0], { status: 'published', platformPostUrl: 'https://www.instagram.com/p/ABC/' });
    const corpo = JSON.stringify({ id: 'evt_pub', type: 'post.published', apiVersion: 2, data: { object: { id: zp.id, type: 'post', status: 'published', platforms: zp.platforms } } });
    const enviar = (headers, body = corpo) =>
      new Promise((resolve) => {
        const req = http.request({ host: '127.0.0.1', port: P.port, path: '/api/webhooks/zernio', method: 'POST', headers: { Host: 'plataforma.test', 'Content-Type': 'application/json', ...headers } }, (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        });
        req.end(body);
      });
    assert.equal(await enviar(assinar(corpo, { id: 'evt_pub', segredo: 'whsec_' + Buffer.alloc(32, 1).toString('base64') })), 400, 'segredo errado');
    assert.equal(await enviar(assinar(corpo, { id: 'evt_pub', ts: Math.floor(Date.now() / 1000) - 900 })), 400, 'assinatura velha');
    assert.equal(await enviar(assinar(corpo, { id: 'evt_pub' })), 200);
    assert.equal(await enviar(assinar(corpo, { id: 'evt_pub' })), 200, 'reenvio aceito');
    await P.drainJobs();
    const final = await P.db.get('SELECT status, url_publicada FROM zernio_posts WHERE id = $1', [post.id]);
    assert.deepEqual([final.status, final.url_publicada], ['publicado', 'https://www.instagram.com/p/ABC/']);
    assert.equal((await P.db.get("SELECT count(*)::int AS n FROM zernio_eventos WHERE event_id = 'evt_pub'")).n, 1);

    const desc = JSON.stringify({ id: 'evt_desc', type: 'account.disconnected', apiVersion: 2, data: { object: { id: 'acc_acme_shop', type: 'account', profileId: 'x', platform: 'instagram' } } });
    assert.equal(await enviar(assinar(desc, { id: 'evt_desc' }), desc), 200);
    await P.drainJobs();
    const card = (await ana.get('/api/integrations')).body.providers.find((p) => p.id === 'instagram');
    assert.equal(card.reconectar, true);
    assert.match(card.note, /Reconecte @acme_shop/);
    // Evento de uma conta que não é de nenhuma empresa não muda nada.
    const alheio = JSON.stringify({ id: 'evt_alheio', type: 'account.disconnected', apiVersion: 2, data: { object: { id: 'acc_willow_cafe_x', type: 'account' } } });
    assert.equal(await enviar(assinar(alheio, { id: 'evt_alheio' }), alheio), 200);
    await P.drainJobs();
    assert.equal((await P.db.get("SELECT needs_reconnection FROM zernio_contas WHERE username = 'willow_cafe'")).needs_reconnection, false);
    // A sincronização relê a conta na Zernio e limpa o pedido de reconexão.
    assert.equal((await ana.post('/api/instagram/sincronizar')).status, 200);
    assert.equal((await ana.get('/api/integrations')).body.providers.find((p) => p.id === 'instagram').reconectar, undefined);
  });

  it('conecta qualquer conta: pelo Facebook (escolha entre as Páginas) ou por um link para o dono da conta', async () => {
    const pelaFace = await ana.post('/api/integrations/instagram/oauth', { metodo: 'facebook' });
    assert.equal(pelaFace.status, 200);
    assert.equal(Object.values(Z.z.conexoes).at(-1).loginMethod, 'facebook_login');
    assert.equal((await ana.post('/api/integrations/instagram/oauth', { metodo: 'qualquer' })).status, 200);
    assert.equal(Object.values(Z.z.conexoes).at(-1).loginMethod, 'instagram_login', 'valor desconhecido cai no padrão');

    const link = await ana.post('/api/instagram/convites', { metodo: 'facebook' });
    assert.equal(link.status, 201, JSON.stringify(link.body));
    assert.match(link.body.url, /^https:\/\/zernio\.com\/connect\/invite\//);
    const convite = Z.z.convites.at(-1);
    const perfilA = Z.z.perfis.find((p) => p.externalId === `penn_org_${orgA}`).id;
    assert.deepEqual([convite.profileId, convite.loginMethod], [perfilA, 'facebook_login']);
    assert.equal((await P.db.get("SELECT count(*)::int AS n FROM audit_log WHERE org_id = $1 AND action = 'gerou um link de conexão do Instagram'", [orgA])).n, 1);

    // O dono autoriza pelo link: a conta cai no profile da Acme e chega pelo webhook account.connected.
    Z.z.contas.acc_cliente_x = { id: 'acc_cliente_x', profileId: perfilA, platform: 'instagram', username: 'cliente_x', status: 'connected', platformStatus: 'active', isEnabled: true, needsReconnection: false, tokenExpiresAt: null };
    const { aplicarEvento } = await import('../server/zernio/contas.js');
    await aplicarEvento({ id: 'evt_link', type: 'account.connected', data: { object: { id: 'acc_cliente_x', type: 'account', profileId: perfilA, platform: 'instagram', username: 'cliente_x' } } });
    const nova = await P.db.get("SELECT org_id FROM zernio_contas WHERE zernio_account_id = 'acc_cliente_x'");
    assert.equal(nova.org_id, orgA);
    assert.ok((await ana.get('/api/instagram/contas')).body.contas.some((c) => c.usuario === '@cliente_x'));
    assert.ok(!(await beto.get('/api/instagram/contas')).body.contas.some((c) => c.usuario === '@cliente_x'), 'não aparece na outra empresa');
    assert.equal((await P.db.get("SELECT count(*)::int AS n FROM audit_log WHERE org_id = $1 AND actor_label = 'Zernio (webhook)'", [orgA])).n, 1);
    // Colaborador sem a função de integrações não gera link.
    assert.equal((await P.client().post('/api/instagram/convites', {})).status, 401);
  });

  it('o servidor cadastra o próprio webhook na Zernio, guarda o segredo criptografado e segue o endereço do app', async () => {
    const { garantirWebhook } = await import('../server/zernio/webhook.js');
    delete process.env.ZERNIO_WEBHOOK_SECRET;
    try {
      // Um webhook v1 feito à mão no painel, no mesmo endereço, é desligado.
      Z.z.webhooks.wh_v1 = { id: 'wh_v1', url: 'https://app.penn.test/api/webhooks/zernio', events: ['post.published'], isActive: true, payloadVersion: 1 };
      assert.deepEqual(await garantirWebhook({ url: 'http://sem-https.test/api/webhooks/zernio' }), { acao: 'sem_https', url: 'http://sem-https.test/api/webhooks/zernio' });
      assert.equal((await garantirWebhook({ url: 'https://app.penn.test/api/webhooks/zernio' })).acao, 'criado');
      assert.equal(Z.z.webhooks.wh_v1.isActive, false);
      const criado = Object.values(Z.z.webhooks).find((w) => w.payloadVersion === 2);
      assert.deepEqual(criado.events, ['post.published', 'post.failed', 'post.partial', 'account.connected', 'account.disconnected']);
      assert.match(criado.secret, /^whsec_/);
      const salvo = await P.db.get('SELECT * FROM zernio_webhook WHERE id = 1');
      assert.ok(!salvo.segredo_enc.includes(criado.secret), 'segredo guardado criptografado');
      assert.equal((await garantirWebhook({ url: 'https://app.penn.test/api/webhooks/zernio' })).acao, 'ok', 'sem mudança, nada é chamado');
      // App mudou de endereço: o mesmo webhook passa para o novo, com o mesmo segredo.
      assert.equal((await garantirWebhook({ url: 'https://pennapp.test/api/webhooks/zernio' })).acao, 'atualizado');
      assert.equal(Object.values(Z.z.webhooks).filter((w) => w.payloadVersion === 2).length, 1);
      assert.equal(criado.url, 'https://pennapp.test/api/webhooks/zernio');
      // O evento assinado com o segredo guardado é aceito; com o antigo do ambiente, não.
      const corpo = JSON.stringify({ id: 'evt_teste', type: 'webhook.test', apiVersion: 2, data: { object: {} } });
      const enviar = (headers) =>
        new Promise((resolve) => {
          const req = http.request({ host: '127.0.0.1', port: P.port, path: '/api/webhooks/zernio', method: 'POST', headers: { Host: 'plataforma.test', 'Content-Type': 'application/json', ...headers } }, (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode));
          });
          req.end(corpo);
        });
      assert.equal(await enviar(assinar(corpo, { id: 'evt_teste', segredo: criado.secret })), 200);
      assert.equal(await enviar(assinar(corpo, { id: 'evt_teste' })), 400);
      assert.equal((await ana.post('/api/plataforma/zernio/webhook')).status, 403, 'só a equipe da plataforma');
    } finally {
      process.env.ZERNIO_WEBHOOK_SECRET = SEGREDO;
    }
  });

  it('o gestor de IA publica só pelo gateway, sem escolher o accountId, e o pedido espera aprovação', async () => {
    const ag = await ana.post('/api/agents', { name: 'Gerente de Marketing', area: 'Marketing', roleDescription: 'Cuida das redes sociais.' });
    assert.equal(ag.status, 201, JSON.stringify(ag.body));
    const agentId = ag.body.agent.id;
    await P.db.run("INSERT INTO agent_tools (agent_id, action_id, mode) VALUES ($1, 'instagram_publicar', 'auto')", [agentId]);
    const schema = () => P.fakes.claude.requests.at(-2).tools.find((t) => t.name === 'instagram_publicar');
    const antes = Z.z.pedidos.filter((p) => p.path === '/posts').length;
    P.fakes.claude.queue.push(
      { content: [{ type: 'tool_use', id: 'toolu_ig1', name: 'instagram_publicar', input: { conta: '@acme_shop', legenda: 'Promoção de verão', midias: 'https://cdn.test/verao.jpg' } }], stop_reason: 'tool_use' },
      { content: [{ type: 'text', text: 'Pedido registrado para aprovação.' }], stop_reason: 'end_turn' },
    );
    assert.equal((await ana.post(`/api/agents/${agentId}/chat`, { message: 'Publique a promoção de verão' })).status, 200);
    assert.ok(!('accountId' in schema().input_schema.properties), 'a ferramenta não tem campo de accountId');
    const run = await P.db.get("SELECT * FROM action_runs WHERE org_id = $1 AND action_id = 'instagram_publicar' ORDER BY id DESC LIMIT 1", [orgA]);
    assert.equal(run.status, 'pendente', 'escrita em "auto" sem limite escrito vai para a fila');
    assert.equal(Z.z.pedidos.filter((p) => p.path === '/posts').length, antes, 'nada foi enviado antes da aprovação');
    const dec = await ana.post(`/api/approvals/${run.id}`, { approve: true });
    assert.equal(dec.status, 200);
    assert.equal(dec.body.status, 'executada', JSON.stringify(dec.body));
    assert.equal(dec.body.result.status, 'publicando');
    assert.deepEqual(Z.z.pedidos.filter((p) => p.path === '/posts').at(-1).body.platforms, [{ platform: 'instagram', accountId: 'acc_acme_shop' }]);
    const log = await P.db.all("SELECT action FROM audit_log WHERE org_id = $1 AND action IN ('acao_preparada', 'enviou um post ao Instagram')", [orgA]);
    assert.ok(log.some((l) => l.action === 'acao_preparada') && log.some((l) => l.action === 'enviou um post ao Instagram'));
    void anaId;
  });

  it('a chave da Zernio não aparece em nenhum log nem resposta', async () => {
    assert.ok(Z.z.pedidos.every((p) => p.auth === `Bearer ${CHAVE}`), 'toda chamada leva a chave no cabeçalho');
    assert.ok(logs.some((l) => l.includes('[zernio] POST /posts')), 'há log das chamadas');
    assert.ok(!logs.some((l) => l.includes(CHAVE) || l.includes(SEGREDO)), 'nenhum log traz a chave ou o segredo');
    const telas = JSON.stringify([(await ana.get('/api/integrations')).body, (await ana.get('/api/instagram/contas')).body, (await ana.get('/api/instagram/posts')).body]);
    assert.ok(!telas.includes(CHAVE));
  });
});
