// MVP Ondas 2 e 3: fontes de dados (três portas), cargas auditadas, pendências (RN-08), de-para,
// status da Fundação (duas travas, RN-14) e a leitura financeira do mês com a origem de cada número.
// As regras ficam em domain/cargas.js e domain/financeiro.js; aqui só há leitura, gravação e auditoria.
import { db, json } from '../db.js';
import { requireOrg } from '../auth.js';
import { requireArea, escopoDe } from '../escopo.js';
import { pode } from '../../domain/acesso.js';
import { can } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { PORTAS, CATEGORIAS, MODELO_LANCAMENTOS, CargaError, checarPeriodo, lerPlanilhaLancamentos, auditarCarga, compararCargas, podeAprovar, lancamentosEfetivos } from '../../domain/cargas.js';
import { dePara, toLanc, fonteLiberada, mapaCompleto, leituraFinanceira } from '../dados.js';
import { ERPS, REGIMES, erpLiberado } from '../../domain/erp.js';

const liberado = (id) => erpLiberado(id, process.env.PENN_ERPS_LIBERADOS);
import { encrypt, decrypt } from '../crypto.js';
import { ADAPTADORES, ehErroErp, erpDaFonte } from '../connectors/erp.js';

const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const num = (v) => (v === null || v === undefined ? null : Number(v));
const MAX_ARQUIVO = 2_000_000;

class DadosError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const hd = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof CargaError || err instanceof DadosError || ehErroErp(err)) return res.status(err.status || 400).json({ error: err.message });
      throw err;
    }
  });

const sourceView = (r) => ({ id: r.id, name: r.name, port: r.port, portLabel: PORTAS[r.port]?.label, system: r.system, status: r.status, approvedAt: r.approved_at, createdAt: r.created_at, regime: r.regime, regimeLabel: REGIMES[r.regime], connected: Boolean(r.credentials_enc), lastSyncAt: r.last_sync_at });

