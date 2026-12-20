// Gestor Comercial IA, fase 5.3: painel de métricas, custo por conversa e exportação. Só contagens do banco da
// própria empresa (comOrg: RLS pelo tenant da sessão); os cálculos são de domain/metricasComercial.js. Cada bloco
// leva a fonte; o painel inteiro leva o período, o filtro e a origem (nativo: registrado pelo próprio PENN).
import { db } from '../db.js';
import { comOrg, configDe } from './banco.js';
import { funil, percentual, mediana, csv } from '../../domain/metricasComercial.js';
import { configAgenteDe, camposPermitidos } from '../../domain/agenteComercial.js';

// Dias do período no horário de Brasília (UTC-3, sem horário de verão desde 2019).
export function limitesDoPeriodo(p) {
  const inicio = new Date(`${p.de}T00:00:00-03:00`);
  const fim = new Date(new Date(`${p.ate}T00:00:00-03:00`).getTime() + 86400000);
  return { inicio, fim };
}

const CANAIS = ['whatsapp', 'email'];
export const canalDoFiltro = (c) => (CANAIS.includes(c) ? c : null);

export async function metricasComercial(orgId, periodo, { canal = null, comCusto = false } = {}) {
  const { inicio, fim } = limitesDoPeriodo(periodo);
  const args = [inicio, fim, canal];
  // $3 nulo = todos os canais.
  return comOrg(orgId, async (t) => {
    const etapas = await t.all(
      `SELECT l.etapa, count(*)::int AS n FROM com_leads l JOIN com_contatos k ON k.id = l.contato_id
        WHERE l.criado_em >= $1 AND l.criado_em < $2 AND ($3::text IS NULL OR k.canal = $3) GROUP BY l.etapa`,
      args,
    );
    const conv = await t.get(
      `SELECT count(*)::int AS novas,
              count(*) FILTER (WHERE estado = 'aberta')::int AS abertas,
              count(*) FILTER (WHERE estado = 'com_pessoa')::int AS com_pessoa,
              count(*) FILTER (WHERE estado = 'encerrada')::int AS encerradas
         FROM com_conversas WHERE criado_em >= $1 AND criado_em < $2 AND ($3::text IS NULL OR canal = $3)`,
      args,
    );
    const msg = await t.get(
      `SELECT count(*) FILTER (WHERE m.direcao = 'entrada')::int AS recebidas,
              count(*) FILTER (WHERE m.direcao = 'saida' AND m.status = 'enviada')::int AS enviadas,
              count(*) FILTER (WHERE m.direcao = 'saida' AND m.status = 'enviada' AND m.autor = 'pessoa')::int AS da_equipe,
              count(*) FILTER (WHERE m.direcao = 'saida' AND m.status = 'enviada' AND m.autor = 'agente' AND m.meta->>'automatico' = 'true')::int AS agente_automatico,
              count(*) FILTER (WHERE m.direcao = 'saida' AND m.status = 'enviada' AND m.autor = 'agente' AND m.meta ? 'aprovadoPor')::int AS agente_aprovado,
              count(*) FILTER (WHERE m.direcao = 'saida' AND m.status = 'enviada' AND m.autor = 'agente' AND m.meta ? 'aprovadoPor' AND m.meta->>'editado' = 'true')::int AS agente_editado,
              count(*) FILTER (WHERE m.direcao = 'saida' AND m.status = 'enviada' AND m.meta ? 'followup')::int AS followups,
              count(*) FILTER (WHERE m.direcao = 'saida' AND m.status = 'descartada' AND m.autor = 'agente')::int AS rascunhos_descartados,
              count(*) FILTER (WHERE m.direcao = 'saida' AND m.status = 'bloqueada')::int AS bloqueadas,
              count(*) FILTER (WHERE m.direcao = 'saida' AND m.status = 'falhou')::int AS falharam
         FROM com_mensagens m JOIN com_conversas c ON c.id = m.conversa_id
        WHERE m.criado_em >= $1 AND m.criado_em < $2 AND ($3::text IS NULL OR c.canal = $3)`,
      args,
    );
    const handoffs = await t.all(
      `SELECT COALESCE(handoff->>'origem', 'agente') AS origem, count(*)::int AS n FROM com_conversas
        WHERE handoff IS NOT NULL AND (handoff->>'em')::timestamptz >= $1 AND (handoff->>'em')::timestamptz < $2 AND ($3::text IS NULL OR canal = $3)
        GROUP BY 1`,
      args,
    );
    const optOuts = await t.get(
      `SELECT count(DISTINCT s.contato_id)::int AS n FROM com_consentimentos s JOIN com_contatos k ON k.id = s.contato_id
        WHERE s.tipo = 'opt_out' AND s.criado_em >= $1 AND s.criado_em < $2 AND ($3::text IS NULL OR k.canal = $3)`,
      args,
    );
    const reunioes = await t.get(
      `SELECT count(*)::int AS n FROM com_reunioes r JOIN com_conversas c ON c.id = r.conversa_id
        WHERE r.status = 'criada' AND r.criado_em >= $1 AND r.criado_em < $2 AND ($3::text IS NULL OR c.canal = $3)`,
      args,
    );
    // Primeira resposta: da primeira mensagem do lead à primeira enviada depois dela, nas conversas novas do período.
    const tempos = await t.all(
      `SELECT EXTRACT(EPOCH FROM (s.em - e.em)) / 60 AS minutos FROM com_conversas c
         JOIN LATERAL (SELECT min(criado_em) AS em FROM com_mensagens WHERE conversa_id = c.id AND direcao = 'entrada') e ON e.em IS NOT NULL
         JOIN LATERAL (SELECT min(criado_em) AS em FROM com_mensagens WHERE conversa_id = c.id AND direcao = 'saida' AND status = 'enviada' AND criado_em >= e.em) s ON s.em IS NOT NULL
        WHERE c.criado_em >= $1 AND c.criado_em < $2 AND ($3::text IS NULL OR c.canal = $3)`,
      args,
    );

    const porEtapa = Object.fromEntries(etapas.map((e) => [e.etapa, e.n]));
    const f = funil(porEtapa);
    const respostasAgente = msg.agente_aprovado + msg.agente_automatico;
    const handoffTotal = handoffs.reduce((s, h) => s + h.n, 0);
    const r = {
      periodo,
      filtro: { canal: canal || 'todos' },
      origem: 'nativo',
      funil: { ...f, reunioesCriadas: reunioes.n, conversaoReuniao: percentual(reunioes.n, f.total), fonte: 'Leads criados no período, pela etapa atual (com_leads); reuniões criadas na agenda no período (com_reunioes).' },
      conversas: { ...conv, fonte: 'Conversas abertas no período (com_conversas), pelo estado atual.' },
      mensagens: {
        ...msg,
        aprovacaoSemEdicao: percentual(msg.agente_aprovado - msg.agente_editado, msg.agente_aprovado + msg.rascunhos_descartados),
        fonte: 'Mensagens gravadas no período (com_mensagens), pelo status e por quem enviou.',
      },
      handoffs: { total: handoffTotal, porOrigem: Object.fromEntries(handoffs.map((h) => [h.origem, h.n])), taxa: percentual(handoffTotal, conv.novas), fonte: 'Passagens para uma pessoa registradas no período (com_conversas.handoff).' },
      optOuts: { total: optOuts.n, fonte: 'Pedidos para não receber mensagens no período (com_consentimentos).' },
      primeiraResposta: { medianaMinutos: mediana(tempos.map((x) => Number(x.minutos))), conversas: tempos.length, fonte: 'Da primeira mensagem do lead à primeira mensagem enviada, nas conversas novas do período.' },
      respostasDoAgente: respostasAgente,
    };
    if (comCusto) {
      const custo = await t.get(
        `SELECT COALESCE(sum(x.custo_usd), 0)::float AS total, count(*)::int AS execucoes, count(DISTINCT x.conversa_id)::int AS conversas,
                count(*) FILTER (WHERE x.decisao = 'handoff')::int AS em_handoff
           FROM com_agente_execucoes x JOIN com_conversas c ON c.id = x.conversa_id
          WHERE x.criado_em >= $1 AND x.criado_em < $2 AND ($3::text IS NULL OR c.canal = $3)`,
        args,
      );
      const top = await t.all(
        `SELECT c.id, c.canal, k.nome, sum(x.custo_usd)::float AS custo, count(*)::int AS execucoes
           FROM com_agente_execucoes x JOIN com_conversas c ON c.id = x.conversa_id JOIN com_contatos k ON k.id = c.contato_id
          WHERE x.criado_em >= $1 AND x.criado_em < $2 AND ($3::text IS NULL OR c.canal = $3)
          GROUP BY c.id, c.canal, k.nome ORDER BY custo DESC, c.id LIMIT 10`,
        args,
      );
      const uso = await t.all(
        `SELECT tipo, sum(quantidade)::int AS n FROM com_usage_events WHERE criado_em >= $1 AND criado_em < $2 AND tipo IN ('mensagem_enviada', 'modelo_enviado') GROUP BY tipo`,
        [inicio, fim],
      );
      const usd = (v) => Math.round(v * 10000) / 10000;
      r.custo = {
        modeloUsd: usd(custo.total),
        execucoes: custo.execucoes,
        conversas: custo.conversas,
        porConversaUsd: custo.conversas ? usd(custo.total / custo.conversas) : null,
        porRespostaUsd: respostasAgente ? usd(custo.total / respostasAgente) : null,
        maisCaras: top.map((x) => ({ conversaId: x.id, canal: x.canal, contato: x.nome || 'Sem nome', custoUsd: usd(x.custo), execucoes: x.execucoes })),
        envios: Object.fromEntries(uso.map((u) => [u.tipo, u.n])),
        fonte: 'Custo do modelo calculado em cada execução do agente (com_agente_execucoes.custo_usd, pela tabela de preços do provedor). A cobrança da Meta por conversa não é informada pela API de envio: aqui só a quantidade de mensagens e modelos enviados (com_usage_events).',
      };
    }
    return r;
  });
}

