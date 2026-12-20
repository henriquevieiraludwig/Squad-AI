// Gestor Comercial IA, fase 5.2: motor do follow-up com cadência.
// A cada ciclo (startFollowup) percorre as empresas com follow-up ligado e, em cada conversa aberta, aplica as regras de
// domain/followupComercial.js. Cada passo é reservado numa linha única (conversa, ciclo, passo) antes de virar rascunho
// ou envio: dois servidores, ou o mesmo ciclo rodado duas vezes, não criam lembrete repetido. O ciclo é a última
// mensagem do lead: quando ele responde, a cadência recomeça do primeiro passo na próxima vez que ficar sem resposta.
// O envio passa sempre por enviarMensagem (opt-out, janela de 24 horas, limite por hora).
import { db } from '../db.js';
import { audit } from '../audit.js';
import { comOrg, configDe } from './banco.js';
import { enviarMensagem } from './envio.js';
import { configAgenteDe } from '../../domain/agenteComercial.js';
import { decidirFollowup, followupAutomatico } from '../../domain/followupComercial.js';

const LOTE = 200;

export async function followupDaEmpresa(orgId, agora = new Date()) {
  const plano = await comOrg(orgId, async (t) => {
    const cfg = await configDe(t, orgId);
    const cfgAgente = configAgenteDe(cfg.agente);
    if (!cfgAgente.followup.ativo) return { cfg, cfgAgente, itens: [] };
    const conversas = await t.all(
      `SELECT c.*, ct.nome AS contato_nome, ct.opt_out_em, ct.anonimizado_em,
              (SELECT l.etapa FROM com_leads l WHERE l.contato_id = c.contato_id ORDER BY l.id DESC LIMIT 1) AS etapa,
              (SELECT max(m.criado_em) FROM com_mensagens m WHERE m.conversa_id = c.id AND m.direcao = 'saida' AND m.status = 'enviada') AS ultima_saida_em,
              (SELECT max(m.id) FROM com_mensagens m WHERE m.conversa_id = c.id AND m.direcao = 'entrada') AS ciclo,
              (SELECT max(m.id) FROM com_mensagens m WHERE m.conversa_id = c.id AND m.direcao = 'saida' AND m.status = 'enviada') AS ultima_saida_id,
              EXISTS (SELECT 1 FROM com_mensagens m WHERE m.conversa_id = c.id AND m.status IN ('rascunho', 'pendente')) AS rascunho_pendente
         FROM com_conversas c JOIN com_contatos ct ON ct.id = c.contato_id
        WHERE c.estado = 'aberta' AND c.agente_pausado = false
        ORDER BY c.ultima_mensagem_em LIMIT ${LOTE}`,
    );
    const itens = [];
    for (const c of conversas) {
      const ciclo = c.ciclo || 0;
      const { n } = await t.get('SELECT count(*)::int AS n FROM com_followups WHERE conversa_id = $1 AND ciclo = $2', [c.id, ciclo]);
      const d = decidirFollowup({
        cfg: cfgAgente.followup,
        modo: cfg.modo,
        canalAtivo: c.canal === 'whatsapp' ? cfg.whatsapp_ativo : cfg.email_ativo,
        contato: { nome: c.contato_nome, opt_out_em: c.opt_out_em, anonimizado_em: c.anonimizado_em },
        conversa: c,
        etapa: c.etapa,
        ultimaEntradaEm: c.ultima_entrada_em,
        ultimaSaidaEm: c.ultima_saida_em,
        leadPorUltimo: (c.ciclo || 0) > (c.ultima_saida_id || 0),
        feitos: n,
        rascunhoPendente: c.rascunho_pendente,
        horario: cfgAgente.horario,
        templates: cfg.templates,
        agora,
      });
      if (d.acao === 'criar') itens.push({ conversa: c, ciclo, d });
    }
    return { cfg, cfgAgente, itens };
  });

  const feitos = [];
  for (const { conversa, ciclo, d } of plano.itens) {
    const r = await comOrg(orgId, async (t) => {
      // Reserva o passo. Já reservado (outro servidor, ciclo repetido): não faz nada.
      const reserva = await t.get(
        `INSERT INTO com_followups (org_id, conversa_id, ciclo, passo, forma, status) VALUES ($1, $2, $3, $4, $5, 'reservado')
         ON CONFLICT (org_id, conversa_id, ciclo, passo) DO NOTHING RETURNING id`,
        [orgId, conversa.id, ciclo, d.indice, d.forma],
      );
      if (!reserva) return null;
      const { n } = await t.get(
        "SELECT count(*)::int AS n FROM com_mensagens WHERE conversa_id = $1 AND autor = 'agente' AND meta->>'automatico' = 'true' AND criado_em > now() - interval '24 hours'",
        [conversa.id],
      );
      const auto = followupAutomatico({ modo: plano.cfg.modo, automatico: plano.cfgAgente.automatico, etapa: conversa.etapa, enviadosHoje: n });
      const texto = d.forma === 'modelo' ? `[Modelo ${d.template.nome}] ${d.template.parametros.join(' | ')}`.trim() : d.passo.texto;
      const meta = { followup: { passo: d.indice + 1, de: plano.cfgAgente.followup.passos.length, ciclo }, ...(d.template ? { template: d.template } : {}) };
      const m = await t.get(
        `INSERT INTO com_mensagens (org_id, conversa_id, direcao, autor, provedor, tipo, texto, meta, status)
         VALUES ($1, $2, 'saida', 'agente', $3, $4, $5, $6, 'rascunho') RETURNING id`,
        [orgId, conversa.id, conversa.canal === 'email' ? 'microsoft' : 'whatsapp', d.forma === 'modelo' ? 'template' : conversa.canal === 'email' ? 'email' : 'texto', texto, JSON.stringify(meta)],
      );
      await t.run("UPDATE com_followups SET mensagem_id = $2, status = $3 WHERE id = $1", [reserva.id, m.id, auto ? 'enviando' : 'rascunho']);
      return { reservaId: reserva.id, mensagemId: m.id, auto };
    });
    if (!r) continue;
    let envio = null;
    if (r.auto) {
      envio = await enviarMensagem(orgId, conversa.id, { autor: 'agente', texto: d.forma === 'texto' ? d.passo.texto : '', template: d.template, rascunhoId: r.mensagemId, agora, meta: { automatico: true } });
      await comOrg(orgId, (t) => t.run('UPDATE com_followups SET status = $2, motivo = $3 WHERE id = $1', [r.reservaId, envio.status, envio.motivo || null]));
    }
    await audit({
      orgId,
      actorType: 'sistema',
      action: r.auto ? 'comercial.followup_enviado' : 'comercial.followup_rascunho',
      entity: 'com_mensagem',
      entityId: r.mensagemId,
      after: { conversa: conversa.id, passo: d.indice + 1, forma: d.forma, ...(envio ? { status: envio.status, motivo: envio.motivo || undefined } : {}) },
    });
    feitos.push({ conversaId: conversa.id, mensagemId: r.mensagemId, passo: d.indice + 1, automatico: r.auto, envio: envio?.status || null });
  }
  return feitos;
}

// Todas as empresas com follow-up ligado. A lista vem do banco (dono do servidor); o trabalho de cada empresa roda
// dentro de comOrg, filtrado pelo tenant.
export async function rodarFollowups(agora = new Date()) {
  const orgs = await db.all("SELECT org_id FROM com_config WHERE modo IN ('aprovacao', 'automatico') AND agente->'followup'->>'ativo' = 'true' ORDER BY org_id");
  const resultado = {};
  for (const { org_id: orgId } of orgs) {
    try {
      resultado[orgId] = await followupDaEmpresa(orgId, agora);
    } catch (err) {
      console.error(`[follow-up] empresa ${orgId} falhou:`, err.message);
    }
  }
  return resultado;
}

export function startFollowup(intervalMs = 10 * 60_000) {
  if (process.env.NODE_ENV === 'test') return;
  const rodar = () => rodarFollowups().catch((err) => console.error('[follow-up] falhou', err.message));
  setTimeout(rodar, 90_000).unref();
  setInterval(rodar, intervalMs).unref();
}
