import { AREA_BY_ID, areaIdDe } from '../../shared/catalogoAreas.js';
import { garantirGestores } from '../agent/gestoresProntos.js';
import { interlocutorModelo } from '../estudio.js';
// PENN App, onda 1: mapa de responsáveis, plano de ação (ToDo de 6 estados), diretrizes do dono,
// PENN informal, auditoria e a lista do dia. As regras ficam em domain/ (testadas); aqui só há leitura e gravação.
import { db, json } from '../db.js';
import { requireOrg, can } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { decideRun } from '../agent/runtime.js';
import { ACTION_BY_ID } from '../../shared/catalog.js';
import { newTask, schedule, advanceByDate, confirm, validate, escalation, situation, TaskError, LEVELS, STATES } from '../../domain/tasks.js';
import { podeAgendar, podeValidar, motivo, exigirExecutor, RaciError } from '../../domain/raci.js';
import { completeness, CHAPTERS } from '../../domain/penn.js';
import { superioresDa } from '../superiores.js';
import { sincronizarOrganograma } from './organograma.js';
import { escopoDe, pessoaEditavel, ehDonoDoEscopo, tarefaVisivel, tarefaAgivel, filtroTarefasSql, conversasVisiveis, runVisivel, runNoEscopo, filtroRunsSql, veFinanceiro } from '../escopo.js';
import { pode } from '../../domain/acesso.js';

const PENN_ROLE = [
  'Você é o PENN, o interlocutor único do dono e da equipe. Recebe a pergunta, consulta quem sabe (os gestores de IA da empresa, com a ferramenta passar_tarefa), aponta contradições e responde uma vez só.',
  'Quando duas áreas divergirem, mostre as duas posições com os dados de cada uma e pergunte ao dono; nunca esconda a divergência e nunca decida pelo dono.',
  'Nunca invente número: todo número precisa vir de uma ferramenta ou documento, com fonte e período. Se a fonte estiver fora do ar ou faltar dado, diga isso em vez de estimar.',
  'Tom de "papo de dono": português do Brasil, direto, no máximo uma pergunta por mensagem.',
  'Para combinar uma ação com alguém da equipe, proponha a tarefa com criar_tarefa (responsável, o que, por quê e prazo); ela só entra no ToDo da pessoa depois de aprovada.',
].join('\n');

const clean = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const today = () => new Date();

// Linha do banco → objeto do domínio.
const toDomain = (r) => ({
  id: r.id,
  what: r.what,
  why: r.why,
  where: r.where_text,
  how: r.how,
  howMuch: r.how_much,
  responsibleId: r.responsible_id,
  level: r.level,
  state: r.state,
  dueDate: r.due_date instanceof Date ? r.due_date.toISOString().slice(0, 10) : String(r.due_date).slice(0, 10),
  confirmedBy: r.confirmed_by,
  evidence: r.evidence,
  adjustNote: r.adjust_note,
});

function view(r, user, escopoDaPessoa = null) {
  const t = toDomain(r);
  const sit = situation(t, today());
  const esc = escalation(t, today());
  return {
    ...t,
    origin: r.origin,
    // Área da tarefa; sem ela, a de quem executa.
    area: r.area || areaIdDe(r.responsible_area) || null,
    agentName: r.agent_name || null,
    responsibleName: r.responsible_name,
    confirmedByName: r.confirmed_name || null,
    validatedByName: r.validated_name || null,
    confirmedAt: r.confirmed_at,
    validatedAt: r.validated_at,
    createdAt: r.created_at,
    levelLabel: LEVELS[t.level].label,
    evidenceRule: LEVELS[t.level].evidence,
    stateLabel: STATES[t.state - 1].label,
    situation: sit,
    escalation: esc,
    canConfirm: t.state < 5 && t.state > 1 && t.responsibleId === user.id,
    canValidate: conferenteDoGerente(r, user) || (t.state === 5 && can(user, 'tarefas') && t.confirmedBy !== user.id && podeValidar(processoDe(r), user) && (!escopoDaPessoa || tarefaAgivel(escopoDaPessoa, user.id, r))),
    canSchedule: t.state === 1 && can(user, 'tarefas') && podeAgendar(processoDe(r), user) && (!escopoDaPessoa || tarefaAgivel(escopoDaPessoa, user.id, r) || t.responsibleId === user.id),
    goalId: r.goal_id || null,
    processId: r.process_id || null,
    processTitle: r.process_title || null,
    processDecisorId: r.process_decisor_id || null,
    processOwnerApproval: Boolean(r.process_owner_approval),
  };
}

