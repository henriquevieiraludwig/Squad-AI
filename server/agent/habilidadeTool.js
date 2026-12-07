// Ferramenta dos gestores: propor uma habilidade (processo) que funcionou, com a prova.
// A proposta nasce "em curadoria": não é usada por nenhum gestor até uma pessoa aprovar (domain/habilidades.js).
import { db, json } from '../db.js';
import { proposta, HabilidadeError } from '../../domain/habilidades.js';
import { audit } from '../audit.js';

export const HABILIDADE_TOOL = {
  name: 'propor_habilidade',
  description:
    'Propõe uma habilidade nova (um processo repetível) para a curadoria humana da EC11. Use só quando um jeito de fazer já funcionou de verdade e vale repetir. Precisa de nome, etapas e a prova: onde e como funcionou, com o resultado observado. A habilidade NÃO passa a valer agora: fica em curadoria até uma pessoa aprovar. Nunca diga que ela já está em uso.',
  input_schema: {
    type: 'object',
    properties: {
      nome: { type: 'string', description: 'Nome curto. Ex.: "Fechamento semanal do caixa".' },
      gatilho: { type: 'string', description: 'Quando usar. Ex.: "toda sexta, antes das 17h".' },
      etapas: { type: 'array', items: { type: 'string' }, description: 'Etapas em ordem, cada uma começando com verbo.' },
      regras: { type: 'string', description: 'Opcional: limites e cuidados.' },
      prova: { type: 'string', description: 'Onde e como funcionou, com o resultado (ex.: conversa, data, número com fonte).' },
    },
    required: ['nome', 'etapas', 'prova'],
  },
};

export async function runHabilidadeTool(ctx, block) {
  const base = { type: 'tool_result', tool_use_id: block.id };
  const i = block.input || {};
  let p;
  try {
    p = proposta({ titulo: i.nome, gatilho: i.gatilho, etapas: i.etapas, regras: i.regras, prova: i.prova });
  } catch (err) {
    if (err instanceof HabilidadeError) return { result: { ...base, is_error: true, content: err.message } };
    throw err;
  }
  const row = await db.get(
    `INSERT INTO processes (org_id, agent_id, title, trigger, steps, rules, proof, status, active, proposed_by_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'em_curadoria', false, $2) RETURNING id`,
    [ctx.orgId, ctx.agentId, p.title, p.trigger, json(p.steps), p.rules, p.proof],
  );
  await audit({ orgId: ctx.orgId, actorType: 'agente', actorId: ctx.agentId, actorLabel: ctx.agentName, action: 'habilidade_proposta', entity: 'process', entityId: row.id, after: { title: p.title, steps: p.steps.length } });
  return {
    run: { id: `habilidade-${row.id}`, label: `Habilidade proposta: ${p.title}`, status: 'pendente', link: '/app/processos' },
    result: { ...base, content: `Habilidade #${row.id} "${p.title}" enviada para a curadoria. Ela só passa a valer depois que uma pessoa aprovar.` },
  };
}
