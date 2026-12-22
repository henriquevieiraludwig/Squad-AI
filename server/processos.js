// Motor dos processos da empresa: a cada meia hora, cada processo confirmado e ativo cuja cadência vale hoje ganha
// a rodada do período (uma só, pelo código único). Cada passo vira tarefa no ToDo (estado Agenda), ligada ao
// processo, à rodada e ao passo. Passo de gerente de IA: o gerente executa pela fila e a tarefa vai para Validação
// com o que ele fez; quem valida é uma pessoa (o agente nunca valida a si mesmo).
import { db, json } from './db.js';
import { audit } from './audit.js';
import { registerJob, enqueue } from './jobs.js';
import { rodadaDeHoje, tarefasDaRodada, instrucaoDoGerente, GERENTES } from '../domain/processos.js';

export async function gerarRodada(proc, rodada, { manual = false, por = null } = {}) {
  const dados = proc.dados;
  return db.tx(async (t) => {
    const r = await t.get(
      `INSERT INTO processo_rodadas (org_id, processo_id, codigo, rotulo, prazo, versao, manual) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (processo_id, codigo) DO NOTHING RETURNING id`,
      [proc.org_id, proc.id, rodada.codigo, rodada.rotulo, rodada.prazo, proc.versao, manual],
    );
    if (!r) return null;
    const equipe = new Map((await t.all('SELECT id, area FROM users WHERE org_id = $1', [proc.org_id])).map((u) => [u.id, u.area]));
    const jobs = [];
    for (const tf of tarefasDaRodada(dados, rodada)) {
      // Pessoa que saiu da empresa: a tarefa fica com o responsável do processo.
      const resp = equipe.has(tf.responsibleId) ? tf.responsibleId : dados.responsavelId;
      if (!equipe.has(resp)) continue;
      const row = await t.get(
        `INSERT INTO tasks (org_id, what, why, how, responsible_id, level, state, due_date, origin, created_by, area, processo_id, rodada_id, passo)
         VALUES ($1, $2, $3, $4, $5, $6, 2, $7, 'processo', $8, $9, $10, $11, $12) RETURNING id`,
        [proc.org_id, tf.what, tf.why, tf.how, resp, tf.level, tf.dueDate, por, proc.area, proc.id, r.id, tf.passo],
      );
      if (tf.gerente) jobs.push({ orgId: proc.org_id, taskId: row.id, processoId: proc.id, passo: tf.passo, rodadaId: r.id });
    }
    return { rodadaId: r.id, jobs };
  }).then(async (out) => {
    if (!out) return null;
    for (const j of out.jobs) await enqueue('processo_passo_gerente', j);
    await audit({ orgId: proc.org_id, actorType: por ? 'pessoa' : 'sistema', actorId: por, action: manual ? 'rodou o processo agora' : 'gerou a rodada do processo', entity: 'processo', entityId: proc.id, after: { rodada: rodada.codigo, passos: dados.passos.length } });
    return out.rodadaId;
  });
}

export async function rodarProcessos(agora = new Date()) {
  const procs = await db.all("SELECT * FROM processos_empresa WHERE status = 'confirmado' AND ativo = true ORDER BY id LIMIT 500");
  let n = 0;
  for (const p of procs) {
    const rodada = rodadaDeHoje(p.dados.cadencia, agora);
    if (rodada && (await gerarRodada(p, rodada))) n++;
  }
  return n;
}

export function registerProcessos() {
  registerJob('processo_passo_gerente', async ({ orgId, taskId, processoId, passo, rodadaId }) => {
    const [proc, task, rod] = await Promise.all([
      db.get('SELECT * FROM processos_empresa WHERE id = $1 AND org_id = $2', [processoId, orgId]),
      db.get('SELECT * FROM tasks WHERE id = $1 AND org_id = $2', [taskId, orgId]),
      db.get('SELECT * FROM processo_rodadas WHERE id = $1 AND org_id = $2', [rodadaId, orgId]),
    ]);
    if (!proc || !task || !rod || task.state >= 5) return;
    const p = proc.dados.passos[passo];
    if (!p || p.executor?.tipo !== 'gerente' || p.autonomia === 'C') return;
    const agente = await db.get("SELECT id, name FROM agents WHERE org_id = $1 AND gestor = $2 AND status <> 'retirado' ORDER BY id LIMIT 1", [orgId, p.executor.gerente]);
    if (!agente) {
      await db.run("UPDATE tasks SET adjust_note = $3, updated_at = now() WHERE id = $1 AND org_id = $2", [taskId, orgId, `O ${GERENTES[p.executor.gerente]} não está liberado para a empresa: faça este passo ou peça à EC11 para liberar.`]);
      return;
    }
    const { runAgent, findOrCreateConversation } = await import('./agent/runtime.js');
    let texto;
    try {
      const conversationId = await findOrCreateConversation({ orgId, agentId: agente.id, channel: 'agendada', externalId: `processo:${proc.id}`, contact: proc.titulo });
      const out = await runAgent({ orgId, agentId: agente.id, conversationId, text: instrucaoDoGerente(proc.dados, p, rod), author: 'contato', leitorId: proc.dados.responsavelId });
      texto = String(out.reply || '').trim();
    } catch (err) {
      await db.run("UPDATE tasks SET adjust_note = $3, updated_at = now() WHERE id = $1 AND org_id = $2", [taskId, orgId, `O ${agente.name} não conseguiu fazer o passo agora (${String(err.message).slice(0, 200)}). Faça você ou rode de novo.`]);
      return;
    }
    // O gerente fez: a prova é o que ele relatou, e uma pessoa valida (estado 5). Ele não confirma nem valida.
    await db.run(
      "UPDATE tasks SET state = 5, agent_id = $3, evidence = $4, confirmed_at = now(), updated_at = now() WHERE id = $1 AND org_id = $2 AND state < 5",
      [taskId, orgId, agente.id, json({ note: `Feito pelo ${agente.name}: ${texto.slice(0, 900)}`, file: '', agente: agente.name })],
    );
    await audit({ orgId, actorType: 'agente', actorId: agente.id, action: 'executou um passo do processo', entity: 'task', entityId: taskId, after: { processo: proc.id, passo } });
  });
}

let timer = null;
export function startProcessos(intervalMs = 30 * 60_000) {
  const tick = () => rodarProcessos().catch((err) => console.error('[processos] erro ao gerar rodadas:', err.message));
  timer = setInterval(tick, intervalMs);
  timer.unref();
  tick();
}
