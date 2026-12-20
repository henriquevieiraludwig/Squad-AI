// Gestor Comercial IA: entrada de mensagens (WhatsApp e e-mail). Grava primeiro, enfileira depois.
// A chave única (org_id, provedor, provedor_msg_id) faz o reenvio do provedor não duplicar nada: a segunda gravação
// não acontece e nada é enfileirado. O texto recebido é dado não confiável: só é limpo e guardado, nunca executado.
import { comOrg, configDe, registrarUso } from './banco.js';
import { enqueue } from '../jobs.js';
import { audit } from '../audit.js';
import { normalizarEndereco, mascararEndereco, limparNome } from '../../shared/comercial.js';
import { limparTextoEntrada, pedeOptOut } from '../../domain/comercial.js';

// O Comercial está recebendo por este canal nesta empresa?
export async function canalAtivo(orgId, canal) {
  const cfg = await comOrg(orgId, (t) => configDe(t, orgId));
  return canal === 'whatsapp' ? cfg.whatsapp_ativo : canal === 'email' ? cfg.email_ativo : false;
}

// entrada: { canal, provedor, msgId, endereco, nome, texto, tipo, recebidaEm, assunto?, fio?, meta? }
// Devolve { duplicada } ou { mensagemId, conversaId, contatoId, optOut }.
export async function registrarEntrada(orgId, e) {
  const endereco = normalizarEndereco(e.canal, e.endereco);
  if (!endereco) return { ignorada: 'endereço inválido' };
  const msgId = String(e.msgId || '').slice(0, 300);
  if (!msgId) return { ignorada: 'sem id do provedor' };
  const texto = limparTextoEntrada(e.texto);
  const quando = e.recebidaEm instanceof Date && !Number.isNaN(e.recebidaEm.getTime()) ? e.recebidaEm : new Date();
  const optOut = e.tipo !== 'midia' && pedeOptOut(texto);

  const r = await comOrg(orgId, async (t) => {
    await t.run('INSERT INTO com_contatos (org_id, canal, endereco, nome) VALUES ($1, $2, $3, $4) ON CONFLICT (org_id, canal, endereco) DO NOTHING', [orgId, e.canal, endereco, limparNome(e.nome)]);
    const contato = await t.get('SELECT id, opt_out_em, nome FROM com_contatos WHERE canal = $1 AND endereco = $2', [e.canal, endereco]);
    if (!contato.nome && e.nome) await t.run('UPDATE com_contatos SET nome = $2, atualizado_em = now() WHERE id = $1', [contato.id, limparNome(e.nome)]);

    await t.run(
      `INSERT INTO com_conversas (org_id, contato_id, canal, assunto, fio_externo) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (org_id, contato_id, canal) WHERE estado <> 'encerrada' DO NOTHING`,
      [orgId, contato.id, e.canal, String(e.assunto || '').slice(0, 200), e.fio ? String(e.fio).slice(0, 300) : null],
    );
    const conversa = await t.get("SELECT id FROM com_conversas WHERE contato_id = $1 AND canal = $2 AND estado <> 'encerrada'", [contato.id, e.canal]);

    const m = await t.get(
      `INSERT INTO com_mensagens (org_id, conversa_id, direcao, autor, provedor, provedor_msg_id, tipo, texto, meta, status, motivo, recebida_em)
       VALUES ($1, $2, 'entrada', 'contato', $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (org_id, provedor, provedor_msg_id) WHERE provedor_msg_id IS NOT NULL DO NOTHING
       RETURNING id`,
      [orgId, conversa.id, e.provedor, msgId, e.tipo === 'midia' ? 'midia' : e.canal === 'email' ? 'email' : 'texto', texto, JSON.stringify(e.meta || {}), optOut ? 'processada' : 'recebida', optOut ? 'pedido de opt-out' : null, quando],
    );
    if (!m) return { duplicada: true };

    await t.run(
      `UPDATE com_conversas SET ultima_entrada_em = GREATEST(COALESCE(ultima_entrada_em, $2), $2),
              ultima_mensagem_em = GREATEST(ultima_mensagem_em, $2), nao_lidas = nao_lidas + 1 WHERE id = $1`,
      [conversa.id, quando],
    );
    // Primeiro contato: abre um lead.
    const lead = await t.get('SELECT id FROM com_leads WHERE contato_id = $1 LIMIT 1', [contato.id]);
    if (!lead) await t.run('INSERT INTO com_leads (org_id, contato_id, origem) VALUES ($1, $2, $3)', [orgId, contato.id, e.canal === 'email' ? 'e-mail recebido' : 'WhatsApp recebido']);

    let novoOptOut = false;
    if (optOut && !contato.opt_out_em) {
      await t.run('UPDATE com_contatos SET opt_out_em = now(), atualizado_em = now() WHERE id = $1', [contato.id]);
      await t.run("INSERT INTO com_consentimentos (org_id, contato_id, tipo, origem) VALUES ($1, $2, 'opt_out', $3)", [orgId, contato.id, `pedido do contato (${e.canal})`]);
      novoOptOut = true;
    }
    await registrarUso(t, orgId, 'mensagem_recebida', { referencia: `${e.canal}:${m.id}` });
    return { mensagemId: m.id, conversaId: conversa.id, contatoId: contato.id, optOut: novoOptOut };
  });

  if (r.duplicada) return r;
  if (r.optOut) {
    await audit({ orgId, actorType: 'sistema', actorId: null, action: 'comercial.opt_out', entity: 'com_contato', entityId: r.contatoId, after: { origem: `pedido do contato (${e.canal})`, endereco: mascararEndereco(e.canal, endereco) } });
  } else {
    // Só depois de gravado: o processamento (modo sombra hoje; o agente na fase 4) roda na fila.
    await enqueue('comercial_mensagem', { orgId, mensagemId: r.mensagemId });
  }
  return r;
}

// Processa uma mensagem recebida. Idempotente: só age sobre mensagem ainda 'recebida'.
// Até a fase 4 o agente não responde: em qualquer modo a mensagem fica registrada para a equipe (modo sombra).
export async function processarMensagem(orgId, mensagemId) {
  return comOrg(orgId, async (t) => {
    const cfg = await configDe(t, orgId);
    const m = await t.get(
      `UPDATE com_mensagens SET status = 'processada', motivo = $2
        WHERE id = $1 AND status = 'recebida' AND direcao = 'entrada' RETURNING id, conversa_id`,
      [mensagemId, cfg.modo === 'sombra' ? 'modo sombra' : 'agente ainda não disponível'],
    );
    return { processada: Boolean(m) };
  });
}

// Falha de entrega avisada pela Meta depois do envio.
export async function marcarFalhaEnvio(orgId, provedor, provedorMsgId, motivo) {
  if (!provedorMsgId) return;
  await comOrg(orgId, (t) =>
    t.run("UPDATE com_mensagens SET status = 'falhou', motivo = $3 WHERE provedor = $1 AND provedor_msg_id = $2 AND direcao = 'saida'", [provedor, provedorMsgId, String(motivo || '').slice(0, 500)]),
  );
}
