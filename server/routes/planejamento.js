// Rotas do Planejamento Estratégico e da fila de rascunhos da IA. Função da matriz: 'planejamento'.
// Ver: todos com a função. Responder o diagnóstico, pedir proposta, ajustar, aprovar e recusar: só o dono.
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { db } from '../db.js';
import { audit } from '../audit.js';
import { podeVerNumeros, escopoDe, areasDosPlanos, SEM_ACESSO_FINANCEIRO } from '../escopo.js';
import { temNumeroFinanceiro, conteudoFinanceiro } from '../../domain/numeros.js';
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

// Números só para quem os vê (podeVerNumeros: a matriz, para todos, inclusive o dono; mesma regra dos conselhos e dos
// planos). Todo tipo de rascunho, diagnóstico e planejamento incluídos, fica oculto pelo conteúdo: quando traz algo
// que a máscara esconderia (domain/numeros.js: regra invertida, só contagem e percentual não monetário aparecem),
// meta do Financeiro ou número no "quanto". Sem números, aparece e pode ser aprovado.
const AVISO_OCULTO = 'Este conteúdo usa números do financeiro, que só quem tem acesso à área Financeiro vê.';
const temNumero = (v) => conteudoFinanceiro(v);
// Item levado de um Conselho Fiscal traz a marca origem.financeiro: oculto sempre, mesmo sem algarismo no texto.
// O título também sai quando traz número (o do Fiscal já nasce neutro).
export function ocultarDraft(v, veFin) {
  if (veFin || !v) return v;
  const marcado = Boolean(v.content?.origem?.financeiro);
  if (!marcado && !temNumero(v.content) && !temNumero(v.request) && !temNumero(v.title)) return v;
  const title = !marcado && temNumero(v.title) ? v.kindLabel || 'Rascunho' : v.title;
  return { ...v, title, content: null, request: null, result: null, oculto: true, avisoOculto: AVISO_OCULTO };
}
// Quem vê números: podeVerNumeros (server/escopo.js), regra única. Quem decide nunca recebe conteúdo oculto: aprovar
// exige ver o que se aprova.

// Respostas do questionário: são palavras do dono (só o dono responde). O autor sempre vê e edita o que escreveu,
// mesmo sem o financeiro na matriz; para os demais, o bloco Finanças e as respostas com número ficam ocultos.
const BLOCO_FINANCAS = new Set(PERGUNTAS.filter((p) => p.bloco === 'financas').map((p) => p.id));
const veRespostas = async (user) => ehDono(user) || (await podeVerNumeros(user));
function ocultarRespostas(respostas, veFin) {
  if (veFin) return { respostas, ocultas: 0 };
  const out = {};
  let ocultas = 0;
  for (const [k, v] of Object.entries(respostas || {})) {
    if (BLOCO_FINANCAS.has(k) || temNumeroFinanceiro(v)) ocultas++;
    else out[k] = v;
  }
  return { respostas: out, ocultas };
}

const soDono = (req) => {
  if (!ehDono(req.user)) throw new RascunhoError('Só o dono da empresa conduz o planejamento com a IA.', 403);
};

// Rascunho de setor ou ação de uma área que a pessoa não alcança: para ela, não existe (404).
export async function draftNaArea(user, d) {
  if (!d || !['plano_setor', 'acao'].includes(d.kind) || !d.area) return true;
  const areas = areasDosPlanos(await escopoDe(user));
  return !areas || areas.includes(d.area);
}

export function registerPlanejamentoRoutes(app) {
  // Estado do planejamento: questionário, respostas, diagnóstico e planejamento vigentes, rascunhos em aberto.
  app.get('/api/planejamento', requireOrg('planejamento'), hp(async (req, res) => {
    const o = req.user.orgId;
    const esc = await escopoDe(req.user);
    const areas = areasDosPlanos(esc);
    const recorte = areas ? " AND (kind NOT IN ('plano_setor', 'acao') OR area IS NULL OR area = ANY($2::text[]))" : '';
    const [resp, diag, plan, abertos, veFin] = await Promise.all([
      respostasAtuais(o),
      vigente(o, 'diagnostico'),
      vigente(o, 'planejamento'),
      db.all(`SELECT kind, COUNT(*)::int AS n FROM ai_drafts WHERE org_id = $1 AND status = 'rascunho'${recorte} GROUP BY kind`, areas ? [o, areas] : [o]),
      podeVerNumeros(req.user, esc),
    ]);
    const vis = ocultarRespostas(resp.respostas, veFin || ehDono(req.user));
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
    // Defensivo: quem não vê uma resposta (oculta) não a apaga ao salvar; as ocultas gravadas são mantidas. O autor (o
    // dono) vê todas, então edita todas.
    const ver = await veRespostas(req.user);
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
    // Recorte por área (como /api/tasks): plano de setor e ação de uma área só para quem age nela; o dono vê tudo.
    const areas = areasDosPlanos(await escopoDe(req.user));
    if (areas) sql += ` AND (kind NOT IN ('plano_setor', 'acao') OR area IS NULL OR area = ANY($${params.push(areas)}::text[]))`;
    const rows = await db.all(`${sql} ORDER BY (status = 'rascunho') DESC, created_at DESC, id DESC LIMIT 200`, params);
    const veFin = await podeVerNumeros(req.user);
    res.json({ drafts: rows.map((r) => ocultarDraft(draftView(r), veFin)), podeDecidir: ehDono(req.user) });
  }));

  app.get('/api/drafts/:id', requireOrg('planejamento'), hp(async (req, res) => {
    const d = await carregarRascunho(req.user.orgId, req.params.id);
    if (!(await draftNaArea(req.user, d))) throw new RascunhoError('Rascunho não encontrado.', 404);
    const versoes = await versoesDoGrupo(req.user.orgId, d.group_id || d.id);
    const veFin = await podeVerNumeros(req.user);
    res.json({ draft: ocultarDraft(draftView(d), veFin), versions: versoes.map((r) => ocultarDraft(draftView(r), veFin)), podeDecidir: ehDono(req.user) });
  }));

  app.post('/api/drafts/:id/approve', requireOrg('planejamento'), hp(async (req, res) => {
    // Defensivo: ninguém aprova o que não pode ver.
    const ver = await podeVerNumeros(req.user);
    if (ocultarDraft(draftView(await carregar(req.user.orgId, req.params.id)), ver)?.oculto) throw new RascunhoError(SEM_ACESSO_FINANCEIRO, 403);
    res.json({ draft: ocultarDraft(draftView(await aprovarRascunho({ user: req.user, id: req.params.id, ehDono: ehDono(req.user) })), await podeVerNumeros(req.user)) });
  }));

  app.post('/api/drafts/:id/reject', requireOrg('planejamento'), hp(async (req, res) => {
    res.json({ draft: ocultarDraft(draftView(await recusarRascunho({ user: req.user, id: req.params.id, motivo: req.body?.reason, ehDono: ehDono(req.user) })), await podeVerNumeros(req.user)) });
  }));

  app.post('/api/drafts/:id/adjust', requireOrg('planejamento'), hp(async (req, res) => {
    res.status(201).json({ draft: ocultarDraft(draftView(await ajustarRascunho({ user: req.user, id: req.params.id, pedido: req.body?.pedido, ehDono: ehDono(req.user) })), await podeVerNumeros(req.user)) });
  }));
}
