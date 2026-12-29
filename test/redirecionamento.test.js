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
