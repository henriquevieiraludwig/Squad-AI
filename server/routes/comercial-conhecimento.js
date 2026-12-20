// Gestor Comercial IA, fase 3: base de conhecimento. Quem tem leads_configurar inclui, edita, aprova e remove;
// quem vê o módulo (leads_ver, atender) consulta. Só o que está aprovado entra na busca do agente.
// Tudo dentro de comOrg; a empresa vem só da sessão.
import { db } from '../db.js';
import { requireOrg, can } from '../auth.js';
import { requireArea } from '../escopo.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { comOrg } from '../comercial/banco.js';
import { enqueue } from '../jobs.js';
import { buscarConhecimento, colunaVetor } from '../comercial/busca.js';
import { executarAvaliacao, MAX_CASOS } from '../comercial/avaliacao.js';
import { embeddingsDisponiveis } from '../comercial/embeddings.js';
import { prepararConteudo, criarDocumento, recortar, hashDe, ConhecimentoError } from '../comercial/conhecimento.js';
import { limparTextoEntrada } from '../../domain/comercial.js';
import { MAX_TEXTO_DOCUMENTO, MAX_TEXTO_EMPRESA, ROTULO_SINAL } from '../../domain/conhecimento.js';

const naArea = requireArea('comercial', 'registros');
const veModulo = (u) => can(u, 'leads_ver') || can(u, 'atender') || can(u, 'leads_configurar');
const exigeVer = (req, res, next) => (veModulo(req.user) ? next() : res.status(403).json({ error: 'Seu perfil não tem acesso ao Comercial IA. Fale com o administrador da empresa.' }));
const idDe = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : null;
};
const ator = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id });
const alertasPublicos = (lista) => (lista || []).map((id) => ({ id, rotulo: ROTULO_SINAL[id] || id }));

// Erros da base viram resposta com status; o resto segue para o tratamento padrão.
const comErro = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof ConhecimentoError) return res.status(e.status).json({ error: e.message, ...(e.existenteId ? { existenteId: e.existenteId } : {}) });
      throw e;
    }
  });

const resumo = (d) => ({
  id: d.id,
  tipo: d.tipo,
  titulo: d.titulo,
  origem: d.origem,
  chars: d.chars,
  status: d.status,
  versao: d.versao,
  trechos: d.trechos ?? undefined,
  alertas: alertasPublicos(d.alertas),
  criadoPor: d.criado_por_nome ?? null,
  criadoEm: d.criado_em,
  atualizadoEm: d.atualizado_em,
  aprovadoPor: d.aprovado_por_nome ?? null,
  aprovadoEm: d.aprovado_em,
  indexadoEm: d.indexado_em,
});

async function nomes(ids) {
  const lista = [...new Set(ids.filter(Boolean))];
  if (!lista.length) return new Map();
  const rows = await db.all('SELECT id, name FROM users WHERE id = ANY($1::int[])', [lista]);
  return new Map(rows.map((r) => [r.id, r.name]));
}

