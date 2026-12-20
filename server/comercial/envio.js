// Gestor Comercial IA: ponto único de envio. Toda mensagem que sai para um contato (da pessoa da equipe ou, na
// fase 4, do agente) passa por aqui, e as regras são do código, não do prompt:
//   1. contato anonimizado ou com opt-out: nada sai;
//   2. canal desligado no Comercial: nada sai;
//   3. agente em modo sombra: nada sai;
//   4. WhatsApp fora da janela de 24 horas: só modelo aprovado pela Meta, com as variáveis certas;
//   5. limite de envios por hora da empresa;
//   6. cota do plano: mensagens do agente no mês (fase 5.4).
// A mensagem é gravada antes de sair (pendente) e atualizada depois (enviada ou falhou). Bloqueio também fica gravado,
// com o motivo, para a equipe ver na conversa.
import { comOrg, configDe, registrarUso } from './banco.js';
import { credentialsFor, ConnectorError } from '../connectors/index.js';
import * as whatsapp from '../connectors/whatsapp.js';
import { g as graph } from '../connectors/microsoft.js';
import { janelaWhatsApp, conferirTemplate } from '../../domain/comercial.js';
import { cotaPermite } from '../../domain/privacidadeComercial.js';
import { limitsFor } from '../usage.js';

export class EnvioError extends Error {
  constructor(msg, status = 400) {
    super(msg);
    this.status = status;
  }
}

const MAX = { whatsapp: 4096, email: 20000 };

// Decide se pode sair. Puro sobre os dados lidos (testado via enviarMensagem).
// Exceção única ao opt-out: a frase do agente que confirma o pedido de parar, até 48 horas depois do pedido.
const CONFIRMA_OPT_OUT_MS = 48 * 3600 * 1000;
function bloqueio({ contato, conversa, cfg, autor, texto, template, enviadasNaHora, agora, confirmaOptOut, agenteNoMes = 0, limiteAgenteMes = null }) {
  if (contato.anonimizado_em) return 'Contato anonimizado: não recebe mensagens.';
  const confirmacao = confirmaOptOut && autor === 'agente' && !template && contato.opt_out_em && agora - new Date(contato.opt_out_em) < CONFIRMA_OPT_OUT_MS;
  if (contato.opt_out_em && !confirmacao) return 'O contato pediu para não receber mensagens (opt-out).';
  if (conversa.canal === 'whatsapp' && !cfg.whatsapp_ativo) return 'O WhatsApp está desligado no Comercial.';
  if (conversa.canal === 'email' && !cfg.email_ativo) return 'O e-mail está desligado no Comercial.';
  if (autor === 'agente' && cfg.modo === 'sombra') return 'Modo sombra: o agente não envia mensagens.';
  if (conversa.canal === 'whatsapp') {
    if (template) {
      const c = conferirTemplate(cfg.templates, template.nome, template.parametros || []);
      if (!c.ok) return c.erro;
    } else if (!janelaWhatsApp(conversa.ultima_entrada_em, agora).aberta) {
      return 'Fora da janela de 24 horas do WhatsApp: só um modelo aprovado pela Meta pode ser enviado.';
    }
  } else if (template) return 'Modelo de mensagem só existe no WhatsApp.';
  if (!template && !texto) return 'Mensagem vazia.';
  if (texto.length > MAX[conversa.canal]) return `Mensagem longa demais para o canal (máximo de ${MAX[conversa.canal]} caracteres).`;
  if (enviadasNaHora >= cfg.limite_envios_hora) return `Limite de ${cfg.limite_envios_hora} envios por hora atingido.`;
  // Cota do plano (fase 5.4): mensagens do agente no mês. A equipe continua respondendo; a confirmação de opt-out sai.
  if (autor === 'agente' && !confirmacao && !cotaPermite(agenteNoMes, limiteAgenteMes)) return `Cota do plano atingida: ${limiteAgenteMes} mensagens do agente no mês. A equipe ainda pode responder.`;
  return null;
}

