// Endereço antigo do app: só redireciona para o novo, com caminho e consulta, sem abrir banco nem rodar tarefas.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { appDeRedirecionamento } from '../server/index.js';

describe('redirecionamento do endereço antigo', () => {
  it('308 para o endereço novo com o mesmo caminho; /api/health responde', async () => {
    const srv = appDeRedirecionamento('https://penn-app.onrender.com/').listen(0);
    const base = `http://127.0.0.1:${srv.address().port}`;
    try {
      const r = await fetch(`${base}/pre-diagnostico?x=1`, { redirect: 'manual' });
      assert.equal(r.status, 308);
      assert.equal(r.headers.get('location'), 'https://penn-app.onrender.com/pre-diagnostico?x=1');
      const p = await fetch(`${base}/api/auth/login`, { method: 'POST', redirect: 'manual' });
      assert.equal(p.status, 308, 'POST também segue, com o mesmo método');
      const h = await fetch(`${base}/api/health`);
      assert.equal(h.status, 200);
      assert.equal((await h.json()).redireciona, 'https://penn-app.onrender.com');
    } finally {
      srv.close();
    }
  });
});

describe('site oficial usa a API do pré-diagnóstico (CORS)', async () => {
  const { corsDoSite } = await import('../server/security.js');
  const chamar = (path, origin, method = 'POST') => {
    const headers = {};
    const req = { path, method, get: (k) => (k.toLowerCase() === 'origin' ? origin : undefined) };
    const res = { statusCode: 200, set: (k, v) => (headers[k] = v), status(c) { this.statusCode = c; return this; }, end() { this.fim = true; } };
    let seguiu = false;
    corsDoSite(req, res, () => (seguiu = true));
    return { headers, res, seguiu, req };
  };
  it('libera só as rotas do pré-diagnóstico e só a origem do site', () => {
    const ok = chamar('/api/pre-diagnostico', 'https://penn-app-site.onrender.com');
    assert.equal(ok.headers['Access-Control-Allow-Origin'], 'https://penn-app-site.onrender.com');
    assert.equal(ok.req.origemDoSite, true);
    const pre = chamar('/api/pre-diagnostico/abc/escolha', 'https://penn-app-site.onrender.com', 'OPTIONS');
    assert.equal(pre.res.statusCode, 204);
    assert.equal(chamar('/api/auth/login', 'https://penn-app-site.onrender.com').headers['Access-Control-Allow-Origin'], undefined, 'login não abre');
    assert.equal(chamar('/api/pre-diagnostico', 'https://outro.com').headers['Access-Control-Allow-Origin'], undefined, 'outra origem não');
  });
});
