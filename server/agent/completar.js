// Pedido único ao modelo (sem ferramentas e sem conversa): diagnóstico, planejamento e recomendações dos conselhos.
// Mesmo cliente e modelo dos gestores (runtime.js); o uso entra em usage_events. O texto devolvido é rascunho:
// quem chama aplica a barreira de números (RN-01) e grava como rascunho para o dono aprovar.
import { callModel, MODEL, AgentError } from './runtime.js';
import { assertCanRunAgent, recordUsage } from '../usage.js';

export async function completar({ orgId, system, prompt, maxTokens = 2000 }) {
  await assertCanRunAgent(orgId);
  const r = await callModel({ model: MODEL, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }] });
  const u = r.usage || {};
  await recordUsage({
    orgId,
    agentId: null,
    conversationId: null,
    channel: 'planejamento',
    model: MODEL,
    totals: { input: u.input_tokens || 0, output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0 },
  });
  const texto = (r.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
  if (!texto) throw new AgentError('O modelo não devolveu texto. Tente de novo.', 502);
  return texto;
}