export function registerComercialConhecimentoRoutes(app) {
  const base = '/api/comercial/conhecimento';

  app.get(base, requireOrg(), naArea, exigeVer, h(async (req, res) => {
    const orgId = req.user.orgId;
    let vetorNoBanco = false;
    const docs = await comOrg(orgId, async (t) => {
      vetorNoBanco = await colunaVetor(t);
      return t.all(
        `SELECT d.id, d.tipo, d.titulo, d.origem, d.chars, d.status, d.versao, d.alertas, d.criado_por, d.criado_em, d.atualizado_em,
                d.aprovado_por, d.aprovado_em, d.indexado_em, (SELECT COUNT(*)::int FROM com_kb_trechos x WHERE x.documento_id = d.id) AS trechos
           FROM com_kb_documentos d WHERE d.org_id = $1 ORDER BY d.atualizado_em DESC, d.id DESC`,
        [orgId],
      );
    });
    const n = await nomes(docs.flatMap((d) => [d.criado_por, d.aprovado_por]));
    const usados = docs.reduce((s, d) => s + d.chars, 0);
    res.json({
      documentos: docs.map((d) => resumo({ ...d, criado_por_nome: n.get(d.criado_por), aprovado_por_nome: n.get(d.aprovado_por) })),
      limite: { usado: usados, maximo: MAX_TEXTO_EMPRESA, porDocumento: MAX_TEXTO_DOCUMENTO },
      busca: { significado: embeddingsDisponiveis() && vetorNoBanco, chave: embeddingsDisponiveis(), pgvector: vetorNoBanco },
      podeEditar: can(req.user, 'leads_configurar'),
    });
  }));

  // Testar a busca como o agente vai buscar: só conteúdo aprovado, palavras e significado.
  app.post(`${base}/buscar`, requireOrg(), naArea, exigeVer, h(async (req, res) => {
    const pergunta = limparTextoEntrada(req.body?.pergunta, 1000);
    if (!pergunta) return res.status(400).json({ error: 'Escreva uma pergunta.' });
    res.json(await buscarConhecimento(req.user.orgId, pergunta, { limite: 5, lacuna: { origem: 'teste' } }));
  }));

  // Gera os vetores que faltam (ex.: depois de configurar a chave da Voyage). Idempotente.
  app.post(`${base}/reindexar`, requireOrg('leads_configurar'), naArea, h(async (req, res) => {
    const orgId = req.user.orgId;
    if (!embeddingsDisponiveis()) return res.status(409).json({ error: 'A busca por significado está desligada: falta a chave da Voyage AI no servidor. A busca por palavras funciona normalmente.' });
    const docs = await comOrg(orgId, async (t) => {
      if (!(await colunaVetor(t))) return null;
      return t.all('SELECT DISTINCT d.id, d.versao FROM com_kb_documentos d JOIN com_kb_trechos x ON x.documento_id = d.id WHERE x.embedding IS NULL');
    });
    if (docs === null) return res.status(409).json({ error: 'O banco não tem a extensão pgvector. A busca por palavras funciona normalmente.' });
    for (const d of docs) await enqueue('comercial_kb_indexar', { orgId, documentoId: d.id, versao: d.versao });
    res.json({ documentos: docs.length });
  }));

  // ---------- Lacunas ----------
  app.get(`${base}/lacunas`, requireOrg(), naArea, exigeVer, h(async (req, res) => {
    const status = ['aberta', 'resolvida', 'ignorada'].includes(req.query.status) ? req.query.status : 'aberta';
    const orgId = req.user.orgId;
    const rows = await comOrg(orgId, (t) =>
      t.all(
        `SELECT l.id, l.pergunta, l.origem, l.ocorrencias, l.status, l.documento_id, l.primeira_em, l.ultima_em, l.resolvida_em, d.status AS documento_status
           FROM com_kb_lacunas l LEFT JOIN com_kb_documentos d ON d.id = l.documento_id
          WHERE l.org_id = $1 AND l.status = $2 ORDER BY l.ocorrencias DESC, l.ultima_em DESC LIMIT 200`,
        [orgId, status],
      ),
    );
    res.json({
      lacunas: rows.map((l) => ({ id: l.id, pergunta: l.pergunta, origem: l.origem, ocorrencias: l.ocorrencias, status: l.status, documentoId: l.documento_id, documentoStatus: l.documento_status ?? null, primeiraEm: l.primeira_em, ultimaEm: l.ultima_em, resolvidaEm: l.resolvida_em })),
      podeEditar: can(req.user, 'leads_configurar'),
    });
  }));

  // Resolver: vira pergunta frequente em rascunho (precisa de aprovação). Ou ignorar (volta se a pergunta se repetir).
  app.post(`${base}/lacunas/:id`, requireOrg('leads_configurar'), naArea, comErro(async (req, res) => {
    const id = idDe(req.params.id);
    if (!id) return res.status(404).json({ error: 'Lacuna não encontrada.' });
    const orgId = req.user.orgId;
    const ignorar = req.body?.ignorar === true;
    const r = await comOrg(orgId, async (t) => {
      const l = await t.get("SELECT id, pergunta, status FROM com_kb_lacunas WHERE id = $1", [id]);
      if (!l) return null;
      if (l.status !== 'aberta') throw new ConhecimentoError('Esta lacuna já foi tratada.', 409);
      if (ignorar) {
        await t.run("UPDATE com_kb_lacunas SET status = 'ignorada', resolvida_por = $2, resolvida_em = now() WHERE id = $1", [id, req.user.id]);
        return { l, ignorada: true };
      }
      const pergunta = limparTextoEntrada(req.body?.pergunta, 500) || l.pergunta;
      const c = await prepararConteudo({ tipo: 'faq', pergunta, resposta: req.body?.resposta });
      const doc = await criarDocumento(t, orgId, req.user.id, c);
      await t.run("UPDATE com_kb_lacunas SET status = 'resolvida', documento_id = $2, resolvida_por = $3, resolvida_em = now() WHERE id = $1", [id, doc.id, req.user.id]);
      return { l, doc, c };
    });
    if (!r) return res.status(404).json({ error: 'Lacuna não encontrada.' });
    if (r.ignorada) {
      await audit({ ...ator(req), action: 'comercial.kb_lacuna_ignorada', entity: 'com_kb_lacuna', entityId: id, after: { pergunta: r.l.pergunta } });
      return res.json({ lacuna: { id, status: 'ignorada' } });
    }
    await audit({ ...ator(req), action: 'comercial.kb_incluido', entity: 'com_kb_documento', entityId: r.doc.id, after: { tipo: 'faq', titulo: r.c.titulo, chars: r.c.texto.length, trechos: r.doc.trechos, alertas: r.doc.alertas, lacuna: id } });
    if (embeddingsDisponiveis()) await enqueue('comercial_kb_indexar', { orgId, documentoId: r.doc.id, versao: 1 });
    res.status(201).json({ lacuna: { id, status: 'resolvida' }, documento: { id: r.doc.id, status: 'rascunho', alertas: alertasPublicos(r.doc.alertas) } });
  }));

  // ---------- Avaliação da busca ----------
  app.get(`${base}/avaliacao`, requireOrg(), naArea, exigeVer, h(async (req, res) => {
    const orgId = req.user.orgId;
    const r = await comOrg(orgId, async (t) => ({
      casos: await t.all(
        `SELECT c.id, c.pergunta, c.documento_id, c.trecho_esperado, c.sem_resposta, d.titulo AS documento_titulo
           FROM com_kb_avaliacao_casos c LEFT JOIN com_kb_documentos d ON d.id = c.documento_id WHERE c.org_id = $1 ORDER BY c.id`,
        [orgId],
      ),
      rodadas: await t.all('SELECT id, modo, total, acertos_top1, acertos_top3, mrr, evidencia_certa, com_resposta, sem_resposta, executada_por, executada_em FROM com_kb_avaliacoes WHERE org_id = $1 ORDER BY id DESC LIMIT 10', [orgId]),
    }));
    const n = await nomes(r.rodadas.map((x) => x.executada_por));
    res.json({
      casos: r.casos.map((c) => ({ id: c.id, pergunta: c.pergunta, documentoId: c.documento_id, documentoTitulo: c.documento_titulo ?? null, trechoEsperado: c.trecho_esperado, semResposta: c.sem_resposta })),
      rodadas: r.rodadas.map((x) => ({ id: x.id, modo: x.modo, total: x.total, acertosTop1: x.acertos_top1, acertosTop3: x.acertos_top3, mrr: Number(x.mrr), evidenciaCerta: x.evidencia_certa, comResposta: x.com_resposta, semResposta: x.sem_resposta, executadaPor: n.get(x.executada_por) ?? null, executadaEm: x.executada_em })),
      maxCasos: MAX_CASOS,
      podeEditar: can(req.user, 'leads_configurar'),
    });
  }));

  app.post(`${base}/avaliacao/casos`, requireOrg('leads_configurar'), naArea, comErro(async (req, res) => {
    const orgId = req.user.orgId;
    const b = req.body || {};
    const pergunta = limparTextoEntrada(b.pergunta, 500);
    const semResposta = b.semResposta === true;
    const trecho = semResposta ? null : limparTextoEntrada(b.trechoEsperado, 300) || null;
    const documentoId = semResposta ? null : b.documentoId ? idDe(b.documentoId) : null;
    if (!pergunta) throw new ConhecimentoError('Escreva a pergunta do caso.');
    if (!semResposta && !trecho && !documentoId) throw new ConhecimentoError('Diga onde está a resposta (conteúdo ou trecho esperado) ou marque que a base não deve ter resposta.');
    const c = await comOrg(orgId, async (t) => {
      const total = await t.get('SELECT COUNT(*)::int AS n FROM com_kb_avaliacao_casos WHERE org_id = $1', [orgId]);
      if (total.n >= MAX_CASOS) throw new ConhecimentoError(`O limite é de ${MAX_CASOS} casos por empresa.`);
      if (documentoId && !(await t.get('SELECT 1 FROM com_kb_documentos WHERE id = $1', [documentoId]))) throw new ConhecimentoError('Conteúdo esperado não encontrado.');
      return t.get('INSERT INTO com_kb_avaliacao_casos (org_id, pergunta, documento_id, trecho_esperado, sem_resposta, criado_por) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [orgId, pergunta, documentoId, trecho, semResposta, req.user.id]);
    });
    res.status(201).json({ caso: { id: c.id } });
  }));

  app.delete(`${base}/avaliacao/casos/:id`, requireOrg('leads_configurar'), naArea, h(async (req, res) => {
    const id = idDe(req.params.id);
    const orgId = req.user.orgId;
    const r = id ? await comOrg(orgId, (t) => t.get('DELETE FROM com_kb_avaliacao_casos WHERE id = $1 RETURNING id', [id])) : null;
    if (!r) return res.status(404).json({ error: 'Caso não encontrado.' });
    res.json({ ok: true });
  }));

  app.post(`${base}/avaliacao/executar`, requireOrg('leads_configurar'), naArea, h(async (req, res) => {
    const r = await executarAvaliacao(req.user.orgId, req.user.id);
    if (!r) return res.status(400).json({ error: 'Cadastre ao menos um caso antes de avaliar.' });
    await audit({ ...ator(req), action: 'comercial.kb_avaliacao', entity: 'com_kb_avaliacao', entityId: r.id, after: { modo: r.modo, total: r.total, acertosTop1: r.acertosTop1, acertosTop3: r.acertosTop3, mrr: r.mrr, evidenciaCerta: r.evidenciaCerta } });
    res.status(201).json({ avaliacao: r });
  }));

  app.get(`${base}/:id`, requireOrg(), naArea, exigeVer, h(async (req, res) => {
    const id = idDe(req.params.id);
    if (!id) return res.status(404).json({ error: 'Conteúdo não encontrado.' });
    const orgId = req.user.orgId;
    const r = await comOrg(orgId, async (t) => {
      const d = await t.get('SELECT * FROM com_kb_documentos WHERE id = $1', [id]);
      if (!d) return null;
      const trechos = await t.all('SELECT id, ordem, secao, texto, alertas FROM com_kb_trechos WHERE documento_id = $1 ORDER BY ordem', [id]);
      return { d, trechos };
    });
    if (!r) return res.status(404).json({ error: 'Conteúdo não encontrado.' });
    const n = await nomes([r.d.criado_por, r.d.aprovado_por]);
    res.json({
      documento: { ...resumo({ ...r.d, trechos: r.trechos.length, criado_por_nome: n.get(r.d.criado_por), aprovado_por_nome: n.get(r.d.aprovado_por) }), texto: r.d.texto },
      trechos: r.trechos.map((x) => ({ id: x.id, ordem: x.ordem, secao: x.secao, texto: x.texto, alertas: alertasPublicos(x.alertas) })),
      podeEditar: can(req.user, 'leads_configurar'),
    });
  }));

  app.post(base, requireOrg('leads_configurar'), naArea, comErro(async (req, res) => {
    const orgId = req.user.orgId;
    const c = await prepararConteudo(req.body || {});
    const r = await comOrg(orgId, (t) => criarDocumento(t, orgId, req.user.id, c));
    await audit({ ...ator(req), action: 'comercial.kb_incluido', entity: 'com_kb_documento', entityId: r.id, after: { tipo: c.tipo, titulo: c.titulo, origem: c.origem, chars: c.texto.length, trechos: r.trechos, alertas: r.alertas } });
    if (embeddingsDisponiveis()) await enqueue('comercial_kb_indexar', { orgId, documentoId: r.id, versao: 1 });
    res.status(201).json({ documento: { id: r.id, status: 'rascunho', trechos: r.trechos, alertas: alertasPublicos(r.alertas) } });
  }));

  // Edição de texto e pergunta frequente. Volta para rascunho: precisa de nova aprovação.
  app.patch(`${base}/:id`, requireOrg('leads_configurar'), naArea, comErro(async (req, res) => {
    const id = idDe(req.params.id);
    if (!id) return res.status(404).json({ error: 'Conteúdo não encontrado.' });
    const orgId = req.user.orgId;
    const b = req.body || {};
    const r = await comOrg(orgId, async (t) => {
      const d = await t.get('SELECT id, tipo, titulo, texto, status, versao FROM com_kb_documentos WHERE id = $1', [id]);
      if (!d) return null;
      let titulo = d.titulo;
      let texto = d.texto;
      if (d.tipo === 'faq') {
        if (b.pergunta !== undefined) titulo = limparTextoEntrada(b.pergunta, 500);
        if (b.resposta !== undefined) texto = limparTextoEntrada(b.resposta, 8000);
      } else {
        if (b.titulo !== undefined) titulo = limparTextoEntrada(b.titulo, 160);
        if (b.texto !== undefined) {
          if (d.tipo !== 'texto') throw new ConhecimentoError('Arquivo e link não são editados aqui: inclua a versão nova e remova a antiga.');
          texto = limparTextoEntrada(b.texto, MAX_TEXTO_DOCUMENTO + 1);
          if (texto.length > MAX_TEXTO_DOCUMENTO) throw new ConhecimentoError(`O texto passa de ${MAX_TEXTO_DOCUMENTO.toLocaleString('pt-BR')} caracteres.`);
        }
      }
      if (!titulo || !texto) throw new ConhecimentoError('Título e texto não podem ficar vazios.');
      const hash = hashDe(d.tipo, titulo, texto);
      const outro = await t.get('SELECT id FROM com_kb_documentos WHERE hash = $1 AND id <> $2', [hash, id]);
      if (outro) throw new ConhecimentoError('Já existe um conteúdo igual na base.', 409, { existenteId: outro.id });
      await t.run(
        `UPDATE com_kb_documentos SET titulo = $2, texto = $3, hash = $4, chars = $5, status = 'rascunho', versao = versao + 1,
                aprovado_por = NULL, aprovado_em = NULL, indexado_em = NULL, atualizado_em = now() WHERE id = $1`,
        [id, titulo, texto, hash, texto.length],
      );
      const rec = await recortar(t, orgId, { id, tipo: d.tipo, titulo, texto });
      await t.run('UPDATE com_kb_documentos SET alertas = $2 WHERE id = $1', [id, JSON.stringify(rec.alertas)]);
      return { antes: { titulo: d.titulo, status: d.status, versao: d.versao }, versao: d.versao + 1, trechos: rec.trechos, alertas: rec.alertas };
    });
    if (!r) return res.status(404).json({ error: 'Conteúdo não encontrado.' });
    await audit({ ...ator(req), action: 'comercial.kb_editado', entity: 'com_kb_documento', entityId: id, before: r.antes, after: { status: 'rascunho', versao: r.versao, trechos: r.trechos, alertas: r.alertas } });
    if (embeddingsDisponiveis()) await enqueue('comercial_kb_indexar', { orgId, documentoId: id, versao: r.versao });
    res.json({ documento: { id, status: 'rascunho', versao: r.versao, trechos: r.trechos, alertas: alertasPublicos(r.alertas) } });
  }));

  // Aprovação: só então o conteúdo entra na busca. Com alertas, exige confirmação explícita de quem aprova.
  app.post(`${base}/:id/aprovar`, requireOrg('leads_configurar'), naArea, comErro(async (req, res) => {
    const id = idDe(req.params.id);
    if (!id) return res.status(404).json({ error: 'Conteúdo não encontrado.' });
    const orgId = req.user.orgId;
    const r = await comOrg(orgId, async (t) => {
      const d = await t.get('SELECT id, status, versao, alertas FROM com_kb_documentos WHERE id = $1', [id]);
      if (!d) return null;
      if (d.status === 'aprovado') return { ja: true, d };
      if ((d.alertas || []).length && req.body?.confirmarAlertas !== true) {
        throw new ConhecimentoError('Este conteúdo tem trechos que parecem instruções para a IA. Revise os alertas e confirme para aprovar.', 409);
      }
      await t.run("UPDATE com_kb_documentos SET status = 'aprovado', aprovado_por = $2, aprovado_em = now() WHERE id = $1", [id, req.user.id]);
      return { d };
    });
    if (!r) return res.status(404).json({ error: 'Conteúdo não encontrado.' });
    if (!r.ja) await audit({ ...ator(req), action: 'comercial.kb_aprovado', entity: 'com_kb_documento', entityId: id, before: { status: r.d.status }, after: { status: 'aprovado', versao: r.d.versao, alertasConfirmados: r.d.alertas || [] } });
    res.json({ documento: { id, status: 'aprovado' } });
  }));

  app.post(`${base}/:id/rascunho`, requireOrg('leads_configurar'), naArea, comErro(async (req, res) => {
    const id = idDe(req.params.id);
    if (!id) return res.status(404).json({ error: 'Conteúdo não encontrado.' });
    const orgId = req.user.orgId;
    const d = await comOrg(orgId, async (t) => {
      const atual = await t.get('SELECT id, status FROM com_kb_documentos WHERE id = $1', [id]);
      if (atual?.status === 'aprovado') await t.run("UPDATE com_kb_documentos SET status = 'rascunho', aprovado_por = NULL, aprovado_em = NULL WHERE id = $1", [id]);
      return atual;
    });
    if (!d) return res.status(404).json({ error: 'Conteúdo não encontrado.' });
    if (d.status === 'aprovado') await audit({ ...ator(req), action: 'comercial.kb_suspenso', entity: 'com_kb_documento', entityId: id, before: { status: 'aprovado' }, after: { status: 'rascunho' } });
    res.json({ documento: { id, status: 'rascunho' } });
  }));

  app.delete(`${base}/:id`, requireOrg('leads_configurar'), naArea, comErro(async (req, res) => {
    const id = idDe(req.params.id);
    if (!id) return res.status(404).json({ error: 'Conteúdo não encontrado.' });
    const orgId = req.user.orgId;
    const d = await comOrg(orgId, (t) => t.get('DELETE FROM com_kb_documentos WHERE id = $1 RETURNING id, tipo, titulo, status', [id]));
    if (!d) return res.status(404).json({ error: 'Conteúdo não encontrado.' });
    await audit({ ...ator(req), action: 'comercial.kb_removido', entity: 'com_kb_documento', entityId: id, before: { tipo: d.tipo, titulo: d.titulo, status: d.status } });
    res.json({ ok: true });
  }));
}
