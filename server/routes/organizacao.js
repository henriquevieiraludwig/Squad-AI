// Arquitetura organizacional (docs/arquitetura-organizacional.md): planejamento estratégico, painel do dono,
// departamentos configuráveis, processos da área com quem executa / decide / aprova, e o "O que eu preciso
// fazer hoje?". Cálculo das metas em domain/estrategia.js; acesso em domain/acesso.js.
import { db, json } from '../db.js';
import { requireOrg, can } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { limitsFor } from '../usage.js';
import { leituraFinanceira } from '../dados.js';
import { escopoDe } from './areas.js';
import { veFinanceiro, podeVerNumeros, filtroRunsSql } from '../escopo.js';
import { objetivoSemNumeros } from '../../domain/numeros.js';
import { AREAS_PENN, AREA_BY_ID, areaIdDe, areaContratada } from '../../shared/catalogoAreas.js';
import { pode } from '../../domain/acesso.js';
import { novoObjetivo, novaMeta, avaliarMeta, EstrategiaError } from '../../domain/estrategia.js';

// Dono: o perfil 'owner' da empresa (na EC11, o proprietário). Ser da EC11 não faz de ninguém dono: o colaborador
// da EC11 segue as regras do mesmo perfil num cliente. Sala do Dono, estratégia da empresa e departamentos: só o dono.
const ehDono = (u) => u.role === 'owner';
const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const hoje = () => new Date().toISOString().slice(0, 10);
const mesAtual = () => new Date().toISOString().slice(0, 7);
const dia = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const falha = (res, err) => {
  if (err instanceof EstrategiaError) return res.status(400).json({ error: err.message });
  throw err;
};

// ---------- Metas: medição com fonte ----------
// Indicador: hoje só o Financeiro tem fonte (cargas aprovadas). Outras áreas: "Aguardando fonte".
async function kpisDoMes(user, esc) {
  // Número do financeiro: capacidade da matriz e registros na área Financeiro (server/escopo.js).
  if (!(await veFinanceiro(user, esc))) return {};
  const l = await leituraFinanceira(user.orgId, mesAtual());
  return { financeiro: l.status === 'ok' ? l.kpis : {} };
}

async function objetivosAvaliados(user, esc) {
  const [objs, metas, tarefas, kpis, veNumeros] = await Promise.all([
    db.all('SELECT o.*, u.name AS owner_name FROM objectives o LEFT JOIN users u ON u.id = o.owner_id WHERE o.org_id = $1 AND o.status <> $2 ORDER BY o.area NULLS FIRST, o.period_end, o.id', [user.orgId, 'cancelado']),
    db.all('SELECT * FROM goals WHERE org_id = $1 ORDER BY id', [user.orgId]),
    db.all('SELECT id, goal_id, state FROM tasks WHERE org_id = $1 AND goal_id IS NOT NULL', [user.orgId]),
    kpisDoMes(user, esc),
    podeVerNumeros(user, esc),
  ]);
  // Objetivo da empresa: todos veem (a estratégia é comunicada). Da área: quem vê os indicadores dela.
  const visiveis = objs.filter((o) => !o.area || pode(esc, o.area, 'indicadores'));
  return visiveis.map((o) => {
    const start = dia(o.period_start);
    const end = dia(o.period_end);
    const ms = metas
      .filter((m) => m.objective_id === o.id)
      .map((m) => {
        const meta = { kind: m.kind, target: m.target === null ? null : Number(m.target), baseline: m.baseline === null ? null : Number(m.baseline), direction: m.direction };
        // Só mede pelo indicador quem pode ver os indicadores da área dele.
        const kpi = m.kind === 'indicador' && pode(esc, m.kpi_area, 'indicadores') ? kpis[m.kpi_area]?.[m.kpi_id] || null : null;
        const kpiLabel = AREA_BY_ID[m.kpi_area]?.piso.find((p) => p.id === m.kpi_id)?.label || null;
        return {
          id: m.id,
          title: m.title,
          kind: m.kind,
          kpiArea: m.kpi_area,
          kpiId: m.kpi_id,
          kpiLabel,
          target: meta.target,
          baseline: meta.baseline,
          direction: m.direction,
          avaliacao: avaliarMeta(meta, { kpi, tarefas: tarefas.filter((t) => t.goal_id === m.id), start, end }),
        };
      });
    const ob = { id: o.id, title: o.title, why: o.why, area: o.area, areaLabel: o.area ? AREA_BY_ID[o.area]?.label : null, parentId: o.parent_id, start, end, ownerId: o.owner_id, ownerName: o.owner_name, status: o.status, origin: o.origin, metas: ms };
    // Quem não vê números (podeVerNumeros, a mesma regra dos planos e dos conselhos): dinheiro nos textos vira "•••" e a
    // meta do Financeiro sai sem alvo nem ponto de partida (domain/numeros.js). As demais áreas ficam como estão.
    return veNumeros ? ob : objetivoSemNumeros(ob);
  });
}