const TASK_SELECT = `SELECT t.*, pe.dados->>'responsavelId' AS pe_responsavel, r.name AS responsible_name, r.area AS responsible_area, c.name AS confirmed_name, v.name AS validated_name, a.name AS agent_name,
    p.title AS process_title, p.executor_ids AS process_executor_ids, p.decisor_id AS process_decisor_id, p.owner_approval AS process_owner_approval
  FROM tasks t JOIN users r ON r.id = t.responsible_id
  LEFT JOIN users c ON c.id = t.confirmed_by LEFT JOIN users v ON v.id = t.validated_by LEFT JOIN agents a ON a.id = t.agent_id
  LEFT JOIN processes p ON p.id = t.process_id AND p.org_id = t.org_id
  LEFT JOIN processos_empresa pe ON pe.id = t.processo_id AND pe.org_id = t.org_id`;
// Passo de processo feito por um gerente de IA: quem confere é o responsável pelo processo (ele não executou,
// então "quem executa não valida" continua de pé). Vale só enquanto nenhuma pessoa confirmou a tarefa.
const conferenteDoGerente = (r, user) => Boolean(r.processo_id && r.agent_id && r.state === 5 && !r.confirmed_by && Number(r.pe_responsavel) === user.id);

// Processo ligado à tarefa (responsabilidades: domain/raci.js).
const processoDe = (r) => (r.process_id && r.process_title != null
  ? { title: r.process_title, executorIds: r.process_executor_ids || [], decisorId: r.process_decisor_id, ownerApproval: Boolean(r.process_owner_approval) }
  : null);

// Lembrete e execução avançam pela data: atualiza ao ler, sem consulta em loop.
async function refreshByDate(rows) {
  for (const r of rows) {
    if (r.state !== 2 && r.state !== 3) continue;
    let t = toDomain(r);
    let next = advanceByDate(t, today());
    if (next.state !== t.state) next = advanceByDate(next, today());
    if (next.state !== r.state) {
      await db.run('UPDATE tasks SET state = $2, updated_at = now() WHERE id = $1', [r.id, next.state]);
      r.state = next.state;
    }
  }
  return rows;
}

// Fora do escopo da pessoa, a tarefa "não existe" (404). acao: 'agendar' ou 'validar' exige poder agir nela
// (dono, quem age na área, superior de quem executa, decisor do processo); quem executa também agenda a própria.
async function loadTask(req, acao = null) {
  const r = await db.get(`${TASK_SELECT} WHERE t.id = $1 AND t.org_id = $2`, [Number(req.params.id), req.user.orgId]);
  const esc = r ? await escopoDe(req.user) : null;
  if (!r || !tarefaVisivel(esc, req.user.id, r)) {
    const e = new Error('Tarefa não encontrada.');
    e.status = 404;
    throw e;
  }
  if (acao && !tarefaAgivel(esc, req.user.id, r) && !(acao === 'agendar' && r.responsible_id === req.user.id)) {
    const e = new Error('Esta tarefa é de outra área: só quem responde por ela decide.');
    e.status = 403;
    throw e;
  }
  await refreshByDate([r]);
  return r;
}

// Criar tarefa é agir na área dela (a informada ou a de quem executa): o dono cria em qualquer área; os demais, nas
// áreas em que agem ou para quem está abaixo deles no mapa.
async function areaDoResponsavel(req, responsibleId) {
  const u = await db.get('SELECT area FROM users WHERE id = $1 AND org_id = $2', [responsibleId, req.user.orgId]);
  return areaIdDe(u?.area) || null;
}
async function exigirAreaDaTarefa(req, area, responsibleId) {
  const esc = await escopoDe(req.user);
  if (esc.posicao === 'dono' || esc.abaixo.includes(responsibleId)) return;
  const alvo = area || (await areaDoResponsavel(req, responsibleId));
  if (alvo && pode(esc, alvo, 'agir') && !esc.soPropriasTarefas) return;
  const e = new Error('Você só cria tarefas nas áreas em que responde.');
  e.status = 403;
  throw e;
}

// Entradas do log com valores do financeiro (server/routes/dados.js).
const FINANCEIRAS = ['carga', 'pendencia', 'de_para'];

const fail = (res, err) => {
  if (err instanceof TaskError || err instanceof RaciError) return res.status(400).json({ error: err.message });
  if (err.status) return res.status(err.status).json({ error: err.message });
  throw err;
};

