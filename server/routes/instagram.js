// Rotas do Instagram pela Zernio. O navegador nunca recebe nem manda o accountId da Zernio: só o id interno da conta,
// sempre conferido contra a empresa de quem está logado. A chave da Zernio fica no servidor.
import { db } from '../db.js';
import { requireOrg, rateLimit } from '../auth.js';
import { h } from './org.js';
import { enqueue } from '../jobs.js';
import { PUBLIC_URL } from '../connectors/http.js';
import { platformReady } from '../connectors/index.js';
import { ZernioError, assinaturaValida, semSegredo } from '../zernio/client.js';
import { segredoDoWebhook, garantirWebhook } from '../zernio/webhook.js';
import {
  iniciarConexao,
  criarConvite,
  concluirRetorno,
  contasDaEmpresa,
  contaView,
  sincronizarEmpresa,
  desligarConta,
  desligarTodas,
  publicar,
  conferirPostDaEmpresa,
  postView,
} from '../zernio/contas.js';

const originOf = (req) => `${req.protocol}://${req.get('host')}`;

// Erro da Zernio vira resposta com a mensagem (já sem segredo); o resto segue para o tratamento padrão.
const zh = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (!(err instanceof ZernioError)) throw err;
      res.status(err.status >= 400 && err.status < 600 ? err.status : 502).json({ error: err.message, code: err.code });
    }
  });

const pronto = (req, res) => {
  const r = platformReady('instagram', req.partner);
  if (r.ready) return true;
  res.status(409).json({ error: 'A integração com o Instagram ainda não foi configurada na plataforma. Fale com o suporte.' });
  return false;
};

export function registerInstagramRoutes(app) {
  // Registradas antes das rotas genéricas de /api/integrations/:provider: o botão Conectar da tela usa estas.
  app.post('/api/integrations/instagram/oauth', requireOrg('integracoes'), zh(async (req, res) => {
    if (!pronto(req, res)) return;
    if (!rateLimit({ key: `ig-conectar:${req.user.orgId}`, max: 10, windowMs: 60 * 60_000 })) return res.status(429).json({ error: 'Muitas tentativas de conexão. Tente mais tarde.' });
    const metodo = req.body?.metodo === 'facebook' ? 'facebook' : 'instagram';
    const r = await iniciarConexao({ orgId: req.user.orgId, userId: req.user.id, returnOrigin: originOf(req), metodo });
    res.json(r.url ? { url: r.url } : { connected: true });
  }));

  // Link para o dono da conta conectar no aparelho dele (uso único, vale 7 dias). Mostrado só a quem pediu.
  app.post('/api/instagram/convites', requireOrg('integracoes'), zh(async (req, res) => {
    if (!pronto(req, res)) return;
    if (!rateLimit({ key: `ig-convite:${req.user.orgId}`, max: 20, windowMs: 60 * 60_000 })) return res.status(429).json({ error: 'Muitos links gerados. Tente mais tarde.' });
    const metodo = req.body?.metodo === 'facebook' ? 'facebook' : 'instagram';
    res.status(201).json(await criarConvite({ orgId: req.user.orgId, userId: req.user.id, metodo }));
  }));

  app.delete('/api/integrations/instagram', requireOrg('integracoes'), zh(async (req, res) => {
    await desligarTodas(req.user.orgId, req.user.id);
    res.json({ ok: true });
  }));

  // Volta da Meta/Zernio. Os parâmetros da URL não são confiáveis: a conexão é relida na Zernio.
  app.get('/api/instagram/retorno', h(async (req, res) => {
    const voltar = (origem, params) => res.redirect(`${origem || PUBLIC_URL}/app/integracoes?${new URLSearchParams(params)}`);
    try {
      const sessao = req.user ? { id: req.user.id, orgId: req.user.orgId } : null;
      const { voltar: origem } = await concluirRetorno(req.query, sessao);
      voltar(origem, { conectado: 'instagram' });
    } catch (err) {
      if (!(err instanceof ZernioError)) console.error('[instagram] retorno:', semSegredo(err.message));
      voltar(err.voltar, { erro: err instanceof ZernioError ? err.message : 'Não foi possível concluir a conexão com o Instagram.' });
    }
  }));

  app.get('/api/instagram/contas', requireOrg(), zh(async (req, res) => {
    res.json({ contas: (await contasDaEmpresa(req.user.orgId)).map(contaView) });
  }));

  app.post('/api/instagram/sincronizar', requireOrg('integracoes'), zh(async (req, res) => {
    if (!pronto(req, res)) return;
    res.json({ contas: (await sincronizarEmpresa(req.user.orgId)).map(contaView) });
  }));

  app.delete('/api/instagram/contas/:id', requireOrg('integracoes'), zh(async (req, res) => {
    const c = await desligarConta(req.user.orgId, Number(req.params.id), req.user.id);
    if (!c) return res.status(404).json({ error: 'Conta não encontrada nesta empresa.' });
    res.json({ ok: true });
  }));

  // Post feito por uma pessoa da equipe (quem aprova pedidos). O dos gestores de IA passa pelo gateway (aprovação e log).
  app.post('/api/instagram/posts', requireOrg('aprovar'), zh(async (req, res) => {
    if (!pronto(req, res)) return;
    const b = req.body || {};
    const post = await publicar(req.user.orgId, { conta: b.contaId ?? b.conta, legenda: b.legenda, midias: b.midias, agendarPara: b.agendarPara || null, pedidoPor: req.user.id });
    res.status(201).json({ post });
  }));

  app.get('/api/instagram/posts', requireOrg('integracoes'), zh(async (req, res) => {
    const rows = await db.all(
      `SELECT p.*, c.username FROM zernio_posts p JOIN zernio_contas c ON c.id = p.conta_id AND c.org_id = p.org_id
        WHERE p.org_id = $1 ORDER BY p.criado_em DESC LIMIT 50`,
      [req.user.orgId],
    );
    res.json({ posts: rows.map((r) => postView(r, { username: r.username })) });
  }));

  app.get('/api/instagram/posts/:id', requireOrg('integracoes'), zh(async (req, res) => {
    res.json({ post: await conferirPostDaEmpresa(req.user.orgId, Number(req.params.id)) });
  }));

  // Equipe da plataforma: cadastra de novo (ou confere) o webhook da Zernio, sem mostrar o segredo.
  app.post('/api/plataforma/zernio/webhook', zh(async (req, res) => {
    if (!req.user?.isPlatformAdmin) return res.status(403).json({ error: 'Esta ação é da equipe da plataforma.' });
    res.json(await garantirWebhook());
  }));

  // Webhook da Zernio: assinatura conferida no corpo cru, resposta rápida e processamento na fila (dedupe pelo id).
  app.post('/api/webhooks/zernio', h(async (req, res) => {
    const header = (n) => req.get(n);
    if (!assinaturaValida(req.rawBody, header, { segredo: await segredoDoWebhook() })) return res.status(400).json({ error: 'Assinatura inválida.' });
    const evento = req.body || {};
    if (!evento.id || !evento.type) return res.status(400).json({ error: 'Evento sem id ou tipo.' });
    await enqueue('zernio_evento', { evento: { id: evento.id, type: evento.type, data: { object: evento.data?.object || {} } } });
    res.status(200).json({ ok: true });
  }));
}
