// Áreas (arquitetura dos três andares): uma tela de 5 abas para todas, mudando só os dados.
// Acesso entre áreas: indicador (agregado com origem) × registro (linha). Regra em domain/acesso.js.
// Quem não tem acesso a registros de uma área recebe 404 (não revela que existem).
import { db, json } from '../db.js';
import { requireOrg, can } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { limitsFor } from '../usage.js';
import { superioresDa } from '../superiores.js';
import { leituraFinanceira } from '../dados.js';
import { CATEGORIAS } from '../../domain/cargas.js';
import { AREAS_PENN, AREA_BY_ID, AREA_IDS, areaIdDe, areaContratada } from '../../shared/catalogoAreas.js';
import { escopo, pode, indicador } from '../../domain/acesso.js';
import { normalizarPerfil } from '../../shared/permissoes.js';
import { TRANSVERSAIS } from '../../shared/gestores.js';

const AFETA = Object.fromEntries(AREAS_PENN.map((a) => [a.id, a.afeta]));
const mesAtual = () => new Date().toISOString().slice(0, 7);

export async function escopoDe(user) {
  const [rows, cfg] = await Promise.all([
    db.all('SELECT id, area, superior_id FROM users WHERE org_id = $1', [user.orgId]),
    db.all('SELECT area, active, responsavel_id FROM area_settings WHERE org_id = $1', [user.orgId]),
  ]);
  const sups = await superioresDa(user.orgId);
  const pessoas = rows.map((r) => ({ id: r.id, superiorIds: sups.get(r.id) || (r.superior_id ? [r.superior_id] : []), areaId: areaIdDe(r.area) }));
  const eu = pessoas.find((p) => p.id === user.id);
  // Departamentos configurados pelo dono: responsável nomeado age na área; área desativada some para os outros.
  const responsavelDe = cfg.filter((c) => c.responsavel_id === user.id && c.active !== false).map((c) => c.area);
  const inativas = cfg.filter((c) => c.active === false).map((c) => c.area);
  return escopo({ user: { id: user.id, role: normalizarPerfil(user.role), isStudio: user.isStudio, areaId: eu?.areaId || null }, pessoas, afeta: AFETA, todas: AREA_IDS, responsavelDe, inativas });
}

// Configuração da área: só campos conhecidos (o piso de indicadores é da EC11 e não está aqui).
const RIGOR = ['padrao', 'reforcado'];
function limparConfig(b = {}) {
  // Indicador livre: nome e, se houver, a categoria de lançamento que é a fonte dele (só a área Financeiro tem cargas).
  const livres = (Array.isArray(b.freeKpis) ? b.freeKpis : [])
    .map((k) => (typeof k === 'string' ? { label: k } : k || {}))
    .map((k) => ({ label: String(k.label || '').trim().slice(0, 60), fonte: CATEGORIAS[k.fonte] ? k.fonte : null }))
    .filter((k) => k.label)
    .slice(0, 12);
  return {
    rigor: RIGOR.includes(b.rigor) ? b.rigor : 'padrao',
    evidenceRequired: Boolean(b.evidenceRequired),
    alerts: Boolean(b.alerts ?? true),
    freeKpis: livres,
  };
}

