// Job de retenção (auditoria de 19/12/2026, item 19): apaga o que passou do prazo de shared/retencao.js.
// Roda uma vez por dia. Nunca toca na trilha de auditoria (imutável) nem em dado de empresa ativa.
import { db } from './db.js';
import { RETENCAO } from '../shared/retencao.js';
import { aplicarRetencaoComercial } from './comercial/privacidade.js';

const dias = (tabela) => RETENCAO.find((r) => r.tabela === tabela).dias;

const REGRAS = {
  sessions: () => db.all('DELETE FROM sessions WHERE expires_at < now() RETURNING 1'),
  tokens: () => db.all(`DELETE FROM tokens WHERE COALESCE(used_at, expires_at) < now() - make_interval(days => $1) RETURNING 1`, [dias('tokens')]),
  oauth_states: () => db.all('DELETE FROM oauth_states WHERE created_at < now() - make_interval(days => $1) RETURNING 1', [dias('oauth_states')]),
  jobs: () => db.all(`DELETE FROM jobs WHERE status IN ('concluida', 'falhou') AND updated_at < now() - make_interval(days => $1) RETURNING 1`, [dias('jobs')]),
  delivery_failures: () => db.all('DELETE FROM delivery_failures WHERE created_at < now() - make_interval(days => $1) RETURNING 1', [dias('delivery_failures')]),
  leads: () => db.all('DELETE FROM leads WHERE created_at < now() - make_interval(days => $1) RETURNING 1', [dias('leads')]),
  privacy_requests: () => db.all(`DELETE FROM privacy_requests WHERE status <> 'pendente' AND done_at < now() - make_interval(days => $1) RETURNING 1`, [dias('privacy_requests')]),
  consent_records: () => db.all('DELETE FROM consent_records WHERE created_at < now() - make_interval(days => $1) RETURNING 1', [dias('consent_records')]),
};

export async function aplicarRetencao() {
  const apagados = {};
  for (const r of RETENCAO) {
    const regra = REGRAS[r.tabela];
    if (!regra) throw new Error(`Regra de retenção sem implementação: ${r.tabela}`);
    apagados[r.tabela] = (await regra()).length;
  }
  return apagados;
}

export function startRetencao() {
  if (process.env.NODE_ENV === 'test') return;
  const rodar = () =>
    aplicarRetencao()
      .then((n) => {
        const total = Object.values(n).reduce((a, b) => a + b, 0);
        if (total) console.log(JSON.stringify({ evento: 'retencao', apagados: n, em: new Date().toISOString() }));
      })
      .then(() => aplicarRetencaoComercial())
      .then((n) => {
        if (Object.keys(n).length) console.log(JSON.stringify({ evento: 'retencao_comercial', anonimizados: n, em: new Date().toISOString() }));
      })
      .catch((err) => console.error('[retenção] falhou', err.message));
  setTimeout(rodar, 60_000).unref();
  setInterval(rodar, 24 * 3_600_000).unref();
}
