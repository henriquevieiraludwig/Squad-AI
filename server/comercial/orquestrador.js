// Gestor Comercial IA, fase 4.3: orquestrador, o ciclo por mensagem do lead (provisório: a especificação técnica
// detalhada não chegou; está documentado no README do módulo).
//   1. Reivindica a mensagem (só uma vez: reenvio e job repetido não duplicam nada).
//   2. Regras antes do modelo, no código: modo, configuração, opt-out, canal, handoff ativo, pausa, mensagem mais nova.
//   3. Trava a conversa (um turno por vez).
//   4. Monta as variáveis do prompt e roda o turno do agente (limites de passos e custo).
//   5. Decide: resposta vira rascunho (modo com aprovação); falha ou violação vira handoff sem mensagem ao lead.
//      Modo automático (fase 5): o rascunho sai sozinho só quando envioAutomatico() permite; senão espera aprovação.
//   6. Aplica handoff (estado, resumo em nota, aviso por e-mail), opt-out e horários ofertados.
//   7. Grava o registro da execução e uma entrada de auditoria por resposta.
import { db } from '../db.js';
import { comOrg, configDe, registrarUso } from './banco.js';
import { executarTurno } from './agente.js';
import { audit } from '../audit.js';
import { enqueue } from '../jobs.js';
import { janelaWhatsApp } from '../../domain/comercial.js';
import { configAgenteDe, faltandoConfig, variaveisDaConfig, motivoSemAgente, decidirResposta, resumoDaConversa, envioAutomatico } from '../../domain/agenteComercial.js';
import { situacaoAvaliacao } from './avaliacaoLiberada.js';
import { limitsFor } from '../usage.js';
import { cotaPermite } from '../../domain/privacidadeComercial.js';
import { enviarMensagem } from './envio.js';

const TRAVA_MS = 3 * 60 * 1000;

