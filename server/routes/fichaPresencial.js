// Ficha do pré-diagnóstico presencial (doc 07): a equipe da EC11 preenche antes, durante e depois da visita.
// Fica na empresa da EC11 (org do estúdio, pela sessão). Quem escreveu, ou um proprietário, edita o rascunho; para fechar,
// a discordância e a saída são obrigatórias. Ficha fechada só muda se um proprietário reabrir. Tudo auditado.
import { db, json } from '../db.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { MOMENTOS, SAIDAS, VERSAO, FichaError, limparFicha, faltasParaFechar, exigirFechavel, fichaEmTexto } from '../../domain/fichaPresencial.js';

const daEc11 = (req, res, next) => (req.user?.isStudio ? next() : res.status(403).json({ error: 'A ficha presencial é da equipe da EC11.' }));
const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const hf = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof FichaError) return res.status(err.status).json({ error: err.message, faltas: err.faltas });
      throw err;
    }
  });

const view = (r) => {
  const dados = limparFicha(r.dados || {});
  return {
    id: r.id,
    status: r.status,
    dados,
    faltas: faltasParaFechar(dados),
    consultorId: r.consultor_id,
    consultor: r.consultor || null,
    preDiagnosticoId: r.pre_diagnostico_id,
    fechadaEm: r.fechada_em,
    criadoEm: r.criado_em,
    atualizadoEm: r.atualizado_em,
  };
};

const buscar = (orgId, id) =>
  db.get('SELECT f.*, u.name AS consultor FROM fichas_presenciais f LEFT JOIN users u ON u.id = f.consultor_id WHERE f.id = $1 AND f.org_id = $2', [id, orgId]);

async function preDiagnosticoDaEc11(orgId, id) {
  if (id == null || id === '') return null;
  const r = await db.get('SELECT id FROM pre_diagnosticos WHERE id = $1 AND org_id = $2', [Number(id), orgId]);
  if (!r) throw new FichaError('Pré-diagnóstico não encontrado.', 404);
  return r.id;
}

function podeEditar(req, f) {
  if (f.status === 'fechada') throw new FichaError('Esta ficha já foi fechada. Um proprietário da EC11 pode reabrir.', 409);
  if (f.consultor_id !== req.user.id && !req.user.isProprietario) throw new FichaError('Só quem escreveu a ficha, ou um proprietário da EC11, edita.', 403);
}

export function registerFichaPresencialRoutes(app) {
  const base = '/api/metodo/fichas-presenciais';

  app.get(base, requireOrg(), daEc11, hf(async (req, res) => {
    const rows = await db.all(
      `SELECT f.*, u.name AS consultor FROM fichas_presenciais f LEFT JOIN users u ON u.id = f.consultor_id
        WHERE f.org_id = $1 ORDER BY f.atualizado_em DESC LIMIT 300`,
      [req.user.orgId],
    );
    const leads = await db.all('SELECT id, nome, empresa, criado_em FROM pre_diagnosticos WHERE org_id = $1 ORDER BY criado_em DESC LIMIT 100', [req.user.orgId]);
    res.json({
      momentos: MOMENTOS,
      saidas: SAIDAS,
      fichas: rows.map(view),
      leads: leads.map((l) => ({ id: l.id, nome: l.nome, empresa: l.empresa, criadoEm: l.criado_em })),
      euId: req.user.id,
      proprietario: Boolean(req.user.isProprietario),
    });
  }));

  // Ficha em branco; se vier de um pré-diagnóstico do site, já começa com o nome e a empresa do lead.
  app.post(base, requireOrg(), daEc11, hf(async (req, res) => {
    const pdId = await preDiagnosticoDaEc11(req.user.orgId, req.body?.preDiagnosticoId);
    const lead = pdId ? await db.get('SELECT nome, empresa FROM pre_diagnosticos WHERE id = $1 AND org_id = $2', [pdId, req.user.orgId]) : null;
    const dados = limparFicha({ ...(lead ? { contato: lead.nome, empresa: lead.empresa, origem: 'Pré-diagnóstico do site' } : {}), ...(req.body?.dados || {}) });
    const r = await db.get(
      'INSERT INTO fichas_presenciais (org_id, consultor_id, pre_diagnostico_id, dados, versao) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [req.user.orgId, req.user.id, pdId, json(dados), VERSAO],
    );
    await audit({ ...actor(req), action: 'abriu uma ficha de pré-diagnóstico presencial', entity: 'ficha_presencial', entityId: r.id, after: { preDiagnosticoId: pdId } });
    res.status(201).json({ ficha: view(await buscar(req.user.orgId, r.id)) });
  }));

  app.put(`${base}/:id`, requireOrg(), daEc11, hf(async (req, res) => {
    const f = await buscar(req.user.orgId, Number(req.params.id));
    if (!f) throw new FichaError('Ficha não encontrada.', 404);
    podeEditar(req, f);
    const dados = limparFicha(req.body?.dados || {});
    await db.run('UPDATE fichas_presenciais SET dados = $3, atualizado_em = now() WHERE id = $1 AND org_id = $2', [f.id, req.user.orgId, json(dados)]);
    res.json({ ficha: view(await buscar(req.user.orgId, f.id)) });
  }));

  // Fechar: a discordância e a saída não podem ficar vazias. O que falta volta em `faltas`.
  app.post(`${base}/:id/fechar`, requireOrg(), daEc11, hf(async (req, res) => {
    const f = await buscar(req.user.orgId, Number(req.params.id));
    if (!f) throw new FichaError('Ficha não encontrada.', 404);
    podeEditar(req, f);
    const dados = limparFicha(f.dados || {});
    exigirFechavel(dados);
    await db.run("UPDATE fichas_presenciais SET status = 'fechada', fechada_em = now(), atualizado_em = now() WHERE id = $1 AND org_id = $2", [f.id, req.user.orgId]);
    await audit({ ...actor(req), action: 'fechou a ficha de pré-diagnóstico presencial', entity: 'ficha_presencial', entityId: f.id, after: { saida: dados.saida, quando: dados.quando } });
    res.json({ ficha: view(await buscar(req.user.orgId, f.id)) });
  }));

  app.post(`${base}/:id/reabrir`, requireOrg(), daEc11, hf(async (req, res) => {
    if (!req.user.isProprietario) throw new FichaError('Só um proprietário da EC11 reabre uma ficha fechada.', 403);
    const r = await db.get("UPDATE fichas_presenciais SET status = 'rascunho', fechada_em = NULL, atualizado_em = now() WHERE id = $1 AND org_id = $2 AND status = 'fechada' RETURNING id", [Number(req.params.id), req.user.orgId]);
    if (!r) throw new FichaError('Só dá para reabrir uma ficha fechada.', 409);
    await audit({ ...actor(req), action: 'reabriu a ficha de pré-diagnóstico presencial', entity: 'ficha_presencial', entityId: r.id });
    res.json({ ficha: view(await buscar(req.user.orgId, r.id)) });
  }));

  app.get(`${base}/:id/texto`, requireOrg(), daEc11, hf(async (req, res) => {
    const f = await buscar(req.user.orgId, Number(req.params.id));
    if (!f) throw new FichaError('Ficha não encontrada.', 404);
    const data = new Date(f.atualizado_em).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    res.json({ markdown: fichaEmTexto(limparFicha(f.dados || {}), { consultor: f.consultor || '', data }) });
  }));
}