// Grava uma carga já convertida em lançamentos: compara com a última carga aprovada do mesmo período e
// guarda as pendências. Vale para a planilha e para o ERP; nada substitui o valor antigo sozinho (RN-08).
async function gravarCarga(req, s, { period, lancamentos, erros, auditoria, fileName, original }) {
  const validos = lancamentos.filter((x) => x.data.startsWith(period));
  const prev = await db.get("SELECT id FROM data_loads WHERE org_id = $1 AND source_id = $2 AND period = $3 AND status = 'aprovada' ORDER BY approved_at DESC LIMIT 1", [req.user.orgId, s.id, period]);
  let pendencias = auditoria.pendencias;
  if (prev) {
    const anteriores = (await db.all('SELECT * FROM entries WHERE load_id = $1 AND active', [prev.id])).map(toLanc);
    pendencias = [...pendencias, ...compararCargas(anteriores, validos)];
  }
  const load = await db.tx(async (t) => {
    const l = await t.get(
      `INSERT INTO data_loads (org_id, source_id, period, file_name, original, declared_total, computed_total, by_center, row_errors, rows, previous_load_id, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [req.user.orgId, s.id, period, fileName, original, auditoria.totalInformado, auditoria.total, json(auditoria.porCentro), json(erros.slice(0, 200)), json(validos), prev?.id || null, req.user.id],
    );
    for (const p of pendencias) {
      await t.run('INSERT INTO data_pending (org_id, load_id, kind, key, previous_value, new_value, difference, text) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [req.user.orgId, l.id, p.tipo, p.chave, p.valorAnterior, p.valorNovo, p.diferenca, p.texto]);
    }
    return l;
  });
  return { load, pendencias };
}
const loadView = (r) => ({
  id: r.id,
  sourceId: r.source_id,
  sourceName: r.source_name,
  port: r.port,
  period: r.period,
  fileName: r.file_name,
  declaredTotal: num(r.declared_total),
  computedTotal: num(r.computed_total),
  byCenter: r.by_center,
  rowErrors: r.row_errors,
  rowCount: Array.isArray(r.rows) ? r.rows.length : undefined,
  status: r.status,
  previousLoadId: r.previous_load_id,
  rejectReason: r.reject_reason,
  createdAt: r.created_at,
  approvedAt: r.approved_at,
  pendingOpen: r.pending_open === undefined ? undefined : Number(r.pending_open),
});
const pendingView = (r) => ({
  id: r.id,
  loadId: r.load_id,
  kind: r.kind,
  key: r.key,
  previousValue: num(r.previous_value),
  newValue: num(r.new_value),
  difference: num(r.difference),
  text: r.text,
  status: r.status,
  decision: r.decision,
  decidedAt: r.decided_at,
  period: r.period,
  fileName: r.file_name,
});

const periodoAtual = () => new Date().toISOString().slice(0, 7);

// Todo dado carregado aqui é do Financeiro (lançamentos, cargas, de-para): além da capacidade da matriz, exige o
// escopo sobre a área Financeiro (domain/acesso.js). Ler números, cargas e pendências exige registros (o dono, quem é
// do Financeiro ou o superior acima dele); enviar, aprovar e decidir é agir. "Afeta" não abre número em dinheiro.
const FIN = 'financeiro';
// Cargas, pendências e de-para trazem valores: quem lê precisa também de uma capacidade ligada a eles.
const ler = requireArea(FIN, 'registros', { capacidade: ['financeiro', 'dados', 'aprovar'] });
const agir = requireArea(FIN, 'agir');

export function registerDadosRoutes(app) {
  // ---------- modelo, de-para ----------
  app.get('/api/data-model', requireOrg(), (req, res) =>
    res.json({ portas: PORTAS, categorias: CATEGORIAS, modelo: MODELO_LANCAMENTOS, erps: Object.fromEntries(Object.entries(ERPS).map(([k, v]) => [k, { label: v.label, pronto: liberado(k), motivo: liberado(k) ? null : v.motivo || null, campos: v.campos }])), regimes: REGIMES }),
  );

  app.get('/api/account-map', requireOrg(), ler, hd(async (req, res) => {
    const rows = await db.all('SELECT account, category, label FROM account_map WHERE org_id = $1 ORDER BY account', [req.user.orgId]);
    res.json({ map: rows, categorias: CATEGORIAS });
  }));

  app.put('/api/account-map', requireOrg('dados'), agir, hd(async (req, res) => {
    const items = Array.isArray(req.body?.map) ? req.body.map.slice(0, 2000) : null;
    if (!items) throw new DadosError('Envie a lista do de-para.');
    const clean2 = items.map((x) => ({ account: clean(x.account, 60), category: clean(x.category, 30), label: clean(x.label, 120) })).filter((x) => x.account);
    const bad = clean2.find((x) => !(x.category in CATEGORIAS));
    if (bad) throw new DadosError(`Categoria inválida para a conta ${bad.account}.`);
    const before = await db.all('SELECT account, category FROM account_map WHERE org_id = $1', [req.user.orgId]);
    await db.tx(async (t) => {
      await t.run('DELETE FROM account_map WHERE org_id = $1', [req.user.orgId]);
      for (const x of clean2) await t.run('INSERT INTO account_map (org_id, account, category, label) VALUES ($1, $2, $3, $4) ON CONFLICT (org_id, account) DO UPDATE SET category = EXCLUDED.category, label = EXCLUDED.label', [req.user.orgId, x.account, x.category, x.label]);
    });
    await audit({ ...actor(req), action: 'atualizou o de-para', entity: 'de_para', before, after: clean2.map(({ account, category }) => ({ account, category })) });
    res.json({ map: clean2 });
  }));

  // ---------- fontes ----------
  app.get('/api/data-sources', requireOrg(), ler, hd(async (req, res) => {
    const rows = await db.all('SELECT * FROM data_sources WHERE org_id = $1 ORDER BY id', [req.user.orgId]);
    res.json({ sources: rows.map(sourceView) });
  }));

  app.post('/api/data-sources', requireOrg('dados'), agir, hd(async (req, res) => {
    const name = clean(req.body?.name, 80);
    const port = clean(req.body?.port, 10);
    if (!name) throw new DadosError('Dê um nome à fonte de dados.');
    if (!(port in PORTAS)) throw new DadosError('Escolha a porta: API do ERP, planilha padronizada ou PDF.');
    if (port === 'api') {
      const erp = clean(req.body?.erp, 10).toLowerCase();
      const def = ERPS[erp];
      if (!def) throw new DadosError('Escolha o ERP.');
      if (!liberado(erp)) throw new DadosError(def.motivo);
      const cred = Object.fromEntries(def.campos.map((c) => [c.id, clean(req.body?.[c.id], 2000)]));
      const falta = def.campos.filter((c) => !cred[c.id]).map((c) => c.label.toLowerCase());
      if (falta.length) throw new DadosError(`Informe ${falta.join(', ')} gerados no ${def.label}.`);
      if (await db.get("SELECT id FROM data_sources WHERE org_id = $1 AND port = 'api' AND credentials_enc IS NOT NULL", [req.user.orgId])) throw new DadosError('A empresa já tem um ERP conectado.', 409);
      const regime = REGIMES[req.body?.regime] ? req.body.regime : 'competencia';
      const testada = await ADAPTADORES[erp].testar(cred);
      // Reconectar reaproveita a fonte desconectada (com o histórico de cargas dela); não cria outra.
      const antiga = await db.get("SELECT id FROM data_sources WHERE org_id = $1 AND port = 'api' AND credentials_enc IS NULL ORDER BY id DESC LIMIT 1", [req.user.orgId]);
      const r = antiga
        ? await db.get('UPDATE data_sources SET name = $3, system = $4, credentials_enc = $5, regime = $6 WHERE id = $1 AND org_id = $2 RETURNING *', [antiga.id, req.user.orgId, name, def.label, encrypt(testada), regime])
        : await db.get('INSERT INTO data_sources (org_id, name, port, system, credentials_enc, regime) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *', [req.user.orgId, name, 'api', def.label, encrypt(testada), regime]);
      await audit({ ...actor(req), action: antiga ? `reconectou o ERP ${def.label}` : `conectou o ERP ${def.label}`, entity: 'fonte', entityId: r.id, after: { name, regime } });
      return res.status(201).json({ source: sourceView(r) });
    }
    if (port === 'pdf') throw new DadosError('A porta PDF chega com o serviço de leitura (OCR) escolhido na T-003. Use a planilha padronizada.');
    const r = await db.get('INSERT INTO data_sources (org_id, name, port, system) VALUES ($1, $2, $3, $4) RETURNING *', [req.user.orgId, name, port, clean(req.body?.system, 40) || 'Planilha']);
    await audit({ ...actor(req), action: 'cadastrou fonte de dados', entity: 'fonte', entityId: r.id, after: sourceView(r) });
    res.status(201).json({ source: sourceView(r) });
  }));

  app.post('/api/data-sources/:id/approve', requireOrg('dados'), agir, hd(async (req, res) => {
    const s = await db.get('SELECT * FROM data_sources WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!s) throw new DadosError('Fonte não encontrada.', 404);
    const r = await db.get("UPDATE data_sources SET status = 'aprovada', approved_by = $3, approved_at = now() WHERE id = $1 AND org_id = $2 RETURNING *", [s.id, req.user.orgId, req.user.id]);
    await audit({ ...actor(req), action: 'aprovou fonte de dados', entity: 'fonte', entityId: s.id, before: { status: s.status }, after: { status: 'aprovada' } });
    res.json({ source: sourceView(r) });
  }));

  // Desconectar o ERP: apaga os tokens do cofre. O histórico (cargas, lançamentos e auditoria) fica. Sem conexão a
  // fonte volta a "pendente", então os números do financeiro que dependiam dela deixam de sair até reconectar e aprovar.
  app.post('/api/data-sources/:id/desconectar', requireOrg('dados'), agir, hd(async (req, res) => {
    const s = await db.get('SELECT * FROM data_sources WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!s) throw new DadosError('Fonte não encontrada.', 404);
    if (s.port !== 'api' || !s.credentials_enc) throw new DadosError('Esta fonte não está conectada a um ERP.');
    await db.run("UPDATE data_sources SET credentials_enc = NULL, status = 'pendente', approved_by = NULL, approved_at = NULL WHERE id = $1 AND org_id = $2", [s.id, req.user.orgId]);
    await audit({ ...actor(req), action: `desconectou o ERP ${s.system}`, entity: 'fonte', entityId: s.id, before: { status: s.status, connected: true }, after: { status: 'pendente', connected: false } });
    res.json({ ok: true });
  }));

  // ---------- cargas ----------
  app.get('/api/data-sources/:id/loads', requireOrg(), ler, hd(async (req, res) => {
    const rows = await db.all(
      `SELECT l.id, l.source_id, l.period, l.file_name, l.declared_total, l.computed_total, l.by_center, l.row_errors, l.status, l.previous_load_id, l.reject_reason, l.created_at, l.approved_at,
              s.name AS source_name, s.port, (SELECT COUNT(*) FROM data_pending p WHERE p.load_id = l.id AND p.status = 'aberta') AS pending_open
       FROM data_loads l JOIN data_sources s ON s.id = l.source_id
       WHERE l.org_id = $1 AND l.source_id = $2 ORDER BY l.id DESC`,
      [req.user.orgId, Number(req.params.id)],
    );
    res.json({ loads: rows.map(loadView) });
  }));

  // Fluxo de uma carga: lê o arquivo, converte pelo de-para, audita período e totais, compara com a carga anterior
  // do mesmo período. O que não bate vira pendência; nada substitui o valor antigo sozinho (RN-08).
  app.post('/api/data-sources/:id/loads', requireOrg('dados'), agir, hd(async (req, res) => {
    const s = await db.get('SELECT * FROM data_sources WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!s) throw new DadosError('Fonte não encontrada.', 404);
    if (s.port !== 'planilha') throw new DadosError('Esta porta ainda não recebe cargas no MVP.');
    const period = checarPeriodo(clean(req.body?.period, 7));
    const content = String(req.body?.content ?? '');
    if (!content.trim()) throw new DadosError('Envie o arquivo da planilha.');
    if (content.length > MAX_ARQUIVO) throw new DadosError('O arquivo passa de 2 MB. Divida por período.');
    const { lancamentos, erros } = lerPlanilhaLancamentos(content);
    const auditoria = auditarCarga({ lancamentos, periodo: period, totalInformado: req.body?.declaredTotal, dePara: await dePara(req.user.orgId) });
    const { load, pendencias } = await gravarCarga(req, s, { period, lancamentos, erros, auditoria, fileName: clean(req.body?.fileName, 160) || 'planilha.csv', original: content });
    await audit({ ...actor(req), action: 'enviou carga', entity: 'carga', entityId: load.id, after: { period, fileName: load.file_name, total: auditoria.total, pendencias: pendencias.length } });
    res.status(201).json({ load: loadView({ ...load, source_name: s.name, port: s.port, pending_open: pendencias.length }), pending: pendencias.length, rowErrors: erros });
  }));

  // Porta "dado nativo": lê o financeiro do ERP, converte em lançamentos (domain/erp.js) e grava como carga.
  // A carga passa pela mesma auditoria e espera aprovação, como a planilha.
  app.post('/api/data-sources/:id/sync', requireOrg('dados'), agir, hd(async (req, res) => {
    const s = await db.get('SELECT * FROM data_sources WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!s) throw new DadosError('Fonte não encontrada.', 404);
    if (s.port !== 'api' || !s.credentials_enc) throw new DadosError('Esta fonte não é um ERP conectado.');
    const period = checarPeriodo(clean(req.body?.period, 7));
    const { load, pendencias, titulos } = await lerMesDoErp(req, s, period);
    res.status(201).json({ load: loadView({ ...load, source_name: s.name, port: s.port, pending_open: pendencias.length }), pending: pendencias.length, titulos });
  }));

  // Botão "Ler e aprovar o mês" (ERP): aprova a fonte, lê o mês (ou usa a leitura pendente do mesmo mês), grava o
  // de-para que a pessoa escolheu agora, confirma as pendências de de-para já resolvidas e aprova a carga, numa ação.
  // Para e devolve o que falta quando há conta sem de-para ou diferença contra a leitura já aprovada (RN-08):
  // essas decisões continuam da pessoa. Exige as duas capacidades da matriz: enviar dados e aprovar.
  app.post('/api/data-sources/:id/carregar', requireOrg('dados'), agir, hd(async (req, res) => {
    if (!can(req.user, 'aprovar')) throw new DadosError('Ler e aprovar numa ação só exige também a permissão de aprovar. Use "Ler o mês" e peça a aprovação.', 403);
    const s = await db.get('SELECT * FROM data_sources WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!s) throw new DadosError('Fonte não encontrada.', 404);
    if (s.port !== 'api' || !s.credentials_enc) throw new DadosError('Esta fonte não é um ERP conectado.');
    const period = checarPeriodo(clean(req.body?.period, 7));

    // De-para escolhido agora (só as contas enviadas; o resto do de-para fica como está).
    const novos = (Array.isArray(req.body?.dePara) ? req.body.dePara.slice(0, 500) : [])
      .map((x) => ({ account: clean(x.account, 60), category: clean(x.category, 30) }))
      .filter((x) => x.account && x.category);
    const bad = novos.find((x) => !(x.category in CATEGORIAS));
    if (bad) throw new DadosError(`Categoria inválida para a conta ${bad.account}.`);
    if (novos.length) {
      await db.tx(async (t) => {
        for (const x of novos) await t.run('INSERT INTO account_map (org_id, account, category) VALUES ($1, $2, $3) ON CONFLICT (org_id, account) DO UPDATE SET category = EXCLUDED.category', [req.user.orgId, x.account, x.category]);
      });
      await audit({ ...actor(req), action: 'atualizou o de-para', entity: 'de_para', after: novos });
    }

    if (s.status !== 'aprovada') {
      await db.run("UPDATE data_sources SET status = 'aprovada', approved_by = $3, approved_at = now() WHERE id = $1 AND org_id = $2", [s.id, req.user.orgId, req.user.id]);
      await audit({ ...actor(req), action: 'aprovou fonte de dados', entity: 'fonte', entityId: s.id, before: { status: s.status }, after: { status: 'aprovada' } });
    }

    let load = await db.get("SELECT * FROM data_loads WHERE org_id = $1 AND source_id = $2 AND period = $3 AND status = 'pendente' ORDER BY id DESC LIMIT 1", [req.user.orgId, s.id, period]);
    let titulos = null;
    if (!load) ({ load, titulos } = await lerMesDoErp(req, s, period));

    const map = await dePara(req.user.orgId);
    const abertas = await db.all("SELECT * FROM data_pending WHERE load_id = $1 AND status = 'aberta' ORDER BY id", [load.id]);
    for (const p of abertas.filter((x) => x.kind === 'de_para' && map[x.key])) {
      await db.run("UPDATE data_pending SET status = 'decidida', decision = 'aceitar', decided_by = $2, decided_at = now() WHERE id = $1", [p.id, req.user.id]);
      await audit({ ...actor(req), action: 'decidiu pendência de dado', entity: 'pendencia', entityId: p.id, before: { status: 'aberta' }, after: { status: 'decidida', decision: 'aceitar', categoria: map[p.key] } });
    }
    const restam = abertas.filter((x) => !(x.kind === 'de_para' && map[x.key]));
    if (restam.length) {
      const semDePara = restam.filter((x) => x.kind === 'de_para').map((x) => ({ conta: x.key, valor: num(x.new_value) }));
      const outras = restam.filter((x) => x.kind !== 'de_para').map((x) => ({ id: x.id, tipo: x.kind, texto: x.text }));
      return res.json({ status: semDePara.length ? 'falta_de_para' : 'falta_decidir', loadId: load.id, period, titulos, semDePara, outras });
    }
    const entries = await aprovarCarga(req, load);
    res.json({ status: 'aprovada', loadId: load.id, period, titulos, entries });
  }));

  async function lerMesDoErp(req, s, period) {
    const erp = erpDaFonte(s);
    if (!erp || !ADAPTADORES[erp]) throw new DadosError(`A leitura do ${s.system} ainda não está ligada.`);
    // Token renovado no meio da leitura é gravado na hora: o ERP pode descartar o anterior.
    const gravar = (novo) => db.run('UPDATE data_sources SET credentials_enc = $3 WHERE id = $1 AND org_id = $2', [s.id, req.user.orgId, encrypt(novo)]);
    const lido = await ADAPTADORES[erp].ler(decrypt(s.credentials_enc), { period, regime: s.regime }, gravar);
    const { ignorados } = lido;
    const doMes = lido.lancamentos;
    if (!doMes.length) throw new DadosError(`O ${s.system} não tem títulos em ${period} pelo regime de ${REGIMES[s.regime].toLowerCase()}.`);
    // Dado nativo: o total de referência é a soma do próprio ERP; a auditoria confere centros e de-para.
    const total = Math.round(doMes.reduce((t, x) => t + x.valor, 0) * 100) / 100;
    const auditoria = auditarCarga({ lancamentos: doMes, periodo: period, totalInformado: String(total).replace('.', ','), dePara: await dePara(req.user.orgId) });
    const erros = lido.completo ? [] : [{ linha: 0, erro: 'O ERP tem mais de 20 mil títulos; a leitura parou no limite. Fale com a EC11.' }];
    const original = JSON.stringify({ erp: s.system, regime: s.regime, periodo: period, titulos: doMes.length, ignorados: ignorados.length });
    const { load, pendencias } = await gravarCarga(req, s, { period, lancamentos: doMes, erros, auditoria, fileName: `${s.system} ${period}`, original });
    await db.run('UPDATE data_sources SET last_sync_at = now() WHERE id = $1 AND org_id = $2', [s.id, req.user.orgId]);
    await audit({ ...actor(req), action: `sincronizou o ${s.system}`, entity: 'carga', entityId: load.id, after: { period, total: auditoria.total, titulos: doMes.length, pendencias: pendencias.length } });
    return { load, pendencias, titulos: doMes.length };
  }

  // Aprovar a carga: só com as pendências decididas. Libera a trava de fonte e passa a valer no financeiro.
  app.post('/api/data-loads/:id/approve', requireOrg('aprovar'), agir, hd(async (req, res) => {
    const l = await db.get('SELECT * FROM data_loads WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!l) throw new DadosError('Carga não encontrada.', 404);
    if (l.status !== 'pendente') throw new DadosError('Esta carga já foi decidida.');
    const entries = await aprovarCarga(req, l);
    res.json({ ok: true, entries });
  }));

  // Aprovação da carga (rota de aprovação e botão "Ler e aprovar"): só com a fonte aprovada e as pendências decididas.
  async function aprovarCarga(req, l) {
    const src = await db.get('SELECT * FROM data_sources WHERE id = $1 AND org_id = $2', [l.source_id, req.user.orgId]);
    if (src.status !== 'aprovada') throw new DadosError('Aprove a fonte de dados antes da carga.');
    const pend = (await db.all('SELECT * FROM data_pending WHERE load_id = $1', [l.id])).map((p) => ({ tipo: p.kind, chave: p.key, status: p.status, decisao: p.decision }));
    const gate = podeAprovar(pend);
    if (!gate.ok) throw new DadosError(gate.motivo);
    const anteriores = l.previous_load_id ? (await db.all('SELECT * FROM entries WHERE load_id = $1 AND active', [l.previous_load_id])).map(toLanc) : [];
    const efetivos = lancamentosEfetivos({ novos: l.rows, anteriores, pendencias: pend });
    await db.tx(async (t) => {
      await t.run('UPDATE entries SET active = false WHERE org_id = $1 AND source_id = $2 AND period = $3 AND active', [l.org_id, l.source_id, l.period]);
      for (const x of efetivos) {
        await t.run('INSERT INTO entries (org_id, load_id, source_id, period, entry_date, account, cost_center, amount, description, port) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [l.org_id, l.id, l.source_id, l.period, x.data, x.conta, x.centroCusto, x.valor, x.descricao || '', src.port]);
      }
      await t.run("UPDATE data_loads SET status = 'aprovada', approved_by = $2, approved_at = now() WHERE id = $1", [l.id, req.user.id]);
    });
    await audit({ ...actor(req), action: 'aprovou carga', entity: 'carga', entityId: l.id, before: { status: 'pendente' }, after: { status: 'aprovada', period: l.period, lancamentos: efetivos.length } });
    return efetivos.length;
  }

  app.post('/api/data-loads/:id/reject', requireOrg('aprovar'), agir, hd(async (req, res) => {
    const reason = clean(req.body?.reason, 300);
    if (!reason) throw new DadosError('Escreva o motivo da recusa.');
    const l = await db.get('SELECT * FROM data_loads WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!l) throw new DadosError('Carga não encontrada.', 404);
    if (l.status !== 'pendente') throw new DadosError('Esta carga já foi decidida.');
    await db.run("UPDATE data_loads SET status = 'recusada', reject_reason = $2 WHERE id = $1", [l.id, reason]);
    await audit({ ...actor(req), action: 'recusou carga', entity: 'carga', entityId: l.id, before: { status: 'pendente' }, after: { status: 'recusada', reason } });
    res.json({ ok: true });
  }));

  // ---------- pendências ----------
  app.get('/api/data-pending', requireOrg(), ler, hd(async (req, res) => {
    const status = req.query.status === 'todas' ? null : 'aberta';
    const rows = await db.all(
      `SELECT p.*, l.period, l.file_name FROM data_pending p JOIN data_loads l ON l.id = p.load_id
       WHERE p.org_id = $1 AND l.status = 'pendente' ${status ? "AND p.status = 'aberta'" : ''} ORDER BY p.id`,
      [req.user.orgId],
    );
    res.json({ pending: rows.map(pendingView) });
  }));

  // Decisão humana: "aceitar" o valor novo ou "manter" o anterior. Conta sem de-para só se resolve com o de-para.
  app.post('/api/data-pending/:id/decide', requireOrg('aprovar'), agir, hd(async (req, res) => {
    const decision = clean(req.body?.decision, 10);
    if (!['aceitar', 'manter'].includes(decision)) throw new DadosError('Decida entre aceitar o valor novo ou manter o anterior.');
    const p = await db.get('SELECT p.*, l.status AS load_status FROM data_pending p JOIN data_loads l ON l.id = p.load_id WHERE p.id = $1 AND p.org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!p) throw new DadosError('Pendência não encontrada.', 404);
    if (p.load_status !== 'pendente') throw new DadosError('A carga desta pendência já foi decidida.');
    if (p.kind === 'de_para') {
      const map = await dePara(req.user.orgId);
      if (!map[p.key]) throw new DadosError(`Inclua a conta ${p.key} no de-para antes de decidir.`);
    }
    if (decision === 'manter' && p.kind !== 'diferenca') throw new DadosError('Só a diferença entre cargas permite manter o valor anterior. Para recusar a planilha, recuse a carga.');
    await db.run("UPDATE data_pending SET status = 'decidida', decision = $2, decided_by = $3, decided_at = now() WHERE id = $1", [p.id, decision, req.user.id]);
    await audit({ ...actor(req), action: 'decidiu pendência de dado', entity: 'pendencia', entityId: p.id, before: { status: 'aberta', valorAnterior: num(p.previous_value), valorNovo: num(p.new_value) }, after: { status: 'decidida', decision } });
    res.json({ ok: true });
  }));

  // ---------- Fundação e financeiro ----------
  app.get('/api/fundacao/status', requireOrg(), hd(async (req, res) => {
    const [fonte, mapa, sources, pend, cargas] = await Promise.all([
      fonteLiberada(req.user.orgId),
      mapaCompleto(req.user.orgId),
      db.get("SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE status = 'aprovada') AS ok FROM data_sources WHERE org_id = $1", [req.user.orgId]),
      db.get("SELECT COUNT(*) AS n FROM data_pending p JOIN data_loads l ON l.id = p.load_id WHERE p.org_id = $1 AND p.status = 'aberta' AND l.status = 'pendente'", [req.user.orgId]),
      db.get("SELECT COUNT(*) AS n FROM data_loads WHERE org_id = $1 AND status = 'pendente'", [req.user.orgId]),
    ]);
    const erp = await db.get("SELECT system, status, last_sync_at FROM data_sources WHERE org_id = $1 AND port = 'api' AND credentials_enc IS NOT NULL ORDER BY id LIMIT 1", [req.user.orgId]);
    const map = await dePara(req.user.orgId);
    // Para a tela: o bloco de dados só aparece para quem tem o escopo do Financeiro (sem telas de 403).
    const esc = await escopoDe(req.user);
    const ler = pode(esc, FIN, 'registros') && ['financeiro', 'dados', 'aprovar'].some((c) => can(req.user, c));
    res.json({
      dados: { ler, agir: ler && pode(esc, FIN, 'agir') },
      travas: { fonte, mapa: mapa.ok },
      liberado: fonte && mapa.ok,
      mapa,
      fontes: { total: Number(sources.n), aprovadas: Number(sources.ok) },
      dePara: Object.keys(map).length,
      pendenciasAbertas: Number(pend.n),
      cargasPendentes: Number(cargas.n),
      erp: erp ? { sistema: erp.system, aprovado: erp.status === 'aprovada', ultimaLeitura: erp.last_sync_at } : null,
    });
  }));

  app.get('/api/finance/kpis', requireOrg('financeiro'), ler, hd(async (req, res) => {
    const period = req.query.period ? checarPeriodo(clean(req.query.period, 7)) : periodoAtual();
    res.json(await leituraFinanceira(req.user.orgId, period));
  }));

  app.get('/api/finance/dre', requireOrg('financeiro'), ler, hd(async (req, res) => {
    const period = req.query.period ? checarPeriodo(clean(req.query.period, 7)) : periodoAtual();
    const r = await leituraFinanceira(req.user.orgId, period);
    res.json({ status: r.status, periodo: r.periodo, dre: r.dre, origem: r.origem, avisos: r.avisos });
  }));

  // Períodos com carga aprovada (para o seletor do painel).
  app.get('/api/finance/periods', requireOrg('financeiro'), ler, hd(async (req, res) => {
    const rows = await db.all("SELECT DISTINCT period FROM data_loads WHERE org_id = $1 AND status = 'aprovada' ORDER BY period DESC", [req.user.orgId]);
    res.json({ periods: rows.map((r) => r.period) });
  }));
}
