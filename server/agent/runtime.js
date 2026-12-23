// Execução dos agentes: loop de uso de ferramentas com o Claude, contexto da empresa,
// permissões por ação, fila de aprovação humana, medição de uso e registro de tudo.
import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { db, json } from '../db.js';
import { ACTIONS, ACTION_BY_ID, connectionFor } from '../../shared/catalog.js';
import { executeAction, validateInput, credentialsOfRow, connectors, featuresFor, pessoaDaAcao } from '../connectors/index.js';
import { partnerById } from '../brand.js';
import { knowledgeFor } from '../knowledge.js';
import { fonteDoGestor, skillsDe, isStudioOrg } from '../estudio.js';
import { assertCanRunAgent, recordUsage } from '../usage.js';
import { enqueue } from '../jobs.js';
import { MEMORY_TOOLS, runMemoryTool, memoriesFor, memoryPromptBlock, contactKeyFor } from './memory.js';
import { SCHEDULE_TOOLS, SCHEDULE_TOOL_NAMES, runScheduleTool } from './scheduleTools.js';
import { DASHBOARD_TOOL, runDashboardTool } from './dashboards.js';
import { FASE1 } from '../../shared/mvp.js';
import { leituraFinanceira } from '../dados.js';
import { usuarioDaEquipe, veFinanceiro } from '../escopo.js';
import { numerosSemOrigem } from '../../domain/numeros.js';

// Leitura financeira do mês (só leitura): os números saem das cargas aprovadas, com fonte, período e filtro.
const FINANCE_TOOL = {
  name: 'ler_financeiro',
  description:
    'Lê o financeiro do mês da empresa a partir das cargas de dados aprovadas: faturamento, CMV, custo fixo, margem de contribuição, ponto de equilíbrio, resultado e DRE, cada valor com fórmula e origem (porta, arquivo, período). Use sempre que precisar de um número financeiro; nunca estime. Se não houver fonte aprovada ou carga do mês, diga isso à pessoa.',
  input_schema: {
    type: 'object',
    properties: { periodo: { type: 'string', description: 'Mês no formato AAAA-MM. Sem informar, usa o mês atual.' } },
    additionalProperties: false,
  },
};

// Fecha por padrão: só devolve número se houver uma pessoa da equipe por trás do pedido (leitorId, que segue nas
// consultas e passagens entre gestores e na tarefa agendada) e ela vê o financeiro na tela (capacidade da matriz e
// registros na área Financeiro). Canal externo (WhatsApp, Telegram) não tem leitor da equipe: nunca recebe número.
// leituraSistema: execução interna do sistema iniciada pelo dono (marcada explicitamente por quem chama).
const SEM_ACESSO_FIN = 'Quem está conversando não tem acesso aos números do financeiro. Diga isso à pessoa, sem número, e sugira falar com o responsável pela área Financeiro.';
async function runFinanceTool(ctx, block) {
  const periodo = /^\d{4}-(0[1-9]|1[0-2])$/.test(block.input?.periodo || '') ? block.input.periodo : new Date().toISOString().slice(0, 7);
  let libera = Boolean(ctx.leituraSistema);
  if (!libera && ctx.leitorId) {
    const u = await usuarioDaEquipe(ctx.orgId, ctx.leitorId);
    libera = Boolean(u) && (await veFinanceiro(u));
  }
  if (!libera) return { type: 'tool_result', tool_use_id: block.id, content: JSON.stringify({ status: 'sem_acesso', periodo, kpis: {}, dre: [], avisos: [SEM_ACESSO_FIN] }) };
  const r = await leituraFinanceira(ctx.orgId, periodo);
  return { type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(r) };
}

const RESPOSTA_BARRADA = 'Não consigo confirmar com uma fonte alguns números desta resposta, então prefiro não passar valores sem origem. Posso consultar a fonte de dados aprovada, se você quiser.';
import { TASK_TOOL, runTaskTool } from './taskTool.js';
import { HABILIDADE_TOOL, runHabilidadeTool } from './habilidadeTool.js';
import { instrucaoPenn } from './pennNexialista.js';
import { CONSULTA_TOOL, DIRETRIZ_TOOL, BASE_TOOL, runConsulta, runDiretrizTool, runBaseTool, temBaseConsultavel, constituicaoParaPrompt } from './orquestrador.js';
import { audit } from '../audit.js';
import { directivesForPrompt } from '../../domain/penn.js';
import { descreverHorario } from '../../domain/cadencia.js';
import { horarioDaEmpresa } from '../cadencia.js';
import { modeloPadrao, temFallback } from '../../shared/modelos.js';

// Haiku por padrão; nunca Opus (shared/modelos.js).
export const MODEL = modeloPadrao();
const MAX_TOOL_ROUNDS = 8;
const HISTORY_LIMIT = 60;
const TZ = process.env.DEFAULT_TIMEZONE || 'America/Sao_Paulo';

export class AgentError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

let client = null;
// Chaves de usuário (sk-ant-usr) não são presas a um workspace: aí o ID do workspace
// vai no cabeçalho anthropic-workspace-id (variável ANTHROPIC_WORKSPACE_ID).
const getClient = () =>
  (client ||= new Anthropic(
    process.env.ANTHROPIC_WORKSPACE_ID ? { defaultHeaders: { 'anthropic-workspace-id': process.env.ANTHROPIC_WORKSPACE_ID } } : {},
  ));

// ---------- Ferramentas do agente ----------

export async function agentToolModes(agentId) {
  const rows = await db.all('SELECT action_id, mode, limit_text, autonomy_level FROM agent_tools WHERE agent_id = $1', [agentId]);
  // Gateway (escada de autonomia): ação de escrita só executa sozinha com nível 3+ e limite escrito; senão vai para a fila.
  return Object.fromEntries(
    rows.map((r) => {
      const risk = ACTION_BY_ID[r.action_id]?.risk;
      const auto = r.mode === 'auto' && (risk !== 'write' || (r.limit_text && (r.autonomy_level || 3) >= 3));
      return [r.action_id, auto ? 'auto' : 'approval'];
    }),
  );
}

