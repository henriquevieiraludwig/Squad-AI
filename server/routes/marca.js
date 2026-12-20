// Logo da empresa no portal. Cada empresa tem a sua; a imagem sai sempre da empresa da sessão (nunca de um id vindo
// da requisição). Só o dono troca ou remove. Aceita PNG, JPG e WebP conferidos pelo conteúdo (não pela extensão);
// SVG fica de fora porque pode levar script.
import { db } from '../db.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';

export const MAX_LOGO = 300 * 1024;

export function tipoDaImagem(buf) {
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

const soDono = (req, res, next) => (req.user.role === 'owner' ? next() : res.status(403).json({ error: 'Só o dono da empresa troca a logo do portal.' }));

export function registerMarcaRoutes(app) {
  app.get('/api/org/logo', requireOrg(null), h(async (req, res) => {
    const r = await db.get('SELECT logo_dados, logo_tipo FROM organizations WHERE id = $1', [req.user.orgId]);
    if (!r?.logo_dados) return res.status(404).json({ error: 'A empresa não tem logo.' });
    res.set('Content-Type', r.logo_tipo);
    res.set('Cache-Control', 'private, max-age=86400');
    res.set('Content-Security-Policy', "default-src 'none'");
    res.send(Buffer.from(r.logo_dados));
  }));

  app.put('/api/org/logo', requireOrg(null), soDono, h(async (req, res) => {
    const bruto = String(req.body?.data || '').replace(/^data:[^,]*,/, '');
    if (!bruto || !/^[A-Za-z0-9+/=\s]+$/.test(bruto)) return res.status(400).json({ error: 'Envie a imagem da logo.' });
    const buf = Buffer.from(bruto, 'base64');
    if (buf.length > MAX_LOGO) return res.status(400).json({ error: 'A logo pode ter até 300 KB.' });
    const tipo = tipoDaImagem(buf);
    if (!tipo) return res.status(400).json({ error: 'Use uma imagem PNG, JPG ou WebP (de preferência PNG com fundo transparente).' });
    const r = await db.get('UPDATE organizations SET logo_dados = $2, logo_tipo = $3, logo_em = now() WHERE id = $1 RETURNING logo_em', [req.user.orgId, buf, tipo]);
    await audit({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, action: 'empresa.logo_alterada', entity: 'organization', entityId: req.user.orgId, after: { tipo, bytes: buf.length } });
    res.json({ orgLogoEm: new Date(r.logo_em).getTime() });
  }));

  app.delete('/api/org/logo', requireOrg(null), soDono, h(async (req, res) => {
    await db.run('UPDATE organizations SET logo_dados = NULL, logo_tipo = NULL, logo_em = NULL WHERE id = $1', [req.user.orgId]);
    await audit({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, action: 'empresa.logo_removida', entity: 'organization', entityId: req.user.orgId });
    res.json({ orgLogoEm: null });
  }));
}