export function registerPennRoutes(app) {
  // ---------- Pessoas e mapa de responsáveis ----------
  app.get('/api/people', requireOrg(), h(async (req, res) => {
    const [rows, sups] = await Promise.all([
      db.all('SELECT id, name, email, role, job_title, area, superior_id, responsibilities FROM users WHERE org_id = $1 ORDER BY name', [req.user.orgId]),
      superioresDa(req.user.orgId),
    ]);
    const esc = await escopoDe(req.user);
    const nome = Object.fromEntries(rows.map((r) => [r.id, r.name]));
    res.json({
      people: rows.map((r) => {
        const ids = sups.get(r.id) || (r.superior_id ? [r.superior_id] : []);
        return {
          id: r.id, name: r.name, email: r.email, role: r.role, jobTitle: r.job_title, area: r.area,
          superiorId: ids[0] || null, superiorName: ids[0] ? nome[ids[0]] || null : null,
          superiorIds: ids, superiorNames: ids.map((s) => nome[s]).filter(Boolean),
          responsibilities: r.responsibilities || '',
          // A tela só oferece Editar a quem o servidor aceita (mesma regra do PUT).
          podeEditar: pessoaEditavel(esc, r),
        };
      }),
    });
  }));

  app.put('/api/people/:id', requireOrg('equipe'), h(async (req, res) => {
    const id = Number(req.params.id);
    const before = await db.get('SELECT id, job_title, area, superior_id, responsibilities FROM users WHERE id = $1 AND org_id = $2', [id, req.user.orgId]);
    if (!before) return res.status(404).json({ error: 'Pessoa não encontrada.' });
    const esc = await escopoDe(req.user);
    const dono = ehDonoDoEscopo(esc);
    if (!pessoaEditavel(esc, before)) return res.status(403).json({ error: 'Você só edita o cargo de quem é de uma área em que você age (e não o seu).' });
    const supsAtuais = (await superioresDa(req.user.orgId)).get(id) || (before.superior_id ? [before.superior_id] : []);
    // Vários superiores: superiorIds (lista, o primeiro é o principal). superiorId sozinho continua aceito.
    const informouSup = Array.isArray(req.body?.superiorIds) || 'superiorId' in (req.body || {});
    const pedidos = Array.isArray(req.body?.superiorIds) ? req.body.superiorIds : req.body?.superiorId ? [req.body.superiorId] : [];
    let superiorIds = [...new Set(pedidos.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 10);
    // Área, superiores e responsabilidades mudam o escopo da pessoa: só o dono (role 'owner') altera.
    if (!dono) {
      const mudaArea = req.body && 'area' in req.body && clean(req.body.area, 60) !== (before.area || '');
      const mudaSup = informouSup && JSON.stringify(superiorIds) !== JSON.stringify(supsAtuais);
      const mudaResp = req.body?.responsibilities !== undefined && clean(req.body.responsibilities, 600) !== (before.responsibilities || '');
      if (mudaArea || mudaSup || mudaResp) return res.status(403).json({ error: 'Só o dono muda área, superiores e responsabilidades.' });
      superiorIds = supsAtuais;
    }
    if (superiorIds.includes(id)) return res.status(400).json({ error: 'A pessoa não pode ser superior de si mesma.' });
    if (superiorIds.length) {
      const achados = await db.all('SELECT id FROM users WHERE org_id = $1 AND id = ANY($2::int[])', [req.user.orgId, superiorIds]);
      if (achados.length !== superiorIds.length) return res.status(400).json({ error: 'Superior não encontrado na equipe.' });
      // Sem ciclo: ninguém pode ser superior de quem está acima dele.
      const sups = await superioresDa(req.user.orgId);
      const acima = new Set();
      const fila = [...superiorIds];
      while (fila.length) {
        const x = fila.shift();
        if (x === id) return res.status(400).json({ error: 'Essa escolha cria um ciclo: alguém acima desta pessoa ficaria abaixo dela.' });
        if (acima.has(x)) continue;
        acima.add(x);
        fila.push(...(sups.get(x) || []));
      }
    }
    const antes = { ...before, superior_ids: supsAtuais };
    const after = { job_title: req.body?.jobTitle === undefined && !dono ? before.job_title : clean(req.body?.jobTitle, 80), area: dono ? clean(req.body?.area, 60) : before.area, superior_id: superiorIds[0] || null, superior_ids: superiorIds, responsibilities: req.body?.responsibilities === undefined ? before.responsibilities : clean(req.body.responsibilities, 600) };
    await db.tx(async (t) => {
      await t.run('UPDATE users SET job_title = $2, area = $3, superior_id = $4, responsibilities = $5 WHERE id = $1', [id, after.job_title, after.area, after.superior_id, after.responsibilities]);
      await t.run('DELETE FROM user_superiors WHERE user_id = $1', [id]);
      for (const [i, s] of superiorIds.entries()) {
        await t.run('INSERT INTO user_superiors (org_id, user_id, superior_id, position) VALUES ($1, $2, $3, $4)', [req.user.orgId, id, s, i]);
      }
    });
    await audit({ ...actor(req), action: 'mapa_responsaveis_alterado', entity: 'user', entityId: id, before: antes, after });
    await sincronizarOrganograma(req.user.orgId, { pessoaId: id, titulo: after.job_title, area: after.area, superiorIds });
    res.json({ ok: true });
  }));

  // ---------- Plano de ação e Meu ToDo ----------
  app.get('/api/tasks', requireOrg(), h(async (req, res) => {
    const mine = req.query.scope === 'mine';
    // Escopo por área no SQL (antes do LIMIT): dono vê todas; os demais, as próprias, as das áreas em que agem, as de
    // quem está abaixo deles e as dos processos em que decidem ou executam (src/escopo.js).
    const esc = await escopoDe(req.user);
    const params = [req.user.orgId];
    let where = 't.org_id = $1';
    if (mine) {
      params.push(req.user.id);
      where += ' AND t.responsible_id = $2';
    } else {
      const f = filtroTarefasSql(esc, params.length + 1);
      if (f) {
        params.push(...f.params);
        where += ` AND ${f.sql}`;
      }
    }
    const rows = await db.all(`${TASK_SELECT} WHERE ${where} ORDER BY (t.state = 6), t.due_date ASC, t.id DESC LIMIT 300`, params);
    await refreshByDate(rows);
    res.json({ tasks: rows.map((r) => view(r, req.user, esc)), levels: LEVELS, states: STATES });
  }));

  // Tarefa criada por uma pessoa com permissão já é uma ação aprovada: vai direto para a agenda (estado 2).
  app.post('/api/tasks', requireOrg('tarefas'), h(async (req, res) => {
    try {
      const b = req.body || {};
      const t = newTask({ what: b.what, why: b.why, responsibleId: b.responsibleId, dueDate: b.dueDate, level: b.level, where: b.where, how: b.how, howMuch: b.howMuch });
      if (!(await db.get('SELECT 1 FROM users WHERE id = $1 AND org_id = $2', [t.responsibleId, req.user.orgId]))) {
        return res.status(400).json({ error: 'O responsável precisa ser alguém da equipe.' });
      }
      // Meta e processo, quando informados, precisam ser da mesma empresa.
      let goalId = null;
      if (b.goalId) {
        const g = await db.get('SELECT id FROM goals WHERE id = $1 AND org_id = $2', [Number(b.goalId), req.user.orgId]);
        if (!g) return res.status(400).json({ error: 'Meta não encontrada.' });
        goalId = g.id;
      }
      let processId = null;
      let area = AREA_BY_ID[b.area] ? b.area : null;
      if (b.processId) {
        const p = await db.get("SELECT id, title, area, executor_ids, decisor_id, owner_approval FROM processes WHERE id = $1 AND org_id = $2 AND status = 'aprovada'", [Number(b.processId), req.user.orgId]);
        if (!p) return res.status(400).json({ error: 'Processo não encontrado.' });
        exigirExecutor({ title: p.title, executorIds: p.executor_ids }, t.responsibleId);
        processId = p.id;
        area = area || p.area || null;
        // O decisor do processo cria tarefas dele, qualquer que seja a área.
        if (p.decisor_id !== req.user.id) await exigirAreaDaTarefa(req, area, t.responsibleId);
        area = area || (await areaDoResponsavel(req, t.responsibleId));
        // Processo que depende do dono: a tarefa criada por outra pessoa entra como proposta, para o dono aprovar.
        if ((p.owner_approval && req.user.role !== 'owner') || (p.decisor_id && !podeAgendar({ decisorId: p.decisor_id, ownerApproval: p.owner_approval }, req.user))) {
          const row = await db.get(
            `INSERT INTO tasks (org_id, what, why, where_text, how, how_much, responsible_id, level, state, due_date, origin, created_by, area, requested_by_area, goal_id, process_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9, 'manual', $10, $11, $12, $13, $14) RETURNING id`,
            [req.user.orgId, t.what, t.why, t.where, t.how, t.howMuch, t.responsibleId, t.level, t.dueDate, req.user.id, area, AREA_BY_ID[b.requestedByArea] ? b.requestedByArea : null, goalId, processId],
          );
          await audit({ ...actor(req), action: 'tarefa_proposta', entity: 'task', entityId: row.id, after: { ...t, processo: p.title, aguarda: p.owner_approval ? 'dono' : 'decisor' } });
          return res.status(201).json({ id: row.id, aguardaAprovacao: true });
        }
      }
      if (!processId) {
        await exigirAreaDaTarefa(req, area, t.responsibleId);
        // Sem área informada, a tarefa fica na área de quem executa (aparece nas Ações e nos Planos dela).
        area = area || (await areaDoResponsavel(req, t.responsibleId));
      }
      const s = schedule(t);
      const row = await db.get(
        `INSERT INTO tasks (org_id, what, why, where_text, how, how_much, responsible_id, level, state, due_date, origin, created_by, area, requested_by_area, goal_id, process_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'manual', $11, $12, $13, $14, $15) RETURNING id`,
        [req.user.orgId, s.what, s.why, s.where, s.how, s.howMuch, s.responsibleId, s.level, s.state, s.dueDate, req.user.id, area, AREA_BY_ID[b.requestedByArea] ? b.requestedByArea : null, goalId, processId],
      );
      await audit({ ...actor(req), action: 'tarefa_criada', entity: 'task', entityId: row.id, after: s });
      res.status(201).json({ id: row.id });
    } catch (err) {
      fail(res, err);
    }
  }));

  // Tarefa proposta por um gestor (Entrada): uma pessoa aprova e ela entra na agenda.
  app.post('/api/tasks/:id/schedule', requireOrg('tarefas'), h(async (req, res) => {
    try {
      const r = await loadTask(req, 'agendar');
      if (!podeAgendar(processoDe(r), req.user)) return res.status(403).json({ error: motivo(processoDe(r), 'aprovar esta tarefa') });
      const next = schedule(toDomain(r));
      await db.run('UPDATE tasks SET state = $2, updated_at = now() WHERE id = $1', [r.id, next.state]);
      await audit({ ...actor(req), action: 'tarefa_agendada', entity: 'task', entityId: r.id, before: { state: r.state }, after: { state: next.state } });
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  }));

  app.post('/api/tasks/:id/confirm', requireOrg(), h(async (req, res) => {
    try {
      const r = await loadTask(req);
      const next = confirm(toDomain(r), { actorId: req.user.id, evidence: { note: req.body?.note, file: req.body?.file } });
      await db.run('UPDATE tasks SET state = 5, confirmed_by = $2, confirmed_at = now(), evidence = $3, updated_at = now() WHERE id = $1', [r.id, req.user.id, json(next.evidence)]);
      await audit({ ...actor(req), action: 'tarefa_confirmada', entity: 'task', entityId: r.id, before: { state: r.state }, after: { state: 5, evidencia: next.evidence } });
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  }));

  app.post('/api/tasks/:id/validate', requireOrg(), h(async (req, res) => {
    try {
      let r = await loadTask(req);
      if (!conferenteDoGerente(r, req.user)) {
        if (!can(req.user, 'tarefas')) return res.status(403).json({ error: 'Você não tem permissão para validar tarefas.' });
        r = await loadTask(req, 'validar');
        if (!podeValidar(processoDe(r), req.user)) return res.status(403).json({ error: motivo(processoDe(r), 'validar esta tarefa') });
      }
      const approved = req.body?.approved !== false;
      if (!approved && !clean(req.body?.note)) return res.status(400).json({ error: 'Diga o que falta na evidência para a pessoa ajustar.' });
      const next = validate(toDomain(r), { actorId: req.user.id, approved, note: req.body?.note });
      if (next.state === 6) await db.run('UPDATE tasks SET state = 6, validated_by = $2, validated_at = now(), updated_at = now() WHERE id = $1', [r.id, req.user.id]);
      else await db.run("UPDATE tasks SET state = 4, confirmed_by = NULL, confirmed_at = NULL, adjust_note = $2, updated_at = now() WHERE id = $1", [r.id, next.adjustNote]);
      await audit({ ...actor(req), action: approved ? 'tarefa_validada' : 'tarefa_ajuste_pedido', entity: 'task', entityId: r.id, before: { state: 5 }, after: { state: next.state, nota: next.adjustNote || undefined } });
      res.json({ ok: true, state: next.state });
    } catch (err) {
      fail(res, err);
    }
  }));

  // ---------- Diretrizes permanentes do dono ----------
  app.get('/api/directives', requireOrg(), h(async (req, res) => {
    const rows = await db.all(
      `SELECT d.*, u.name AS created_by_name FROM directives d LEFT JOIN users u ON u.id = d.created_by WHERE d.org_id = $1 AND d.revoked_at IS NULL ORDER BY d.id DESC`,
      [req.user.orgId],
    );
    res.json({ directives: rows.map((d) => ({ id: d.id, text: d.text, scope: d.scope, createdAt: d.created_at, createdBy: d.created_by_name })) });
  }));

  app.post('/api/directives', requireOrg('diretrizes'), h(async (req, res) => {
    const text = clean(req.body?.text, 300);
    if (text.length < 5) return res.status(400).json({ error: 'Escreva a diretriz.' });
    const scope = clean(req.body?.scope, 60) || 'todos';
    const row = await db.get('INSERT INTO directives (org_id, text, scope, created_by) VALUES ($1, $2, $3, $4) RETURNING id', [req.user.orgId, text, scope, req.user.id]);
    await audit({ ...actor(req), action: 'diretriz_criada', entity: 'directive', entityId: row.id, after: { text, scope } });
    res.status(201).json({ id: row.id });
  }));

  app.put('/api/directives/:id', requireOrg('diretrizes'), h(async (req, res) => {
    const before = await db.get('SELECT text, scope FROM directives WHERE id = $1 AND org_id = $2 AND revoked_at IS NULL', [Number(req.params.id), req.user.orgId]);
    if (!before) return res.status(404).json({ error: 'Diretriz não encontrada.' });
    const text = clean(req.body?.text, 300) || before.text;
    const scope = clean(req.body?.scope, 60) || before.scope;
    await db.run('UPDATE directives SET text = $2, scope = $3 WHERE id = $1', [Number(req.params.id), text, scope]);
    await audit({ ...actor(req), action: 'diretriz_editada', entity: 'directive', entityId: req.params.id, before, after: { text, scope } });
    res.json({ ok: true });
  }));

  app.post('/api/directives/:id/revoke', requireOrg('diretrizes'), h(async (req, res) => {
    const r = await db.get('UPDATE directives SET revoked_at = now(), revoked_by = $3 WHERE id = $1 AND org_id = $2 AND revoked_at IS NULL RETURNING text', [Number(req.params.id), req.user.orgId, req.user.id]);
    if (!r) return res.status(404).json({ error: 'Diretriz não encontrada.' });
    await audit({ ...actor(req), action: 'diretriz_revogada', entity: 'directive', entityId: req.params.id, before: { text: r.text } });
    res.json({ ok: true });
  }));

  // ---------- PENN informal (9 capítulos) ----------
  app.get('/api/penn', requireOrg(), h(async (req, res) => {
    const rows = await db.all('SELECT chapter, origin, scores, text, created_at FROM penn_fragments WHERE org_id = $1 ORDER BY id DESC', [req.user.orgId]);
    res.json({ ...completeness(rows), recent: rows.slice(0, 20).map((r) => ({ chapter: r.chapter, origin: r.origin, text: r.text, createdAt: r.created_at })) });
  }));

  app.post('/api/penn/fragments', requireOrg('diretrizes'), h(async (req, res) => {
    const chapter = Number(req.body?.chapter);
    const text = clean(req.body?.text, 1000);
    if (!Number.isInteger(chapter) || chapter < 1 || chapter > CHAPTERS) return res.status(400).json({ error: 'Escolha um capítulo de 1 a 9.' });
    if (text.length < 5) return res.status(400).json({ error: 'Escreva o conteúdo do fragmento.' });
    await db.run('INSERT INTO penn_fragments (org_id, chapter, text, origin, created_by) VALUES ($1, $2, $3, $4, $5)', [req.user.orgId, chapter, text, clean(req.body?.origin, 60) || 'Manual', req.user.id]);
    await audit({ ...actor(req), action: 'penn_fragmento', entity: 'penn', entityId: chapter, after: { text } });
    res.status(201).json({ ok: true });
  }));

  // ---------- Auditoria (só leitura) ----------
  app.get('/api/audit', requireOrg('auditoria'), h(async (req, res) => {
    // Na EC11, o espelho das ações do console (entity 'organizacao': empresas clientes, e-mail do dono, plano) é
    // informação dos proprietários; os demais perfis da EC11 não veem.
    const semConsole = req.user.isStudio && !req.user.isProprietario;
    const rows = await db.all(
      `SELECT * FROM audit_log WHERE org_id = $1 ${semConsole ? "AND entity IS DISTINCT FROM 'organizacao'" : ''} ORDER BY id DESC LIMIT 200`,
      [req.user.orgId],
    );
    // Valores do financeiro (totais de carga, valores de pendência, de-para) só para quem vê o financeiro.
    const ve = await veFinanceiro(req.user);
    const oculta = (r) => !ve && FINANCEIRAS.includes(r.entity);
    const OCULTO = { oculto: 'Valores do financeiro: visíveis para quem tem acesso à área Financeiro.' };
    res.json({ entries: rows.map((r) => ({ id: Number(r.id), actorType: r.actor_type, actorId: r.actor_id, actorLabel: r.actor_label, action: r.action, entity: r.entity, entityId: r.entity_id, before: oculta(r) && r.before ? OCULTO : r.before, after: oculta(r) && r.after ? OCULTO : r.after, at: r.created_at })) });
  }));

  // ---------- Aprovação em lote ----------
  app.post('/api/approvals/batch', requireOrg('aprovar'), h(async (req, res) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Boolean).slice(0, 50);
    if (!ids.length) return res.status(400).json({ error: 'Selecione ao menos um item.' });
    const results = [];
    const esc = await escopoDe(req.user);
    for (const id of ids) {
      // Ação fora do escopo (gestor de outra área, conversa de outra pessoa): para quem pede, não existe.
      if (!(await runNoEscopo(req.user, esc, id))) {
        results.push({ id, error: 'Pedido não encontrado.' });
        continue;
      }
      try {
        const r = await decideRun({ orgId: req.user.orgId, runId: id, userId: req.user.id, approve: true });
        results.push({ id, status: r.status });
      } catch (err) {
        results.push({ id, error: err.message });
      }
    }
    res.json({ results });
  }));

  // ---------- Interlocutor único (A0) ----------
  // O chat principal conversa com o PENN. Ele encaminha aos gestores especialistas (passar_tarefa),
  // consolida e mostra divergências, sem decidir pelo dono.
  app.post('/api/penn/agent', requireOrg(), h(async (req, res) => {
    const SQL_PENN = "SELECT id, name, area FROM agents WHERE org_id = $1 AND area = 'Interlocutor' ORDER BY id LIMIT 1";
    let a = await db.get(SQL_PENN, [req.user.orgId]);
    if (!a) {
      // No cliente, o PENN é uma cópia do PENN treinado pela EC11 (quando a EC11 já tem o dela).
      // Preparação por empresa (EC11 tem o próprio PENN, que é o modelo); não dá privilégio a ninguém.
      const modelo = req.user.isStudio ? null : await interlocutorModelo();
      // Idempotente sob concorrência: a linha da empresa fica travada na transação e quem chega depois encontra o
      // PENN já criado. O log vem depois da transação (PGlite tem uma conexão só).
      let criado = false;
      a = await db.tx(async (t) => {
        await t.get('SELECT id FROM organizations WHERE id = $1 FOR UPDATE', [req.user.orgId]);
        const ja = await t.get(SQL_PENN, [req.user.orgId]);
        if (ja) return ja;
        criado = true;
        return t.get(
          `INSERT INTO agents (org_id, name, area, role_description, avatar, template_id, created_by) VALUES ($1, 'PENN', 'Interlocutor', $2, 'avatar-1', $3, $4) RETURNING id, name, area`,
          [req.user.orgId, PENN_ROLE, modelo?.id ?? null, req.user.id],
        );
      });
      if (criado) await audit({ ...actor(req), action: 'interlocutor_criado', entity: 'agent', entityId: a.id });
    }
    if (req.user.isStudio) await garantirGestores(req.user.orgId, req.user.id);
    res.json({ agent: a });
  }));

  // ---------- Início: a lista do dia em 4 blocos ----------
  app.get('/api/home', requireOrg(), h(async (req, res) => {
    const o = req.user.orgId;
    // Escopo por área (no SQL, antes do LIMIT): o dono vê a empresa toda; os demais, o que é das áreas em que agem, as
    // próprias tarefas e as ações do PENN e dos transversais nas conversas que começaram.
    const esc = await escopoDe(req.user);
    const f = filtroTarefasSql(esc, 2);
    const filtro = f ? `AND ${f.sql}` : '';
    const fParams = f ? f.params : [];
    const iniciadas = esc.posicao === 'dono' ? null : await conversasVisiveis(req.user, esc, { iniciadas: true });
    const fr = await filtroRunsSql(req.user, esc, 2);
    const RUN_SELECT = `SELECT r.id, r.action_id, r.input, r.requested_at, r.conversation_id, a.name AS agent_name, a.area AS agent_area, a.gestor AS agent_gestor
      FROM action_runs r LEFT JOIN agents a ON a.id = r.agent_id`;
    const [runs, rows] = await Promise.all([
      can(req.user, 'aprovar') ? db.all(`${RUN_SELECT} WHERE r.org_id = $1 AND r.status = 'pendente' ${fr ? `AND ${fr.sql}` : ''} ORDER BY r.id DESC LIMIT 20`, [o, ...(fr ? fr.params : [])]) : [],
      db.all(`${TASK_SELECT} WHERE t.org_id = $1 AND t.state < 6 ${filtro} ORDER BY t.due_date ASC LIMIT 200`, [o, ...fParams]),
    ]);
    await refreshByDate(rows);
    const tasks = rows.map((r) => view(r, req.user, esc));
    const todayStr = new Date().toISOString().slice(0, 10);
    const waiting = [
      ...runs.map((r) => ({ kind: 'acao', id: r.id, title: ACTION_BY_ID[r.action_id]?.label || r.action_id, by: r.agent_name, area: r.agent_area, at: r.requested_at })),
      ...tasks.filter((t) => t.canValidate).map((t) => ({ kind: 'validar', id: t.id, title: `Validar: ${t.what}`, by: t.responsibleName, at: t.confirmedAt })),
      ...tasks.filter((t) => t.canSchedule).map((t) => ({ kind: 'agendar', id: t.id, title: `Aprovar tarefa: ${t.what}`, by: t.agentName || 'Gestor', at: t.createdAt })),
    ];
    // Relatórios da operação: só dado do próprio sistema (tarefas e ações dos gestores), com período declarado,
    // no mesmo recorte.
    const [byState, porSemana] = await Promise.all([
      db.all(
        `SELECT t.state, COUNT(*)::int AS n FROM tasks t JOIN users r ON r.id = t.responsible_id
           LEFT JOIN processes p ON p.id = t.process_id AND p.org_id = t.org_id
          WHERE t.org_id = $1 ${filtro} GROUP BY 1`,
        [o, ...fParams],
      ),
      db.all(
        `SELECT to_char(date_trunc('week', x.requested_at), 'YYYY-MM-DD') AS week, a.area AS agent_area, a.gestor AS agent_gestor, x.conversation_id,
                COUNT(*) FILTER (WHERE x.status = 'executada')::int AS executed,
                COUNT(*) FILTER (WHERE x.status = 'recusada')::int AS refused,
                COUNT(*) FILTER (WHERE x.status = 'pendente')::int AS pending
           FROM action_runs x LEFT JOIN agents a ON a.id = x.agent_id
          WHERE x.org_id = $1 AND x.requested_at >= date_trunc('week', now()) - interval '7 weeks'
          GROUP BY 1, 2, 3, 4`,
        [o],
      ),
    ]);
    const weeks = [];
    for (const g of porSemana.filter((g) => runVisivel(esc, g, iniciadas))) {
      const e = weeks.find((x) => x.week === g.week);
      if (e) for (const k of ['executed', 'refused', 'pending']) e[k] += g[k];
      else weeks.push({ week: g.week, executed: g.executed, refused: g.refused, pending: g.pending });
    }
    const weekList = [];
    const monday = new Date();
    monday.setUTCHours(0, 0, 0, 0);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    for (let i = 7; i >= 0; i--) {
      const w = new Date(monday.getTime() - i * 7 * 86_400_000).toISOString().slice(0, 10);
      const row = weeks.find((x) => x.week === w);
      weekList.push({ week: w, executed: row?.executed || 0, refused: row?.refused || 0, pending: row?.pending || 0 });
    }
    const reports = {
      tasksByState: STATES.map((st) => ({ state: st.n, label: st.label, n: byState.find((r) => r.state === st.n)?.n || 0 })),
      actionsByWeek: weekList,
      onTime: { open: tasks.filter((t) => t.state < 5).length, late: tasks.filter((t) => t.escalation.daysLate > 0 && t.state < 5).length },
    };
    res.json({
      // Para a tela: o dono vê a visão completa; os demais, a visão direta das próprias áreas.
      posicao: esc.posicao,
      minhasAreas: Object.keys(esc.nivel).filter((a) => pode(esc, a, 'registros')),
      reports,
      waiting,
      overdue: tasks.filter((t) => t.escalation.daysLate > 0 && t.state < 5),
      today: tasks.filter((t) => t.dueDate === todayStr && t.state < 5),
      mine: tasks.filter((t) => t.responsibleId === req.user.id && t.state < 6).slice(0, 10),
    });
  }));
}
