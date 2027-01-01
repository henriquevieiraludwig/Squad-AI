// Tarefas da Zernio na fila: eventos de webhook (um por id) e a releitura periódica das contas das empresas, para
// pegar o que um webhook perdeu (token vencido, conta desligada na Meta).
import { db } from '../db.js';
import { registerJob, enqueue } from '../jobs.js';
import { zernioConfigurada } from './client.js';
import { aplicarEvento, sincronizarEmpresa } from './contas.js';

const INTERVALO_HORAS = 6;

export function registerZernioJobs() {
  registerJob('zernio_evento', async ({ evento }) => {
    await aplicarEvento(evento);
  });
  registerJob('zernio_sync', async ({ orgId }) => {
    await sincronizarEmpresa(orgId);
  });
}

export async function enfileirarSincronizacoes() {
  if (!zernioConfigurada()) return 0;
  const orgs = await db.all(
    `SELECT DISTINCT p.org_id FROM zernio_perfis p JOIN zernio_contas c ON c.org_id = p.org_id AND c.ativa
      WHERE c.sincronizada_em < now() - ($1 || ' hours')::interval LIMIT 100`,
    [String(INTERVALO_HORAS)],
  );
  for (const { org_id: orgId } of orgs) await enqueue('zernio_sync', { orgId });
  return orgs.length;
}

let timer = null;
export function startZernioSync(intervalMs = 60 * 60_000) {
  const tick = () => enfileirarSincronizacoes().catch((err) => console.error('[zernio] erro ao agendar releituras:', err.message));
  timer = setInterval(tick, intervalMs);
  timer.unref();
  tick();
}
