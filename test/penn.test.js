// PENN App pela API: mapa de responsáveis, ToDo de 6 estados, diretrizes no contexto,
// auditoria imutável, aprovação em lote com motivo de recusa e isolamento entre empresas.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { db } from '../server/db.js';

let P;
before(async () => {
  P = await startPlatform();
});
after(async () => {
  await P.stop();
});

const toolUse = (name, input) => ({ content: [{ type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 8)}`, name, input }], stop_reason: 'tool_use' });
const text = (t) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' });
const iso = (d) => d.toISOString().slice(0, 10);

describe('PENN App', () => {
  let marina;
  let rafael;
  let ids;
  let taskId;

  it('monta a equipe e o mapa de responsáveis', async () => {
    marina = P.client();
    await marina.post('/api/auth/signup', { name: 'Marina', company: 'Cantina Aurora', email: 'marina@aurora.com', password: 'senhaforte1' });
    await marina.post('/api/team/invites', { email: 'rafael@aurora.com', role: 'member' });
    await P.drainJobs();
    rafael = P.client();
    await rafael.post(`/api/invites/${P.lastLink('rafael@aurora.com', '/convite')}/accept`, { name: 'Rafael', password: 'senhaforte1' });
    const people = (await marina.get('/api/people')).body.people;
    ids = Object.fromEntries(people.map((p) => [p.name, p.id]));
    const r = await marina.put(`/api/people/${ids.Rafael}`, { jobTitle: 'Gerente de cozinha', area: 'Operação', superiorId: ids.Marina });
    assert.equal(r.status, 200);
    assert.equal((await rafael.put(`/api/people/${ids.Rafael}`, { jobTitle: 'Chefe' })).status, 403);
    const again = (await marina.get('/api/people')).body.people.find((p) => p.id === ids.Rafael);
    assert.equal(again.superiorName, 'Marina');
    assert.equal(again.jobTitle, 'Gerente de cozinha');
  });

  it('RN-06: tarefa sem responsável não é criada; com responsável entra na agenda', async () => {
    const bad = await marina.post('/api/tasks', { what: 'Renegociar fornecedor', why: 'CMV alto', dueDate: iso(new Date()) });
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /responsável/);
    const ok = await marina.post('/api/tasks', { what: 'Renegociar fornecedor', why: 'CMV alto', responsibleId: ids.Rafael, dueDate: iso(new Date(Date.now() + 86400000)), level: 'importante' });
    assert.equal(ok.status, 201);
    taskId = ok.body.id;
    const mine = (await rafael.get('/api/tasks?scope=mine')).body.tasks;
    assert.equal(mine.length, 1);
    assert.ok([2, 3].includes(mine[0].state));
    assert.equal(mine[0].canConfirm, true);
    assert.equal((await rafael.post('/api/tasks', { what: 'x', why: 'y', responsibleId: ids.Rafael, dueDate: iso(new Date()) })).status, 403);
  });

  it('RN-05: quem executou confirma com evidência; quem confirmou não valida; ajuste volta ao 4', async () => {
    assert.equal((await marina.post(`/api/tasks/${taskId}/confirm`, { note: 'fiz' })).status, 400, 'só o responsável confirma');
    assert.equal((await rafael.post(`/api/tasks/${taskId}/confirm`, {})).status, 400, 'importante pede evidência');
    assert.equal((await rafael.post(`/api/tasks/${taskId}/confirm`, { file: 'proposta.pdf', note: 'Proposta enviada' })).status, 200);
    assert.equal((await rafael.post(`/api/tasks/${taskId}/validate`, {})).status, 403, 'membro não valida');
    assert.equal((await marina.post(`/api/tasks/${taskId}/validate`, { approved: false })).status, 400, 'pedir ajuste exige motivo');
    const adj = await marina.post(`/api/tasks/${taskId}/validate`, { approved: false, note: 'Falta a proposta assinada' });
    assert.equal(adj.body.state, 4);
    await rafael.post(`/api/tasks/${taskId}/confirm`, { file: 'proposta-assinada.pdf' });
    assert.equal((await marina.post(`/api/tasks/${taskId}/validate`, {})).body.state, 6);
    const t = (await marina.get('/api/tasks')).body.tasks.find((x) => x.id === taskId);
    assert.equal(t.situation.label, 'Validada');
    assert.equal(t.validatedByName, 'Marina');
  });

  it('a dona que executa a própria tarefa também não pode validá-la', async () => {
    const r = await marina.post('/api/tasks', { what: 'Conferir caixa', why: 'Rotina', responsibleId: ids.Marina, dueDate: iso(new Date()), level: 'rotina' });
    await marina.post(`/api/tasks/${r.body.id}/confirm`, { note: 'conferido' });
    const v = await marina.post(`/api/tasks/${r.body.id}/validate`, {});
    assert.equal(v.status, 400);
    assert.match(v.body.error, /Confirmar não é validar/);
  });

  it('o gestor propõe tarefa (Entrada) e ela só entra no ToDo depois de aprovada', async () => {
    const agentId = (await marina.post('/api/agents', { name: 'Gestor de Projetos', area: 'Operações' })).body.agent.id;
    P.fakes.claude.queue.push(toolUse('criar_tarefa', { o_que: 'Atualizar fichas técnicas', por_que: 'Decisão do Conselho', responsavel: 'Rafael', prazo: iso(new Date(Date.now() + 5 * 86400000)), nivel: 'importante' }), text('Proposta registrada.'));
    const chat = await marina.post(`/api/agents/${agentId}/chat`, { message: 'Crie a tarefa das fichas técnicas para o Rafael' });
    assert.equal(chat.status, 200);
    const all = (await marina.get('/api/tasks')).body.tasks;
    const proposed = all.find((t) => t.what === 'Atualizar fichas técnicas');
    assert.equal(proposed.state, 1);
    assert.equal(proposed.canSchedule, true);
    const home = (await marina.get('/api/home')).body;
    assert.ok(home.waiting.some((w) => w.kind === 'agendar' && w.id === proposed.id));
    assert.equal((await marina.post(`/api/tasks/${proposed.id}/schedule`)).status, 200);
    assert.equal((await rafael.get('/api/tasks?scope=mine')).body.tasks.filter((t) => t.state < 6).length, 1);
  });

  it('diretriz do dono entra no contexto já na mensagem seguinte; revogada sai', async () => {
    const d = await marina.post('/api/directives', { text: 'Nunca dar desconto acima de 10% sem falar comigo' });
    assert.equal(d.status, 201);
    assert.equal((await rafael.post('/api/directives', { text: 'Pode tudo' })).status, 403);
    const agentId = (await marina.get('/api/agents')).body.agents[0].id;
    await marina.post(`/api/agents/${agentId}/chat`, { message: 'Posso dar 15% de desconto?' });
    const sent = JSON.stringify(P.fakes.claude.requests.at(-1).messages);
    assert.match(sent, /desconto acima de 10% sem falar comigo/);
    await marina.post(`/api/directives/${d.body.id}/revoke`);
    await marina.post(`/api/agents/${agentId}/chat`, { message: 'E agora?' });
    const last = P.fakes.claude.requests.at(-1).messages;
    const lastSystem = [...last].reverse().find((m) => m.role === 'system');
    assert.doesNotMatch(JSON.stringify(lastSystem || ''), /desconto acima de 10%/);
  });

  it('PENN informal: fragmentos e completude', async () => {
    for (let i = 0; i < 3; i++) await marina.post('/api/penn/fragments', { chapter: 1, text: `Missão e valores parte ${i}`, origin: 'Triagem' });
    const p = (await marina.get('/api/penn')).body;
    assert.equal(p.chapters[0].percent, 40);
    assert.equal(p.chapters[0].mainOrigin, 'Triagem');
    assert.equal(p.total, 4);
    assert.equal((await marina.post('/api/penn/fragments', { chapter: 10, text: 'fora' })).status, 400);
  });

  it('log de auditoria registra as ações e o banco nega alteração e exclusão', async () => {
    const log = (await marina.get('/api/audit')).body.entries;
    const actions = new Set(log.map((e) => e.action));
    for (const a of ['tarefa_criada', 'tarefa_confirmada', 'tarefa_validada', 'tarefa_ajuste_pedido', 'tarefa_proposta', 'diretriz_criada', 'diretriz_revogada', 'mapa_responsaveis_alterado']) {
      assert.ok(actions.has(a), `faltou ${a}`);
    }
    assert.equal((await rafael.get('/api/audit')).status, 403);
    await assert.rejects(db.run('UPDATE audit_log SET action = $1', ['adulterado']), /imutável/);
    await assert.rejects(db.run('DELETE FROM audit_log'), /imutável/);
  });

  it('recusar exige motivo, que volta ao agente; aprovação em lote', async () => {
    const orgId = (await db.get("SELECT org_id FROM users WHERE email = 'marina@aurora.com'")).org_id;
    const agentId = (await marina.get('/api/agents')).body.agents[0].id;
    const mk = async () =>
      (await db.get(`INSERT INTO action_runs (org_id, agent_id, action_id, input, status) VALUES ($1, $2, 'gmail_send_email', '{}', 'pendente') RETURNING id`, [orgId, agentId])).id;
    const [a, b, c] = [await mk(), await mk(), await mk()];
    assert.equal((await marina.post(`/api/approvals/${a}`, { approve: false })).status, 400);
    assert.equal((await marina.post(`/api/approvals/${a}`, { approve: false, note: 'Centro de custo errado' })).status, 200);
    assert.equal((await db.get('SELECT decision_note FROM action_runs WHERE id = $1', [a])).decision_note, 'Centro de custo errado');
    const batch = await marina.post('/api/approvals/batch', { ids: [b, c] });
    assert.equal(batch.status, 200);
    assert.equal(batch.body.results.length, 2);
    assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM action_runs WHERE id = ANY($1) AND status <> 'pendente'", [[b, c]])).n, 2);
  });

  it('RN-10: outra empresa não vê nem mexe em nada disso', async () => {
    const outra = P.client();
    await outra.post('/api/auth/signup', { name: 'Paulo', company: 'Padaria Girassol', email: 'paulo@girassol.com', password: 'senhaforte1' });
    assert.equal((await outra.get('/api/tasks')).body.tasks.length, 0);
    assert.equal((await outra.get('/api/directives')).body.directives.length, 0);
    assert.equal((await outra.get('/api/penn')).body.total, 0);
    assert.equal((await outra.get('/api/audit')).body.entries.length, 0);
    assert.equal((await outra.get('/api/people')).body.people.length, 1);
    assert.equal((await outra.post(`/api/tasks/${taskId}/validate`, {})).status, 404);
    assert.equal((await outra.put(`/api/people/${ids.Rafael}`, { jobTitle: 'x' })).status, 404);
    assert.equal((await outra.post('/api/tasks', { what: 'a', why: 'b', responsibleId: ids.Rafael, dueDate: iso(new Date()) })).status, 400);
  });
});
