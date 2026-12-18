// Rotas do Planejamento Estratégico e da fila de rascunhos da IA. Função da matriz: 'planejamento'.
// Ver: todos com a função. Responder o diagnóstico, pedir proposta, ajustar, aprovar e recusar: só o dono.
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { db } from '../db.js';
import { audit } from '../audit.js';
import { veFinanceiro } from '../escopo.js';
import { numerosConferidos } from '../../domain/numeros.js';
import { RascunhoError, TIPOS_RASCUNHO, STATUS_RASCUNHO } from '../../domain/rascunhos.js';
import { QUESTIONARIO, faltando, PERGUNTAS } from '../../domain/diagnostico.js';
import { draftView, carregarRascunho, versoesDoGrupo, aprovarRascunho, recusarRascunho, ajustarRascunho, vigente } from '../rascunhos.js';
import { respostasAtuais, salvarRespostas, proporDiagnostico, proporPlanejamento } from '../planejamento.js';
import { carregarRascunho as carregar } from '../rascunhos.js';

const ehDono = (u) => u.role === 'owner';

const hp = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof RascunhoError) return res.status(err.status || 400).json({ error: err.message });
      throw err;
    }
  });

// Números do financeiro só para quem vê o financeiro (mesma regra do Conselho: capacidade da matriz e registros na
// área Financeiro). Diagnóstico e planejamento nascem desses números: para os demais, o conteúdo fica oculto, com
// aviso. Outros tipos de rascunho ficam ocultos quando trazem valores (reais, percentuais, a partir de 1.000).
const AVISO_OCULTO = 'Este conteúdo usa números do financeiro, que só quem tem acesso à área Financeiro vê.';
const SEMPRE_OCULTO = new Set(['diagnostico', 'planejamento']);
const temNumero = (v) => numerosConferidos(JSON.stringify(v ?? '')).length > 0;
// Item levado de um Conselho Fiscal traz a marca origem.financeiro: oculto sempre, mesmo sem algarismo no texto.
// O título também sai quando traz número (o do Fiscal já nasce neutro).
export function ocultarDraft(v, veFin) {
  if (veFin || !v) return v;
  const marcado = Boolean(v.content?.origem?.financeiro);
  if (!marcado && !SEMPRE_OCULTO.has(v.kind) && !temNumero(v.content) && !temNumero(v.request) && !temNumero(v.title)) return v;
  const title = !marcado && temNumero(v.title) ? v.kindLabel || 'Rascunho' : v.title;
  return { ...v, title, content: null, request: null, result: null, oculto: true, avisoOculto: AVISO_OCULTO };
}
// Quem vê números: quem vê o financeiro e, sempre, o dono. Quem decide nunca recebe conteúdo oculto: aprovar exige
// ver o que se aprova. Helper único para as rotas do planejamento e dos planos (server/routes/planos.js).
export const podeVerNumeros = async (user) => user.role === 'owner' || (await veFinanceiro(user));

const BLOCO_FINANCAS = new Set(PERGUNTAS.filter((p) => p.bloco === 'financas').map((p) => p.id));
function ocultarRespostas(respostas, veFin) {
  if (veFin) return { respostas, ocultas: 0 };
  const out = {};
  let ocultas = 0;
  for (const [k, v] of Object.entries(respostas || {})) {
    if (BLOCO_FINANCAS.has(k) || numerosConferidos(v).length) ocultas++;
    else out[k] = v;
  }
  return { respostas: out, ocultas };
}

const soDono = (req) => {
  if (!ehDono(req.user)) throw new RascunhoError('Só o dono da empresa conduz o planejamento com a IA.', 403);
};