export async function processarMensagem(orgId, mensagemId) {
  const limites = await limitsFor(orgId);
  // 1 e 2: reivindica e confere as regras numa transação só.
  const pre = await comOrg(orgId, async (t) => {
    const m = await t.get("SELECT id, conversa_id FROM com_mensagens WHERE id = $1 AND status = 'recebida' AND direcao = 'entrada'", [mensagemId]);
    if (!m) return null;
    const cfg = await configDe(t, orgId);
    const cfgAgente = configAgenteDe(cfg.agente);
    const conversa = await t.get('SELECT * FROM com_conversas WHERE id = $1', [m.conversa_id]);
    const contato = await t.get('SELECT id, nome, opt_out_em, anonimizado_em FROM com_contatos WHERE id = $1', [conversa.contato_id]);
    const maisNova = await t.get("SELECT 1 FROM com_mensagens WHERE conversa_id = $1 AND direcao = 'entrada' AND id > $2 AND status = 'recebida'", [m.conversa_id, mensagemId]);
    const motivo = motivoSemAgente({
      modo: cfg.modo,
      configFaltando: faltandoConfig(cfgAgente),
      contato,
      conversa,
      canalAtivo: conversa.canal === 'whatsapp' ? cfg.whatsapp_ativo : cfg.email_ativo,
      haMaisNova: Boolean(maisNova),
    });
    if (motivo) {
      await t.run("UPDATE com_mensagens SET status = 'processada', motivo = $2 WHERE id = $1", [mensagemId, motivo]);
      return { motivo };
    }
    // Cota do plano (fase 5.4): respostas do agente no mês. Esgotada, o modelo não é chamado e a conversa vai para
    // uma pessoa, com o motivo; nada sai para o lead.
    const { n: execucoesMes } = await t.get("SELECT count(*)::int AS n FROM com_agente_execucoes WHERE criado_em >= date_trunc('month', now())");
    if (!cotaPermite(execucoesMes, limites.comercialRespostasMes)) {
      const handoff = { motivo: `Cota do plano atingida: ${limites.comercialRespostasMes} respostas do agente no mês.`, resumo: null, origem: 'sistema', em: new Date().toISOString() };
      await t.run("UPDATE com_mensagens SET status = 'processada', motivo = 'cota do plano do Comercial atingida' WHERE id = $1", [mensagemId]);
      await t.run("UPDATE com_conversas SET estado = 'com_pessoa', handoff = $2 WHERE id = $1", [conversa.id, JSON.stringify(handoff)]);
      await t.run("UPDATE com_leads SET etapa = 'com_pessoa', atualizado_em = now() WHERE contato_id = $1 AND etapa NOT IN ('reuniao_agendada', 'descartado', 'encerrado')", [contato.id]);
      return { motivo: 'cota do plano do Comercial atingida', cota: { conversaId: conversa.id, handoff, notificar: cfgAgente.handoffNotificar } };
    }
    // 3: trava a conversa. Ocupada: a mensagem volta para a fila daqui a pouco.
    const trava = await t.get('UPDATE com_conversas SET processando_ate = $2 WHERE id = $1 AND (processando_ate IS NULL OR processando_ate < now()) RETURNING id', [conversa.id, new Date(Date.now() + TRAVA_MS)]);
    if (!trava) return { ocupada: true };
    await t.run("UPDATE com_mensagens SET status = 'processada', motivo = 'agente' WHERE id = $1", [mensagemId]);
    // Rascunho anterior ainda não aprovado perde a validade: o lead escreveu de novo.
    await t.run("UPDATE com_mensagens SET status = 'descartada', motivo = 'o lead escreveu de novo antes da aprovação' WHERE conversa_id = $1 AND status = 'rascunho'", [conversa.id]);
    const historico = await t.all("SELECT autor, texto, direcao, status FROM com_mensagens WHERE conversa_id = $1 AND status NOT IN ('rascunho', 'descartada', 'bloqueada', 'falhou') ORDER BY id DESC LIMIT 40", [conversa.id]);
    const lead = await t.get('SELECT id, etapa, qualificacao FROM com_leads WHERE contato_id = $1 ORDER BY id DESC LIMIT 1', [contato.id]);
    return { cfg, cfgAgente, conversa, contato, lead, historico: historico.reverse() };
  });
  if (!pre) return { processada: false };
  if (pre.cota) {
    await audit({ orgId, actorType: 'sistema', actorLabel: 'PENN App', action: 'comercial.cota_atingida', entity: 'com_conversa', entityId: pre.cota.conversaId, after: { cota: 'comercialRespostasMes', limite: limites.comercialRespostasMes } });
    await enqueue('comercial_aviso_handoff', { orgId, conversaId: pre.cota.conversaId, motivo: pre.cota.handoff.motivo, notificar: pre.cota.notificar });
  }
  if (pre.motivo) return { processada: true, motivo: pre.motivo };
  if (pre.ocupada) {
    await enqueue('comercial_mensagem', { orgId, mensagemId }, { delayMs: 20000 });
    return { processada: false, ocupada: true };
  }

  const { cfg, cfgAgente, conversa, contato, lead, historico } = pre;
  try {
    // 4: mensagem do lead = o que ele escreveu desde a última saída (várias mensagens seguidas viram uma).
    const ultimaSaida = historico.map((m) => m.direcao).lastIndexOf('saida');
    const novas = historico.slice(ultimaSaida + 1).filter((m) => m.direcao === 'entrada');
    const anteriores = historico.slice(0, ultimaSaida + 1);
    const org = await db.get('SELECT name FROM organizations WHERE id = $1', [orgId]);
    const variaveis = {
      ...variaveisDaConfig(cfgAgente),
      empresa_nome: org?.name || 'a empresa',
      canal: conversa.canal === 'whatsapp' ? 'WhatsApp' : 'e-mail',
      janela_aberta: conversa.canal === 'whatsapp' ? (janelaWhatsApp(conversa.ultima_entrada_em).aberta ? 'sim' : 'não') : 'não se aplica',
      estado_conversa: anteriores.some((m) => m.direcao === 'saida') ? 'em andamento' : 'primeira mensagem',
      dados_do_lead: JSON.stringify({ nome: contato.nome || '', etapa: lead?.etapa || 'novo', ...(lead?.qualificacao || {}) }),
      resumo_conversa: resumoDaConversa(anteriores),
    };
    const inicio = Date.now();
    const reg = await executarTurno({
      orgId,
      conversaId: conversa.id,
      contatoId: contato.id,
      canal: conversa.canal,
      cfgAgente,
      variaveis,
      mensagemLead: novas.map((m) => m.texto).join('\n').slice(-8000) || '(mensagem sem texto)',
      custoAnteriorUsd: Number(conversa.agente_custo_usd) || 0,
      horariosOfertados: conversa.horarios_ofertados || [],
    });
    const duracao = Date.now() - inicio;
    // 5: decisão.
    const d = decidirResposta(reg);
    return await aplicar(orgId, { conversa, contato, lead, mensagemId, reg, d, duracao, cfgAgente, modo: cfg.modo });
  } finally {
    await comOrg(orgId, (t) => t.run('UPDATE com_conversas SET processando_ate = NULL WHERE id = $1', [conversa.id]));
  }
}

