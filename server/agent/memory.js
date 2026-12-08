// Memória dos agentes: o que o agente aprende nas conversas e guarda para as próximas.
// - Geral: vale para todas as conversas do agente (ex.: "O cliente prefere receber orçamentos por e-mail").
// - Do contato: só aparece nas conversas com aquela pessoa (ex.: "A Joana é a responsável pelo financeiro").
// - Da empresa (arquitetura v2, "contexto único, uma voz"): uma memória por empresa, lida e escrita por todos
//   os agentes dela. Fica em company_memories, isolada por org_id. Os números dela aparecem como [E12].
import { db } from '../db.js';

export const MEMORY_MAX_CHARS = 300;
const GENERAL_LIMIT = 100;
const CONTACT_LIMIT = 20;
const COMPANY_LIMIT = 150;

// Identifica a pessoa da conversa: o número/ID no canal ou, no teste, o nome de quem conversa.
export const contactKeyFor = (conv) => (conv ? `${conv.channel}:${conv.external_id || conv.contact_label || ''}` : null);

export async function memoriesFor(agentId, contactKey, orgId = null) {
  const [general, contact, company] = await Promise.all([
    db.all(
      'SELECT id, content FROM agent_memories WHERE agent_id = $1 AND contact_key IS NULL ORDER BY id DESC LIMIT $2',
      [agentId, GENERAL_LIMIT],
    ),
    contactKey
      ? db.all(
          'SELECT id, content FROM agent_memories WHERE agent_id = $1 AND contact_key = $2 ORDER BY id DESC LIMIT $3',
          [agentId, contactKey, CONTACT_LIMIT],
        )
      : [],
    orgId ? db.all('SELECT id, content FROM company_memories WHERE org_id = $1 ORDER BY id DESC LIMIT $2', [orgId, COMPANY_LIMIT]) : [],
  ]);
  return { general: general.reverse(), contact: contact.reverse(), company: company.reverse() };
}

export async function saveCompanyMemory({ orgId, agentId = null, userId = null, content }) {
  const text = String(content || '').trim().slice(0, MEMORY_MAX_CHARS);
  if (!text) return null;
  const dup = await db.get('SELECT id FROM company_memories WHERE org_id = $1 AND content = $2', [orgId, text]);
  if (dup) return dup.id;
  const row = await db.get('INSERT INTO company_memories (org_id, content, source_agent_id, created_by) VALUES ($1, $2, $3, $4) RETURNING id', [orgId, text, agentId, userId]);
  return row.id;
}

export async function deleteCompanyMemory({ orgId, id }) {
  const row = await db.get('DELETE FROM company_memories WHERE id = $1 AND org_id = $2 RETURNING id', [Number(id), orgId]);
  return Boolean(row);
}