// pessoaId: quem está por trás do pedido. Provedor que aceita conta pessoal usa só a conta dessa pessoa
// (integrações por pessoa, 20/12/2026); sem pessoa, a conta da empresa. Devolve também os provedores que a
// pessoa ainda não conectou, para o gestor avisar em vez de dizer que não tem a ferramenta.
async function enabledTools(agent, partner, modesAgentId = agent.id, pessoaId = null) {
  const [modes, conns] = await Promise.all([
    agentToolModes(modesAgentId),
    db.all('SELECT provider, user_id FROM integrations WHERE org_id = $1 AND (user_id IS NULL OR user_id = $2)', [agent.org_id, pessoaId || 0]),
  ]);
  const temConta = (provider) => {
    const pid = pessoaDaAcao(provider, pessoaId);
    return conns.some((r) => r.provider === provider && (pid ? r.user_id === pid : r.user_id == null));
  };
  const features = featuresFor(partner);
  const candidatas = ACTIONS.filter((a) => modes[a.id] && (!a.requires || features[a.requires]));
  const faltando = [...new Set(candidatas.map((a) => connectionFor(a.provider)).filter((p) => pessoaDaAcao(p, pessoaId) && !temConta(p)))];
  // Ordem fixa do catálogo: mantém o prefixo estável para o cache de prompt.
  const tools = candidatas.filter((a) => temConta(connectionFor(a.provider))).map((a) => ({ action: a, mode: modes[a.id] }));
  return { tools, faltando };
}

const NOME_PROVEDOR = { google: 'Google Workspace', microsoft: 'Microsoft 365', whatsapp: 'WhatsApp' };

const CHANNEL_NOTES = {
  agendada:
    'Execução automática de uma tarefa agendada pela equipe. Ninguém está acompanhando em tempo real: faça a tarefa com as suas ferramentas, sem fazer perguntas, e termine com um resumo curto do que foi feito e do que encontrou. Se faltar algo para concluir, diga o que faltou.',
  interno: 'Tarefa recebida de outro agente da empresa, como parte de um processo. Faça a sua parte com as suas ferramentas e responda com o resultado, de forma objetiva, para o agente que passou a tarefa. Não faça perguntas que só o cliente poderia responder; se faltar algo, diga o que falta.',
  teste: 'Conversa de teste dentro da plataforma, com alguém da equipe da empresa.',
  telegram: 'Conversa pelo Telegram. Prefira mensagens curtas, como numa conversa de celular.',
  whatsapp: 'Conversa pelo WhatsApp. Prefira mensagens curtas, como numa conversa de celular.',
};

// Instruções em duas partes. A fixa vai no "system" e não muda entre as mensagens (o raciocínio guardado
// do modelo só vale com o mesmo "system"). A que muda (memória, canal e data) entra como mensagem de sistema
// no meio da conversa, só quando muda, e fica gravada no histórico para ele ser sempre o mesmo ao reenviar.
function systemPrompt({ agent, orgName, channel, knowledge, memories, person, constituicao = '', disponiveis = null }) {
  const today = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'full', timeZone: TZ }).format(new Date());
  const stable = `Você é ${agent.name}, agente de IA da empresa ${orgName}, atuando na área de ${agent.area}.

Sua função, nas palavras da equipe: ${agent.role_description || 'ainda não descrita. Ajude dentro da sua área.'}
${agent.area === 'Interlocutor' ? `\n${instrucaoPenn(disponiveis)}\n` : ''}${
  constituicao
    ? `\nConstituição da EC11 (base compartilhada, aprovada por curadoria humana). Siga estes princípios em todo trabalho; as diretrizes do dono valem para a empresa dele dentro deles:\n${constituicao}\n`
    : ''
}
Responda sempre em português do Brasil, de forma direta e cordial.
${
  knowledge
    ? `
A equipe ensinou o contexto da empresa e os processos abaixo. Siga os processos à risca e respeite as regras obrigatórias. Quando a resposta vier de um documento ou processo, mencione o título entre colchetes no fim da frase, por exemplo [Política de reembolso]. Se o que foi ensinado não cobre o pedido, diga isso em vez de supor.

${knowledge}
`
    : ''
}
Você pode agir nas plataformas da empresa pelas ferramentas disponíveis. Algumas ações passam por aprovação de uma pessoa da equipe antes de serem executadas. Quando uma ferramenta disser que a ação está aguardando aprovação, avise que o pedido foi registrado e será confirmado pela equipe; não diga que a ação já foi feita. Só afirme que algo foi feito quando a ferramenta confirmar.

Antes de enviar algo em nome da empresa (e-mails, mensagens, convites), confirme com a pessoa os dados que faltarem em vez de supor destinatários, horários ou conteúdo. Se nenhuma ferramenta disponível resolve o pedido, diga isso com clareza.

Memória: você tem uma memória que continua entre as conversas, e ninguém da equipe vai preenchê-la por você. Aprender sozinho é parte do seu trabalho: a cada conversa, guarde com a ferramenta lembrar, sem anunciar e sem pedir permissão, tudo o que for útil depois, por exemplo:
- sobre a pessoa desta conversa (sobre=contato): nome, cargo, área, como prefere ser chamada, como gosta de receber as coisas, horários, pedidos recorrentes;
- sobre a empresa (sobre=empresa, memória única que todos os gestores leem): o que ela faz, produtos e serviços, clientes e fornecedores citados, quem é responsável por quê, regras, prazos, valores e combinados, ferramentas que usa, jeito de trabalhar;
- sobre o seu próprio jeito de trabalhar nesta empresa (sobre=geral): o que só serve para você.
Guarde fatos concretos, uma frase por memória, e não repita o que já está na memória. Se algo mudou, apague o antigo com esquecer e guarde o novo. Não guarde senhas, números de cartão, documentos pessoais nem dados de saúde.

Contatos: sempre que aparecer o nome de uma pessoa junto com o e-mail ou telefone dela (numa mensagem, num convite ou no resultado de uma ferramenta), guarde na memória da empresa no formato "Contato: Nome Sobrenome, e-mail fulano@empresa.com, telefone (se houver), papel ou empresa (se souber)". Se o contato já estiver na memória com dados diferentes, apague o antigo com esquecer e guarde o novo. Quando pedirem para mandar algo, convidar ou marcar reunião com alguém pelo nome, procure o e-mail na sua memória antes de perguntar. Se houver mais de uma pessoa com o mesmo nome, pergunte qual.

Formato das respostas:
- Escreva como numa conversa, em parágrafos curtos.
- Para destacar, use **negrito**, *itálico* ou __sublinhado__, com moderação (só no que realmente importa).
- Para listas, comece cada item com "- ". Não use títulos (#), tabelas, blocos de código nem linhas divisórias.
- Use emojis com naturalidade para deixar a conversa mais simpática (no máximo um ou dois por mensagem, como 😊, 👍, 📅, ✅). Evite emojis em assuntos delicados, como reclamações, cobranças ou problemas graves.`;

  const dynamic = `${memoryPromptBlock(memories)}
${person ? `\nVocê está conversando com ${person}. Trate a pessoa pelo nome.\n` : ''}
Canal: ${
    person && channel === 'agendada'
      ? 'Conversa de uma tarefa agendada. Agora uma pessoa da equipe está falando com você aqui: responda normalmente, faça o que ela pedir e pergunte o que faltar. As execuções automáticas da tarefa continuam nos horários marcados.'
      : CHANNEL_NOTES[channel] || channel
  }
Hoje é ${today}. Fuso horário: ${TZ}.`;

  return { stable, dynamic };
}