// autor: 'pessoa' | 'agente' | 'sistema'. template: { nome, parametros } (só WhatsApp).
// rascunhoId: envia um rascunho do agente aprovado por uma pessoa (autorUserId = quem aprovou); a linha do rascunho
// vira a mensagem enviada. confirmaOptOut: a confirmação do agente a um pedido de parar (ver bloqueio).
// Devolve { id, status: 'enviada' | 'bloqueada' | 'falhou', motivo }.
export async function enviarMensagem(orgId, conversaId, { autor, autorUserId = null, texto = '', template = null, agora = new Date(), rascunhoId = null, confirmaOptOut = false, meta = {} }) {
  const limpo = String(texto ?? '').replace(/\r\n?/g, '\n').trim();
  const limiteAgenteMes = autor === 'agente' ? (await limitsFor(orgId)).comercialEnviosMes : null;
  const fase1 = await comOrg(orgId, async (t) => {
    const conversa = await t.get('SELECT * FROM com_conversas WHERE id = $1', [conversaId]);
    if (!conversa) return null;
    const contato = await t.get('SELECT * FROM com_contatos WHERE id = $1', [conversa.contato_id]);
    const cfg = await configDe(t, orgId);
    const { n } = await t.get(
      "SELECT COUNT(*)::int AS n FROM com_mensagens WHERE direcao = 'saida' AND status IN ('pendente', 'enviada') AND criado_em > now() - interval '1 hour'",
    );
    const agenteNoMes = autor === 'agente'
      ? (await t.get("SELECT count(*)::int AS n FROM com_mensagens WHERE direcao = 'saida' AND autor = 'agente' AND status IN ('pendente', 'enviada') AND criado_em >= date_trunc('month', now())")).n
      : 0;
    const motivo = bloqueio({ contato, conversa, cfg, autor, texto: limpo, template, enviadasNaHora: n, agora, confirmaOptOut, agenteNoMes, limiteAgenteMes });
    const tpl = template && conversa.canal === 'whatsapp' && !motivo ? conferirTemplate(cfg.templates, template.nome, template.parametros || []).template : null;
    const registro = tpl ? `[Modelo ${tpl.nome}] ${(template.parametros || []).join(' | ')}` : limpo;
    const metaFinal = JSON.stringify({ ...meta, ...(tpl ? { template: tpl.nome } : {}) });
    let m;
    if (rascunhoId) {
      m = await t.get(
        `UPDATE com_mensagens SET texto = $3, status = $4, motivo = $5, autor_user_id = $6, meta = meta || $7::jsonb, criado_em = now()
          WHERE id = $1 AND conversa_id = $2 AND status = 'rascunho' AND autor = 'agente' RETURNING id`,
        [rascunhoId, conversaId, registro.slice(0, 20000), motivo ? 'bloqueada' : 'pendente', motivo, autorUserId, metaFinal],
      );
      if (!m) return { rascunhoTratado: true };
    } else {
      m = await t.get(
        `INSERT INTO com_mensagens (org_id, conversa_id, direcao, autor, autor_user_id, provedor, tipo, texto, meta, status, motivo)
         VALUES ($1, $2, 'saida', $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [orgId, conversaId, autor, autorUserId, conversa.canal === 'email' ? 'microsoft' : 'whatsapp', tpl ? 'template' : conversa.canal === 'email' ? 'email' : 'texto', registro.slice(0, 20000), metaFinal, motivo ? 'bloqueada' : 'pendente', motivo],
      );
    }
    if (!motivo) await t.run('UPDATE com_conversas SET ultima_mensagem_em = now(), nao_lidas = 0 WHERE id = $1', [conversaId]);
    // Para responder no mesmo fio do e-mail: a última mensagem recebida (id do Graph).
    const ultimaEntrada = conversa.canal === 'email' ? await t.get("SELECT meta FROM com_mensagens WHERE conversa_id = $1 AND direcao = 'entrada' ORDER BY id DESC LIMIT 1", [conversaId]) : null;
    return { id: m.id, motivo, conversa, contato, tpl, ultimaEntrada };
  });
  if (!fase1) throw new EnvioError('Conversa não encontrada.', 404);
  if (fase1.rascunhoTratado) throw new EnvioError('Este rascunho já foi aprovado ou descartado.', 409);
  if (fase1.motivo) return { id: fase1.id, status: 'bloqueada', motivo: fase1.motivo };

  let provedorMsgId = null;
  let erro = null;
  try {
    if (fase1.conversa.canal === 'whatsapp') {
      const creds = await credentialsFor(orgId, 'whatsapp');
      provedorMsgId = fase1.tpl
        ? await whatsapp.sendTemplate(creds, fase1.contato.endereco, fase1.tpl.nome, fase1.tpl.idioma, (template.parametros || []).map(whatsapp.templateParam))
        : await whatsapp.send(creds, fase1.contato.endereco, limpo);
    } else {
      const creds = await credentialsFor(orgId, 'microsoft');
      const graphId = fase1.ultimaEntrada?.meta?.graphId;
      if (graphId) {
        await graph(`/me/messages/${encodeURIComponent(graphId)}/reply`, creds.access_token, { method: 'POST', body: { comment: limpo } });
      } else {
        await graph('/me/sendMail', creds.access_token, {
          method: 'POST',
          body: { message: { subject: fase1.conversa.assunto || 'Contato', body: { contentType: 'Text', content: limpo }, toRecipients: [{ emailAddress: { address: fase1.contato.endereco } }] }, saveToSentItems: true },
        });
      }
    }
  } catch (err) {
    erro = err instanceof ConnectorError || err?.message ? String(err.message).slice(0, 500) : 'Falha ao enviar.';
  }
  await comOrg(orgId, async (t) => {
    await t.run('UPDATE com_mensagens SET status = $2, motivo = $3, provedor_msg_id = $4 WHERE id = $1', [fase1.id, erro ? 'falhou' : 'enviada', erro, provedorMsgId ? String(provedorMsgId) : null]);
    if (!erro) await registrarUso(t, orgId, fase1.tpl ? 'modelo_enviado' : 'mensagem_enviada', { referencia: `${fase1.conversa.canal}:${fase1.id}` });
  });
  return erro ? { id: fase1.id, status: 'falhou', motivo: erro } : { id: fase1.id, status: 'enviada', motivo: null };
}
