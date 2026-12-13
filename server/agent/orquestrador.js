// Ferramentas da arquitetura v2. O PENN (A0, orquestrador ampliado) consulta vários especialistas de uma vez,
// consolida a resposta mostrando divergências (RN-19) e registra as diretrizes do dono (RN-18).
// Todos os agentes leem a base compartilhada da EC11 (Constituição, Banco de Críticas, Biblioteca).
// O roteamento e a consolidação são código testado em domain/orquestracao.js; aqui só fica a execução.
import { db } from '../db.js';
import { audit } from '../audit.js';
import { studioOrgIds } from '../estudio.js';
import { rotear, consolidar, textoConsolidacao, GESTORES_ROTEAVEIS, codigoDoGestor } from '../../domain/orquestracao.js';
import { buscar, TIPOS_BASE } from '../../domain/baseCompartilhada.js';

export const MAX_CONSULTADOS = 4;

export const CONSULTA_TOOL = {
  name: 'consultar_especialistas',
  description:
    'Consulta de uma vez os especialistas certos para o assunto (cada um responde só pela sua área, com a fonte dos números) e devolve as respostas já consolidadas, com o que concorda e o que diverge. Use em toda pergunta que envolva uma ou mais áreas, em vez de responder de memória. Sem informar especialistas, o sistema escolhe pelos temas da pergunta.',
  input_schema: {
    type: 'object',
    properties: {
      pergunta: { type: 'string', description: 'O que cada especialista deve responder, com o contexto da conversa (período, valores citados pelo dono, o que ele quer decidir).' },
      especialistas: { type: 'array', items: { type: 'string' }, description: 'Opcional: nomes dos gestores a consultar (até 4).' },
    },
    required: ['pergunta'],
    additionalProperties: false,
  },
};

export const DIRETRIZ_TOOL = {
  name: 'registrar_diretriz',
  description:
    'Registra uma diretriz permanente do dono (regra que vale para todos os gestores a partir da próxima mensagem), por exemplo "Nada de mensagem a cliente no domingo" ou "Desconto máximo de 10%". Use só quando o dono disser claramente que é uma regra para sempre; confirme o texto com ele antes. Só o dono registra.',
  input_schema: {
    type: 'object',
    properties: {
      texto: { type: 'string', description: 'A diretriz, curta e no imperativo (até 300 caracteres).' },
      escopo: { type: 'string', description: 'A quem vale: "todos" ou o nome de uma área.' },
    },
    required: ['texto'],
    additionalProperties: false,
  },
};

export const BASE_TOOL = {
  name: 'consultar_base',
  description: `Procura na base compartilhada da EC11 (só leitura, aprovada por curadoria humana): ${Object.values(TIPOS_BASE)
    .map((t) => `${t.label} (${t.texto})`)
    .join('; ')}. Cite o título da entrada entre colchetes quando usar.`,
  input_schema: {
    type: 'object',
    properties: {
      busca: { type: 'string', description: 'Palavras do assunto.' },
      tipo: { type: 'string', enum: Object.keys(TIPOS_BASE), description: 'Opcional: restringe a um tipo.' },
    },
    required: ['busca'],
    additionalProperties: false,
  },
};

const resultado = (block, extra) => ({ type: 'tool_result', tool_use_id: block.id, ...extra });

async function baseAprovada(kind = null) {
  const ids = await studioOrgIds();
  if (!ids.length) return [];
  return db.all(
    `SELECT id, kind, title, content, version FROM shared_base WHERE status = 'aprovada' AND org_id = ANY($1::int[]) ${kind ? 'AND kind = $2' : ''} ORDER BY kind, id`,
    kind ? [ids, kind] : [ids],
  );
}

export async function temBaseConsultavel() {
  const ids = await studioOrgIds();
  if (!ids.length) return false;
  return Boolean(await db.get("SELECT 1 FROM shared_base WHERE status = 'aprovada' AND kind <> 'constituicao' AND org_id = ANY($1::int[]) LIMIT 1", [ids]));
}

// Constituição aprovada: entra no prompt fixo de todos os agentes (limite de tamanho para não pesar).
export async function constituicaoParaPrompt(max = 6000) {
  const rows = await baseAprovada('constituicao');
  if (!rows.length) return '';
  const corpo = rows.map((r) => `[${r.title}]\n${r.content}`).join('\n\n').slice(0, max);
  return `<constituicao_ec11>\n${corpo}\n</constituicao_ec11>`;
}

export async function runBaseTool(block) {
  const tipo = TIPOS_BASE[block.input?.tipo] ? block.input.tipo : null;
  const achados = buscar(await baseAprovada(tipo), block.input?.busca || '');
  if (!achados.length) return resultado(block, { content: 'Nada na base compartilhada sobre isso. Diga que a base não cobre o assunto em vez de supor.' });
  return resultado(block, { content: achados.map((e) => `[${e.title}] (${TIPOS_BASE[e.kind].label}, versão ${e.version})\n${e.content.slice(0, 3000)}`).join('\n\n---\n\n') });
}