// ---------- Pontos de atenção: só dado do sistema, cada um com o link de onde agir ----------
async function pontosDeAtencao(user, esc, { area = null } = {}) {
  const o = user.orgId;
  const areasAgir = Object.entries(esc.nivel).filter(([, n]) => n === 'agir').map(([a]) => a);
  const dono = ehDono(user);
  const filtroArea = area ? [area] : dono ? null : areasAgir;
  // Ações dos gestores e pendências de dado: só as do escopo da pessoa (as pendências são do Financeiro).
  const fr = can(user, 'aprovar') ? await filtroRunsSql(user, esc, 2) : null;
  const vePendencias = can(user, 'dados') && pode(esc, 'financeiro', 'agir');
  const [atrasadas, propostas, acoes, pend, cfg] = await Promise.all([
    db.all(
      `SELECT t.id, t.what, t.area, t.due_date, r.name AS responsible_name, (current_date - t.due_date) AS dias
         FROM tasks t JOIN users r ON r.id = t.responsible_id
        WHERE t.org_id = $1 AND t.state BETWEEN 2 AND 4 AND t.due_date < current_date
        ORDER BY t.due_date LIMIT 50`,
      [o],
    ),
    db.all("SELECT id, what, area FROM tasks WHERE org_id = $1 AND state = 1 AND origin IN ('agente', 'conselho') ORDER BY id DESC LIMIT 50", [o]),
    can(user, 'aprovar') ? db.get(`SELECT COUNT(*)::int AS n FROM action_runs r WHERE r.org_id = $1 AND r.status = 'pendente' ${fr ? `AND ${fr.sql}` : ''}`, [o, ...(fr ? fr.params : [])]) : { n: 0 },
    vePendencias ? db.get("SELECT COUNT(*)::int AS n FROM data_pending WHERE org_id = $1 AND status = 'aberta'", [o]) : { n: 0 },
    db.all('SELECT area, active, responsavel_id FROM area_settings WHERE org_id = $1', [o]),
  ]);
  const naArea = (a) => !filtroArea || (a && filtroArea.includes(a));
  const out = [];
  for (const t of atrasadas.filter((t) => naArea(t.area) || (!dono && t.responsible_name === user.name))) {
    out.push({ tipo: 'atrasada', tom: Number(t.dias) > 3 ? 'danger' : 'warn', area: t.area, texto: `"${t.what}" está ${t.dias} dia(s) atrasada (${t.responsible_name}).`, link: t.area ? `/app/area/${t.area}/acoes` : '/app/plano' });
  }
  const props = propostas.filter((t) => naArea(t.area) || (dono && !t.area));
  if (props.length && can(user, 'tarefas')) out.push({ tipo: 'proposta', tom: 'warn', texto: `${props.length} tarefa(s) proposta(s) por gestores ou conselho esperando aprovação.`, link: '/app/plano' });
  if (acoes.n) out.push({ tipo: 'aprovacao', tom: 'warn', texto: `${acoes.n} ação(ões) dos gestores esperando a sua aprovação.`, link: '/app/aprovacoes' });
  if (pend.n && (!area || area === 'financeiro')) out.push({ tipo: 'pendencia', tom: 'warn', area: 'financeiro', texto: `${pend.n} pendência(s) de dado divergente para decidir (RN-08).`, link: '/app/fundacao' });
  if (dono && !area) {
    const ativas = AREAS_PENN.filter((a) => cfg.find((c) => c.area === a.id)?.active !== false);
    const semResp = ativas.filter((a) => !cfg.find((c) => c.area === a.id)?.responsavel_id);
    if (semResp.length) out.push({ tipo: 'estrutura', tom: 'neutral', texto: `Sem responsável nomeado: ${semResp.map((a) => a.label).join(', ')}.`, link: '/app/sala/departamentos' });
  }
  return out;
}