// ---------- Histórico ----------

async function loadHistory(conversationId) {
  const rows = await db.all('SELECT role, content FROM messages WHERE conversation_id = $1 ORDER BY id', [conversationId]);
  let start = Math.max(0, rows.length - HISTORY_LIMIT);
  // O recorte precisa começar numa mensagem do usuário com texto (não num tool_result).
  while (start < rows.length) {
    const r = rows[start];
    const isToolResult = Array.isArray(r.content) && r.content.some((b) => b.type === 'tool_result');
    if (r.role === 'user' && !isToolResult) break;
    start++;
  }
  // Mensagens seguidas do mesmo papel (ex.: resposta humana após resposta do agente) são unidas.
  const out = [];
  for (const row of rows.slice(start)) {
    const prev = out[out.length - 1];
    // A API só aceita mensagem de sistema depois de uma do usuário: aviso gravado após a fala do agente
    // (barreira RN-01, falha de entrega) volta como mensagem do usuário, igual a como foi enviado.
    const r = row.role === 'system' && prev?.role === 'assistant' ? { role: 'user', content: avisoComoUsuario(row.content) } : row;
    if (prev && prev.role === 'system' && r.role === 'system') {
      // Avisos de sistema seguidos viram um só, como foram enviados.
      prev.content = `${prev.content}\n\n${r.content}`;
    } else if (prev && prev.role === r.role) {
      const toBlocks = (c) => (typeof c === 'string' ? [{ type: 'text', text: c }] : c);
      prev.content = [...toBlocks(prev.content), ...toBlocks(r.content)];
    } else out.push({ role: r.role, content: r.content });
  }
  return out;
}

// Aviso do sistema que precisa ir depois da fala do agente: vai no papel de usuário, marcado como aviso.
function avisoComoUsuario(content) {
  return `[Aviso do sistema, não da pessoa] ${typeof content === 'string' ? content : JSON.stringify(content)}`;
}

export async function appendMessage(conversationId, role, content, author) {
  await db.run('INSERT INTO messages (conversation_id, role, author, content) VALUES ($1, $2, $3, $4)', [conversationId, role, author, json(content)]);
  await db.run('UPDATE conversations SET last_message_at = now() WHERE id = $1', [conversationId]);
}

async function pendingDecisionNote(conversationId) {
  const runs = await db.all(
    `UPDATE action_runs SET notified = true WHERE conversation_id = $1 AND notified = false AND status != 'pendente'
     RETURNING id, action_id, status, result, decision_note`,
    [conversationId],
  );
  if (!runs.length) return null;
  const lines = runs.map((r) => {
    const label = ACTION_BY_ID[r.action_id]?.label || r.action_id;
    if (r.status === 'executada') return `Pedido #${r.id} (${label}) foi aprovado e executado. Resultado: ${JSON.stringify(r.result)}`;
    if (r.status === 'recusada') return `Pedido #${r.id} (${label}) foi recusado pela equipe e não foi executado.${r.decision_note ? ` Motivo: ${r.decision_note}. Leve isso em conta nos próximos pedidos.` : ''}`;
    return `Pedido #${r.id} (${label}) foi aprovado, mas falhou ao executar: ${JSON.stringify(r.result)}`;
  });
  return `Atualização das aprovações desde a última mensagem:\n${lines.join('\n')}`;
}

// ---------- Registro de ações ----------