export function memoryPromptBlock({ general, contact, company = [] }) {
  const empresa = company.length
    ? `Memória da empresa (a mesma para todos os gestores; o que um aprende, todos sabem):\n${company.map((m) => `- [E${m.id}] ${m.content}`).join('\n')}`
    : '';
  if (!general.length && !contact.length) {
    if (empresa) return `${empresa}\n\nSua memória pessoal ainda está vazia.`;
    return 'Sua memória ainda está vazia. Use a ferramenta lembrar quando aprender algo útil para as próximas conversas.';
  }
  const fmt = (list) => list.map((m) => `- [${m.id}] ${m.content}`).join('\n');
  return [
    'Sua memória (o que você guardou em conversas anteriores). Use com naturalidade, sem dizer que está consultando uma memória:',
    empresa,
    general.length ? `Geral (só sua):\n${fmt(general)}` : '',
    contact.length ? `Sobre a pessoa desta conversa:\n${fmt(contact)}` : '',
    'Se algo da memória estiver desatualizado ou a pessoa pedir para esquecer, use a ferramenta esquecer com o número entre colchetes.',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function saveMemory({ orgId, agentId, contactKey = null, contactLabel = '', content, source = 'agente', userId = null }) {
  const text = String(content || '').trim().slice(0, MEMORY_MAX_CHARS);
  if (!text) return null;
  // Não guarda a mesma frase duas vezes.
  const dup = await db.get(
    'SELECT id FROM agent_memories WHERE agent_id = $1 AND content = $2 AND contact_key IS NOT DISTINCT FROM $3',
    [agentId, text, contactKey],
  );
  if (dup) return dup.id;
  const row = await db.get(
    `INSERT INTO agent_memories (org_id, agent_id, contact_key, contact_label, content, source, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [orgId, agentId, contactKey, contactLabel || '', text, source, userId],
  );
  return row.id;
}

export async function deleteMemory({ orgId, agentId, id }) {
  const row = await db.get('DELETE FROM agent_memories WHERE id = $1 AND org_id = $2 AND agent_id = $3 RETURNING id', [Number(id), orgId, agentId]);
  return Boolean(row);
}

// Ferramentas sempre disponíveis para o agente (não dependem de integrações).
export const MEMORY_TOOLS = [
  {
    name: 'lembrar',
    description:
      'Guarda uma informação útil para conversas futuras: preferências, dados que a pessoa pediu para lembrar, combinados e fatos sobre o trabalho. Escreva uma frase curta e autossuficiente. Não guarde senhas, números de cartão, documentos pessoais nem dados de saúde.',
    input_schema: {
      type: 'object',
      properties: {
        conteudo: { type: 'string', description: `O que guardar, em uma frase (até ${MEMORY_MAX_CHARS} caracteres).` },
        sobre: {
          type: 'string',
          enum: ['contato', 'geral', 'empresa'],
          description: 'empresa: fato da empresa, vale para todos os gestores dela (memória única). contato: só vale para a pessoa desta conversa. geral: aprendizado só seu, para todas as suas conversas.',
        },
      },
      required: ['conteudo', 'sobre'],
      additionalProperties: false,
    },
  },
  {
    name: 'esquecer',
    description: 'Apaga uma informação da memória, pelo número que aparece entre colchetes na memória (ex.: 12 ou E12 para a memória da empresa).',
    input_schema: {
      type: 'object',
      properties: { id: { type: ['integer', 'string'], description: 'Número da memória a apagar (E12 para a memória da empresa).' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
];

// Executa lembrar/esquecer. Devolve o tool_result.
export async function runMemoryTool(ctx, block) {
  const base = { type: 'tool_result', tool_use_id: block.id };
  const input = block.input || {};
  if (block.name === 'lembrar' && input.sobre === 'empresa') {
    const id = await saveCompanyMemory({ orgId: ctx.orgId, agentId: ctx.agentId, content: input.conteudo });
    if (!id) return { ...base, is_error: true, content: 'Nada para guardar.' };
    return { ...base, content: `Guardado na memória da empresa [E${id}]. Todos os gestores passam a saber.` };
  }
  if (block.name === 'lembrar') {
    const toContact = input.sobre === 'contato' && ctx.contactKey;
    const id = await saveMemory({
      orgId: ctx.orgId,
      agentId: ctx.agentId,
      contactKey: toContact ? ctx.contactKey : null,
      contactLabel: toContact ? ctx.contactLabel : '',
      content: input.conteudo,
    });
    if (!id) return { ...base, is_error: true, content: 'Nada para guardar.' };
    return { ...base, content: `Guardado na memória [${id}].` };
  }
  const empresa = /^e(\d+)$/i.exec(String(input.id ?? '').trim());
  if (empresa) {
    const ok = await deleteCompanyMemory({ orgId: ctx.orgId, id: empresa[1] });
    return { ...base, content: ok ? `Memória da empresa [E${empresa[1]}] apagada.` : `Não encontrei a memória [E${empresa[1]}].` };
  }
  const ok = await deleteMemory({ orgId: ctx.orgId, agentId: ctx.agentId, id: input.id });
  return { ...base, content: ok ? `Memória [${input.id}] apagada.` : `Não encontrei a memória [${input.id}].` };
}
