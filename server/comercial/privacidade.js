// Gestor Comercial IA, fase 5.4: consumo do plano, exportação e exclusão por contato, retenção configurável.
// Tudo dentro de comOrg (RLS pelo tenant da sessão). Exclusão = anonimização: some todo dado pessoal e todo conteúdo
// das mensagens do contato; ficam só as contagens (métricas, cobrança) e a trilha de auditoria, que é imutável e não
// guarda o conteúdo das mensagens.
import { db } from '../db.js';
import { audit } from '../audit.js';
import { comOrg, configDe } from './banco.js';
import { limitsFor } from '../usage.js';
import { cota, contatoVencido, REMOVIDO } from '../../domain/privacidadeComercial.js';

export async function consumoComercial(orgId) {
  const limites = await limitsFor(orgId);
  const uso = await comOrg(orgId, (t) =>
    t.get(
      `SELECT (SELECT count(*)::int FROM com_agente_execucoes WHERE criado_em >= date_trunc('month', now())) AS respostas,
              (SELECT COALESCE(sum(custo_usd), 0)::float FROM com_agente_execucoes WHERE criado_em >= date_trunc('month', now())) AS custo,
              (SELECT count(*)::int FROM com_mensagens WHERE direcao = 'saida' AND autor = 'agente' AND status IN ('pendente', 'enviada') AND criado_em >= date_trunc('month', now())) AS envios_agente,
              (SELECT count(*)::int FROM com_mensagens WHERE direcao = 'saida' AND status = 'enviada' AND criado_em >= date_trunc('month', now())) AS envios_total,
              (SELECT count(*)::int FROM com_contatos WHERE anonimizado_em IS NULL) AS contatos`,
    ),
  );
  return {
    mes: new Date().toISOString().slice(0, 7),
    respostasDoAgente: cota(uso.respostas, limites.comercialRespostasMes),
    mensagensDoAgente: cota(uso.envios_agente, limites.comercialEnviosMes),
    mensagensEnviadas: uso.envios_total,
    custoModeloUsd: Math.round(uso.custo * 10000) / 10000,
    contatos: uso.contatos,
    fonte: 'Execuções do agente e mensagens gravadas no mês corrente (com_agente_execucoes, com_mensagens); limites do plano definidos pela EC11 para a empresa.',
  };
}

// Tudo o que a empresa guarda sobre o contato (pedido de acesso ou portabilidade do titular). Notas internas entram:
// são dados sobre a pessoa.
export async function exportarContato(orgId, contatoId) {
  return comOrg(orgId, async (t) => {
    const contato = await t.get('SELECT id, canal, endereco, nome, opt_in_em, opt_out_em, retencao_ate, anonimizado_em, criado_em, atualizado_em FROM com_contatos WHERE id = $1', [contatoId]);
    if (!contato) return null;
    const leads = await t.all('SELECT id, etapa, qualificacao, origem, criado_em, atualizado_em FROM com_leads WHERE contato_id = $1 ORDER BY id', [contatoId]);
    const consentimentos = await t.all('SELECT tipo, origem, criado_em FROM com_consentimentos WHERE contato_id = $1 ORDER BY id', [contatoId]);
    const conversas = await t.all('SELECT id, canal, estado, assunto, criado_em, ultima_mensagem_em FROM com_conversas WHERE contato_id = $1 ORDER BY id', [contatoId]);
    const ids = conversas.map((c) => c.id);
    const mensagens = ids.length
      ? await t.all("SELECT conversa_id, direcao, autor, tipo, texto, status, criado_em FROM com_mensagens WHERE conversa_id = ANY($1::int[]) AND status NOT IN ('rascunho', 'descartada') ORDER BY id", [ids])
      : [];
    const notas = ids.length ? await t.all('SELECT conversa_id, texto, criado_em FROM com_notas WHERE conversa_id = ANY($1::int[]) ORDER BY id', [ids]) : [];
    const reunioes = await t.all('SELECT inicio, fim, provedor, status, criado_em FROM com_reunioes WHERE contato_id = $1 ORDER BY id', [contatoId]);
    return {
      geradoEm: new Date().toISOString(),
      contato,
      leads,
      consentimentos,
      conversas: conversas.map((c) => ({ ...c, mensagens: mensagens.filter((m) => m.conversa_id === c.id).map(({ conversa_id, ...m }) => m), notas: notas.filter((n) => n.conversa_id === c.id).map(({ conversa_id, ...n }) => n) })),
      reunioes,
    };
  });
}

