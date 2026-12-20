// Gestor Comercial IA: acesso ao banco com isolamento imposto pelo próprio Postgres.
// Toda leitura e escrita nas tabelas com_* passa por comOrg(orgId, fn): abre uma transação, troca para o papel
// penn_app (sem BYPASSRLS, só com permissão nas tabelas do módulo) e fixa app.org_id. As políticas por linha
// (server/schema.js) só deixam ver e gravar linhas dessa empresa. O orgId vem da sessão ou do servidor, nunca do corpo
// da requisição. Dentro de fn use só a transação recebida (t): a conexão global fica fora do isolamento.
import { db } from '../db.js';

export const TABELAS_MODULO = ['com_contatos', 'com_leads', 'com_consentimentos', 'com_usage_events', 'com_config', 'com_conversas', 'com_mensagens', 'com_notas', 'com_kb_documentos', 'com_kb_trechos', 'com_kb_lacunas', 'com_kb_avaliacao_casos', 'com_kb_avaliacoes', 'com_agente_execucoes', 'com_reunioes', 'com_followups'];

export class IsolamentoError extends Error {}

export async function comOrg(orgId, fn) {
  const id = Number(orgId);
  if (!Number.isInteger(id) || id <= 0) throw new IsolamentoError('Empresa não identificada para acessar o Comercial IA.');
  return db.tx(async (t) => {
    await t.run('SET LOCAL ROLE penn_app');
    await t.run("SELECT set_config('app.org_id', $1, true)", [String(id)]);
    return fn(t);
  });
}

// Uso por empresa (dentro da transação do módulo).
export async function registrarUso(t, orgId, tipo, { quantidade = 1, custoMicros = 0, referencia = '' } = {}) {
  await t.run('INSERT INTO com_usage_events (org_id, tipo, quantidade, custo_micros, referencia) VALUES ($1, $2, $3, $4, $5)', [orgId, tipo, quantidade, custoMicros, String(referencia).slice(0, 120)]);
}

// Configuração do módulo (linha criada na primeira leitura, com os padrões: modo sombra, canais desligados).
export async function configDe(t, orgId) {
  await t.run('INSERT INTO com_config (org_id) VALUES ($1) ON CONFLICT (org_id) DO NOTHING', [orgId]);
  return t.get('SELECT * FROM com_config WHERE org_id = $1', [orgId]);
}
