// Gestor Comercial IA, fase 2: caixa (conversas, resposta manual, responsável, notas) e configuração do módulo.
// Tudo dentro de comOrg (isolamento no banco); a empresa vem só da sessão. Papéis pela matriz da EC11:
// leads_ver lê (endereço do contato mascarado), atender opera, leads_configurar configura. O dono tem tudo.
// Modo com aprovação (fase 4) só com a configuração do agente completa; o automático chega na fase 5.
import { db } from '../db.js';
import { requireOrg, can } from '../auth.js';
import { requireArea } from '../escopo.js';
// Responsável e colaborador: só quem tem acesso à área Comercial (dono e superior veem todas).
const naArea = requireArea('comercial', 'registros');
import { h } from './org.js';
import { limparRetencao } from '../../domain/privacidadeComercial.js';
import { audit } from '../audit.js';
import { comOrg, configDe } from '../comercial/banco.js';
import { enviarMensagem, EnvioError } from '../comercial/envio.js';
import { confirmarReuniao, AgendaError } from '../comercial/agenda.js';
import { situacaoAvaliacao } from '../comercial/avaliacaoLiberada.js';
import { getIntegration } from '../connectors/index.js';
import { decrypt } from '../crypto.js';
import { ETAPA_IDS, mascararEndereco } from '../../shared/comercial.js';
import { janelaWhatsApp, limparTemplates, limparTextoEntrada } from '../../domain/comercial.js';
import { configAgenteDe, faltandoConfig } from '../../domain/agenteComercial.js';

const veModulo = (u) => can(u, 'leads_ver') || can(u, 'atender') || can(u, 'leads_configurar');
const exigeVer = (req, res, next) => (veModulo(req.user) ? next() : res.status(403).json({ error: 'Seu perfil não tem acesso ao Comercial IA. Fale com o administrador da empresa.' }));
const idDe = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : null;
};
const ator = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id });
const ESTADOS = ['aberta', 'com_pessoa', 'encerrada'];
const MODOS_LIBERADOS = ['sombra', 'aprovacao', 'automatico'];

// Endereço completo só para quem opera; quem só lê vê mascarado (dado pessoal mínimo).
const endereco = (req, canal, e) => (can(req.user, 'atender') ? e : mascararEndereco(canal, e));

async function nomesDaEquipe(orgId) {
  const rows = await db.all('SELECT id, name FROM users WHERE org_id = $1 AND anonymized_at IS NULL ORDER BY name', [orgId]);
  return rows.map((r) => ({ id: r.id, nome: r.name }));
}

// Situação dos canais da empresa (sem segredo nenhum).
async function canaisDaEmpresa(orgId) {
  const wa = await getIntegration(orgId, 'whatsapp');
  let assinatura = false;
  if (wa) {
    try {
      assinatura = Boolean(decrypt(wa.credentials_enc).appSecret);
    } catch {
      assinatura = false;
    }
  }
  const ms = await getIntegration(orgId, 'microsoft');
  return {
    whatsapp: { conectado: Boolean(wa), conta: wa?.account_label || null, assinatura },
    microsoft: { conectado: Boolean(ms), conta: ms?.account_label || null },
    google: { suportado: false, motivo: 'Ler a caixa do Gmail exige escopo restrito do Google, com auditoria anual de segurança. Use uma caixa do Microsoft 365 por enquanto.' },
  };
}

const configPublica = (c) => ({
  modo: c.modo,
  whatsappAtivo: c.whatsapp_ativo,
  emailAtivo: c.email_ativo,
  emailProvedor: c.email_provedor,
  templates: c.templates || [],
  limiteEnviosHora: c.limite_envios_hora,
  retencaoDias: c.retencao_dias ?? null,
  atualizadoEm: c.atualizado_em,
});

