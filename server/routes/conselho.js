// Conselho Fiscal mensal e ata (Onda 4). As regras ficam em domain/conselho.js.
// Ao fechar, a ata guarda os números do mês com a origem e cada decisão vira tarefa agendada.
import { db, json } from '../db.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { leituraFinanceira } from '../dados.js';
import { veFinanceiro, escopoDe, ehDonoDoEscopo } from '../escopo.js';
import { pode } from '../../domain/acesso.js';
import { areaIdDe } from '../../shared/catalogoAreas.js';
import { ConselhoError, checarMes, limparRascunho, fecharAta, tipoConselho, TIPOS_CONSELHO, limparAnalise, objetivosDaAta } from '../../domain/conselho.js';

const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });

const hc = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof ConselhoError) return res.status(err.status || 400).json({ error: err.message });
      throw err;
    }
  });

const view = (r) => ({
  id: r.id,
  month: r.month,
  kind: r.kind || 'fiscal',
  analysis: r.kind === 'consultivo' ? r.analysis || null : null,
  participants: r.participants,
  agenda: r.agenda,
  notes: r.notes,
  decisions: r.decisions,
  numbers: r.numbers,
  status: r.status,
  closedAt: r.closed_at,
  createdAt: r.created_at,
});

async function load(req) {
  const r = await db.get('SELECT * FROM councils WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
  if (!r) throw Object.assign(new ConselhoError('Conselho não encontrado.'), { status: 404 });
  return r;
}

// Números do mês só para quem vê o financeiro (capacidade da matriz e registros na área Financeiro).
const SEM_NUMEROS = { status: 'sem_acesso', kpis: {}, dre: [], avisos: ['Os números do financeiro são vistos por quem tem acesso à área Financeiro.'] };
async function comNumeros(req, c) {
  if (!c.numbers || (await veFinanceiro(req.user))) return c;
  return { ...c, numbers: SEM_NUMEROS };
}

const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Texto da ata: o que foi decidido, por quem, com as tarefas geradas e os números com origem.
function minutesText(c, org, people) {
  const nome = (id) => people.find((p) => p.id === id)?.name || '—';
  const linhas = [`Ata do ${TIPOS_CONSELHO[c.kind]?.label || 'Conselho Fiscal'} · ${org} · ${c.month}`, '', `Participantes: ${c.participants.join(', ')}`];
  if (c.kind === 'consultivo') {
    const a = c.analysis || {};
    const sec = (titulo, obj) => {
      const itens = Object.entries(obj || {}).filter(([, v]) => v);
      if (itens.length) linhas.push('', `${titulo}:`, ...itens.map(([k, v]) => `- ${k}: ${v}`));
    };
    sec('SWOT', a.swot);
    sec('PESTEL', a.pestel);
  } else if (c.numbers?.status === 'ok') {
    linhas.push('', 'Números do mês (fonte: cargas aprovadas):');
    for (const [k, v] of Object.entries(c.numbers.kpis)) linhas.push(`- ${k}: ${brl(v.valor)} (${v.formula})`);
  } else if (c.numbers?.status === 'sem_acesso') linhas.push('', `Números do mês: ${c.numbers.avisos[0]}`);
  else linhas.push('', 'Números do mês: sem fonte de dados aprovada para o período.');
  if (c.agenda) linhas.push('', `Pauta: ${c.agenda}`);
  if (c.notes) linhas.push('', `Discussão: ${c.notes}`);
  linhas.push('', 'Decisões:');
  c.decisions.forEach((d, i) => linhas.push(`${i + 1}. ${d.what}. Por quê: ${d.why}. Responsável: ${nome(d.responsibleId)}. Prazo: ${d.dueDate}.${d.taskId ? ` Tarefa nº ${d.taskId}.` : ''}${d.objectiveId ? ` Virou objetivo da empresa nº ${d.objectiveId}.` : ''}`));
  return linhas.join('\n');
}

export function registerConselhoRoutes(app) {
  app.get('/api/councils', requireOrg('conselho'), hc(async (req, res) => {
    const kind = tipoConselho(req.query.kind);
    const rows = await db.all("SELECT * FROM councils WHERE org_id = $1 AND COALESCE(kind, 'fiscal') = $2 ORDER BY month DESC", [req.user.orgId, kind]);
    const ve = await veFinanceiro(req.user);
    res.json({ councils: rows.map(view).map((c) => (ve || !c.numbers ? c : { ...c, numbers: SEM_NUMEROS })) });
  }));

  app.post('/api/councils', requireOrg('conselho'), hc(async (req, res) => {
    const month = checarMes(String(req.body?.month || ''));
    const kind = tipoConselho(req.body?.kind);
    const label = TIPOS_CONSELHO[kind].label;
    if (await db.get("SELECT 1 FROM councils WHERE org_id = $1 AND month = $2 AND COALESCE(kind, 'fiscal') = $3", [req.user.orgId, month, kind])) throw new ConselhoError(`Já existe o ${label} de ${month}.`);
    const r = await db.get('INSERT INTO councils (org_id, month, participants, created_by, kind) VALUES ($1, $2, $3, $4, $5) RETURNING *', [req.user.orgId, month, json([req.user.name]), req.user.id, kind]);
    await audit({ ...actor(req), action: `abriu ${label}`, entity: 'conselho', entityId: r.id, after: { month, kind } });
    res.status(201).json({ council: view(r) });
  }));

  app.get('/api/councils/:id', requireOrg('conselho'), hc(async (req, res) => {
    const c = await load(req);
    const numbers = c.kind === 'consultivo' ? null : c.status === 'fechada' ? c.numbers : await leituraFinanceira(req.user.orgId, c.month);
    res.json({ council: await comNumeros(req, { ...view(c), numbers }) });
  }));

  app.put('/api/councils/:id', requireOrg('conselho'), hc(async (req, res) => {
    const c = await load(req);
    if (c.status === 'fechada') throw new ConselhoError('Esta ata já foi fechada e não muda mais.');
    const d = limparRascunho({ participantes: req.body?.participants, pauta: req.body?.agenda, notas: req.body?.notes, decisoes: req.body?.decisions });
    const analysis = c.kind === 'consultivo' ? limparAnalise(req.body?.analysis) : null;
    const r = await db.get('UPDATE councils SET participants = $3, agenda = $4, notes = $5, decisions = $6, analysis = COALESCE($7::jsonb, analysis) WHERE id = $1 AND org_id = $2 RETURNING *', [c.id, req.user.orgId, json(d.participantes), d.pauta, d.notas, json(d.decisoes), analysis ? json(analysis) : null]);
    res.json({ council: await comNumeros(req, view(r)) });
  }));

  // Fechar a ata: valida, guarda os números do mês e cria as tarefas (estado 2, agenda).
  app.post('/api/councils/:id/close', requireOrg('conselho'), hc(async (req, res) => {
    const c = await load(req);
    const pessoas = await db.all('SELECT id, area FROM users WHERE org_id = $1', [req.user.orgId]);
    const equipe = pessoas.map((u) => u.id);
    // Cada decisão vira tarefa na área de quem a executa (escopo por área).
    const areaDe = (id) => areaIdDe(pessoas.find((u) => u.id === id)?.area) || null;
    const tarefas = fecharAta({ status: c.status, participantes: c.participants, decisoes: c.decisions }, { equipe });
    const consultivo = c.kind === 'consultivo';
    const label = TIPOS_CONSELHO[tipoConselho(c.kind)].label;
    const numbers = consultivo ? null : await leituraFinanceira(req.user.orgId, c.month);
    // Consultivo: decisões marcadas viram objetivos da empresa (retroalimentam o planejamento estratégico).
    const objetivos = consultivo ? objetivosDaAta(c.decisions, { hoje: new Date().toISOString().slice(0, 10) }) : [];
    // Quem fecha cria as tarefas: o dono, ou quem age em todas as áreas que as decisões tocam (mesma regra de
    // POST /api/tasks). Objetivo da empresa é estratégia: só o dono.
    const esc = await escopoDe(req.user);
    if (!ehDonoDoEscopo(esc)) {
      const fora = tarefas.some((s) => {
        if (esc.abaixo.includes(s.responsibleId)) return false;
        const area = areaDe(s.responsibleId);
        return !area || !pode(esc, area, 'agir') || esc.soPropriasTarefas;
      });
      if (fora || objetivos.length) return res.status(403).json({ error: 'Só o dono, ou quem responde por todas as áreas das decisões, fecha esta ata.' });
    }
    const decisions = await db.tx(async (t) => {
      const out = [];
      for (let i = 0; i < tarefas.length; i++) {
        const s = tarefas[i];
        const row = await t.get(
          `INSERT INTO tasks (org_id, what, why, where_text, how, how_much, responsible_id, level, state, due_date, origin, created_by, area)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'conselho', $11, $12) RETURNING id`,
          [req.user.orgId, s.what, s.why, s.where, s.how, s.howMuch, s.responsibleId, s.level, s.state, s.dueDate, req.user.id, areaDe(s.responsibleId)],
        );
        out.push({ ...c.decisions[i], taskId: row.id });
      }
      for (const o of objetivos) {
        const obj = await t.get(
          `INSERT INTO objectives (org_id, area, parent_id, title, why, period_start, period_end, owner_id, created_by, origin, origin_id)
           VALUES ($1, NULL, NULL, $2, $3, $4, $5, $6, $7, 'conselho', $8) RETURNING id`,
          [req.user.orgId, o.title, o.why, o.start, o.end, o.ownerId, req.user.id, c.id],
        );
        out[o.indice] = { ...out[o.indice], objectiveId: obj.id };
      }
      await t.run("UPDATE councils SET status = 'fechada', decisions = $3, numbers = $4, closed_by = $5, closed_at = now() WHERE id = $1 AND org_id = $2", [c.id, req.user.orgId, json(out), json(numbers), req.user.id]);
      return out;
    });
    await audit({ ...actor(req), action: `fechou a ata do ${label}`, entity: 'conselho', entityId: c.id, before: { status: 'aberta' }, after: { status: 'fechada', month: c.month, tarefas: decisions.map((d) => d.taskId), objetivos: decisions.map((d) => d.objectiveId).filter(Boolean) } });
    res.json({ ok: true, tasks: decisions.map((d) => d.taskId), objectives: decisions.map((d) => d.objectiveId).filter(Boolean) });
  }));

  app.get('/api/councils/:id/minutes', requireOrg('conselho'), hc(async (req, res) => {
    const c = await load(req);
    const [org, people] = await Promise.all([db.get('SELECT name FROM organizations WHERE id = $1', [req.user.orgId]), db.all('SELECT id, name FROM users WHERE org_id = $1', [req.user.orgId])]);
    res.json({ status: c.status, text: minutesText(await comNumeros(req, view(c)), org.name, people) });
  }));
}