export function registerAreaRoutes(app) {
  const contexto = async (req, res) => {
    const area = AREA_BY_ID[req.params.id];
    if (!area) {
      res.status(404).json({ error: 'Área não encontrada.' });
      return null;
    }
    const [esc, limits] = await Promise.all([escopoDe(req.user), limitsFor(req.user.orgId)]);
    return { area, esc, contratada: areaContratada(area, limits.modules) };
  };

  app.get('/api/areas', requireOrg(), h(async (req, res) => {
    const [esc, limits, cfg] = await Promise.all([escopoDe(req.user), limitsFor(req.user.orgId), db.all('SELECT area, active FROM area_settings WHERE org_id = $1', [req.user.orgId])]);
    const inativa = (id) => cfg.some((c) => c.area === id && c.active === false);
    res.json({
      posicao: esc.posicao,
      consolidado: esc.consolidado,
      // Área desativada pelo dono só aparece para ele (marcada como desativada).
      areas: AREAS_PENN.filter((a) => esc.posicao === 'dono' || !inativa(a.id)).map((a) => ({
        ativa: !inativa(a.id),
        id: a.id,
        label: a.label,
        contratada: areaContratada(a, limits.modules),
        acesso: esc.nivel[a.id],
        valor: a.valor,
        entregas: a.entregas,
        piso: a.piso,
      })),
    });
  }));

  // BI: só indicadores (com origem). Número sem fonte vira "Aguardando fonte".
  app.get('/api/areas/:id/bi', requireOrg(), h(async (req, res) => {
    const c = await contexto(req, res);
    if (!c) return;
    if (!pode(c.esc, c.area.id, 'indicadores')) return res.status(404).json({ error: 'Área não encontrada.' });
    if (!c.contratada) return res.json({ area: c.area.id, contratada: false, indicadores: [], livres: [] });
    const periodo = /^\d{4}-\d{2}$/.test(String(req.query.period || '')) ? req.query.period : mesAtual();
    let kpis = {};
    let avisos = [];
    let leitura = null;
    if (c.area.id === 'financeiro' && can(req.user, 'financeiro')) {
      leitura = await leituraFinanceira(req.user.orgId, periodo);
      kpis = leitura.kpis || {};
      avisos = leitura.avisos || [];
    }
    // Indicador livre com fonte: soma da categoria nas cargas aprovadas do mês, com a mesma origem da leitura.
    const kpiLivre = (k) => {
      const v = k.fonte && leitura?.status === 'ok' ? leitura.categorias?.[k.fonte] : null;
      return v === null || v === undefined ? null : { valor: v, origem: { ...leitura.origem, rotulo: leitura.origem?.rotulo || 'Carga aprovada' }, formula: `soma das contas de ${CATEGORIAS[k.fonte]}` };
    };
    const cfg = await db.get('SELECT settings FROM area_settings WHERE org_id = $1 AND area = $2', [req.user.orgId, c.area.id]);
    res.json({
      area: c.area.id,
      contratada: true,
      periodo,
      indicadores: c.area.piso.map((p) => indicador({ id: p.id, label: p.label, kpi: kpis[p.id] })),
      livres: limparConfig(cfg?.settings || {}).freeKpis.map((k, i) => indicador({ id: `livre-${i}`, label: k.label, kpi: kpiLivre(k) })),
      avisos,
    });
  }));

  // Ações: registros (tarefas) da área. Colaborador vê só as próprias.
  app.get('/api/areas/:id/acoes', requireOrg(), h(async (req, res) => {
    const c = await contexto(req, res);
    if (!c) return;
    if (!pode(c.esc, c.area.id, 'registros')) return res.status(404).json({ error: 'Área não encontrada.' });
    const params = [req.user.orgId, c.area.id];
    const soMinhas = c.esc.soPropriasTarefas ? 'AND t.responsible_id = $3' : '';
    if (soMinhas) params.push(req.user.id);
    const rows = await db.all(
      `SELECT t.id, t.what, t.state, t.level, t.due_date, t.requested_by_area, t.origin, r.name AS responsible_name
         FROM tasks t JOIN users r ON r.id = t.responsible_id
        WHERE t.org_id = $1 AND t.area = $2 ${soMinhas}
        ORDER BY (t.state = 6), t.due_date ASC, t.id DESC LIMIT 200`,
      params,
    );
    res.json({
      area: c.area.id,
      podeAgir: pode(c.esc, c.area.id, 'agir'),
      tasks: rows.map((r) => ({ id: r.id, what: r.what, state: r.state, level: r.level, dueDate: r.due_date, requestedByArea: r.requested_by_area, origin: r.origin, responsibleName: r.responsible_name })),
    });
  }));

  // Pessoas e Agentes: quem está na área e quais gestores a atendem.
  app.get('/api/areas/:id/pessoas', requireOrg(), h(async (req, res) => {
    const c = await contexto(req, res);
    if (!c) return;
    if (!pode(c.esc, c.area.id, 'registros')) return res.status(404).json({ error: 'Área não encontrada.' });
    const users = await db.all('SELECT id, name, role, job_title, area FROM users WHERE org_id = $1 ORDER BY name', [req.user.orgId]);
    const agents = await db.all('SELECT id, name, area, gestor FROM agents WHERE org_id = $1 ORDER BY name', [req.user.orgId]);
    res.json({
      area: c.area.id,
      gestores: c.area.gestores,
      people: users.filter((u) => areaIdDe(u.area) === c.area.id).map((u) => ({ id: u.id, name: u.name, role: normalizarPerfil(u.role), jobTitle: u.job_title })),
      agents: agents.filter((a) => !TRANSVERSAIS.includes(a.gestor) && (c.area.gestores.includes(a.gestor) || areaIdDe(a.area) === c.area.id)).map((a) => ({ id: a.id, name: a.name, gestor: a.gestor })),
    });
  }));

  app.get('/api/areas/:id/config', requireOrg(), h(async (req, res) => {
    const c = await contexto(req, res);
    if (!c) return;
    if (!pode(c.esc, c.area.id, 'agir')) return res.status(404).json({ error: 'Área não encontrada.' });
    const row = await db.get('SELECT settings, updated_at FROM area_settings WHERE org_id = $1 AND area = $2', [req.user.orgId, c.area.id]);
    res.json({ area: c.area.id, piso: c.area.piso, settings: limparConfig(row?.settings || {}), fontes: c.area.id === 'financeiro' ? CATEGORIAS : {}, updatedAt: row?.updated_at || null });
  }));

  app.put('/api/areas/:id/config', requireOrg(), h(async (req, res) => {
    const c = await contexto(req, res);
    if (!c) return;
    if (!pode(c.esc, c.area.id, 'agir')) return res.status(404).json({ error: 'Área não encontrada.' });
    const before = await db.get('SELECT settings FROM area_settings WHERE org_id = $1 AND area = $2', [req.user.orgId, c.area.id]);
    const settings = limparConfig(req.body || {});
    await db.run(
      `INSERT INTO area_settings (org_id, area, settings, updated_by, updated_at) VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (org_id, area) DO UPDATE SET settings = EXCLUDED.settings, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [req.user.orgId, c.area.id, json(settings), req.user.id],
    );
    await audit({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name, action: 'configurou a área', entity: 'area', entityId: c.area.id, before: before?.settings || null, after: settings });
    res.json({ settings });
  }));
}
