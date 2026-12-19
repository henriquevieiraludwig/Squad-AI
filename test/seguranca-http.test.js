// Auditoria de segurança (19/12/2026), bloco 1: cabeçalhos, HTTPS, CSRF, limite de requisições, senhas,
// troca de senha, eventos de segurança, logs sem dado pessoal e duas etapas no console.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import { startPlatform } from './helpers.js';
import { contentSecurityPolicy, inlineScriptHashes, httpsOnly, limparEventoSentry, aoEventoSeguranca } from '../server/security.js';
import { hashPassword, verifyPassword, verifyDummy, needsRehash, falta2faAdmin, PASSWORD_MAX } from '../server/auth.js';
import { mascararEmail } from '../server/email.js';

const resFalso = () => {
  const r = { statusCode: 200, headers: {}, body: null, redirectTo: null };
  r.status = (c) => ((r.statusCode = c), r);
  r.json = (b) => ((r.body = b), r);
  r.redirect = (c, u) => ((r.statusCode = c), (r.redirectTo = u), r);
  return r;
};

describe('Segurança: funções', () => {
  it('CSP permite só os scripts próprios e o hash do script inline', () => {
    const dir = mkdtempSync(join(tmpdir(), 'csp-'));
    const corpo = "document.documentElement.dataset.theme='dark';";
    writeFileSync(join(dir, 'index.html'), `<html><head><script>${corpo}</script><script type="module" src="/a.js"></script></head></html>`);
    const hashes = inlineScriptHashes(join(dir, 'index.html'));
    assert.deepEqual(hashes, [`'sha256-${createHash('sha256').update(corpo).digest('base64')}'`], 'só o inline, sem o de src');
    const csp = contentSecurityPolicy(hashes);
    assert.match(csp, new RegExp(`script-src 'self' ${hashes[0].replace(/[+/]/g, '\\$&')}`));
    assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/, 'script inline arbitrário continua bloqueado');
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.deepEqual(inlineScriptHashes(join(dir, 'nao-existe.html')), []);
  });

  it('em produção, http vira https (GET redireciona; POST é recusado); health fica livre', () => {
    const antes = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const get = resFalso();
      httpsOnly({ secure: false, path: '/x', method: 'GET', originalUrl: '/x?a=1', get: () => 'app.exemplo.com' }, get, () => assert.fail('não devia passar'));
      assert.equal(get.statusCode, 301);
      assert.equal(get.redirectTo, 'https://app.exemplo.com/x?a=1');
      const post = resFalso();
      httpsOnly({ secure: false, path: '/api/x', method: 'POST', get: () => 'app.exemplo.com' }, post, () => assert.fail('não devia passar'));
      assert.equal(post.statusCode, 400);
      let passou = 0;
      httpsOnly({ secure: true, path: '/x', method: 'POST' }, resFalso(), () => passou++);
      httpsOnly({ secure: false, path: '/api/health', method: 'GET' }, resFalso(), () => passou++);
      assert.equal(passou, 2);
    } finally {
      process.env.NODE_ENV = antes;
    }
  });

  it('senha: formato versionado, custo atual, refaz o formato antigo e limita o tamanho', async () => {
    const h = await hashPassword('senhaforte1');
    assert.match(h, /^scrypt2\$16384\$8\$5\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.equal(await verifyPassword('senhaforte1', h), true);
    assert.equal(await verifyPassword('senhaforte2', h), false);
    assert.equal(needsRehash(h), false);

    const sal = randomBytes(16);
    const antigo = `scrypt$${sal.toString('hex')}$${scryptSync('senhaforte1', sal, 64).toString('hex')}`;
    assert.equal(await verifyPassword('senhaforte1', antigo), true, 'formato antigo ainda confere');
    assert.equal(needsRehash(antigo), true);

    assert.equal(await verifyPassword('x', 'lixo'), false);
    assert.equal(await verifyPassword('x', 'scrypt2$99999999$8$5$aa$bb'), false, 'custo absurdo não é aceito');
    assert.equal(await verifyDummy('qualquer'), false);
    assert.equal(PASSWORD_MAX, 128);
  });

  it('logs: e-mail mascarado e evento do Sentry sem cookie, corpo, query com token ou e-mail', () => {
    assert.equal(mascararEmail('marina@cantina.com'), 'm***@cantina.com');
    assert.equal(mascararEmail('sem-arroba'), '***');
    const ev = limparEventoSentry({
      request: {
        url: 'https://app.test/redefinir?token=abc123',
        query_string: 'token=abc123',
        cookies: { penn_session: 'x' },
        data: { password: 'senha' },
        headers: { cookie: 'penn_session=x', authorization: 'Bearer y', 'x-hub-signature': 'z', 'user-agent': 'ua' },
      },
      user: { id: 7, email: 'ana@a.com', ip_address: '1.2.3.4' },
      message: 'falhou para ana@a.com com token=abc123',
      exception: { values: [{ value: 'erro password=segredo' }] },
    });
    const txt = JSON.stringify(ev);
    for (const proibido of ['abc123', 'penn_session', 'Bearer', 'ana@a.com', '1.2.3.4', 'segredo', '"senha"']) assert.ok(!txt.includes(proibido), `vazou ${proibido}`);
    assert.equal(ev.request.headers['user-agent'], 'ua');
    assert.deepEqual(ev.user, { id: 7 });
  });

  it('console do parceiro/plataforma exige duas etapas com EXIGIR_2FA=1', () => {
    process.env.EXIGIR_2FA = '1';
    try {
      const r = resFalso();
      assert.equal(falta2faAdmin({ user: { twoFactor: { enabled: false } } }, r), true);
      assert.equal(r.statusCode, 403);
      assert.equal(r.body.code, '2fa_obrigatorio');
      assert.equal(falta2faAdmin({ user: { twoFactor: { enabled: true } } }, resFalso()), false);
    } finally {
      delete process.env.EXIGIR_2FA;
    }
    assert.equal(falta2faAdmin({ user: { twoFactor: { enabled: false } } }, resFalso()), false, 'sem a regra ligada, não bloqueia');
  });
});

