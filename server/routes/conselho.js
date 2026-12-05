// Conselho Fiscal mensal e ata (Onda 4). As regras ficam em domain/conselho.js.
// Ao fechar, a ata guarda os números do mês com a origem e cada decisão vira tarefa agendada.
import { db, json } from '../db.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { leituraFinanceira } from '../dados.js';
import { ConselhoError, checarMes, limparRascunho, fecharAta } from '../../domain/conselho.js';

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

const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Texto da ata: o que foi decidido, por quem, com as tarefas geradas e os números com origem.
function minutesText(c, org, people) {
  const nome = (id) => people.find((p) => p.id === id)?.name || '—';
  const linhas = [`Ata do Conselho Fiscal · ${org} · ${c.month}`, '', `Participantes: ${c.participants.join(', ')}`];
  if (c.numbers?.status === 'ok') {
    linhas.push('', 'Números do mês (fonte: cargas aprovadas):');
    for (const [k, v] of Object.entries(c.numbers.kpis)) linhas.push(`- ${k}: ${brl(v.valor)} (${v.formula})`);
  } else linhas.push('', 'Números do mês: sem fonte de dados aprovada para o período.');
  if (c.agenda) linhas.push('', `Pauta: ${c.agenda}`);
  if (c.notes) linhas.push('', `Discussão: ${c.notes}`);
  linhas.push('', 'Decisões:');
  c.decisions.forEach((d, i) => linhas.push(`${i + 1}. ${d.what}. Por quê: ${d.why}. Responsável: ${nome(d.responsibleId)}. Prazo: ${d.dueDate}.${d.taskId ? ` Tarefa nº ${d.taskId}.` : ''}`));
  return linhas.join('\n');
}

export function registerConselhoRoutes(app) {
  app.get('/api/councils', requireOrg('configurar'), hc(async (req, res) => {
    const rows = await db.all('SELECT * FROM councils WHERE org_id = $1 ORDER BY month DESC', [req.user.orgId]);
    res.json({ councils: rows.map(view) });
  }));

  app.post('/api/councils', requireOrg('configurar'), hc(async (req, res) => {
    const month = checarMes(String(req.body?.month || ''));
    if (await db.get('SELECT 1 FROM councils WHERE org_id = $1 AND month = $2', [req.user.orgId, month])) throw new ConselhoError(`Já existe o Conselho de ${month}.`);
    const r = await db.get('INSERT INTO councils (org_id, month, participants, created_by) VALUES ($1, $2, $3, $4) RETURNING *', [req.user.orgId, month, json([req.user.name]), req.user.id]);
    await audit({ ...actor(req), action: 'abriu Conselho Fiscal', entity: 'conselho', entityId: r.id, after: { month } });
    res.status(201).json({ council: view(r) });
  }));

  app.get('/api/councils/:id', requireOrg('configurar'), hc(async (req, res) => {
    const c = await load(req);
    const numbers = c.status === 'fechada' ? c.numbers : await leituraFinanceira(req.user.orgId, c.month);
    res.json({ council: { ...view(c), numbers } });
  }));

  app.put('/api/councils/:id', requireOrg('configurar'), hc(async (req, res) => {
    const c = await load(req);
    if (c.status === 'fechada') throw new ConselhoError('Esta ata já foi fechada e não muda mais.');
    const d = limparRascunho({ participantes: req.body?.participants, pauta: req.body?.agenda, notas: req.body?.notes, decisoes: req.body?.decisions });
    const r = await db.get('UPDATE councils SET participants = $3, agenda = $4, notes = $5, decisions = $6 WHERE id = $1 AND org_id = $2 RETURNING *', [c.id, req.user.orgId, json(d.participantes), d.pauta, d.notas, json(d.decisoes)]);
    res.json({ council: view(r) });
  }));

  // Fechar a ata: valida, guarda os números do mês e cria as tarefas (estado 2, agenda).
  app.post('/api/councils/:id/close', requireOrg('configurar'), hc(async (req, res) => {
    const c = await load(req);
    const equipe = (await db.all('SELECT id FROM users WHERE org_id = $1', [req.user.orgId])).map((u) => u.id);
    const tarefas = fecharAta({ status: c.status, participantes: c.participants, decisoes: c.decisions }, { equipe });
    const numbers = await leituraFinanceira(req.user.orgId, c.month);
    const decisions = await db.tx(async (t) => {
      const out = [];
      for (let i = 0; i < tarefas.length; i++) {
        const s = tarefas[i];
        const row = await t.get(
          `INSERT INTO tasks (org_id, what, why, where_text, how, how_much, responsible_id, level, state, due_date, origin, created_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'conselho', $11) RETURNING id`,
          [req.user.orgId, s.what, s.why, s.where, s.how, s.howMuch, s.responsibleId, s.level, s.state, s.dueDate, req.user.id],
        );
        out.push({ ...c.decisions[i], taskId: row.id });
      }
      await t.run("UPDATE councils SET status = 'fechada', decisions = $3, numbers = $4, closed_by = $5, closed_at = now() WHERE id = $1 AND org_id = $2", [c.id, req.user.orgId, json(out), json(numbers), req.user.id]);
      return out;
    });
    await audit({ ...actor(req), action: 'fechou a ata do Conselho Fiscal', entity: 'conselho', entityId: c.id, before: { status: 'aberta' }, after: { status: 'fechada', month: c.month, tarefas: decisions.map((d) => d.taskId) } });
    res.json({ ok: true, tasks: decisions.map((d) => d.taskId) });
  }));

  app.get('/api/councils/:id/minutes', requireOrg('configurar'), hc(async (req, res) => {
    const c = await load(req);
    const [org, people] = await Promise.all([db.get('SELECT name FROM organizations WHERE id = $1', [req.user.orgId]), db.all('SELECT id, name FROM users WHERE org_id = $1', [req.user.orgId])]);
    res.json({ status: c.status, text: minutesText(view(c), org.name, people) });
  }));
}