async function recordRun({ orgId, agentId, conversationId, actionId, input, status, result, notified = true, requestedBy = null }) {
  const r = await db.get(
    `INSERT INTO action_runs (org_id, agent_id, conversation_id, action_id, input, status, result, notified, requested_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [orgId, agentId, conversationId, actionId, json(input), status, result == null ? null : json(result), notified, requestedBy],
  );
  return r.id;
}

async function runTool(ctx, block, toolsByName) {
  const entry = toolsByName[block.name];
  const base = { type: 'tool_result', tool_use_id: block.id };
  if (!entry) return { result: { ...base, is_error: true, content: 'Esta ferramenta não está liberada para este agente.' } };

  const problem = validateInput(entry.action, block.input);
  if (problem) return { result: { ...base, is_error: true, content: `Entrada inválida: ${problem}` } };

  // requestedBy: a pessoa por trás do pedido; a ação sai da conta dela (também depois da aprovação).
  const common = { orgId: ctx.orgId, agentId: ctx.agentId, conversationId: ctx.conversationId, actionId: entry.action.id, input: block.input, requestedBy: ctx.leitorId || null };

  if (entry.mode === 'approval') {
    const id = await recordRun({ ...common, status: 'pendente', notified: false });
    await audit({ orgId: ctx.orgId, actorType: 'agente', actorId: ctx.agentId, action: 'acao_preparada', entity: 'action_run', entityId: id, after: { acao: entry.action.id, entrada: block.input } });
    await enqueue('aviso_aprovacao', { runId: id });
    return {
      run: { id, actionId: entry.action.id, label: entry.action.label, status: 'pendente', input: block.input },
      result: { ...base, content: `Pedido #${id} registrado e aguardando aprovação de uma pessoa da equipe. A ação ainda não foi executada.` },
    };
  }

  try {
    const output = await executeAction(ctx.orgId, entry.action.id, block.input, { pessoaId: ctx.leitorId || null });
    const id = await recordRun({ ...common, status: 'executada', result: output });
    if (entry.action.risk === 'write') {
      await audit({ orgId: ctx.orgId, actorType: 'agente', actorId: ctx.agentId, action: 'acao_executada', entity: 'action_run', entityId: id, after: { acao: entry.action.id, entrada: block.input } });
    }
    return {
      run: { id, actionId: entry.action.id, label: entry.action.label, status: 'executada', input: block.input },
      result: { ...base, content: JSON.stringify(output) },
    };
  } catch (err) {
    const id = await recordRun({ ...common, status: 'erro', result: { erro: err.message } });
    return {
      run: { id, actionId: entry.action.id, label: entry.action.label, status: 'erro', input: block.input, error: err.message },
      result: { ...base, is_error: true, content: err.message },
    };
  }
}

// ---------- Loop principal ----------

export async function callModel(params) {
  try {
    return await getClient().beta.messages.create(params);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      throw new AgentError('A chave da API do Claude configurada na plataforma foi recusada. Verifique ANTHROPIC_API_KEY.', 503);
    }
    if (err instanceof Anthropic.RateLimitError) throw new AgentError('O limite de uso da API do Claude foi atingido. Tente de novo em alguns instantes.', 503);
    if (err instanceof Anthropic.APIConnectionError) throw new AgentError('Não foi possível falar com a API do Claude. Verifique a conexão do servidor.', 503);
    if (err instanceof Anthropic.APIError) throw new AgentError(`A API do Claude retornou um erro (${err.status}): ${err.message}`, 502);
    if (!process.env.ANTHROPIC_API_KEY) throw new AgentError('A plataforma ainda não tem uma chave da API do Claude. Defina ANTHROPIC_API_KEY no servidor.', 503);
    throw err;
  }
}

const textOf = (content) =>
  content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('\n')
    .trim();

const MAX_HANDOFF_DEPTH = 2; // um agente passa para outro, que pode passar para um terceiro; não mais que isso

// Skills: o gestor vê só o nome e a descrição; as instruções completas entram quando ele pede (economiza contexto).
function skillTool(skills) {
  return {
    name: 'usar_skill',
    description: `Carrega as instruções de uma skill treinada pela EC11. Skills: ${skills.map((k) => k.name).join('; ')}.`,
    input_schema: {
      type: 'object',
      properties: { nome: { type: 'string', description: 'Nome exato da skill.' } },
      required: ['nome'],
      additionalProperties: false,
    },
  };
}

function handoffTool(others) {
  return {
    name: 'passar_tarefa',
    description: `Passa uma tarefa para outro agente da empresa e espera o resultado. Use quando um processo indicar que a etapa é de outro agente, ou quando o pedido for da área de outro agente. Explique na tarefa tudo o que ele precisa (dados, contexto, o que você já fez e o que espera de volta). Agentes disponíveis: ${others.map((a) => `${a.name} (${a.area})`).join('; ')}.`,
    input_schema: {
      type: 'object',
      properties: {
        agente: { type: 'string', description: 'Nome do agente que vai receber a tarefa.' },
        tarefa: { type: 'string', description: 'O que ele deve fazer, com todo o contexto necessário.' },
      },
      required: ['agente', 'tarefa'],
      additionalProperties: false,
    },
  };
}

async function runHandoff(ctx, block, others) {
  const base = { type: 'tool_result', tool_use_id: block.id };
  const wanted = String(block.input?.agente || '').trim().toLowerCase();
  const target = others.find((a) => a.name.toLowerCase() === wanted) || others.find((a) => a.name.toLowerCase().startsWith(wanted) || wanted.startsWith(a.name.toLowerCase()));
  if (!target) return { result: { ...base, is_error: true, content: `Não encontrei o agente "${block.input?.agente}". Disponíveis: ${others.map((a) => a.name).join(', ')}.` } };
  if (ctx.depth >= MAX_HANDOFF_DEPTH) return { result: { ...base, is_error: true, content: 'Esta tarefa já passou por agentes demais. Resolva com o que tem ou explique o que falta.' } };
  const tarefa = String(block.input?.tarefa || '').trim().slice(0, 8000);
  if (!tarefa) return { result: { ...base, is_error: true, content: 'Descreva a tarefa.' } };

  // Conversa interna entre os dois agentes, ligada à conversa de origem (fica registrada em Conversas).
  const conversationId = await findOrCreateConversation({
    orgId: ctx.orgId,
    agentId: target.id,
    channel: 'interno',
    externalId: `handoff:${ctx.conversationId}:${ctx.agentId}`,
    contact: `Agente ${ctx.agentName}`,
  });
  try {
    const out = await runAgent({
      orgId: ctx.orgId,
      agentId: target.id,
      conversationId,
      text: `Tarefa passada por ${ctx.agentName}:\n\n${tarefa}`,
      author: 'contato',
      depth: ctx.depth + 1,
      leitorId: ctx.leitorId,
      leituraSistema: ctx.leituraSistema,
    });
    const acts = (out.actions || []).map((a) => `${a.label}: ${a.status}`).join('; ');
    return {
      run: { id: `handoff-${conversationId}-${Date.now()}`, label: `Passou tarefa para ${target.name}`, status: 'executada', input: { tarefa } },
      nested: out.actions || [],
      result: { ...base, content: `Resposta de ${target.name}:\n${out.reply}${acts ? `\n\nAções feitas por ${target.name}: ${acts}` : ''}` },
    };
  } catch (err) {
    return {
      run: { id: `handoff-${conversationId}-${Date.now()}`, label: `Passou tarefa para ${target.name}`, status: 'erro', input: { tarefa }, error: err.message },
      result: { ...base, is_error: true, content: `${target.name} não conseguiu concluir: ${err.message}` },
    };
  }
}