export async function runDiretrizTool(ctx, block) {
  if (!ctx.userId) return { result: resultado(block, { is_error: true, content: 'Só o dono, conversando pela plataforma, registra diretriz.' }) };
  const u = await db.get('SELECT name, role FROM users WHERE id = $1 AND org_id = $2', [ctx.userId, ctx.orgId]);
  if (!u || u.role !== 'owner') return { result: resultado(block, { is_error: true, content: 'Só o dono registra diretriz. Sugira que a pessoa leve o pedido ao dono.' }) };
  const texto = String(block.input?.texto || '').trim().slice(0, 300);
  if (texto.length < 5) return { result: resultado(block, { is_error: true, content: 'Escreva a diretriz.' }) };
  const escopo = String(block.input?.escopo || '').trim().slice(0, 60) || 'todos';
  const row = await db.get('INSERT INTO directives (org_id, text, scope, created_by) VALUES ($1, $2, $3, $4) RETURNING id', [ctx.orgId, texto, escopo, ctx.userId]);
  await audit({ orgId: ctx.orgId, actorType: 'agente', actorId: ctx.agentId, actorLabel: `${ctx.agentName} (a pedido de ${u.name})`, action: 'diretriz_criada', entity: 'directive', entityId: row.id, after: { text: texto, scope: escopo, origem: 'chat do PENN' } });
  return {
    run: { id: `diretriz-${row.id}`, label: 'Registrou diretriz do dono', status: 'executada', input: { texto, escopo } },
    result: resultado(block, { content: `Diretriz registrada (nº ${row.id}). Vale para ${escopo} a partir da próxima mensagem. O dono pode revogar em Diretrizes.` }),
  };
}

// Escolhe quem consultar: os nomes pedidos pelo PENN ou, sem nomes, o roteamento por tema.
export function escolherConsultados(others, { pergunta, especialistas }) {
  const pedidos = (Array.isArray(especialistas) ? especialistas : []).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
  let alvo;
  if (pedidos.length) {
    alvo = pedidos
      .map((p) => others.find((a) => a.name.toLowerCase() === p || a.gestor === p) || others.find((a) => a.name.toLowerCase().startsWith(p) || p.startsWith(a.name.toLowerCase())))
      .filter(Boolean);
  } else {
    const disponiveis = others.map((a) => a.gestor).filter((g) => g && GESTORES_ROTEAVEIS.includes(g));
    alvo = rotear(pergunta, { disponiveis }).map((g) => others.find((a) => a.gestor === g));
  }
  return [...new Map(alvo.filter(Boolean).map((a) => [a.id, a])).values()].slice(0, MAX_CONSULTADOS);
}

export async function runConsulta(ctx, block, others, { runAgent, findOrCreateConversation, maxDepth }) {
  const pergunta = String(block.input?.pergunta || '').trim().slice(0, 8000);
  if (!pergunta) return { result: resultado(block, { is_error: true, content: 'Escreva a pergunta para os especialistas.' }) };
  if (ctx.depth >= maxDepth) return { result: resultado(block, { is_error: true, content: 'Esta conversa já passou por agentes demais. Responda com o que tem.' }) };
  const alvo = escolherConsultados(others, { pergunta, especialistas: block.input?.especialistas });
  if (!alvo.length) {
    return { result: resultado(block, { is_error: true, content: `Nenhum especialista desta empresa cobre o assunto. Disponíveis: ${others.map((a) => a.name).join(', ') || 'nenhum'}. Diga ao dono o que falta, sem responder pela área.` }) };
  }
  const respostas = [];
  const nested = [];
  for (const a of alvo) {
    const conversationId = await findOrCreateConversation({ orgId: ctx.orgId, agentId: a.id, channel: 'interno', externalId: `consulta:${ctx.conversationId}:${a.id}`, contact: `Agente ${ctx.agentName}` });
    try {
      const out = await runAgent({
        orgId: ctx.orgId,
        agentId: a.id,
        conversationId,
        text: `Consulta do ${ctx.agentName} (orquestrador): responda só pela sua área, em poucas linhas, citando a fonte e o período de cada número. Se não tiver dado com fonte, diga "Aguardando fonte".\n\n${pergunta}`,
        author: 'contato',
        depth: ctx.depth + 1,
        leitorId: ctx.leitorId,
        leituraSistema: ctx.leituraSistema,
      });
      respostas.push({ nome: a.name, gestor: a.gestor, texto: out.reply });
      nested.push(...(out.actions || []));
    } catch (err) {
      respostas.push({ nome: a.name, gestor: a.gestor, texto: '', erro: err.message });
    }
  }
  const ok = respostas.filter((r) => !r.erro);
  const consolidado = consolidar(ok);
  await audit({
    orgId: ctx.orgId,
    actorType: 'agente',
    actorId: ctx.agentId,
    actorLabel: ctx.agentName,
    action: 'consultou especialistas',
    entity: 'conversa',
    entityId: ctx.conversationId,
    after: { consultados: respostas.map((r) => r.nome), divergencias: consolidado.divergem.map((d) => d.tema), erros: respostas.filter((r) => r.erro).map((r) => r.nome) },
  });
  const blocos = respostas.map((r) => {
    const cod = codigoDoGestor(r.gestor);
    return `### ${r.nome}${cod ? ` (${cod})` : ''}\n${r.erro ? `Não conseguiu responder: ${r.erro}` : r.texto}`;
  });
  return {
    run: { id: `consulta-${ctx.conversationId}-${Date.now()}`, label: `Consultou especialistas: ${respostas.map((r) => r.nome).join(', ')}`, status: ok.length ? 'executada' : 'erro', input: { pergunta } },
    nested,
    consolidado,
    result: resultado(block, { content: `${blocos.join('\n\n')}\n\nCONSOLIDAÇÃO\n${textoConsolidacao(consolidado)}\n\nResponda ao dono numa só voz: junte as respostas, mostre a ligação entre as áreas e cite quem disse o quê.` }),
  };
}