export function registerComercialCaixaRoutes(app) {
  // ---------- Configuração ----------
  app.get('/api/comercial/config', requireOrg(null), exigeVer, naArea, h(async (req, res) => {
    const orgId = req.user.orgId;
    const cfg = await comOrg(orgId, (t) => configDe(t, orgId));
    res.json({ config: configPublica(cfg), canais: await canaisDaEmpresa(orgId), modosLiberados: MODOS_LIBERADOS, avaliacao: situacaoAvaliacao(), automatico: configAgenteDe(cfg.agente).automatico, podeConfigurar: can(req.user, 'leads_configurar') });
  }));

  app.put('/api/comercial/config', requireOrg('leads_configurar'), naArea, h(async (req, res) => {
    const orgId = req.user.orgId;
    const b = req.body || {};
    const mudar = {};
    if (b.modo !== undefined) {
      if (!['sombra', 'aprovacao', 'automatico'].includes(b.modo)) return res.status(400).json({ error: 'Modo desconhecido.' });
      if (b.modo !== 'sombra') {
        const cfg = await comOrg(orgId, (t) => configDe(t, orgId));
        const cfgAgente = configAgenteDe(cfg.agente);
        const falta = faltandoConfig(cfgAgente);
        if (falta.length) return res.status(400).json({ error: `Configure o agente antes de ligá-lo. Falta: ${falta.join(', ')}.` });
        // Automático: limite escrito (etapas e envios por conversa) e avaliação real aprovada do prompt e do modelo atuais.
        if (b.modo === 'automatico') {
          if (!cfgAgente.automatico.etapas.length) return res.status(400).json({ error: 'Escolha em Agente > Agenda e limites as etapas do lead em que o agente pode enviar sozinho.' });
          const av = situacaoAvaliacao();
          if (!av.ok) return res.status(400).json({ error: `O modo automático exige a avaliação com o modelo real aprovada. ${av.motivo}` });
        }
      }
      mudar.modo = b.modo;
    }
    const canais = await canaisDaEmpresa(orgId);
    if (b.whatsappAtivo !== undefined) {
      if (b.whatsappAtivo === true) {
        if (!canais.whatsapp.conectado) return res.status(400).json({ error: 'Conecte primeiro o WhatsApp da empresa em Configurações > Integrações.' });
        if (!canais.whatsapp.assinatura) return res.status(400).json({ error: 'Para o Comercial, informe a chave secreta do app na conexão do WhatsApp: sem ela, mensagens forjadas não podem ser recusadas.' });
      }
      mudar.whatsapp_ativo = b.whatsappAtivo === true;
    }
    if (b.emailProvedor !== undefined) {
      if (b.emailProvedor === 'google') return res.status(400).json({ error: canais.google.motivo });
      if (b.emailProvedor !== null && b.emailProvedor !== 'microsoft') return res.status(400).json({ error: 'Provedor de e-mail desconhecido.' });
      mudar.email_provedor = b.emailProvedor;
    }
    if (b.emailAtivo !== undefined) {
      if (b.emailAtivo === true) {
        const prov = mudar.email_provedor !== undefined ? mudar.email_provedor : (await comOrg(orgId, (t) => configDe(t, orgId))).email_provedor;
        if (prov !== 'microsoft') return res.status(400).json({ error: 'Escolha a caixa do Microsoft 365 para receber e-mails.' });
        if (!canais.microsoft.conectado) return res.status(400).json({ error: 'Conecte primeiro o Microsoft 365 da empresa em Configurações > Integrações.' });
      }
      mudar.email_ativo = b.emailAtivo === true;
    }
    if (b.templates !== undefined) mudar.templates = JSON.stringify(limparTemplates(b.templates));
    if (b.limiteEnviosHora !== undefined) {
      const n = Number(b.limiteEnviosHora);
      if (!Number.isInteger(n) || n < 1 || n > 500) return res.status(400).json({ error: 'O limite de envios por hora vai de 1 a 500.' });
      mudar.limite_envios_hora = n;
    }
    if (b.retencaoDias !== undefined) {
      const r0 = limparRetencao(b.retencaoDias);
      if (!r0.ok) return res.status(400).json({ error: r0.erro });
      mudar.retencao_dias = r0.dias;
    }
    if (!Object.keys(mudar).length) return res.status(400).json({ error: 'Nada para alterar.' });
    const r = await comOrg(orgId, async (t) => {
      const antes = await configDe(t, orgId);
      const sets = Object.keys(mudar).map((k, i) => `${k} = $${i + 2}`);
      // Ao ligar o e-mail, a leitura começa de agora (a caixa antiga não é importada).
      if (mudar.email_ativo === true && !antes.email_ativo) sets.push('email_cursor = now()');
      await t.run(`UPDATE com_config SET ${sets.join(', ')}, atualizado_em = now() WHERE org_id = $1`, [orgId, ...Object.values(mudar)]);
      return { antes: configPublica(antes), depois: configPublica(await configDe(t, orgId)) };
    });
    await audit({ ...ator(req), action: 'comercial.config_alterada', entity: 'com_config', entityId: orgId, before: r.antes, after: r.depois });
    res.json({ config: r.depois });
  }));

  // ---------- Caixa ----------
  app.get('/api/comercial/conversas', requireOrg(null), exigeVer, naArea, h(async (req, res) => {
    const orgId = req.user.orgId;
    const q = req.query;
    const estado = ESTADOS.includes(q.estado) ? q.estado : null;
    const canal = ['whatsapp', 'email'].includes(q.canal) ? q.canal : null;
    const resp = q.responsavel === 'eu' ? req.user.id : q.responsavel === 'ninguem' ? 0 : null;
    const busca = String(q.busca || '').slice(0, 80);
    const like = `%${busca.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await comOrg(orgId, (t) =>
      t.all(
        `SELECT c.id, c.canal, c.estado, c.responsavel_id, c.assunto, c.nao_lidas, c.ultima_mensagem_em, c.ultima_entrada_em,
                k.id AS contato_id, k.nome, k.endereco, k.opt_out_em, l.id AS lead_id, l.etapa,
                (SELECT texto FROM com_mensagens m WHERE m.conversa_id = c.id AND m.status NOT IN ('rascunho', 'descartada') ORDER BY m.id DESC LIMIT 1) AS ultimo_texto,
                (SELECT direcao FROM com_mensagens m WHERE m.conversa_id = c.id AND m.status NOT IN ('rascunho', 'descartada') ORDER BY m.id DESC LIMIT 1) AS ultima_direcao,
                (SELECT COUNT(*)::int FROM com_mensagens m WHERE m.conversa_id = c.id AND m.status = 'rascunho') AS rascunhos
           FROM com_conversas c
           JOIN com_contatos k ON k.id = c.contato_id
           LEFT JOIN LATERAL (SELECT id, etapa FROM com_leads WHERE contato_id = k.id ORDER BY id DESC LIMIT 1) l ON true
          WHERE ($1::text IS NULL OR c.estado = $1) AND ($1::text IS NOT NULL OR c.estado <> 'encerrada')
            AND ($2::text IS NULL OR c.canal = $2)
            AND ($3::int IS NULL OR ($3 = 0 AND c.responsavel_id IS NULL) OR c.responsavel_id = $3)
            AND ($4 = '%%' OR k.nome ILIKE $4 OR k.endereco ILIKE $4 OR c.assunto ILIKE $4)
            AND ($5::boolean IS NOT TRUE OR c.nao_lidas > 0)
            AND ($6::boolean IS NOT TRUE OR EXISTS (SELECT 1 FROM com_mensagens m WHERE m.conversa_id = c.id AND m.status = 'rascunho'))
          ORDER BY c.ultima_mensagem_em DESC LIMIT 200`,
        [estado, canal, resp, like, q.naoLidas === '1' ? true : null, q.rascunhos === '1' ? true : null],
      ),
    );
    res.json({
      conversas: rows.map((r) => ({
        id: r.id,
        canal: r.canal,
        estado: r.estado,
        responsavelId: r.responsavel_id,
        assunto: r.assunto,
        naoLidas: r.nao_lidas,
        rascunhos: r.rascunhos,
        ultimaMensagemEm: r.ultima_mensagem_em,
        janela: r.canal === 'whatsapp' ? janelaWhatsApp(r.ultima_entrada_em) : null,
        contato: { id: r.contato_id, nome: r.nome, endereco: endereco(req, r.canal, r.endereco), optOut: Boolean(r.opt_out_em) },
        lead: r.lead_id ? { id: r.lead_id, etapa: r.etapa } : null,
        ultimo: r.ultimo_texto ? { texto: String(r.ultimo_texto).slice(0, 140), direcao: r.ultima_direcao } : null,
      })),
      equipe: await nomesDaEquipe(orgId),
    });
  }));

  app.get('/api/comercial/conversas/:id', requireOrg(null), exigeVer, naArea, h(async (req, res) => {
    const orgId = req.user.orgId;
    const id = idDe(req.params.id);
    const opera = can(req.user, 'atender');
    const r = id && (await comOrg(orgId, async (t) => {
      const c = await t.get('SELECT * FROM com_conversas WHERE id = $1', [id]);
      if (!c) return null;
      const k = await t.get('SELECT * FROM com_contatos WHERE id = $1', [c.contato_id]);
      const lead = await t.get('SELECT id, etapa, responsavel_id, origem FROM com_leads WHERE contato_id = $1 ORDER BY id DESC LIMIT 1', [k.id]);
      const msgs = await t.all('SELECT id, direcao, autor, autor_user_id, tipo, texto, meta, status, motivo, recebida_em, criado_em FROM com_mensagens WHERE conversa_id = $1 ORDER BY id DESC LIMIT 200', [id]);
      const notas = await t.all('SELECT id, autor_id, texto, criado_em FROM com_notas WHERE conversa_id = $1 ORDER BY id', [id]);
      const cfg = await configDe(t, orgId);
      // Quem opera abriu: zera as não lidas (quem só lê não muda nada).
      if (opera && c.nao_lidas) await t.run('UPDATE com_conversas SET nao_lidas = 0 WHERE id = $1', [id]);
      return { c, k, lead, msgs: msgs.reverse(), notas, cfg };
    }));
    if (!r) return res.status(404).json({ error: 'Conversa não encontrada.' });
    const { c, k, lead, msgs, notas, cfg } = r;
    res.json({
      conversa: { id: c.id, canal: c.canal, estado: c.estado, responsavelId: c.responsavel_id, assunto: c.assunto, criadoEm: c.criado_em, handoff: c.handoff || null, agentePausado: c.agente_pausado, agenteCustoUsd: Number(c.agente_custo_usd) || 0 },
      contato: { id: k.id, nome: k.nome, endereco: endereco(req, c.canal, k.endereco), optOut: Boolean(k.opt_out_em), optOutEm: k.opt_out_em, optInEm: k.opt_in_em, anonimizado: Boolean(k.anonimizado_em) },
      lead: lead ? { id: lead.id, etapa: lead.etapa, origem: lead.origem } : null,
      janela: c.canal === 'whatsapp' ? janelaWhatsApp(c.ultima_entrada_em) : null,
      mensagens: msgs.map((m) => ({
        id: m.id,
        direcao: m.direcao,
        autor: m.autor,
        autorUserId: m.autor_user_id,
        tipo: m.tipo,
        texto: m.texto,
        conteudoOculto: Boolean(m.meta?.conteudoOculto),
        // Resposta do agente: ação, fontes, pedido de revisão e o registro da execução.
        agente: m.autor === 'agente' ? { acao: m.meta?.acao || null, fontes: m.meta?.fontes || [], revisao: Boolean(m.meta?.revisao), execucaoId: m.meta?.execucaoId || null, encerrar: Boolean(m.meta?.encerrar), confirmaOptOut: Boolean(m.meta?.confirmaOptOut), agendamento: m.meta?.agendamento || null, aprovadoPor: m.meta?.aprovadoPor || null, editado: Boolean(m.meta?.editado), automatico: m.meta?.automatico === true, motivoAprovacao: m.meta?.motivoAprovacao || null, followup: m.meta?.followup ? { passo: m.meta.followup.passo, de: m.meta.followup.de } : null, modelo: m.meta?.template?.nome || null } : null,
        status: m.status,
        motivo: m.motivo,
        em: m.recebida_em || m.criado_em,
      })),
      notas: notas.map((n) => ({ id: n.id, autorId: n.autor_id, texto: n.texto, em: n.criado_em })),
      modelos: (cfg.templates || []).filter((t) => t.status === 'APPROVED'),
      modo: cfg.modo,
      podeOperar: opera,
      equipe: await nomesDaEquipe(orgId),
    });
  }));

  // Resposta manual da equipe: passa pelo ponto único de envio (opt-out, janela, limite).
  app.post('/api/comercial/conversas/:id/mensagens', requireOrg('atender'), naArea, h(async (req, res) => {
    const orgId = req.user.orgId;
    const id = idDe(req.params.id);
    if (!id) return res.status(404).json({ error: 'Conversa não encontrada.' });
    const b = req.body || {};
    const template = b.template && typeof b.template === 'object' ? { nome: String(b.template.nome || ''), parametros: Array.isArray(b.template.parametros) ? b.template.parametros.map((p) => String(p ?? '')) : [] } : null;
    const estado = await comOrg(orgId, (t) => t.get('SELECT estado, responsavel_id FROM com_conversas WHERE id = $1', [id]));
    if (!estado) return res.status(404).json({ error: 'Conversa não encontrada.' });
    if (estado.estado === 'encerrada') return res.status(409).json({ error: 'Conversa encerrada. Reabra para responder.' });
    let r;
    try {
      r = await enviarMensagem(orgId, id, { autor: 'pessoa', autorUserId: req.user.id, texto: String(b.texto ?? ''), template });
    } catch (err) {
      if (err instanceof EnvioError) return res.status(err.status).json({ error: err.message });
      throw err;
    }
    // Quem respondeu passa a ser o responsável, se ninguém era.
    // Resposta manual: a conversa passa a estar com uma pessoa (o agente não responde nela) e ganha responsável se não tinha.
    if (r.status === 'enviada') {
      await comOrg(orgId, async (t) => {
        await t.run(
          "UPDATE com_conversas SET responsavel_id = COALESCE(responsavel_id, $2), estado = CASE WHEN estado = 'aberta' THEN 'com_pessoa' ELSE estado END WHERE id = $1",
          [id, req.user.id],
        );
        // A equipe respondeu: rascunho pendente do agente perde a validade.
        await t.run("UPDATE com_mensagens SET status = 'descartada', motivo = 'a equipe respondeu manualmente' WHERE conversa_id = $1 AND status = 'rascunho'", [id]);
      });
    }
    await audit({ ...ator(req), action: `comercial.mensagem_${r.status}`, entity: 'com_mensagem', entityId: r.id, after: { conversa: id, modelo: template?.nome, motivo: r.motivo || undefined } });
    res.status(r.status === 'enviada' ? 201 : 422).json(r.status === 'enviada' ? r : { ...r, error: r.motivo });
  }));

  // Assumir, devolver, encerrar, reabrir e trocar o responsável.
  app.patch('/api/comercial/conversas/:id', requireOrg('atender'), naArea, h(async (req, res) => {
    const orgId = req.user.orgId;
    const id = idDe(req.params.id);
    const b = req.body || {};
    const mudar = {};
    if (b.estado !== undefined) {
      if (!ESTADOS.includes(b.estado)) return res.status(400).json({ error: 'Estado desconhecido.' });
      mudar.estado = b.estado;
    }
    if (b.responsavelId !== undefined) {
      const rid = b.responsavelId === null ? null : idDe(b.responsavelId);
      if (b.responsavelId !== null && !(rid && (await db.get('SELECT 1 FROM users WHERE id = $1 AND org_id = $2', [rid, orgId])))) return res.status(400).json({ error: 'Responsável não encontrado nesta empresa.' });
      mudar.responsavel_id = rid;
    }
    if (b.agentePausado !== undefined) mudar.agente_pausado = b.agentePausado === true;
    if (!Object.keys(mudar).length) return res.status(400).json({ error: 'Nada para alterar.' });
    const r = id && (await comOrg(orgId, async (t) => {
      const antes = await t.get('SELECT estado, responsavel_id, contato_id, canal, agente_pausado FROM com_conversas WHERE id = $1', [id]);
      if (!antes) return null;
      if (mudar.estado && mudar.estado !== 'encerrada' && antes.estado === 'encerrada') {
        const outra = await t.get("SELECT id FROM com_conversas WHERE contato_id = $1 AND canal = $2 AND estado <> 'encerrada' AND id <> $3", [antes.contato_id, antes.canal, id]);
        if (outra) return { conflito: outra.id };
      }
      const sets = Object.keys(mudar).map((k, i) => `${k} = $${i + 2}`);
      // Devolver ao agente (com_pessoa -> aberta) encerra o handoff.
      if (mudar.estado === 'aberta' && antes.estado !== 'aberta') sets.push('handoff = NULL');
      await t.run(`UPDATE com_conversas SET ${sets.join(', ')} WHERE id = $1`, [id, ...Object.values(mudar)]);
      return { antes: { estado: antes.estado, responsavelId: antes.responsavel_id, agentePausado: antes.agente_pausado } };
    }));
    if (!r) return res.status(404).json({ error: 'Conversa não encontrada.' });
    if (r.conflito) return res.status(409).json({ error: 'Este contato já tem outra conversa aberta neste canal.', id: r.conflito });
    await audit({ ...ator(req), action: 'comercial.conversa_atualizada', entity: 'com_conversa', entityId: id, before: r.antes, after: { estado: mudar.estado, responsavelId: mudar.responsavel_id, agentePausado: mudar.agente_pausado } });
    res.json({ ok: true });
  }));

  // Rascunho do agente (modo com aprovação): uma pessoa aprova (pode editar antes) e o envio passa pelas regras de
  // envio (opt-out, janela, limite). Quem aprova fica registrado; o agente nunca aprova a própria resposta.
  app.post('/api/comercial/conversas/:id/rascunhos/:mid/aprovar', requireOrg('atender'), naArea, h(async (req, res) => {
    const orgId = req.user.orgId;
    const id = idDe(req.params.id);
    const mid = idDe(req.params.mid);
    const rasc = id && mid && (await comOrg(orgId, (t) => t.get("SELECT id, texto, meta FROM com_mensagens WHERE id = $1 AND conversa_id = $2 AND autor = 'agente' AND status = 'rascunho'", [mid, id])));
    if (!rasc) return res.status(404).json({ error: 'Rascunho não encontrado ou já tratado.' });
    // Follow-up fora da janela do WhatsApp: sai o modelo aprovado pela Meta gravado no rascunho; o texto não se edita.
    const modelo = rasc.meta?.template?.nome ? rasc.meta.template : null;
    const editado = !modelo && typeof req.body?.texto === 'string' && req.body.texto.trim() !== rasc.texto.trim();
    const texto = editado ? String(req.body.texto) : rasc.texto;
    // Rascunho que marca reunião: a agenda é conferida de novo e o evento criado antes de a mensagem sair. Horário que
    // deixou de estar livre bloqueia a aprovação (409) e nada é enviado ao lead.
    let reuniao = null;
    if (rasc.meta?.agendamento?.horario) {
      try {
        const cfg = await comOrg(orgId, (t) => configDe(t, orgId));
        const org = await db.get('SELECT name FROM organizations WHERE id = $1', [orgId]);
        const r0 = await confirmarReuniao(orgId, { cfgAgente: configAgenteDe(cfg.agente), conversaId: id, mensagemId: mid, agendamento: rasc.meta.agendamento, aprovadoPor: req.user.id, empresaNome: org?.name });
        reuniao = r0.reuniao;
        if (!r0.repetida) await audit({ ...ator(req), action: 'comercial.reuniao_criada', entity: 'com_reuniao', entityId: reuniao.id, after: { conversa: id, rascunho: mid, inicio: reuniao.inicio, fim: reuniao.fim, provedor: reuniao.provedor } });
      } catch (err) {
        if (err instanceof AgendaError) {
          await audit({ ...ator(req), action: 'comercial.reuniao_recusada', entity: 'com_mensagem', entityId: mid, after: { conversa: id, codigo: err.codigo, horario: rasc.meta.agendamento.horario } });
          return res.status(err.status).json({ error: err.message, codigo: err.codigo });
        }
        throw err;
      }
    }
    let r;
    try {
      r = await enviarMensagem(orgId, id, { autor: 'agente', autorUserId: req.user.id, texto: modelo ? '' : texto, template: modelo, rascunhoId: mid, confirmaOptOut: Boolean(rasc.meta?.confirmaOptOut), meta: { aprovadoPor: req.user.id, editado, ...(reuniao ? { reuniaoId: reuniao.id } : {}) } });
    } catch (err) {
      if (err instanceof EnvioError) return res.status(err.status).json({ error: err.message });
      throw err;
    }
    if (r.status === 'enviada') {
      await comOrg(orgId, async (t) => {
        await t.run('UPDATE com_conversas SET responsavel_id = COALESCE(responsavel_id, $2) WHERE id = $1', [id, req.user.id]);
        if (rasc.meta?.encerrar) await t.run("UPDATE com_conversas SET estado = 'encerrada' WHERE id = $1", [id]);
      });
    }
    await audit({ ...ator(req), action: 'comercial.rascunho_aprovado', entity: 'com_mensagem', entityId: mid, before: editado ? { texto: rasc.texto } : null, after: { conversa: id, status: r.status, editado, execucao: rasc.meta?.execucaoId || null, motivo: r.motivo || undefined } });
    const extra = reuniao ? { reuniao: { id: reuniao.id, inicio: reuniao.inicio, fim: reuniao.fim, link: reuniao.link } } : {};
    res.status(r.status === 'enviada' ? 200 : 422).json(r.status === 'enviada' ? { ...r, ...extra } : { ...r, ...extra, error: reuniao ? `A reunião foi criada na agenda, mas a mensagem não saiu: ${r.motivo}` : r.motivo });
  }));

  app.post('/api/comercial/conversas/:id/rascunhos/:mid/descartar', requireOrg('atender'), naArea, h(async (req, res) => {
    const orgId = req.user.orgId;
    const id = idDe(req.params.id);
    const mid = idDe(req.params.mid);
    const motivo = limparTextoEntrada(req.body?.motivo, 300) || 'descartado pela equipe';
    const r = id && mid && (await comOrg(orgId, (t) => t.get("UPDATE com_mensagens SET status = 'descartada', motivo = $3, autor_user_id = $4 WHERE id = $1 AND conversa_id = $2 AND autor = 'agente' AND status = 'rascunho' RETURNING id, meta", [mid, id, motivo, req.user.id])));
    if (!r) return res.status(404).json({ error: 'Rascunho não encontrado ou já tratado.' });
    await audit({ ...ator(req), action: 'comercial.rascunho_descartado', entity: 'com_mensagem', entityId: mid, after: { conversa: id, motivo, execucao: r.meta?.execucaoId || null } });
    res.json({ ok: true });
  }));

  // Registro de uma execução do agente (prompt e versão, modelo, ferramentas, saída bruta, validação, custo).
  app.get('/api/comercial/execucoes/:id', requireOrg(null), exigeVer, naArea, h(async (req, res) => {
    if (!can(req.user, 'atender') && !can(req.user, 'leads_configurar')) return res.status(403).json({ error: 'Só quem opera ou configura o Comercial vê o registro do agente.' });
    const orgId = req.user.orgId;
    const id = idDe(req.params.id);
    const e = id && (await comOrg(orgId, (t) => t.get('SELECT * FROM com_agente_execucoes WHERE id = $1', [id])));
    if (!e) return res.status(404).json({ error: 'Registro não encontrado.' });
    res.json({
      execucao: {
        id: e.id, conversaId: e.conversa_id, mensagemId: e.mensagem_id, prompt: { versao: e.prompt_versao, sha: e.prompt_sha }, modelo: e.modelo,
        chamadas: e.chamadas, bruto: e.bruto, saida: e.saida, validacao: e.validacao, falha: e.falha, decisao: e.decisao, motivo: e.motivo,
        passos: e.passos, uso: e.uso, custoUsd: Number(e.custo_usd), duracaoMs: e.duracao_ms, respostaId: e.resposta_id, em: e.criado_em,
      },
    });
  }));

  // Nota interna: só a equipe vê; nunca vai para o contato.
  app.post('/api/comercial/conversas/:id/notas', requireOrg('atender'), naArea, h(async (req, res) => {
    const orgId = req.user.orgId;
    const id = idDe(req.params.id);
    const texto = limparTextoEntrada(req.body?.texto, 4000);
    if (!texto) return res.status(400).json({ error: 'Escreva a nota.' });
    const r = id && (await comOrg(orgId, async (t) => {
      if (!(await t.get('SELECT 1 FROM com_conversas WHERE id = $1', [id]))) return null;
      return t.get('INSERT INTO com_notas (org_id, conversa_id, autor_id, texto) VALUES ($1, $2, $3, $4) RETURNING id, criado_em', [orgId, id, req.user.id, texto]);
    }));
    if (!r) return res.status(404).json({ error: 'Conversa não encontrada.' });
    res.status(201).json({ id: r.id, em: r.criado_em });
  }));

  // Etapa do lead direto pela conversa (atalho do PATCH /api/comercial/leads/:id).
  app.get('/api/comercial/etapas', requireOrg(null), exigeVer, naArea, (_req, res) => res.json({ etapas: ETAPA_IDS }));
}
