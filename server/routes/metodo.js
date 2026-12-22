// Método EC11 no portal da EC11: Banco de Críticas (e, nas próximas etapas, pré-diagnóstico e diagnósticos).
// Só os proprietários da EC11 (perfil 'owner' da empresa estúdio) leem e mantêm. Tudo auditado.
import { db } from '../db.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { xlsxRows } from '../agent/officeText.js';
import { CAMPOS, CriticaError, limparCritica, lerPlanilha } from '../../domain/bancoCriticas.js';

const MAX_ARQUIVO = 10 * 1024 * 1024;
const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
export const soProprietario = (req, res, next) =>
  req.user?.isProprietario ? next() : res.status(403).json({ error: 'O método da EC11 é mantido pelos proprietários da EC11.' });
const hm = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof CriticaError) return res.status(err.status || 400).json({ error: err.message });
      throw err;
    }
  });

const COLUNAS = {
  codigo: 'codigo',
  setor: 'setor',
  assunto: 'assunto',
  critica: 'critica',
  sintomas: 'sintomas',
  perguntasProblema: 'perguntas_problema',
  implicacoes: 'implicacoes',
  perguntasImplicacao: 'perguntas_implicacao',
  beneficios: 'beneficios',
  perguntasNecessidade: 'perguntas_necessidade',
  metricas: 'metricas',
  solucoes: 'solucoes',
  estrutural: 'estrutural',
  palavrasChave: 'palavras_chave',
};
export const criticaView = (r) => ({
  id: r.id,
  ...Object.fromEntries(Object.entries(COLUNAS).map(([k, col]) => [k, r[col]])),
  ativa: r.ativa,
  versao: r.versao,
  atualizadoEm: r.atualizado_em,
  atualizadoPorNome: r.atualizado_por_nome || null,
});

async function gravar(t, orgId, userId, c) {
  const cols = Object.values(COLUNAS);
  const vals = Object.keys(COLUNAS).map((k) => c[k]);
  return t.get(
    `INSERT INTO metodo_criticas (org_id, ${cols.join(', ')}, criado_por, atualizado_por)
     VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(', ')}, $${cols.length + 2}, $${cols.length + 2})
     ON CONFLICT (org_id, codigo) DO UPDATE SET ${cols.filter((x) => x !== 'codigo').map((x) => `${x} = EXCLUDED.${x}`).join(', ')},
       versao = metodo_criticas.versao + 1, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now(), ativa = true
     RETURNING *, (xmax <> 0) AS atualizou`,
    [orgId, ...vals, userId],
  );
}