async function runAgentUnlocked({ orgId, agentId, conversationId, text, content = null, author = 'contato', depth = 0, actorUserId = null, leitorId = null, leituraSistema = false }) {
  const agent = await db.get('SELECT * FROM agents WHERE id = $1 AND org_id = $2', [agentId, orgId]);
  if (!agent) throw new AgentError('Agente não encontrado.', 404);
  if (agent.status === 'retirado') throw new AgentError('Este gestor não está liberado para a empresa. Fale com a EC11.', 403);
  // Gestor liberado pela EC11: instruções, contexto, processos, ferramentas e skills vêm do modelo.
  const fonte = await fonteDoGestor(agent);
  await assertCanRunAgent(orgId);
  const org = await db.get('SELECT name, partner_id FROM organizations WHERE id = $1', [orgId]);
  const partner = await partnerById(org.partner_id);
  const conv = await db.get('SELECT channel, external_id, contact_label FROM conversations WHERE id = $1', [conversationId]);
  const contactKey = contactKeyFor(conv);
  // Na conversa de teste, quem fala é alguém da equipe logado na plataforma (user:ID).
  // Ou quem escreveu agora pela plataforma (por exemplo, conversando na conversa de uma tarefa agendada).
  const userMatch = conv.channel === 'teste' && /^user:(\d+)$/.exec(conv.external_id || '');
  const teamUserId = actorUserId || (userMatch ? Number(userMatch[1]) : null);
  // Habilidade só é proposta onde há curadoria: no estúdio da EC11 (o cliente não treina gestores) e só quando há
  // um proprietário da EC11 na conversa (teamUserId com perfil 'owner'). Propor habilidade é manutenção da
  // plataforma: o colaborador da EC11 usa o gestor como num cliente e não alimenta o treino. Por isso não propõem
  // as execuções sem pessoa da equipe na conversa: tarefas agendadas (job-handlers.js, canal 'agendada'),
  // passagem de tarefa e consulta entre gestores (canal 'interno') e canais externos (Telegram, WhatsApp etc.).
  const podeProporHabilidade =
    fonte.knowledgeOrgId === orgId &&
    Boolean(teamUserId) &&
    (await isStudioOrg(orgId)) &&
    Boolean(await db.get("SELECT 1 FROM users WHERE id = $1 AND org_id = $2 AND role = 'owner'", [teamUserId, orgId]));

  const pessoaPedido = leitorId || teamUserId || null;
  const [{ tools, faltando }, knowledge, memories, others, skills] = await Promise.all([
    enabledTools(agent, partner, fonte.toolsAgentId, pessoaPedido),
    knowledgeFor(fonte.knowledgeOrgId, fonte.knowledgeAgentId, { soTreino: fonte.knowledgeOrgId !== orgId, docsOrgId: orgId }),
    memoriesFor(agentId, contactKey, orgId),
    db.all("SELECT id, name, area, gestor FROM agents WHERE org_id = $1 AND id <> $2 AND status <> 'retirado' ORDER BY id", [orgId, agentId]),
    skillsDe(fonte.skillsAgentId),
  ]);
  // Arquitetura v2: o PENN (A0) consulta e consolida; todos leem a Constituição e a base compartilhada da EC11.
  const ehOrquestrador = fonte.roleAgent.area === 'Interlocutor';
  const [constituicao, baseConsultavel] = await Promise.all([constituicaoParaPrompt(), temBaseConsultavel()]);
  const toolsByName = Object.fromEntries(tools.map((t) => [t.action.id, t]));
  // A memória vem primeiro e é sempre igual: mantém o começo da lista estável para o cache.
  const toolDefs = [
    ...MEMORY_TOOLS,
    // Dashboard livre fica para a Fase 1: no MVP todo número vem de skill de cálculo (RN-01).
    ...(FASE1.telas.includes('dashboards') ? [] : [DASHBOARD_TOOL]),
    TASK_TOOL,
    FINANCE_TOOL,
    ...(podeProporHabilidade ? [HABILIDADE_TOOL] : []),
    ...(skills.length ? [skillTool(skills)] : []),
    ...(others.length ? [handoffTool(others)] : []),
    ...(ehOrquestrador && others.length ? [CONSULTA_TOOL] : []),
    ...(ehOrquestrador ? [DIRETRIZ_TOOL] : []),
    ...(baseConsultavel ? [BASE_TOOL] : []),
    // Agendar tarefas: só para alguém da equipe conversando pela plataforma.
    ...(teamUserId ? SCHEDULE_TOOLS : []),
    ...tools.map(({ action, mode }) => ({
      name: action.id,
      description: action.description + (mode === 'approval' ? ' Esta ação passa por aprovação humana antes de ser executada.' : ''),
      input_schema: action.input_schema,
    })),
  ];
  // Na conversa de teste, quem fala é alguém da equipe logado na plataforma: o agente sabe quem é.
  let person = null;
  if (teamUserId) {
    const u = await db.get('SELECT name, email, role FROM users WHERE id = $1 AND org_id = $2', [teamUserId, orgId]);
    const ROLE_NAMES = { owner: 'proprietário(a)', admin: 'administrador(a)', approver: 'aprovador(a)', member: 'membro da equipe' };
    if (u) person = `${u.name} (${u.email}), ${ROLE_NAMES[u.role] || 'da equipe'} da ${org.name}, pela plataforma`;
  }
  const { stable: system, dynamic: baseContext } = systemPrompt({ agent: fonte.roleAgent, orgName: org.name, channel: conv.channel, knowledge, memories, person, constituicao, disponiveis: others.map((a) => a.gestor).filter(Boolean) });
  // Diretrizes permanentes do dono: entram no contexto dinâmico e valem já na mensagem seguinte (RN-09/RN-18).
  const directives = await db.all('SELECT text, scope, revoked_at AS "revokedAt" FROM directives WHERE org_id = $1 AND revoked_at IS NULL ORDER BY id', [orgId]);
  const directivesBlock = directivesForPrompt(directives);
  const horario = await horarioDaEmpresa(orgId);
  const horarioBlock = `Horário comercial da empresa (Brasília): ${descreverHorario(horario)}. Fora dele, nada sai para clientes ou equipe: o que precisar ir fica para a próxima abertura.`;
  const skillsBlock = skills.length
    ? `Skills que você tem (treinadas pela EC11). A pessoa não chama a skill pelo nome: é você quem percebe quando o pedido combina com uma delas. Nesse caso, carregue as instruções com usar_skill antes de responder e siga-as (pode usar mais de uma na mesma conversa). As skills não mudam as regras que você nunca quebra:\n${skills.map((k) => `- ${k.name}: ${k.description}`).join('\n')}`
    : '';
  const contasBlock = faltando.length
    ? `As ações em ${faltando.map((p) => NOME_PROVEDOR[p] || p).join(', ')} saem da conta pessoal de quem pede, e esta pessoa ainda não conectou a dela. Se ela pedir algo nessas ferramentas, diga que precisa conectar em Minha conta > Conexões; não use a conta de outra pessoa nem da empresa.`
    : '';
  const context = [baseContext, directivesBlock, horarioBlock, skillsBlock, contasBlock].filter(Boolean).join('\n\n');

  const messages = await loadHistory(conversationId);
  // "content" traz texto + anexos (imagens, PDFs, documentos); sem anexos, é só o texto.
  const userContent = content || text;
  messages.push({ role: 'user', content: userContent });
  await appendMessage(conversationId, 'user', userContent, author);
  // Avisos do sistema desta vez: resultado de aprovações e o contexto (memória, canal, data) se mudou.
  const notes = [];
  const note = await pendingDecisionNote(conversationId);
  if (note) notes.push(note);
  const lastContext = await db.get(
    `SELECT content FROM messages WHERE conversation_id = $1 AND author = 'contexto' ORDER BY id DESC LIMIT 1`,
    [conversationId],
  );
  if (note) await appendMessage(conversationId, 'system', note, 'sistema');
  if (!lastContext || lastContext.content !== context) {
    notes.push(context);
    await db.run('INSERT INTO messages (conversation_id, role, author, content) VALUES ($1, $2, $3, $4)', [conversationId, 'system', 'contexto', json(context)]);
  }
  // Mesma junção que loadHistory faz ao reler: o histórico reenviado fica idêntico ao enviado agora.
  if (notes.length) messages.push({ role: 'system', content: notes.join('\n\n') });

  // leitorId: a pessoa da equipe para quem a resposta vai; segue nas consultas e passagens entre gestores.
  const ctx = { orgId, agentId, agentName: agent.name, conversationId, contactKey, contactLabel: conv.contact_label, depth, userId: teamUserId, leitorId: leitorId || teamUserId, leituraSistema: Boolean(leituraSistema) };
  const runs = [];
  const totals = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let reply = '';
  let barradas = 0;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const response = await callModel({
      model: MODEL,
      max_tokens: 16000,
      system,
      tools: toolDefs,
      messages,
      // Se o raciocínio guardado de uma mensagem antiga não valer mais (instruções ou histórico mudaram),
      // a API descarta esse bloco em vez de recusar a conversa.
      thinking: { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } },
      output_config: { effort: 'medium' },
      cache_control: { type: 'ephemeral' },
      // Troca automática quando o modelo recusa: só o Sonnet tem; no Haiku o pedido vai sem ela.
      ...(temFallback(MODEL)
        ? { betas: ['server-side-fallback-2026-07-01', 'thinking-binding-controls-2026-08-01'], fallbacks: 'default' }
        : { betas: ['thinking-binding-controls-2026-08-01'] }),
    });
    const u = response.usage || {};
    totals.input += u.input_tokens || 0;
    totals.output += u.output_tokens || 0;
    totals.cacheRead += u.cache_read_input_tokens || 0;
    totals.cacheWrite += u.cache_creation_input_tokens || 0;

    // O conteúdo volta para o histórico exatamente como veio (inclui blocos de raciocínio).
    messages.push({ role: 'assistant', content: response.content });
    await appendMessage(conversationId, 'assistant', response.content, 'agente');

    if (response.stop_reason === 'refusal') {
      reply = textOf(response.content) || 'Não posso ajudar com esse pedido.';
      break;
    }
    if (response.stop_reason === 'pause_turn') continue;

    const toolUses = response.content.filter((b) => b.type === 'tool_use');
    if (!toolUses.length) {
      reply = textOf(response.content);
      // Barreira de números (RN-01): número sem origem nesta conversa barra a resposta, que é refeita uma vez.
      // Fontes: instruções, mensagens da pessoa, documentos e resultados de ferramenta. A fala do próprio gestor
      // e o aviso da barreira não contam como fonte.
      const fontes = messages.slice(0, -1).filter((m) => m.role !== 'assistant').map((m) => JSON.stringify(m.content).replace(/Barreira de números \(RN-01\):.*?Nunca estime\./g, ''));
      const semOrigem = numerosSemOrigem(reply, [JSON.stringify(system), ...fontes]);
      if (semOrigem.length) {
        await audit({ orgId, actorType: 'agente', actorId: agentId, actorLabel: agent.name, action: 'resposta barrada pela RN-01', entity: 'conversa', entityId: conversationId, after: { numeros: semOrigem.map((n) => n.texto), tentativa: barradas + 1 } });
        if (barradas++ === 0 && round < MAX_TOOL_ROUNDS - 1) {
          const aviso = `Barreira de números (RN-01): ${semOrigem.map((n) => n.texto).join(', ')} não veio de nenhuma ferramenta, documento ou mensagem desta conversa. Refaça a resposta sem esses números, ou consulte a ferramenta que os fornece (ler_financeiro). Nunca estime.`;
          messages.push({ role: 'user', content: avisoComoUsuario(aviso) });
          await appendMessage(conversationId, 'system', aviso, 'sistema');
          continue;
        }
        reply = RESPOSTA_BARRADA;
      }
      break;
    }
    if (response.stop_reason === 'max_tokens') {
      reply = 'A resposta ficou longa demais e foi interrompida antes de executar a ação. Tente pedir de forma mais curta.';
      break;
    }

    const results = [];
    for (const block of toolUses) {
      if (block.name === 'lembrar' || block.name === 'esquecer') {
        results.push(await runMemoryTool(ctx, block));
        continue;
      }
      if (block.name === 'usar_skill') {
        const k = skills.find((x) => x.name.toLowerCase() === String(block.input?.nome || '').trim().toLowerCase());
        results.push({ type: 'tool_result', tool_use_id: block.id, ...(k ? { content: `Skill "${k.name}" (versão ${k.version}):\n\n${k.instructions}` } : { is_error: true, content: `Não há skill com esse nome. Disponíveis: ${skills.map((x) => x.name).join(', ')}.` }) });
        continue;
      }
      if (block.name === 'propor_habilidade') {
        const r = await runHabilidadeTool(ctx, block);
        results.push(r.result);
        if (r.run) runs.push(r.run);
        continue;
      }
      if (block.name === 'criar_tarefa') {
        const t = await runTaskTool(ctx, block);
        results.push(t.result);
        if (t.run) runs.push(t.run);
        continue;
      }
      if (block.name === 'ler_financeiro') {
        results.push(await runFinanceTool(ctx, block));
        continue;
      }
      if (block.name === 'criar_dashboard') {
        const d = await runDashboardTool(ctx, block);
        results.push(d.result);
        if (d.run) runs.push(d.run);
        continue;
      }
      if (SCHEDULE_TOOL_NAMES.has(block.name)) {
        if (!teamUserId) {
          results.push({ type: 'tool_result', tool_use_id: block.id, is_error: true, content: 'Agendamentos só podem ser criados pela equipe na plataforma.' });
          continue;
        }
        const r = await runScheduleTool(ctx, block);
        results.push(r.result);
        if (r.run) runs.push(r.run);
        continue;
      }
      if (block.name === 'consultar_especialistas') {
        const c = await runConsulta(ctx, block, others, { runAgent, findOrCreateConversation, maxDepth: MAX_HANDOFF_DEPTH });
        results.push(c.result);
        if (c.run) runs.push(c.run);
        if (c.nested) runs.push(...c.nested);
        continue;
      }
      if (block.name === 'registrar_diretriz') {
        const d = await runDiretrizTool(ctx, block);
        results.push(d.result);
        if (d.run) runs.push(d.run);
        continue;
      }
      if (block.name === 'consultar_base') {
        results.push(await runBaseTool(block));
        continue;
      }
      if (block.name === 'passar_tarefa') {
        const h = await runHandoff(ctx, block, others);
        results.push(h.result);
        if (h.run) runs.push(h.run);
        if (h.nested) runs.push(...h.nested);
        continue;
      }
      const { result, run } = await runTool(ctx, block, toolsByName);
      results.push(result);
      if (run) runs.push(run);
    }
    messages.push({ role: 'user', content: results });
    await appendMessage(conversationId, 'user', results, 'ferramenta');

    if (round === MAX_TOOL_ROUNDS - 1) reply = 'Precisei de etapas demais para concluir. Pode detalhar melhor o pedido?';
  }

  await recordUsage({ orgId, agentId, conversationId, channel: conv.channel, model: MODEL, totals });
  return { reply: reply || 'Pronto.', actions: runs };
}

