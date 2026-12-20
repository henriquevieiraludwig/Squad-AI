// Logo de cada empresa no portal: só o dono troca, a imagem sai sempre da empresa da sessão, tipo conferido pelo conteúdo.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startPlatform } from './helpers.js';
import { tipoDaImagem } from '../server/routes/marca.js';

const PNG = readFileSync(new URL('../public/marca/ec11.png', import.meta.url));

describe('Marca da empresa no portal', () => {
  let P;
  let A;
  let B;
  before(async () => {
    P = await startPlatform();
    A = P.client();
    B = P.client();
    assert.equal((await A.post('/api/auth/signup', { name: 'Ana', company: 'Logo A', email: 'ana@logo-a.test', password: 'senhaforte1' })).status, 201);
    assert.equal((await B.post('/api/auth/signup', { name: 'Bia', company: 'Logo B', email: 'bia@logo-b.test', password: 'senhaforte1' })).status, 201);
  });
  after(async () => {
    await P.stop();
  });

  it('tipo pelo conteúdo: PNG, JPG e WebP sim; SVG e texto não', () => {
    assert.equal(tipoDaImagem(PNG), 'image/png');
    assert.equal(tipoDaImagem(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), 'image/jpeg');
    assert.equal(tipoDaImagem(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1')), 'image/webp');
    assert.equal(tipoDaImagem(Buffer.from('<svg onload="alert(1)"></svg>')), null);
  });

  it('o dono envia; a sessão passa a ter a versão; a logo sai como imagem', async () => {
    assert.equal((await A.get('/api/org/logo')).status, 404);
    assert.equal((await A.get('/api/auth/me')).body.user.orgLogoEm, null);
    const r = await A.put('/api/org/logo', { data: `data:image/png;base64,${PNG.toString('base64')}` });
    assert.equal(r.status, 200);
    const me = (await A.get('/api/auth/me')).body.user;
    assert.equal(me.orgLogoEm, r.body.orgLogoEm);
    const g = await A.get(`/api/org/logo?v=${me.orgLogoEm}`);
    assert.equal(g.status, 200);
    assert.equal(g.headers['content-type'], 'image/png');
    assert.equal(g.headers['x-content-type-options'], 'nosniff');
    const aud = await P.db.get("SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'empresa.logo_alterada'");
    assert.equal(aud.n, 1);
  });

  it('isolamento: a outra empresa não vê a logo de A, nem com o parâmetro de A', async () => {
    assert.equal((await B.get('/api/org/logo')).status, 404);
    assert.equal((await B.get('/api/org/logo?org=1')).status, 404);
    assert.equal((await B.get('/api/auth/me')).body.user.orgLogoEm, null);
  });

  it('recusa SVG, arquivo grande e quem não é dono; remove', async () => {
    assert.match((await A.put('/api/org/logo', { data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64') })).body.error, /PNG, JPG ou WebP/);
    assert.match((await A.put('/api/org/logo', { data: Buffer.concat([PNG, Buffer.alloc(310 * 1024)]).toString('base64') })).body.error, /300 KB/);
    await A.post('/api/team/invites', { email: 'sup@logo-a.test', role: 'superior' });
    await P.drainJobs();
    const sup = P.client();
    assert.equal((await sup.post(`/api/invites/${P.lastLink('sup@logo-a.test', '/convite')}/accept`, { name: 'Sup', password: 'senhaforte1' })).status, 201);
    assert.equal((await sup.get('/api/org/logo')).status, 200, 'a equipe vê a logo da própria empresa');
    assert.equal((await sup.put('/api/org/logo', { data: PNG.toString('base64') })).status, 403);
    assert.equal((await sup.del('/api/org/logo')).status, 403);
    assert.equal((await A.del('/api/org/logo')).status, 200);
    assert.equal((await A.get('/api/org/logo')).status, 404);
  });
});