export function registerMetodoRoutes(app) {
  app.get('/api/metodo/criticas', requireOrg(), soProprietario, h(async (req, res) => {
    const rows = await db.all(
      `SELECT c.*, u.name AS atualizado_por_nome FROM metodo_criticas c LEFT JOIN users u ON u.id = c.atualizado_por
        WHERE c.org_id = $1 ORDER BY c.setor, c.codigo`,
      [req.user.orgId],
    );
    res.json({ criticas: rows.map(criticaView), campos: CAMPOS.map(({ id, label, obrigatorio, max }) => ({ id, label, obrigatorio: Boolean(obrigatorio), max })) });
  }));

  app.post('/api/metodo/criticas', requireOrg(), soProprietario, hm(async (req, res) => {
    const c = limparCritica(req.body);
    const existe = await db.get('SELECT id FROM metodo_criticas WHERE org_id = $1 AND codigo = $2', [req.user.orgId, c.codigo]);
    if (existe) return res.status(409).json({ error: `Já existe a crítica ${c.codigo}. Edite a que existe ou use outro ID.` });
    const r = await gravar(db, req.user.orgId, req.user.id, c);
    await audit({ ...actor(req), action: 'criou uma crítica no Banco de Críticas', entity: 'critica', entityId: r.id, after: { codigo: c.codigo, setor: c.setor } });
    res.status(201).json({ critica: criticaView(r) });
  }));

  app.put('/api/metodo/criticas/:id', requireOrg(), soProprietario, hm(async (req, res) => {
    const atual = await db.get('SELECT * FROM metodo_criticas WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!atual) return res.status(404).json({ error: 'Crítica não encontrada.' });
    const c = limparCritica({ ...criticaView(atual), ...req.body });
    if (c.codigo !== atual.codigo && (await db.get('SELECT id FROM metodo_criticas WHERE org_id = $1 AND codigo = $2', [req.user.orgId, c.codigo])))
      return res.status(409).json({ error: `Já existe a crítica ${c.codigo}.` });
    const sets = Object.values(COLUNAS);
    const r = await db.get(
      `UPDATE metodo_criticas SET ${sets.map((col, i) => `${col} = $${i + 3}`).join(', ')}, versao = versao + 1, atualizado_por = $${sets.length + 3}, atualizado_em = now()
        WHERE id = $1 AND org_id = $2 RETURNING *`,
      [atual.id, req.user.orgId, ...Object.keys(COLUNAS).map((k) => c[k]), req.user.id],
    );
    await audit({ ...actor(req), action: 'editou uma crítica do Banco de Críticas', entity: 'critica', entityId: r.id, before: { codigo: atual.codigo, versao: atual.versao }, after: { codigo: r.codigo, versao: r.versao } });
    res.json({ critica: criticaView(r) });
  }));

  // Desativar não apaga: a crítica sai do motor e pode voltar.
  app.post('/api/metodo/criticas/:id/ativa', requireOrg(), soProprietario, h(async (req, res) => {
    const ativa = req.body?.ativa !== false;
    const r = await db.get('UPDATE metodo_criticas SET ativa = $3, atualizado_por = $4, atualizado_em = now() WHERE id = $1 AND org_id = $2 RETURNING *', [Number(req.params.id), req.user.orgId, ativa, req.user.id]);
    if (!r) return res.status(404).json({ error: 'Crítica não encontrada.' });
    await audit({ ...actor(req), action: ativa ? 'reativou uma crítica do Banco de Críticas' : 'desativou uma crítica do Banco de Críticas', entity: 'critica', entityId: r.id, after: { codigo: r.codigo, ativa } });
    res.json({ critica: criticaView(r) });
  }));

  // Importação da planilha (.xlsx): cria as novas e atualiza as que já existem pelo ID. Com "previa", só confere.
  app.post('/api/metodo/criticas/importar', requireOrg(), soProprietario, hm(async (req, res) => {
    const nome = String(req.body?.fileName || '').slice(0, 200);
    if (!/\.xlsx$/i.test(nome)) throw new CriticaError('Envie a planilha em .xlsx.');
    const buf = Buffer.from(String(req.body?.data || ''), 'base64');
    if (!buf.length || buf.length > MAX_ARQUIVO) throw new CriticaError('Arquivo vazio ou maior que 10 MB.');
    let abas;
    try {
      abas = await xlsxRows(buf);
    } catch {
      throw new CriticaError('Não consegui ler a planilha. Confira se é um .xlsx válido.');
    }
    const aba = abas.find((a) => a.rows.length > 1);
    if (!aba) throw new CriticaError('A planilha está vazia.');
    const { criticas, erros } = lerPlanilha(aba.rows);
    const existentes = new Set((await db.all('SELECT codigo FROM metodo_criticas WHERE org_id = $1', [req.user.orgId])).map((r) => r.codigo));
    const resumo = { aba: aba.nome, novas: criticas.filter((c) => !existentes.has(c.codigo)).length, atualizadas: criticas.filter((c) => existentes.has(c.codigo)).length, erros };
    if (req.body?.previa) return res.json({ previa: true, ...resumo, exemplos: criticas.slice(0, 5).map((c) => ({ codigo: c.codigo, setor: c.setor, critica: c.critica })) });
    await db.tx(async (t) => {
      for (const c of criticas) await gravar(t, req.user.orgId, req.user.id, c);
    });
    await audit({ ...actor(req), action: 'importou a planilha do Banco de Críticas', entity: 'critica', after: { arquivo: nome, novas: resumo.novas, atualizadas: resumo.atualizadas, erros: erros.length } });
    res.json({ previa: false, ...resumo });
  }));
}