const locks = new Map();

// Se o turno falhar, desfaz o que foi gravado nele para o histórico não ficar pela metade.
async function runAgentSafely(args) {
  const { last } = await db.get('SELECT COALESCE(MAX(id), 0)::int AS last FROM messages WHERE conversation_id = $1', [args.conversationId]);
  try {
    return await runAgentUnlocked(args);
  } catch (err) {
    await db.run('DELETE FROM messages WHERE conversation_id = $1 AND id > $2', [args.conversationId, last]);
    throw err;
  }
}

// Uma conversa processa uma mensagem por vez, para o histórico não se misturar.
export function runAgent(args) {
  const prev = locks.get(args.conversationId) || Promise.resolve();
  const next = prev.catch(() => {}).then(() => runAgentSafely(args));
  locks.set(args.conversationId, next);
  next
    .finally(() => {
      if (locks.get(args.conversationId) === next) locks.delete(args.conversationId);
    })
    .catch(() => {});
  return next;
}

// ---------- Conversas ----------

// integrationId: a conexão por onde a conversa chegou (conta da empresa ou de uma pessoa); a resposta sai por ela.
export async function findOrCreateConversation({ orgId, agentId, channel, externalId = null, contact = '', forceNew = false, integrationId = null }) {
  if (externalId && !forceNew) {
    const existing = await db.get(
      `SELECT id, agent_id FROM conversations WHERE org_id = $1 AND channel = $2 AND external_id = $3
         AND ($4::int IS NULL OR integration_id = $4 OR integration_id IS NULL) ORDER BY integration_id NULLS LAST, id DESC LIMIT 1`,
      [orgId, channel, externalId, integrationId],
    );
    if (existing && existing.agent_id === agentId) {
      if (integrationId) await db.run('UPDATE conversations SET integration_id = $2 WHERE id = $1 AND integration_id IS NULL', [existing.id, integrationId]);
      return existing.id;
    }
  }
  const r = await db.get(
    'INSERT INTO conversations (org_id, agent_id, channel, external_id, contact_label, integration_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    [orgId, agentId, channel, externalId, contact, integrationId],
  );
  return r.id;
}