// Metas em risco viram ponto de atenção também (vermelho = mais de 10 pontos atrás do ritmo).
function atencaoDasMetas(objetivos, filtroArea = null) {
  const out = [];
  for (const ob of objetivos) {
    if (filtroArea && ob.area !== filtroArea) continue;
    for (const m of ob.metas) {
      if (m.avaliacao.estado === 'ok' && m.avaliacao.tom === 'danger') out.push({ tipo: 'meta', tom: 'danger', area: ob.area, texto: `Meta "${m.title}" está ${m.avaliacao.atraso} pontos atrás do ritmo.`, link: ob.area ? `/app/area/${ob.area}/planos` : '/app/sala/estrategia' });
    }
  }
  return out;
}

export function registerOrganizacaoRoutes(app) {
  // ---------- Planejamento estratégico ----------
  app.get('/api/estrategia', requireOrg(), h(async (req, res) => {
    const esc = await escopoDe(req.user);
    const objetivos = await objetivosAvaliados(req.user, esc);
    const people = await db.all('SELECT id, name FROM users WHERE org_id = $1 ORDER BY name', [req.user.orgId]);
    res.json({
      objetivos,
      podeEmpresa: ehDono(req.user),
      areasQuePodeAgir: Object.entries(esc.nivel).filter(([, n]) => n === 'agir').map(([a]) => a),
      indicadores: AREAS_PENN.filter((a) => pode(esc, a.id, 'indicadores')).map((a) => ({ area: a.id, label: a.label, piso: a.piso })),
      people,
    });
  }));

  app.post('/api/estrategia/objetivos', requireOrg(), h(async (req, res) => {
    try {
      const o = novoObjetivo(req.body || {});
      const esc = await escopoDe(req.user);
      if (o.area) {
        if (!AREA_BY_ID[o.area] || !pode(esc, o.area, 'agir')) return res.status(403).json({ error: 'Você não responde por esta área.' });
        const pai = await db.get('SELECT id FROM objectives WHERE id = $1 AND org_id = $2 AND area IS NULL', [o.parentId, req.user.orgId]);
        if (!pai) return res.status(400).json({ error: 'Escolha um objetivo da empresa como origem.' });
      } else if (!ehDono(req.user)) {
        return res.status(403).json({ error: 'Objetivo da empresa é definido pelo dono, na Sala do Dono.' });
      }
      if (o.ownerId && !(await db.get('SELECT 1 FROM users WHERE id = $1 AND org_id = $2', [o.ownerId, req.user.orgId]))) o.ownerId = null;
      const r = await db.get(
        `INSERT INTO objectives (org_id, area, parent_id, title, why, period_start, period_end, owner_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [req.user.orgId, o.area, o.area ? o.parentId : null, o.title, o.why, o.start, o.end, o.ownerId || req.user.id, req.user.id],
      );
      await audit({ ...actor(req), action: 'objetivo_criado', entity: 'objective', entityId: r.id, after: o });
      res.status(201).json({ id: r.id });
    } catch (err) {
      falha(res, err);
    }
  }));

  const objetivoEditavel = async (req, res) => {
    const ob = await db.get('SELECT * FROM objectives WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!ob) {
      res.status(404).json({ error: 'Objetivo não encontrado.' });
      return null;
    }
    const esc = await escopoDe(req.user);
    const ok = ob.area ? pode(esc, ob.area, 'agir') : ehDono(req.user);
    if (!ok) {
      res.status(403).json({ error: 'Você não pode mudar este objetivo.' });
      return null;
    }
    return ob;
  };

  app.put('/api/estrategia/objetivos/:id', requireOrg(), h(async (req, res) => {
    const ob = await objetivoEditavel(req, res);
    if (!ob) return;
    const status = ['ativo', 'concluido', 'cancelado'].includes(req.body?.status) ? req.body.status : ob.status;
    await db.run('UPDATE objectives SET status = $3, updated_at = now() WHERE id = $1 AND org_id = $2', [ob.id, req.user.orgId, status]);
    await audit({ ...actor(req), action: 'objetivo_alterado', entity: 'objective', entityId: ob.id, before: { status: ob.status }, after: { status } });
    res.json({ ok: true });
  }));

  app.post('/api/estrategia/objetivos/:id/metas', requireOrg(), h(async (req, res) => {
    try {
      const ob = await objetivoEditavel(req, res);
      if (!ob) return;
      const m = novaMeta(req.body || {});
      if (m.kind === 'indicador' && !AREA_BY_ID[m.kpiArea]?.piso.some((p) => p.id === m.kpiId)) return res.status(400).json({ error: 'Indicador desconhecido.' });
      const r = await db.get(
        `INSERT INTO goals (org_id, objective_id, title, kind, kpi_area, kpi_id, target, baseline, direction, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [req.user.orgId, ob.id, m.title, m.kind, m.kpiArea, m.kpiId, m.target, m.baseline, m.direction, req.user.id],
      );
      await audit({ ...actor(req), action: 'meta_criada', entity: 'goal', entityId: r.id, after: { objetivo: ob.id, ...m } });
      res.status(201).json({ id: r.id });
    } catch (err) {
      falha(res, err);
    }
  }));

  app.delete('/api/estrategia/metas/:id', requireOrg(), h(async (req, res) => {
    const m = await db.get('SELECT * FROM goals WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!m) return res.status(404).json({ error: 'Meta não encontrada.' });
    req.params.id = m.objective_id;
    const ob = await objetivoEditavel(req, res);
    if (!ob) return;
    await db.run('DELETE FROM goals WHERE id = $1 AND org_id = $2', [m.id, req.user.orgId]);
    await audit({ ...actor(req), action: 'meta_removida', entity: 'goal', entityId: m.id, before: { title: m.title } });
    res.json({ ok: true });
  }));

  // ---------- Departamentos: o dono ativa as áreas e nomeia o responsável ----------
  app.get('/api/departamentos', requireOrg(), h(async (req, res) => {
    if (!ehDono(req.user)) return res.status(403).json({ error: 'Só o dono configura os departamentos.' });
    const [cfg, people, limits] = await Promise.all([
      db.all('SELECT area, active, responsavel_id FROM area_settings WHERE org_id = $1', [req.user.orgId]),
      db.all('SELECT id, name, area, job_title, role FROM users WHERE org_id = $1 ORDER BY name', [req.user.orgId]),
      limitsFor(req.user.orgId),
    ]);
    res.json({
      people: people.map((p) => ({ id: p.id, name: p.name, jobTitle: p.job_title, areaId: areaIdDe(p.area) })),
      departamentos: AREAS_PENN.map((a) => {
        const c = cfg.find((x) => x.area === a.id);
        return { id: a.id, label: a.label, valor: a.valor, contratada: areaContratada(a, limits.modules), active: c?.active !== false, responsavelId: c?.responsavel_id || null, colaboradores: people.filter((p) => areaIdDe(p.area) === a.id).length };
      }),
    });
  }));

  app.put('/api/departamentos/:id', requireOrg(), h(async (req, res) => {
    if (!ehDono(req.user)) return res.status(403).json({ error: 'Só o dono configura os departamentos.' });
    const area = AREA_BY_ID[req.params.id];
    if (!area) return res.status(404).json({ error: 'Departamento não encontrado.' });
    const before = await db.get('SELECT active, responsavel_id FROM area_settings WHERE org_id = $1 AND area = $2', [req.user.orgId, area.id]);
    const active = req.body?.active === undefined ? before?.active !== false : Boolean(req.body.active);
    let resp = req.body?.responsavelId === undefined ? before?.responsavel_id || null : Number(req.body.responsavelId) || null;
    if (resp && !(await db.get('SELECT 1 FROM users WHERE id = $1 AND org_id = $2', [resp, req.user.orgId]))) return res.status(400).json({ error: 'O responsável precisa ser alguém da equipe.' });
    await db.run(
      `INSERT INTO area_settings (org_id, area, active, responsavel_id, updated_by, updated_at) VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (org_id, area) DO UPDATE SET active = EXCLUDED.active, responsavel_id = EXCLUDED.responsavel_id, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [req.user.orgId, area.id, active, resp, req.user.id],
    );
    await audit({ ...actor(req), action: 'configurou o departamento', entity: 'area', entityId: area.id, before: before ? { active: before.active, responsavel: before.responsavel_id } : null, after: { active, responsavel: resp } });
    res.json({ ok: true, active, responsavelId: resp });
  }));

  // ---------- Processos da área: quem executa, quem decide, quem aprova ----------
  const processoView = (p, people) => {
    const nome = (id) => people.find((x) => x.id === id)?.name || null;
    const exec = (p.executor_ids || []).map(Number);
    return { id: p.id, title: p.title, trigger: p.trigger, steps: p.steps, area: p.area, executorIds: exec, executores: exec.map(nome).filter(Boolean), decisorId: p.decisor_id, decisor: nome(p.decisor_id), ownerApproval: p.owner_approval, status: p.status, updatedAt: p.updated_at };
  };

  app.get('/api/areas/:id/processos', requireOrg(), h(async (req, res) => {
    const area = AREA_BY_ID[req.params.id];
    const esc = await escopoDe(req.user);
    if (!area || !pode(esc, area.id, 'registros')) return res.status(404).json({ error: 'Área não encontrada.' });
    const [rows, people] = await Promise.all([
      db.all("SELECT * FROM processes WHERE org_id = $1 AND area = $2 AND status <> 'aposentada' ORDER BY title", [req.user.orgId, area.id]),
      db.all('SELECT id, name FROM users WHERE org_id = $1 ORDER BY name', [req.user.orgId]),
    ]);
    res.json({ podeEditar: pode(esc, area.id, 'agir'), processos: rows.map((p) => processoView(p, people)), people });
  }));

  async function lerProcesso(req) {
    const b = req.body || {};
    const title = String(b.title || '').trim().slice(0, 160);
    if (!title) throw new EstrategiaError('Dê um nome ao processo.');
    const steps = (Array.isArray(b.steps) ? b.steps : []).map((s) => String(s || '').trim().slice(0, 1000)).filter(Boolean).slice(0, 40);
    if (!steps.length) throw new EstrategiaError('Escreva ao menos uma etapa.');
    const equipe = new Set((await db.all('SELECT id FROM users WHERE org_id = $1', [req.user.orgId])).map((u) => u.id));
    const executorIds = [...new Set((Array.isArray(b.executorIds) ? b.executorIds : []).map(Number).filter((id) => equipe.has(id)))];
    if (!executorIds.length) throw new EstrategiaError('Diga quem executa o processo.');
    const decisorId = Number(b.decisorId) || null;
    if (!decisorId || !equipe.has(decisorId)) throw new EstrategiaError('Diga quem decide no processo.');
    // Quem executa não valida (RN-05): o decisor não pode ser o único executor.
    if (executorIds.length === 1 && executorIds[0] === decisorId) throw new EstrategiaError('Quem decide não pode ser o único que executa (quem executa não valida).');
    return { title, trigger: String(b.trigger || '').trim().slice(0, 400), steps, executorIds, decisorId, ownerApproval: Boolean(b.ownerApproval) };
  }

  app.post('/api/areas/:id/processos', requireOrg(), h(async (req, res) => {
    try {
      const area = AREA_BY_ID[req.params.id];
      const esc = await escopoDe(req.user);
      if (!area || !pode(esc, area.id, 'agir')) return res.status(404).json({ error: 'Área não encontrada.' });
      const p = await lerProcesso(req);
      const r = await db.get(
        `INSERT INTO processes (org_id, title, trigger, steps, rules, active, created_by, area, executor_ids, decisor_id, owner_approval, status, approved_by, approved_at)
         VALUES ($1, $2, $3, $4, '', true, $5, $6, $7, $8, $9, 'aprovada', $5, now()) RETURNING id`,
        [req.user.orgId, p.title, p.trigger, json(p.steps), req.user.id, area.id, json(p.executorIds), p.decisorId, p.ownerApproval],
      );
      await audit({ ...actor(req), action: 'processo_da_area_criado', entity: 'process', entityId: r.id, after: { area: area.id, ...p } });
      res.status(201).json({ id: r.id });
    } catch (err) {
      falha(res, err);
    }
  }));

  app.put('/api/areas/:id/processos/:pid', requireOrg(), h(async (req, res) => {
    try {
      const area = AREA_BY_ID[req.params.id];
      const esc = await escopoDe(req.user);
      if (!area || !pode(esc, area.id, 'agir')) return res.status(404).json({ error: 'Área não encontrada.' });
      // Uma área não altera processo de outra: o processo precisa ser desta área.
      const antes = await db.get('SELECT * FROM processes WHERE id = $1 AND org_id = $2 AND area = $3', [Number(req.params.pid), req.user.orgId, area.id]);
      if (!antes) return res.status(404).json({ error: 'Processo não encontrado nesta área.' });
      const p = await lerProcesso(req);
      await db.run(
        `UPDATE processes SET title = $3, trigger = $4, steps = $5, executor_ids = $6, decisor_id = $7, owner_approval = $8, version = version + 1, updated_at = now()
          WHERE id = $1 AND org_id = $2`,
        [antes.id, req.user.orgId, p.title, p.trigger, json(p.steps), json(p.executorIds), p.decisorId, p.ownerApproval],
      );
      await audit({ ...actor(req), action: 'processo_da_area_alterado', entity: 'process', entityId: antes.id, before: { executores: antes.executor_ids, decisor: antes.decisor_id, aprovacaoDono: antes.owner_approval }, after: { executores: p.executorIds, decisor: p.decisorId, aprovacaoDono: p.ownerApproval } });
      res.json({ ok: true });
    } catch (err) {
      falha(res, err);
    }
  }));

  // ---------- Pontos de atenção da área (aba BI) ----------
  app.get('/api/areas/:id/atencao', requireOrg(), h(async (req, res) => {
    const area = AREA_BY_ID[req.params.id];
    const esc = await escopoDe(req.user);
    if (!area || !pode(esc, area.id, 'registros')) return res.status(404).json({ error: 'Área não encontrada.' });
    const objetivos = await objetivosAvaliados(req.user, esc);
    const atencao = await pontosDeAtencao(req.user, esc, { area: area.id });
    res.json({ atencao: [...atencaoDasMetas(objetivos, area.id), ...atencao] });
  }));

  // ---------- Painel do dono ----------
  app.get('/api/dono/painel', requireOrg(), h(async (req, res) => {
    if (!ehDono(req.user)) return res.status(403).json({ error: 'Painel exclusivo do dono.' });
    const o = req.user.orgId;
    const esc = await escopoDe(req.user);
    const [objetivos, atencao, cfg, people, tarefasArea, limits, procs, leitura] = await Promise.all([
      objetivosAvaliados(req.user, esc),
      pontosDeAtencao(req.user, esc),
      db.all('SELECT area, active, responsavel_id FROM area_settings WHERE org_id = $1', [o]),
      db.all('SELECT id, name, area FROM users WHERE org_id = $1', [o]),
      db.all(
        `SELECT area, COUNT(*) FILTER (WHERE state < 6)::int AS abertas,
                COUNT(*) FILTER (WHERE state BETWEEN 2 AND 4 AND due_date < current_date)::int AS atrasadas,
                COUNT(*) FILTER (WHERE state = 6)::int AS fechadas
           FROM tasks WHERE org_id = $1 GROUP BY area`,
        [o],
      ),
      limitsFor(o),
      db.all("SELECT area, status, COUNT(*)::int AS n FROM processes WHERE org_id = $1 GROUP BY area, status", [o]),
      // Painel do dono: os números só com a capacidade 'financeiro' da matriz (veFinanceiro).
      veFinanceiro(req.user, esc).then((ve) => (ve ? leituraFinanceira(o, mesAtual()) : null)),
    ]);
    const nome = (id) => people.find((p) => p.id === id)?.name || null;
    const areas = AREAS_PENN.map((a) => {
      const c = cfg.find((x) => x.area === a.id);
      const t = tarefasArea.find((x) => x.area === a.id) || { abertas: 0, atrasadas: 0, fechadas: 0 };
      const metas = objetivos.filter((ob) => ob.area === a.id).flatMap((ob) => ob.metas);
      const comFonte = a.id === 'financeiro' ? leitura?.status === 'ok' : false;
      const emRisco = metas.filter((m) => m.avaliacao.tom === 'danger').length;
      // Situação da área: julga pelo que está atrasado e pelas metas (sem nota inventada).
      // Sem meta medida nem tarefa, não há o que julgar: fica neutro ("Sem medição"), nunca verde por omissão.
      const ativa = areaContratada(a, limits.modules) && c?.active !== false;
      const medidas = metas.filter((m) => m.avaliacao.estado === 'ok');
      const temMedicao = medidas.length > 0 || t.abertas + t.fechadas > 0;
      const tom = !ativa || !temMedicao ? 'neutral' : t.atrasadas > 0 || emRisco > 0 ? 'danger' : medidas.some((m) => m.avaliacao.tom === 'warn') ? 'warn' : 'ok';
      const situacao = !ativa ? 'Desativada' : !temMedicao ? 'Sem medição' : { ok: 'No ritmo', warn: 'Atenção', danger: 'Fora do ritmo' }[tom];
      return {
        id: a.id,
        label: a.label,
        active: c?.active !== false && areaContratada(a, limits.modules),
        responsavel: nome(c?.responsavel_id),
        colaboradores: people.filter((p) => areaIdDe(p.area) === a.id).length,
        tarefas: t,
        metas: { total: metas.length, emRisco },
        fonte: comFonte ? 'Dado com fonte' : 'Aguardando fonte',
        processos: procs.filter((p) => p.area === a.id && p.status === 'aprovada').reduce((s, p) => s + p.n, 0),
        tom,
        situacao,
      };
    });
    const geral = {
      tarefasAbertas: tarefasArea.reduce((s, x) => s + x.abertas, 0),
      tarefasAtrasadas: tarefasArea.reduce((s, x) => s + x.atrasadas, 0),
      tarefasFechadas: tarefasArea.reduce((s, x) => s + x.fechadas, 0),
      processosAprovados: procs.filter((p) => p.status === 'aprovada').reduce((s, p) => s + p.n, 0),
      processosEmCuradoria: procs.filter((p) => p.status === 'em_curadoria').reduce((s, p) => s + p.n, 0),
      financeiro: leitura?.status === 'ok' ? { periodo: leitura.periodo, kpis: leitura.kpis, origem: leitura.origem } : { periodo: mesAtual(), aviso: leitura?.avisos?.[0] || 'Aguardando fonte' },
    };
    res.json({ geral, areas, objetivos: objetivos.filter((ob) => !ob.area), atencao: [...atencaoDasMetas(objetivos), ...atencao] });
  }));

  // ---------- O que eu preciso fazer hoje? ----------
  app.get('/api/hoje', requireOrg(), h(async (req, res) => {
    const o = req.user.orgId;
    const esc = await escopoDe(req.user);
    const areasAgir = Object.entries(esc.nivel).filter(([, n]) => n === 'agir').map(([a]) => a);
    const [minhas, objetivos, atencao, emAndamento] = await Promise.all([
      db.all(
        `SELECT id, what, area, state, level, due_date, (current_date - due_date) AS dias FROM tasks
          WHERE org_id = $1 AND responsible_id = $2 AND state BETWEEN 2 AND 5 ORDER BY due_date LIMIT 50`,
        [o, req.user.id],
      ),
      objetivosAvaliados(req.user, esc),
      pontosDeAtencao(req.user, esc),
      areasAgir.length
        ? db.all(`SELECT area, COUNT(*)::int AS n FROM tasks WHERE org_id = $1 AND state BETWEEN 2 AND 5 AND area = ANY($2::text[]) GROUP BY area`, [o, areasAgir])
        : [],
    ]);
    const tarefa = (t) => ({ id: t.id, what: t.what, area: t.area, state: t.state, level: t.level, dueDate: dia(t.due_date), diasAtraso: Math.max(0, Number(t.dias) || 0) });
    const atrasadas = minhas.filter((t) => t.state < 5 && Number(t.dias) > 0).map(tarefa);
    const deHoje = minhas.filter((t) => t.state < 5 && Number(t.dias) === 0).map(tarefa);
    const aConfirmar = minhas.filter((t) => t.state === 4).map(tarefa);
    const metas = objetivos.filter((ob) => (ob.area ? areasAgir.includes(ob.area) : ehDono(req.user))).flatMap((ob) => ob.metas.map((m) => ({ ...m, objetivo: ob.title, area: ob.area })));
    // Próximas ações: regras sobre dado real, na ordem em que mais destravam o trabalho.
    const proximas = [];
    if (atrasadas.length) proximas.push({ texto: `Resolver ${atrasadas.length === 1 ? 'a sua tarefa atrasada' : `as suas ${atrasadas.length} tarefas atrasadas`}, começando por "${atrasadas[0].what}".`, link: '/app/todo' });
    const decisoes = atencao.filter((a) => ['aprovacao', 'proposta', 'pendencia'].includes(a.tipo));
    for (const d of decisoes) proximas.push({ texto: d.texto.replace(/\.$/, '') + ': decida para o trabalho andar.', link: d.link });
    if (deHoje.length) proximas.push({ texto: `Concluir o que vence hoje: ${deHoje.map((t) => t.what).slice(0, 3).join('; ')}.`, link: '/app/todo' });
    const risco = metas.filter((m) => m.avaliacao.tom === 'danger');
    if (risco.length) proximas.push({ texto: `Rever o plano da meta "${risco[0].title}", que está atrás do ritmo.`, link: risco[0].area ? `/app/area/${risco[0].area}/planos` : '/app/sala/estrategia' });
    res.json({
      atrasadas,
      deHoje,
      aConfirmar,
      atencao: [...atencaoDasMetas(objetivos.filter((ob) => (ob.area ? areasAgir.includes(ob.area) : ehDono(req.user)))), ...atencao],
      metas,
      emAndamento: emAndamento.map((x) => ({ area: x.area, label: AREA_BY_ID[x.area]?.label, n: x.n })),
      proximas: proximas.slice(0, 5),
    });
  }));
}

export { pontosDeAtencao, objetivosAvaliados };
