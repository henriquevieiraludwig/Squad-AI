// Áreas (arquitetura dos três andares): uma tela de 5 abas para todas, mudando só os dados.
// Acesso entre áreas: indicador (agregado com origem) × registro (linha). Regra em domain/acesso.js.
// Quem não tem o nível pedido numa área recebe 404 em /api/areas/:id/* (o mesmo vale nas rotas de processos e
// atenção da área). Números do financeiro, em qualquer rota, exigem também a capacidade da matriz (server/escopo.js).
import { db, json } from '../db.js';
import { agenteNoMvp, areaNoMvp } from '../../shared/mvp.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { limitsFor } from '../usage.js';
import { escopoDe, veFinanceiro } from '../escopo.js';
import { leituraFinanceira, fotoErp, cmvDe12Meses } from '../dados.js';
import { CATEGORIAS } from '../../domain/cargas.js';
import { AREAS_PENN, AREA_BY_ID, areaIdDe, areaContratada, areasDoAgente } from '../../shared/catalogoAreas.js';
import { pode, indicador } from '../../domain/acesso.js';
import { normalizarPerfil } from '../../shared/permissoes.js';
import { TRANSVERSAIS } from '../../shared/gestores.js';
import { painelExecucaoArea } from '../../domain/biArea.js';
import { kpisComercial, painelComercial, painelEstoque, giroEstoque } from '../../domain/erpVendas.js';
import { indicadorFinanceiro } from '../../shared/catalogoAreas.js';

const mesAtual = () => new Date().toISOString().slice(0, 7);

// O escopo mora em server/escopo.js (também usado por dados, tarefas e gestores); reexportado aqui.
export { escopoDe };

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

const dia = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

// Tarefas da área (sem área: contam na área de quem executa). Colaborador vê só as próprias. Sempre filtrado por org_id.
async function tarefasDaArea(req, c, extra = '') {
  const params = [req.user.orgId, c.area.id, c.esc.pessoasDaArea(c.area.id)];
  const soMinhas = c.esc.soPropriasTarefas ? 'AND t.responsible_id = $4' : '';
  if (soMinhas) params.push(req.user.id);
  return db.all(
    `SELECT t.id, t.what, t.state, t.level, t.due_date, t.requested_by_area, t.origin, r.name AS responsible_name${extra ? `, ${extra}` : ''}
       FROM tasks t JOIN users r ON r.id = t.responsible_id
      WHERE t.org_id = $1 AND (t.area = $2 OR (t.area IS NULL AND t.responsible_id = ANY($3::int[]))) ${soMinhas}
      ORDER BY (t.state = 6), t.due_date ASC, t.id DESC LIMIT ${extra ? 2000 : 200}`,
    params,
  );
}

