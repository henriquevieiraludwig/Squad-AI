// Dashboards: lista, visualização, link público de compartilhamento e exclusão.
import { db } from '../db.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { newShareToken } from '../agent/dashboards.js';
import { exportToSheets, exportToSlides } from '../agent/googleExport.js';
import { credentialsFor } from '../connectors/index.js';
import { escopoDe, veFinanceiro, conversasVisiveis, areasDoAgente, agenteNoNivel } from '../escopo.js';

// Escopo (quem não é dono): só os dashboards dos gestores das suas áreas (ou do PENN e transversais, nas conversas que a
// pessoa começou); e os números só para quem vê o financeiro (o painel do gestor costuma trazer valores em dinheiro).
async function recorte(req) {
  const esc = await escopoDe(req.user);
  if (esc.posicao === 'dono') return { ve: () => true, numeros: true };
  const [iniciadas, numeros] = await Promise.all([conversasVisiveis(req.user, esc, { iniciadas: true }), veFinanceiro(req.user, esc)]);
  const ve = (r) => {
    const agente = { area: r.agent_area, gestor: r.agent_gestor };
    return areasDoAgente(agente).length ? agenteNoNivel(esc, agente, 'registros') : Boolean(r.conversation_id) && iniciadas.includes(r.conversation_id);
  };
  return { ve, numeros };
}
const SEM_NUMEROS = (spec) => ({ ...(spec || {}), kpis: [], charts: [], tables: [], numerosOcultos: true });

const view = (r) => ({
  id: r.id,
  title: r.title,
  agentId: r.agent_id,
  agentName: r.agent_name || null,
  agentAvatar: r.agent_avatar || null,
  conversationId: r.conversation_id,
  shared: Boolean(r.share_token),
  shareToken: r.share_token || null,
  createdAt: r.created_at,
});

const SELECT = `SELECT d.*, a.name AS agent_name, a.avatar AS agent_avatar, a.area AS agent_area, a.gestor AS agent_gestor FROM dashboards d LEFT JOIN agents a ON a.id = d.agent_id`;

export function registerDashboardRoutes(app) {
  app.get('/api/dashboards', requireOrg(), h(async (req, res) => {
    const { ve, numeros } = await recorte(req);
    const rows = (await db.all(`${SELECT} WHERE d.org_id = $1 ORDER BY d.created_at DESC LIMIT 1000`, [req.user.orgId])).filter(ve).slice(0, 200);
    res.json({ dashboards: rows.map((r) => ({ ...view(r), kpis: numeros ? (r.spec?.kpis || []).slice(0, 3) : [], charts: numeros ? (r.spec?.charts || []).length : 0 })) });
  }));

  app.get('/api/dashboards/:id', requireOrg(), h(async (req, res) => {
    const r = await db.get(`${SELECT} WHERE d.id = $1 AND d.org_id = $2`, [Number(req.params.id), req.user.orgId]);
    const { ve, numeros } = await recorte(req);
    if (!r || !ve(r)) return res.status(404).json({ error: 'Dashboard não encontrado.' });
    res.json({ dashboard: { ...view(r), spec: numeros ? r.spec : SEM_NUMEROS(r.spec) } });
  }));

  // Liga ou desliga o link público (quem tiver o link vê o painel, sem entrar na plataforma).
  app.post('/api/dashboards/:id/share', requireOrg('configurar'), h(async (req, res) => {
    const r = await db.get(`${SELECT} WHERE d.id = $1 AND d.org_id = $2`, [Number(req.params.id), req.user.orgId]);
    const { ve, numeros } = await recorte(req);
    if (!r || !ve(r)) return res.status(404).json({ error: 'Dashboard não encontrado.' });
    // O link público mostra os números: só quem os vê pode publicá-lo.
    if (!numeros) return res.status(403).json({ error: 'Os números deste painel são vistos por quem tem acesso à área Financeiro.' });
    const token = req.body?.enabled === false ? null : r.share_token || newShareToken();
    await db.run('UPDATE dashboards SET share_token = $2, updated_at = now() WHERE id = $1', [r.id, token]);
    res.json({ shareToken: token });
  }));

  // Exporta para Google Planilhas ou Apresentações, na conta Google conectada da empresa.
  app.post('/api/dashboards/:id/export/:kind', requireOrg(), h(async (req, res) => {
    const kind = req.params.kind;
    if (!['sheets', 'slides'].includes(kind)) return res.status(404).json({ error: 'Formato desconhecido.' });
    const r = await db.get(`${SELECT} WHERE d.id = $1 AND d.org_id = $2`, [Number(req.params.id), req.user.orgId]);
    const { ve, numeros } = await recorte(req);
    if (!r || !ve(r)) return res.status(404).json({ error: 'Dashboard não encontrado.' });
    if (!numeros) return res.status(403).json({ error: 'Os números deste painel são vistos por quem tem acesso à área Financeiro.' });
    // Exporta para o Google da própria pessoa (integrações por pessoa).
    const creds = await credentialsFor(req.user.orgId, 'google', { pessoaId: req.user.id });
    const out = kind === 'sheets' ? await exportToSheets(creds.access_token, r.spec) : await exportToSlides(creds.access_token, r.spec);
    res.json({ url: out.url });
  }));

  app.delete('/api/dashboards/:id', requireOrg('configurar'), h(async (req, res) => {
    const r = await db.get(`${SELECT} WHERE d.id = $1 AND d.org_id = $2`, [Number(req.params.id), req.user.orgId]);
    const { ve } = await recorte(req);
    if (!r || !ve(r)) return res.status(404).json({ error: 'Dashboard não encontrado.' });
    await db.run('DELETE FROM dashboards WHERE id = $1 AND org_id = $2', [r.id, req.user.orgId]);
    res.json({ ok: true });
  }));

  // Visualização pública pelo link compartilhado.
  app.get('/api/public/dashboards/:token', h(async (req, res) => {
    const token = String(req.params.token || '');
    if (token.length < 16) return res.status(404).json({ error: 'Link inválido.' });
    const r = await db.get(
      `SELECT d.title, d.spec, d.created_at, o.name AS org_name FROM dashboards d JOIN organizations o ON o.id = d.org_id WHERE d.share_token = $1`,
      [token],
    );
    if (!r) return res.status(404).json({ error: 'Este link não está mais disponível.' });
    res.json({ dashboard: { title: r.title, spec: r.spec, createdAt: r.created_at, orgName: r.org_name } });
  }));
}