export function registerPlanejamentoRoutes(app) {
  // Estado do planejamento: questionário, respostas, diagnóstico e planejamento vigentes, rascunhos em aberto.
  app.get('/api/planejamento', requireOrg('planejamento'), hp(async (req, res) => {
    const o = req.user.orgId;
    const [resp, diag, plan, abertos, veFin] = await Promise.all([
      respostasAtuais(o),
      vigente(o, 'diagnostico'),
      vigente(o, 'planejamento'),
      db.all("SELECT kind, COUNT(*)::int AS n FROM ai_drafts WHERE org_id = $1 AND status = 'rascunho' GROUP BY kind", [o]),
      podeVerNumeros(req.user),
    ]);
    const vis = ocultarRespostas(resp.respostas, veFin);
    res.json({
      questionario: QUESTIONARIO,
      respostas: vis.respostas,
      respostasOcultas: vis.ocultas,
      avisoOculto: vis.ocultas ? 'Respostas com números do financeiro ficam ocultas para quem não tem acesso à área Financeiro.' : null,
      respostasSalvasEm: resp.salvasEm,
      faltando: faltando(resp.respostas).map((p) => p.id),
      diagnostico: diag ? ocultarDraft(draftView(diag), veFin) : null,
      planejamento: plan ? ocultarDraft(draftView(plan), veFin) : null,
      rascunhosAbertos: Object.fromEntries(abertos.map((r) => [r.kind, r.n])),
      podeDecidir: ehDono(req.user),
    });
  }));

  app.put('/api/planejamento/diagnostico/respostas', requireOrg('planejamento'), hp(async (req, res) => {
    soDono(req);
    // Defensivo: quem não vê uma resposta (oculta) não a apaga ao salvar; as ocultas gravadas são mantidas.
    const ver = await podeVerNumeros(req.user);
    let recebidas = req.body?.respostas || {};
    if (!ver) {
      const { respostas: gravadas } = await respostasAtuais(req.user.orgId);
      const visiveis = ocultarRespostas(gravadas, false).respostas;
      const ocultas = Object.fromEntries(Object.entries(gravadas).filter(([k]) => !(k in visiveis)));
      recebidas = { ...Object.fromEntries(Object.entries(recebidas).filter(([k]) => !(k in ocultas))), ...ocultas };
    }
    const respostas = await salvarRespostas(req.user.orgId, req.user.id, recebidas);
    await audit({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name, action: 'respondeu o diagnóstico guiado', entity: 'diagnostico', after: { perguntas: Object.keys(respostas).length, questionario: QUESTIONARIO.versao } });
    res.json({ respostas, faltando: faltando(respostas).map((p) => p.id) });
  }));

  app.post('/api/planejamento/diagnostico/gerar', requireOrg('planejamento'), hp(async (req, res) => {
    soDono(req);
    res.status(201).json({ draft: ocultarDraft(draftView(await proporDiagnostico(req.user)), await podeVerNumeros(req.user)) });
  }));

  app.post('/api/planejamento/estrategia/gerar', requireOrg('planejamento'), hp(async (req, res) => {
    soDono(req);
    res.status(201).json({ draft: ocultarDraft(draftView(await proporPlanejamento(req.user)), await podeVerNumeros(req.user)) });
  }));

  // ---------- Fila de rascunhos ----------
  app.get('/api/drafts', requireOrg('planejamento'), hp(async (req, res) => {
    const kind = req.query.kind && TIPOS_RASCUNHO[req.query.kind] ? req.query.kind : null;
    const status = req.query.status && STATUS_RASCUNHO[req.query.status] ? req.query.status : null;
    const params = [req.user.orgId];
    let sql = 'SELECT * FROM ai_drafts WHERE org_id = $1';
    if (kind) sql += ` AND kind = $${params.push(kind)}`;
    if (status) sql += ` AND status = $${params.push(status)}`;
    else sql += " AND status <> 'substituido'";
    const rows = await db.all(`${sql} ORDER BY (status = 'rascunho') DESC, created_at DESC, id DESC LIMIT 200`, params);
    const veFin = await podeVerNumeros(req.user);
    res.json({ drafts: rows.map((r) => ocultarDraft(draftView(r), veFin)), podeDecidir: ehDono(req.user) });
  }));

  app.get('/api/drafts/:id', requireOrg('planejamento'), hp(async (req, res) => {
    const d = await carregarRascunho(req.user.orgId, req.params.id);
    const versoes = await versoesDoGrupo(req.user.orgId, d.group_id || d.id);
    const veFin = await podeVerNumeros(req.user);
    res.json({ draft: ocultarDraft(draftView(d), veFin), versions: versoes.map((r) => ocultarDraft(draftView(r), veFin)), podeDecidir: ehDono(req.user) });
  }));

  app.post('/api/drafts/:id/approve', requireOrg('planejamento'), hp(async (req, res) => {
    // Defensivo: ninguém aprova o que não pode ver.
    const ver = await podeVerNumeros(req.user);
    if (ocultarDraft(draftView(await carregar(req.user.orgId, req.params.id)), ver)?.oculto) throw new RascunhoError('Você não pode aprovar um conteúdo que não consegue ver (números do financeiro).', 403);
    res.json({ draft: ocultarDraft(draftView(await aprovarRascunho({ user: req.user, id: req.params.id, ehDono: ehDono(req.user) })), await podeVerNumeros(req.user)) });
  }));

  app.post('/api/drafts/:id/reject', requireOrg('planejamento'), hp(async (req, res) => {
    res.json({ draft: ocultarDraft(draftView(await recusarRascunho({ user: req.user, id: req.params.id, motivo: req.body?.reason, ehDono: ehDono(req.user) })), await podeVerNumeros(req.user)) });
  }));

  app.post('/api/drafts/:id/adjust', requireOrg('planejamento'), hp(async (req, res) => {
    res.status(201).json({ draft: ocultarDraft(draftView(await ajustarRascunho({ user: req.user, id: req.params.id, pedido: req.body?.pedido, ehDono: ehDono(req.user) })), await podeVerNumeros(req.user)) });
  }));
}