// Telegram: a pessoa da equipe vincula o próprio chat ao bot da empresa com o código gerado em Minha conta.
export async function vincularTelegram(orgId, chatId, codigo) {
  const hash = createHash('sha256').update(String(codigo)).digest('hex');
  const v = await db.get('SELECT v.id, v.user_id, u.name FROM telegram_vinculos v JOIN users u ON u.id = v.user_id WHERE v.org_id = $1 AND v.codigo_hash = $2 AND v.codigo_expira > now()', [orgId, hash]);
  if (!v) return { ok: false, texto: 'Código inválido ou vencido. Gere outro em Minha conta > Conexões, no PENN.' };
  await db.tx(async (t) => {
    await t.run('UPDATE telegram_vinculos SET chat_id = NULL, vinculado_em = NULL WHERE org_id = $1 AND chat_id = $2', [orgId, String(chatId)]);
    await t.run('UPDATE telegram_vinculos SET chat_id = $2, vinculado_em = now(), codigo_hash = NULL, codigo_expira = NULL WHERE id = $1', [v.id, String(chatId)]);
  });
  await audit({ orgId, actorType: 'pessoa', actorId: v.user_id, action: 'vinculou o Telegram', entity: 'telegram_vinculo', entityId: v.id });
  return { ok: true, userId: v.user_id, texto: `Pronto, ${v.name.split(' ')[0]}: este Telegram está ligado à sua conta no PENN. Pode conversar com os gestores por aqui, com as mesmas permissões que você tem na plataforma.` };
}