// Anonimiza um contato dentro da transação do módulo. Devolve o que foi apagado (contagens), ou null.
export async function anonimizarNaTransacao(t, contatoId) {
  const c = await t.get('SELECT id, canal, anonimizado_em FROM com_contatos WHERE id = $1', [contatoId]);
  if (!c) return null;
  if (c.anonimizado_em) return { ja: true };
  const conversas = (await t.all('SELECT id FROM com_conversas WHERE contato_id = $1', [contatoId])).map((x) => x.id);
  // Endereço vira um marcador único (a chave da empresa é canal + endereço); um novo contato pelo mesmo número começa do zero.
  await t.run(
    "UPDATE com_contatos SET nome = '', endereco = $2, opt_in_em = NULL, retencao_ate = NULL, anonimizado_em = now(), atualizado_em = now() WHERE id = $1",
    [contatoId, `anonimizado:${contatoId}`],
  );
  await t.run("UPDATE com_leads SET qualificacao = '{}', origem = '', atualizado_em = now() WHERE contato_id = $1", [contatoId]);
  let mensagens = 0;
  if (conversas.length) {
    mensagens = (await t.all(
      "UPDATE com_mensagens SET texto = $2, meta = '{}', provedor_msg_id = NULL, status = CASE WHEN status = 'rascunho' THEN 'descartada' ELSE status END WHERE conversa_id = ANY($1::int[]) RETURNING 1",
      [conversas, REMOVIDO],
    )).length;
    await t.run("UPDATE com_conversas SET assunto = '', fio_externo = NULL, handoff = CASE WHEN handoff IS NULL THEN NULL ELSE jsonb_build_object('motivo', $2::text, 'em', handoff->'em', 'origem', handoff->'origem') END, horarios_ofertados = '[]', estado = 'encerrada' WHERE id = ANY($1::int[])", [conversas, REMOVIDO]);
    await t.run('UPDATE com_notas SET texto = $2 WHERE conversa_id = ANY($1::int[])', [conversas, REMOVIDO]);
    await t.run("UPDATE com_kb_lacunas SET pergunta = $2 WHERE origem = 'conversa' AND conversa_id = ANY($1::int[])", [conversas, REMOVIDO]);
    await t.run('UPDATE com_agente_execucoes SET bruto = NULL, saida = NULL, chamadas = \'[]\', validacao = NULL, falha = NULL, motivo = NULL WHERE conversa_id = ANY($1::int[])', [conversas]);
  }
  return { ja: false, conversas: conversas.length, mensagens };
}

export async function anonimizarContato(orgId, contatoId, { ator = null, motivo }) {
  const r = await comOrg(orgId, (t) => anonimizarNaTransacao(t, contatoId));
  if (r && !r.ja) {
    await audit({
      orgId,
      actorType: ator ? 'pessoa' : 'sistema',
      actorId: ator,
      actorLabel: ator ? '' : 'PENN App (retenção)',
      action: 'comercial.contato_anonimizado',
      entity: 'com_contato',
      entityId: contatoId,
      after: { motivo, conversas: r.conversas, mensagens: r.mensagens },
    });
  }
  return r;
}

// Retenção (job diário): contatos sem atividade além do prazo da empresa, ou com data de retenção vencida.
export async function aplicarRetencaoComercial(agora = new Date()) {
  const orgs = await db.all(
    `SELECT DISTINCT org_id FROM (
       SELECT org_id FROM com_config WHERE retencao_dias IS NOT NULL
       UNION SELECT org_id FROM com_contatos WHERE retencao_ate IS NOT NULL AND anonimizado_em IS NULL
     ) x ORDER BY org_id`,
  );
  const total = {};
  for (const { org_id: orgId } of orgs) {
    const vencidos = await comOrg(orgId, async (t) => {
      const cfg = await configDe(t, orgId);
      const contatos = await t.all(
        `SELECT k.id, k.retencao_ate, k.anonimizado_em,
                GREATEST(k.atualizado_em, (SELECT max(c.ultima_mensagem_em) FROM com_conversas c WHERE c.contato_id = k.id)) AS ultima
           FROM com_contatos k WHERE k.anonimizado_em IS NULL AND ($1::int IS NOT NULL OR k.retencao_ate IS NOT NULL)`,
        [cfg.retencao_dias],
      );
      return contatos.filter((k) => contatoVencido({ ultimaAtividade: k.ultima, retencaoDias: cfg.retencao_dias, retencaoAte: k.retencao_ate, anonimizadoEm: k.anonimizado_em, agora })).map((k) => k.id);
    });
    for (const id of vencidos) await anonimizarContato(orgId, id, { motivo: 'prazo de retenção vencido' });
    if (vencidos.length) total[orgId] = vencidos.length;
  }
  return total;
}