export function registerAreaRoutes(app) {
  const contexto = async (req, res) => {
    const area = AREA_BY_ID[req.params.id];
    if (!area || !areaNoMvp(area.id)) {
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
      // O dono vê todas (a desativada vem marcada). Os demais só as áreas a que têm acesso: sem acesso, a área
      // nem aparece (a Financeiro vê o Financeiro e o que o afeta; o Comercial, o Comercial; e assim por diante).
      areas: AREAS_PENN.filter((a) => areaNoMvp(a.id)).filter((a) => esc.posicao === 'dono' || (!inativa(a.id) && pode(esc, a.id, 'indicadores'))).map((a) => ({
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
    // Número em dinheiro do financeiro: capacidade da matriz e registros na área Financeiro. Quem só vê indicadores
    // (área afetada) recebe os indicadores sem número.
    const veNumeros = c.area.id !== 'financeiro' || (await veFinanceiro(req.user, c.esc));
    if (c.area.id === 'financeiro' && veNumeros) {
      leitura = await leituraFinanceira(req.user.orgId, periodo);
      kpis = leitura.kpis || {};
      avisos = leitura.avisos || [];
    }
    // Comercial e Estoque: fotos do ERP (pedidos, orçamentos e produtos). Valor em reais só para quem vê o financeiro.
    let erp = null;
    let veFin = c.area.id === 'financeiro' ? veNumeros : null;
    if (c.area.id === 'comercial' || c.area.id === 'estoque') {
      veFin = await veFinanceiro(req.user, c.esc);
      const f = await fotoErp(req.user.orgId, c.area.id);
      if (f) {
        const origem = { porta: 'api', rotulo: `${f.source_name} (API do ${f.system})`, fonte: f.source_name, sistema: f.system, em: f.taken_at, filtro: 'empresa toda' };
        if (c.area.id === 'comercial') {
          const k = kpisComercial(f.detail, periodo);
          if (k) {
            const o = { ...origem, periodo };
            kpis = {
              vendas: { valor: k.vendas, origem: o, formula: 'soma dos pedidos do mês (total da nota), sem cancelados' },
              ticketMedio: k.ticketMedio === null ? null : { valor: k.ticketMedio, origem: o, formula: 'vendas do mês ÷ pedidos do mês' },
              conversao: k.conversao === null ? null : { valor: k.conversao, origem: o, formula: 'orçamentos que viraram pedido ÷ orçamentos do mês' },
            };
          }
          erp = painelComercial({ foto: f.detail, periodo, fonte: f.source_name, em: f.taken_at, comValores: veFin });
        } else {
          const cmv12 = await cmvDe12Meses(req.user.orgId, periodo);
          const giro = giroEstoque(cmv12, Number(f.detail?.valorCusto));
          const o = { ...origem, periodo: 'hoje' };
          kpis = {
            ruptura: f.detail?.ruptura === null || f.detail?.ruptura === undefined ? null : { valor: f.detail.ruptura, origem: o, formula: 'produtos ativos zerados ÷ produtos ativos' },
            giro: giro === null ? null : { valor: giro, origem: { ...o, periodo: `12 meses até ${periodo}` }, formula: 'CMV de 12 meses (financeiro) ÷ estoque a custo hoje' },
          };
          erp = painelEstoque({ foto: f.detail, fonte: f.source_name, em: f.taken_at, giro, cmv12, comValores: veFin });
        }
      }
    }
    // Indicador livre com fonte: soma da categoria nas cargas aprovadas do mês, com a mesma origem da leitura.
    const kpiLivre = (k) => {
      const v = k.fonte && leitura?.status === 'ok' ? leitura.categorias?.[k.fonte] : null;
      return v === null || v === undefined ? null : { valor: v, origem: { ...leitura.origem, rotulo: leitura.origem?.rotulo || 'Carga aprovada' }, formula: `soma das contas de ${CATEGORIAS[k.fonte]}` };
    };
    const cfg = await db.get('SELECT settings FROM area_settings WHERE org_id = $1 AND area = $2', [req.user.orgId, c.area.id]);
    // Painel de execução (plano de ação da área): só para quem vê os registros da área. Colaborador vê só as próprias.
    let execucao = null;
    if (pode(c.esc, c.area.id, 'registros')) {
      const tarefas = await tarefasDaArea(req, c, 't.created_at, t.validated_at, t.updated_at');
      execucao = painelExecucaoArea({
        areaLabel: c.area.label,
        tarefas: tarefas.map((t) => ({
          id: t.id,
          what: t.what,
          state: t.state,
          level: t.level,
          dueDate: dia(t.due_date),
          createdAt: t.created_at,
          // Tarefa fechada sem data de validação (registro antigo): usa a última alteração.
          validatedAt: t.state === 6 ? t.validated_at || t.updated_at : null,
          responsavel: t.responsible_name,
        })),
      });
      if (c.esc.soPropriasTarefas) execucao.subtitle = 'Só as suas tarefas nesta área.';
    }
    res.json({
      execucao,
      area: c.area.id,
      contratada: true,
      periodo,
      indicadores: c.area.piso.map((p) => indicador({ id: p.id, label: p.label, unidade: p.unidade, kpi: kpis[p.id], semAcesso: veFin === false && Boolean(kpis[p.id]) && indicadorFinanceiro(c.area.id, p.id) })),
      erp,
      livres: limparConfig(cfg?.settings || {}).freeKpis.map((k, i) => indicador({ id: `livre-${i}`, label: k.label, kpi: kpiLivre(k) })),
      avisos,
      // Sem a capacidade 'financeiro' da matriz, o indicador fica sem número e a tela explica o porquê.
      numeros: veNumeros ? 'ok' : 'sem_acesso',
      // Enviar e aprovar dados (botões da tela) é de quem age na área.
      podeAgir: pode(c.esc, c.area.id, 'agir'),
    });
  }));

  // Ações: registros (tarefas) da área. Colaborador vê só as próprias.
  app.get('/api/areas/:id/acoes', requireOrg(), h(async (req, res) => {
    const c = await contexto(req, res);
    if (!c) return;
    if (!pode(c.esc, c.area.id, 'registros')) return res.status(404).json({ error: 'Área não encontrada.' });
    const rows = await tarefasDaArea(req, c);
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
    const agents = await db.all('SELECT id, name, area, gestor, status FROM agents WHERE org_id = $1 ORDER BY name', [req.user.orgId]);
    res.json({
      area: c.area.id,
      gestores: c.area.gestores,
      people: users.filter((u) => areaIdDe(u.area) === c.area.id).map((u) => ({ id: u.id, name: u.name, role: normalizarPerfil(u.role), jobTitle: u.job_title })),
      agents: agents.filter((a) => !TRANSVERSAIS.includes(a.gestor) && agenteNoMvp(a) && a.status !== 'retirado' && areasDoAgente(a).includes(c.area.id)).map((a) => ({ id: a.id, name: a.name, gestor: a.gestor })),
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