// Exportação em CSV. Leads: um por linha, com as respostas de qualificação nos campos desta empresa.
export async function exportarComercial(orgId, tipo, periodo, { canal = null } = {}) {
  const { inicio, fim } = limitesDoPeriodo(periodo);
  // Nomes da equipe (tabela da plataforma, fora do RLS do módulo): sempre filtrados pela empresa da sessão.
  const equipe = new Map((await db.all('SELECT id, name FROM users WHERE org_id = $1', [orgId])).map((u) => [u.id, u.name]));
  return comOrg(orgId, async (t) => {
    if (tipo === 'leads') {
      const cfg = await configDe(t, orgId);
      const configurados = camposPermitidos(configAgenteDe(cfg.agente)).filter((c) => c !== 'nome');
      const linhas = await t.all(
        `SELECT l.id, l.criado_em, l.etapa, l.origem, l.qualificacao, k.nome, k.canal, k.endereco, k.opt_out_em, k.anonimizado_em, l.responsavel_id,
                (SELECT COALESCE(sum(x.custo_usd), 0)::float FROM com_agente_execucoes x JOIN com_conversas c ON c.id = x.conversa_id WHERE c.contato_id = k.id) AS custo
           FROM com_leads l JOIN com_contatos k ON k.id = l.contato_id
          WHERE l.criado_em >= $1 AND l.criado_em < $2 AND ($3::text IS NULL OR k.canal = $3) ORDER BY l.id`,
        [inicio, fim, canal],
      );
      // Campos da configuração atual e os que já foram respondidos (pergunta que saiu da configuração não some).
      const campos = [...new Set([...configurados, ...linhas.flatMap((l) => Object.keys(l.qualificacao || {}).filter((k) => /^[a-z0-9_]{1,60}$/.test(k) && k !== 'nome'))])];
      return {
        nome: `leads-${periodo.de}-a-${periodo.ate}.csv`,
        linhas: linhas.length,
        conteudo: csv(
          ['id', 'criado_em', 'etapa', 'nome', 'canal', 'contato', 'origem', 'responsavel', 'opt_out', ...campos, 'custo_agente_usd'],
          linhas.map((l) => [
            l.id,
            new Date(l.criado_em).toISOString(),
            l.etapa,
            l.anonimizado_em ? '(anonimizado)' : l.nome,
            l.canal,
            l.anonimizado_em ? '' : l.endereco,
            l.origem,
            equipe.get(l.responsavel_id) || '',
            l.opt_out_em ? 'sim' : 'não',
            ...campos.map((c) => (l.anonimizado_em ? '' : l.qualificacao?.[c] ?? '')),
            Math.round(l.custo * 10000) / 10000,
          ]),
        ),
      };
    }
    const linhas = await t.all(
      `SELECT c.id, c.criado_em, c.canal, c.estado, c.handoff, c.agente_custo_usd::float AS custo, k.nome, k.anonimizado_em,
              (SELECT count(*)::int FROM com_mensagens m WHERE m.conversa_id = c.id AND m.direcao = 'entrada') AS recebidas,
              (SELECT count(*)::int FROM com_mensagens m WHERE m.conversa_id = c.id AND m.direcao = 'saida' AND m.status = 'enviada') AS enviadas,
              (SELECT count(*)::int FROM com_agente_execucoes x WHERE x.conversa_id = c.id) AS execucoes,
              (SELECT min(r.inicio) FROM com_reunioes r WHERE r.conversa_id = c.id AND r.status = 'criada') AS reuniao
         FROM com_conversas c JOIN com_contatos k ON k.id = c.contato_id
        WHERE c.criado_em >= $1 AND c.criado_em < $2 AND ($3::text IS NULL OR c.canal = $3) ORDER BY c.id`,
      [inicio, fim, canal],
    );
    return {
      nome: `conversas-${periodo.de}-a-${periodo.ate}.csv`,
      linhas: linhas.length,
      conteudo: csv(
        ['id', 'criada_em', 'canal', 'estado', 'contato', 'recebidas', 'enviadas', 'execucoes_agente', 'custo_agente_usd', 'handoff_motivo', 'reuniao'],
        linhas.map((c) => [
          c.id,
          new Date(c.criado_em).toISOString(),
          c.canal,
          c.estado,
          c.anonimizado_em ? '(anonimizado)' : c.nome,
          c.recebidas,
          c.enviadas,
          c.execucoes,
          Math.round(c.custo * 10000) / 10000,
          c.handoff?.motivo || '',
          c.reuniao ? new Date(c.reuniao).toISOString() : '',
        ]),
      ),
    };
  });
}