async function aplicar(orgId, { conversa, contato, lead, mensagemId, reg, d, duracao, cfgAgente, modo }) {
  const meta = { acao: d.acao, fontes: d.fontes || [], revisao: Boolean(d.revisao), confianca: d.confianca || null };
  let auto = { automatico: false, motivo: null };
  const r = await comOrg(orgId, async (t) => {
    let respostaId = null;
    if (d.mensagem && modo === 'automatico') {
      const h = await t.get(
        "SELECT COUNT(*)::int AS n FROM com_mensagens WHERE conversa_id = $1 AND autor = 'agente' AND status IN ('enviada', 'pendente') AND meta->>'automatico' = 'true' AND criado_em > now() - interval '24 hours'",
        [conversa.id],
      );
      auto = envioAutomatico({ modo, avaliacaoOk: situacaoAvaliacao().ok, automatico: cfgAgente.automatico, etapa: lead?.etapa, enviadosHoje: h.n, d, agendou: Boolean(reg.estado.agendamento) });
      if (!auto.automatico) meta.motivoAprovacao = auto.motivo;
    }
    if (d.mensagem) {
      // Modo com aprovação: a resposta do agente é um rascunho; uma pessoa aprova e o envio passa pelas regras de envio.
      const extra = { ...meta, ...(d.optOut ? { confirmaOptOut: true } : {}), ...(d.encerrar ? { encerrar: true } : {}), ...(reg.estado.agendamento ? { agendamento: reg.estado.agendamento } : {}) };
      const m = await t.get(
        `INSERT INTO com_mensagens (org_id, conversa_id, direcao, autor, provedor, tipo, texto, meta, status)
         VALUES ($1, $2, 'saida', 'agente', $3, $4, $5, $6, 'rascunho') RETURNING id`,
        [orgId, conversa.id, conversa.canal === 'email' ? 'microsoft' : 'whatsapp', conversa.canal === 'email' ? 'email' : 'texto', d.mensagem.slice(0, 20000), JSON.stringify(extra)],
      );
      respostaId = m.id;
    }
    // Opt-out reconhecido pelo agente vale na hora (a confirmação é a única mensagem que ainda pode sair).
    if (d.optOut && !contato.opt_out_em) {
      await t.run('UPDATE com_contatos SET opt_out_em = now(), atualizado_em = now() WHERE id = $1', [contato.id]);
      await t.run("INSERT INTO com_consentimentos (org_id, contato_id, tipo, origem) VALUES ($1, $2, 'opt_out', 'pedido do contato (reconhecido pelo agente)')", [orgId, contato.id]);
    }
    let handoff = null;
    if (d.decisao === 'handoff') {
      handoff = {
        motivo: d.motivo || 'Pedido de handoff',
        resumo: reg.estado.handoff?.resumo || null,
        origem: reg.falha || !reg.validacao?.ok ? 'sistema' : 'agente',
        em: new Date().toISOString(),
      };
      await t.run("UPDATE com_conversas SET estado = 'com_pessoa', handoff = $2 WHERE id = $1", [conversa.id, JSON.stringify(handoff)]);
      await t.run("UPDATE com_leads SET etapa = 'com_pessoa', atualizado_em = now() WHERE contato_id = $1 AND etapa NOT IN ('reuniao_agendada', 'descartado', 'encerrado')", [contato.id]);
      const nota = [`Agente passou a conversa para a equipe. Motivo: ${handoff.motivo}`, handoff.resumo ? `Resumo:\n${handoff.resumo}` : 'Sem resumo do agente (falha ou resposta barrada).'].join('\n');
      await t.run('INSERT INTO com_notas (org_id, conversa_id, autor_id, texto) VALUES ($1, $2, NULL, $3)', [orgId, conversa.id, nota.slice(0, 4000)]);
    }
    if (reg.estado.horariosNovos) await t.run('UPDATE com_conversas SET horarios_ofertados = $2 WHERE id = $1', [conversa.id, JSON.stringify(reg.estado.horariosNovos)]);
    if (reg.custoUsd) {
      await t.run('UPDATE com_conversas SET agente_custo_usd = agente_custo_usd + $2 WHERE id = $1', [conversa.id, reg.custoUsd]);
      await registrarUso(t, orgId, 'modelo', { quantidade: reg.uso.entrada + reg.uso.saida, custoMicros: Math.round(reg.custoUsd * 1e6), referencia: `conversa:${conversa.id}` });
    }
    const exec = await t.get(
      `INSERT INTO com_agente_execucoes (org_id, conversa_id, mensagem_id, prompt_versao, prompt_sha, modelo, chamadas, bruto, saida, validacao, falha, decisao, motivo, passos, uso, custo_usd, duracao_ms, resposta_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`,
      [
        orgId,
        conversa.id,
        mensagemId,
        reg.prompt.versao,
        reg.prompt.sha,
        reg.modelo,
        JSON.stringify(reg.chamadas),
        reg.bruto,
        reg.validacao?.saida ? JSON.stringify(reg.validacao.saida) : null,
        reg.validacao ? JSON.stringify({ ok: reg.validacao.ok, violacoes: reg.validacao.violacoes }) : null,
        reg.falha ? JSON.stringify(reg.falha) : null,
        d.decisao === 'resposta' ? 'rascunho' : d.decisao,
        d.motivo,
        reg.passos,
        JSON.stringify({ ...reg.uso, buscas: reg.estado.buscas }),
        reg.custoUsd,
        duracao,
        respostaId,
      ],
    );
    if (respostaId) await t.run("UPDATE com_mensagens SET meta = meta || jsonb_build_object('execucaoId', $2::int) WHERE id = $1", [respostaId, exec.id]);
    if (handoff) {
      handoff.execucaoId = exec.id;
      await t.run('UPDATE com_conversas SET handoff = $2 WHERE id = $1', [conversa.id, JSON.stringify(handoff)]);
    }
    return { execucaoId: exec.id, respostaId, handoff };
  });

  await audit({
    orgId,
    actorType: 'agente',
    actorLabel: 'Gestor Comercial IA',
    action: 'comercial.agente_resposta',
    entity: 'com_conversa',
    entityId: conversa.id,
    after: {
      execucao: r.execucaoId,
      decisao: d.decisao,
      acao: d.acao,
      rascunho: r.respostaId,
      prompt: reg.prompt.versao,
      modelo: reg.modelo,
      ferramentas: reg.chamadas.map((c) => c.ferramenta),
      violacoes: (reg.validacao?.violacoes || []).map((v) => v.codigo),
      falha: reg.falha?.tipo || null,
      revisao: Boolean(d.revisao),
      custoUsd: Number(reg.custoUsd.toFixed(6)),
    },
  });
  if (r.handoff) await enqueue('comercial_aviso_handoff', { orgId, conversaId: conversa.id, motivo: r.handoff.motivo, notificar: cfgAgente.handoffNotificar });
  // Modo automático: o rascunho sai pelo mesmo ponto único de envio (opt-out, janela, limite por hora). O que o envio
  // recusar fica registrado na mensagem, como numa aprovação humana.
  let envio = null;
  if (auto.automatico && r.respostaId) {
    envio = await enviarMensagem(orgId, conversa.id, { autor: 'agente', texto: d.mensagem, rascunhoId: r.respostaId, confirmaOptOut: Boolean(d.optOut), meta: { automatico: true } });
    if (envio.status === 'enviada' && d.encerrar) await comOrg(orgId, (t) => t.run("UPDATE com_conversas SET estado = 'encerrada' WHERE id = $1", [conversa.id]));
    await audit({ orgId, actorType: 'agente', actorLabel: 'Gestor Comercial IA', action: 'comercial.envio_automatico', entity: 'com_mensagem', entityId: r.respostaId, after: { conversa: conversa.id, execucao: r.execucaoId, status: envio.status, motivo: envio.motivo || undefined } });
  }
  return { processada: true, decisao: d.decisao, execucaoId: r.execucaoId, rascunhoId: r.respostaId, automatico: Boolean(envio), envio: envio?.status || null };
}