describe('Segurança: API', () => {
  let P;
  before(async () => {
    P = await startPlatform();
  });
  after(async () => {
    await P.stop();
  });

  // Requisição com cabeçalhos livres (Origin, Sec-Fetch-Site, Cookie).
  const pedir = (method, path, body, headers = {}) =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? '' : JSON.stringify(body);
      const req = http.request(
        { host: '127.0.0.1', port: P.port, path, method, headers: { Host: 'plataforma.test', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), ...headers } },
        (r) => {
          let data = '';
          r.on('data', (c) => (data += c));
          r.on('end', () => {
            let body = null;
            try {
              body = data ? JSON.parse(data) : null;
            } catch {
              body = { texto: data };
            }
            resolve({ status: r.statusCode, headers: r.headers, body });
          });
        },
      );
      req.on('error', reject);
      req.end(payload);
    });

  it('cabeçalhos de segurança em toda resposta e no-store na API', async () => {
    const r = await pedir('GET', '/api/auth/me');
    assert.equal(r.status, 200);
    assert.match(r.headers['content-security-policy'], /default-src 'self'/);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(r.headers['cross-origin-opener-policy'], 'same-origin');
    assert.match(r.headers['permissions-policy'], /camera=\(\)/);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(r.headers['x-powered-by'], undefined);
    assert.equal(r.headers['strict-transport-security'], undefined, 'HSTS só em produção');
  });

  it('CSRF: recusa POST de outro site e aceita o da própria plataforma; webhooks ficam de fora', async () => {
    const corpo = { email: 'ninguem@x.com', password: 'senhaforte1' };
    assert.equal((await pedir('POST', '/api/auth/login', corpo, { Origin: 'https://malicioso.example' })).status, 403);
    assert.equal((await pedir('POST', '/api/auth/login', corpo, { Origin: 'null' })).status, 403);
    assert.equal((await pedir('POST', '/api/auth/login', corpo, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await pedir('POST', '/api/auth/login', corpo, { Origin: 'http://plataforma.test', 'Sec-Fetch-Site': 'same-origin' })).status, 401, 'passa pelo filtro e cai na senha');
    assert.equal((await pedir('GET', '/api/auth/me', undefined, { Origin: 'https://malicioso.example' })).status, 200, 'leitura não muda estado');
    const wh = await pedir('POST', '/api/webhooks/telegram/chave-inexistente', {}, { Origin: 'https://api.telegram.org' });
    assert.notEqual(wh.status, 403, 'webhook não passa pelo filtro de origem');
  });

  it('login: falha gera evento de segurança sem e-mail em claro; formato antigo de senha é refeito', async () => {
    const eventos = [];
    const parar = aoEventoSeguranca((e) => eventos.push(e));
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Ana', company: 'Empresa Seg', email: 'ana@seg.com', password: 'senhaforte1' });
    assert.equal((await P.client().post('/api/auth/login', { email: 'ana@seg.com', password: 'errada123' })).status, 401);
    assert.equal((await P.client().post('/api/auth/login', { email: 'naoexiste@seg.com', password: 'errada123' })).status, 401, 'mesma resposta para conta inexistente');
    parar();
    const falhas = eventos.filter((e) => e.tipo === 'login_falhou');
    assert.equal(falhas.length, 2);
    assert.ok(!JSON.stringify(falhas).includes('@seg.com'), 'sem e-mail no evento');
    assert.ok(!JSON.stringify(falhas).includes('127.0.0.1'), 'IP só como hash');

    const sal = randomBytes(16);
    const antigo = `scrypt$${sal.toString('hex')}$${scryptSync('senhaforte1', sal, 64).toString('hex')}`;
    await P.db.run('UPDATE users SET password_hash = $1 WHERE email = $2', [antigo, 'ana@seg.com']);
    assert.equal((await P.client().post('/api/auth/login', { email: 'ana@seg.com', password: 'senhaforte1' })).status, 200);
    const { password_hash } = await P.db.get('SELECT password_hash FROM users WHERE email = $1', ['ana@seg.com']);
    assert.match(password_hash, /^scrypt2\$/, 'refeito no formato atual');

    const longa = 'a'.repeat(PASSWORD_MAX + 1);
    const cad = await P.client().post('/api/auth/signup', { name: 'Leo', company: 'Longa', email: 'leo@seg.com', password: longa });
    assert.equal(cad.status, 400);
    assert.ok(cad.body.fields.password);
  });

  it('troca de senha: pede a atual, encerra as outras sessões e registra na auditoria', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Bia', company: 'Empresa Troca', email: 'bia@troca.com', password: 'senhaforte1' });
    const outro = P.client();
    assert.equal((await outro.post('/api/auth/login', { email: 'bia@troca.com', password: 'senhaforte1' })).status, 200);

    assert.equal((await P.client().post('/api/auth/password', { current: 'senhaforte1', password: 'novasenha9' })).status, 401, 'sem sessão');
    assert.equal((await a.post('/api/auth/password', { current: 'errada', password: 'novasenha9' })).status, 400);
    assert.equal((await a.post('/api/auth/password', { current: 'senhaforte1', password: 'curta' })).status, 400);
    assert.equal((await a.post('/api/auth/password', { current: 'senhaforte1', password: 'senhaforte1' })).status, 400, 'igual à atual');
    assert.equal((await a.post('/api/auth/password', { current: 'senhaforte1', password: 'novasenha9' })).status, 200);

    assert.ok((await a.get('/api/auth/me')).body.user, 'quem trocou continua dentro');
    assert.equal((await outro.get('/api/auth/me')).body.user, null, 'a outra sessão caiu');
    assert.equal((await P.client().post('/api/auth/login', { email: 'bia@troca.com', password: 'senhaforte1' })).status, 401);
    assert.equal((await P.client().post('/api/auth/login', { email: 'bia@troca.com', password: 'novasenha9' })).status, 200);
    const log = await P.db.get("SELECT actor_label FROM audit_log WHERE action = 'trocou a própria senha' ORDER BY id DESC LIMIT 1");
    assert.equal(log?.actor_label, 'Bia');
  });

  it('limite geral da API devolve 429 com Retry-After', async () => {
    process.env.API_RATE_MAX_IP = '3';
    try {
      const respostas = [];
      for (let i = 0; i < 5; i++) respostas.push(await pedir('GET', '/api/access/qualquer'));
      const bloqueada = respostas.find((r) => r.status === 429);
      assert.ok(bloqueada, 'alguma passou do limite');
      assert.equal(bloqueada.headers['retry-after'], '60');
      assert.equal((await pedir('GET', '/api/health')).status, 200, 'health não entra no limite');
    } finally {
      delete process.env.API_RATE_MAX_IP;
    }
  });
});