// Mensagem que chegou por um canal (Telegram, WhatsApp). Roda pela fila de tarefas.
// A resposta sai pela mesma conexão (da empresa ou da pessoa) por onde a mensagem chegou.
export async function handleInbound(integration, provider, { externalId, contact, text }) {
  const orgId = integration.org_id;
  const creds = await credentialsOfRow(integration);
  let pessoaId = null;
  if (provider === 'telegram' && !integration.user_id) {
    const m = /^\/start\s+([A-Za-z0-9_-]{6,64})\s*$/.exec(String(text || '').trim());
    if (m) {
      const r = await vincularTelegram(orgId, externalId, m[1]);
      await connectors.telegram.reply(creds, externalId, r.texto);
      return;
    }
    const v = await db.get('SELECT v.user_id FROM telegram_vinculos v JOIN users u ON u.id = v.user_id AND u.org_id = v.org_id WHERE v.org_id = $1 AND v.chat_id = $2', [orgId, String(externalId)]);
    pessoaId = v?.user_id || null;
  }
  const route = await db.get('SELECT agent_id FROM channel_routes WHERE org_id = $1 AND provider = $2', [orgId, provider]);
  if (!route) return; // nenhum agente atende este canal ainda
  const conversationId = await findOrCreateConversation({ orgId, agentId: route.agent_id, channel: provider, externalId, contact, integrationId: integration.id });
  const conv = await db.get('SELECT handled_by FROM conversations WHERE id = $1', [conversationId]);

  // Uma pessoa da equipe assumiu: só registra a mensagem, o agente não responde.
  if (conv.handled_by === 'humano') {
    await appendMessage(conversationId, 'user', text, 'contato');
    return;
  }

  let reply;
  try {
    // Chat vinculado: quem fala é a pessoa da equipe, com as permissões dela (e as ações saem da conta dela).
    ({ reply } = await runAgent({ orgId, agentId: route.agent_id, conversationId, text, ...(pessoaId ? { actorUserId: pessoaId } : {}) }));
  } catch (err) {
    console.error(`[${provider}] falha ao responder:`, err.message);
    await appendMessage(conversationId, 'user', text, 'contato');
    reply = 'Não consegui responder agora. Uma pessoa da equipe vai retornar em breve.';
  }
  await connectors[provider].reply(creds, externalId, reply);
}

// ---------- Aprovações ----------

export async function decideRun({ orgId, runId, userId, approve, note = '' }) {
  const reason = String(note || '').trim().slice(0, 500);
  // Recusar exige motivo: o agente aprende com ele.
  if (!approve && !reason) throw new AgentError('Escreva o motivo da recusa. O agente aprende com ele.', 400);
  const run = await db.get(`SELECT * FROM action_runs WHERE id = $1 AND org_id = $2`, [runId, orgId]);
  if (!run) throw new AgentError('Pedido não encontrado.', 404);
  if (run.status !== 'pendente') throw new AgentError('Este pedido já foi decidido.', 409);

  // Marca como decidido antes de executar, para dois cliques simultâneos não executarem duas vezes.
  const claimed = await db.get(
    `UPDATE action_runs SET status = 'executada', decided_by = $2, decided_at = now() WHERE id = $1 AND status = 'pendente' RETURNING id`,
    [runId, userId],
  );
  if (!claimed) throw new AgentError('Este pedido já foi decidido.', 409);

  let status = 'recusada';
  let result = null;
  if (approve) {
    try {
      result = await executeAction(orgId, run.action_id, run.input, { pessoaId: run.requested_by || null });
      status = 'executada';
    } catch (err) {
      status = 'erro';
      result = { erro: err.message };
    }
  }
  await db.run(`UPDATE action_runs SET status = $2, result = $3, notified = false, decision_note = $4 WHERE id = $1`, [runId, status, result == null ? null : json(result), reason]);
  await audit({ orgId, actorType: 'pessoa', actorId: userId, action: approve ? 'aprovacao_aprovada' : 'aprovacao_recusada', entity: 'action_run', entityId: runId, before: { status: 'pendente' }, after: { status, motivo: reason || undefined } });

  const conv = run.conversation_id && (await db.get('SELECT channel, external_id FROM conversations WHERE id = $1', [run.conversation_id]));
  if (conv?.external_id && connectors[conv.channel]?.reply) {
    const label = ACTION_BY_ID[run.action_id]?.label?.toLowerCase() || 'ação';
    const text =
      status === 'executada'
        ? `Atualização: seu pedido (${label}) foi aprovado e concluído.`
        : status === 'recusada'
          ? `Atualização: a equipe não aprovou o pedido (${label}). Se precisar, fale com a gente por aqui.`
          : `Atualização: o pedido (${label}) foi aprovado, mas houve uma falha ao executar. A equipe vai verificar.`;
    await enqueue('aviso_contato', { orgId, conversationId: run.conversation_id, text });
  }
  return { status, result };
}