// Aviso de handoff por e-mail: quem a empresa escolheu; senão o responsável da conversa; senão dono e superiores.
// O e-mail leva só o motivo e o link (nada do contato).
export async function avisarHandoff({ orgId, conversaId, motivo, notificar = [] }) {
  const conversa = await comOrg(orgId, (t) => t.get('SELECT responsavel_id FROM com_conversas WHERE id = $1', [conversaId]));
  if (!conversa) return;
  const org = await db.get('SELECT name, partner_id FROM organizations WHERE id = $1', [orgId]);
  const base = 'SELECT email FROM users WHERE org_id = $1 AND email_verified_at IS NOT NULL AND anonymized_at IS NULL';
  let pessoas = notificar.length ? await db.all(`${base} AND id = ANY($2::int[])`, [orgId, notificar]) : [];
  if (!pessoas.length && conversa.responsavel_id) pessoas = await db.all(`${base} AND id = $2`, [orgId, conversa.responsavel_id]);
  if (!pessoas.length) pessoas = await db.all(`${base} AND role IN ('owner', 'superior')`, [orgId]);
  for (const p of pessoas) await enqueue('email', { partnerId: org.partner_id, to: p.email, template: 'comercial_handoff', args: [{ orgName: org.name, motivo: String(motivo || '').slice(0, 200), conversaId }] });
}
