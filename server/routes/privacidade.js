// Privacidade e documentos legais (auditoria de 19/12/2026, itens 11 a 21 e 26).
// - Documentos e identificação do fornecedor (públicos).
// - Aceite de nova versão dos termos e da política.
// - Consentimento de cookies com registro auditável (só INSERT).
// - Pedidos do titular: dentro da empresa (a pessoa pede, o dono responde) e pelo site (qualquer pessoa; a EC11 responde).
// - Execução da exclusão de uma empresa pela EC11, com a trilha de auditoria preservada.
import { db } from '../db.js';
import { requireAuth, requireOrg, rateLimit, falta2faAdmin, sha256 } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { sendEmail } from '../email.js';
import { DOCUMENTOS, ACEITE_OBRIGATORIO, COOKIES, PEDIDOS_TITULAR, PRAZO_TITULAR_DIAS } from '../../shared/legal.js';
import { RETENCAO } from '../../shared/retencao.js';
import { SUBOPERADORES } from '../../shared/suboperadores.js';
import { fornecedor, registrarAceite, aceitesPendentes, prova } from '../legal.js';
import { eventoSeguranca } from '../security.js';

const HORA = 3_600_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const limpar = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const prazo = () => new Date(Date.now() + PRAZO_TITULAR_DIAS * 86_400_000);
const ator = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });

function requirePlataforma(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sua sessão expirou. Entre novamente.' });
  if (!req.user.isPlatformAdmin) return res.status(403).json({ error: 'Esta área é da equipe da plataforma.' });
  if (falta2faAdmin(req, res)) return;
  next();
}

export function registerPrivacidadeRoutes(app) {
  // ---------- Documentos e fornecedor (públicos) ----------
  app.get('/api/legal', (req, res) => {
    res.json({ documentos: DOCUMENTOS, aceiteObrigatorio: ACEITE_OBRIGATORIO, fornecedor: fornecedor(), cookies: COOKIES, pedidosTitular: PEDIDOS_TITULAR, prazoTitularDias: PRAZO_TITULAR_DIAS, retencao: RETENCAO, suboperadores: SUBOPERADORES });
  });

  // ---------- Aceite de nova versão ----------
  app.get('/api/legal/pendentes', requireAuth, h(async (req, res) => {
    res.json({ pendentes: await aceitesPendentes(req.user.id) });
  }));

  app.post('/api/legal/aceitar', requireAuth, h(async (req, res) => {
    const pedidos = Array.isArray(req.body?.documentos) ? req.body.documentos : [];
    const docs = pedidos.filter((d) => ACEITE_OBRIGATORIO.includes(d));
    if (!docs.length) return res.status(400).json({ error: 'Informe os documentos aceitos.' });
    await registrarAceite(db, req, { userId: req.user.id, orgId: req.user.orgId, partnerId: req.user.partnerId, email: req.user.email, documentos: docs, contexto: 'nova_versao' });
    if (req.user.orgId) await audit({ ...ator(req), action: `aceitou ${docs.map((d) => `${DOCUMENTOS[d].titulo} (versão ${DOCUMENTOS[d].versao})`).join(' e ')}`, entity: 'pessoa', entityId: req.user.id });
    res.json({ ok: true, pendentes: await aceitesPendentes(req.user.id) });
  }));

  // ---------- Consentimento de cookies ----------
  // O navegador guarda a escolha; aqui fica a prova (quem, quando, qual versão, o quê). Nunca se apaga uma escolha:
  // mudar de ideia é um registro novo.
  app.post('/api/consent', h(async (req, res) => {
    if (!rateLimit({ key: `consent:${req.ip}`, max: 30, windowMs: HORA })) return res.status(429).json({ error: 'Muitas alterações seguidas. Tente mais tarde.' });
    const visitante = String(req.body?.visitorId || '');
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(visitante)) return res.status(400).json({ error: 'Identificador inválido.' });
    const escolhas = {};
    for (const c of COOKIES.categorias) escolhas[c.id] = c.obrigatoria ? true : req.body?.choices?.[c.id] === true;
    const p = prova(req);
    const r = await db.get(
      `INSERT INTO consent_records (partner_id, org_id, user_id, visitor_hash, version, choices, ip_hash, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, created_at`,
      [req.partner?.id ?? null, req.user?.orgId ?? null, req.user?.id ?? null, sha256(visitante), COOKIES.versao, JSON.stringify(escolhas), p.ipHash, p.userAgent],
    );
    res.status(201).json({ ok: true, registro: { id: r.id, em: r.created_at, versao: COOKIES.versao, escolhas } });
  }));

  // Histórico das escolhas deste navegador (central de preferências).
  app.get('/api/consent/:visitorId', h(async (req, res) => {
    const visitante = String(req.params.visitorId || '');
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(visitante)) return res.status(400).json({ error: 'Identificador inválido.' });
    const rows = await db.all('SELECT id, version, choices, created_at FROM consent_records WHERE visitor_hash = $1 ORDER BY id DESC LIMIT 20', [sha256(visitante)]);
    res.json({ registros: rows.map((r) => ({ id: r.id, versao: r.version, escolhas: r.choices, em: r.created_at })) });
  }));

  // ---------- Pedidos do titular dentro da empresa ----------
  // A empresa cliente é a controladora dos dados da sua equipe: a pessoa pede, o dono (ou quem tem "auditoria") responde.
  app.post('/api/lgpd/titular', requireOrg(), h(async (req, res) => {
    const kind = String(req.body?.kind || '');
    if (!PEDIDOS_TITULAR[kind]) return res.status(400).json({ error: 'Escolha o tipo de pedido.' });
    const detail = limpar(req.body?.detail, 2000);
    const r = await db.get(
      `INSERT INTO lgpd_requests (org_id, kind, subject_user_id, reason, detail, due_at, requested_by)
       VALUES ($1, $2, $3, '', $4, $5, $3) RETURNING id, due_at, created_at`,
      [req.user.orgId, kind, req.user.id, detail, prazo()],
    );
    await audit({ ...ator(req), action: `fez um pedido de titular (LGPD): ${PEDIDOS_TITULAR[kind]}`, entity: 'pessoa', entityId: req.user.id, after: { pedido: r.id, prazo: r.due_at } });
    res.status(201).json({ request: { id: r.id, kind, status: 'pendente', dueAt: r.due_at, createdAt: r.created_at } });
  }));

  app.get('/api/lgpd/titular', requireOrg(), h(async (req, res) => {
    const rows = await db.all(
      'SELECT id, kind, status, detail, response, due_at, created_at, done_at FROM lgpd_requests WHERE org_id = $1 AND subject_user_id = $2 AND kind = ANY($3::text[]) ORDER BY id DESC',
      [req.user.orgId, req.user.id, Object.keys(PEDIDOS_TITULAR)],
    );
    res.json({ requests: rows.map((r) => ({ id: r.id, kind: r.kind, status: r.status, detail: r.detail, response: r.response, dueAt: r.due_at, createdAt: r.created_at, doneAt: r.done_at })) });
  }));

  app.post('/api/lgpd/requests/:id/responder', requireOrg('auditoria'), h(async (req, res) => {
    const resposta = limpar(req.body?.response, 4000);
    if (!resposta) return res.status(400).json({ error: 'Escreva a resposta para a pessoa.' });
    const status = req.body?.status === 'cancelada' ? 'cancelada' : 'concluida';
    const r = await db.get(
      `UPDATE lgpd_requests SET status = $3, response = $4, done_at = now()
        WHERE id = $1 AND org_id = $2 AND status = 'pendente' AND kind = ANY($5::text[]) RETURNING id, subject_user_id`,
      [Number(req.params.id), req.user.orgId, status, resposta, Object.keys(PEDIDOS_TITULAR)],
    );
    if (!r) return res.status(404).json({ error: 'Pedido não encontrado ou já respondido.' });
    await audit({ ...ator(req), action: status === 'concluida' ? 'respondeu um pedido de titular (LGPD)' : 'recusou um pedido de titular (LGPD)', entity: 'pessoa', entityId: r.subject_user_id, after: { pedido: r.id } });
    res.json({ ok: true });
  }));

  // ---------- Pedidos pelo site (qualquer pessoa, com ou sem conta) ----------
  app.post('/api/privacidade/solicitacao', h(async (req, res) => {
    if (!rateLimit({ key: `privacidade:${req.ip}`, max: 5, windowMs: HORA })) return res.status(429).json({ error: 'Muitos pedidos seguidos. Tente mais tarde.' });
    const nome = limpar(req.body?.name, 120);
    const email = limpar(req.body?.email, 200).toLowerCase();
    const kind = String(req.body?.kind || '');
    const detalhe = limpar(req.body?.detail, 2000);
    const fields = {};
    if (!nome) fields.name = 'Informe seu nome.';
    if (!EMAIL_RE.test(email)) fields.email = 'Use um e-mail válido.';
    if (!PEDIDOS_TITULAR[kind]) fields.kind = 'Escolha o tipo de pedido.';
    if (Object.keys(fields).length) return res.status(400).json({ error: 'Revise os campos destacados.', fields });
    const r = await db.get(
      'INSERT INTO privacy_requests (partner_id, name, email, kind, detail, due_at) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, due_at',
      [req.partner.id, nome, email, kind, detalhe, prazo()],
    );
    const destino = fornecedor().encarregadoEmail;
    if (destino) {
      await sendEmail(req.partner, {
        to: destino,
        subject: `Pedido de titular nº ${r.id}`,
        title: 'Novo pedido de titular (LGPD)',
        intro: `${PEDIDOS_TITULAR[kind]}. Prazo de resposta: ${new Date(r.due_at).toLocaleDateString('pt-BR')}. Veja e responda no console da plataforma.`,
      }).catch((err) => console.error('[privacidade] aviso ao encarregado falhou', err.message));
    }
    res.status(201).json({ protocolo: r.id, prazo: r.due_at });
  }));

  // ---------- Cancelamento do serviço (dono) ----------
  // Um clique e motivo opcional: sem ligação obrigatória nem oferta no meio do caminho. A EC11 conclui e responde.
  const soDono = (req, res) => {
    if (req.user.role === 'owner') return false;
    res.status(403).json({ error: 'Só o dono da conta pode pedir o cancelamento.' });
    return true;
  };
  const cancelamentoJson = (r) => r && { id: r.id, status: r.status, motivo: r.reason, resposta: r.response, em: r.created_at, concluidoEm: r.done_at };

  app.get('/api/conta/cancelamento', requireOrg(), h(async (req, res) => {
    if (soDono(req, res)) return;
    const r = await db.get('SELECT * FROM cancellation_requests WHERE org_id = $1 ORDER BY id DESC LIMIT 1', [req.user.orgId]);
    res.json({ pedido: cancelamentoJson(r) });
  }));

  app.post('/api/conta/cancelamento', requireOrg(), h(async (req, res) => {
    if (soDono(req, res)) return;
    const aberto = await db.get("SELECT id FROM cancellation_requests WHERE org_id = $1 AND status = 'pendente'", [req.user.orgId]);
    if (aberto) return res.status(400).json({ error: 'Já existe um pedido de cancelamento em andamento.' });
    const r = await db.get('INSERT INTO cancellation_requests (org_id, requested_by, reason) VALUES ($1, $2, $3) RETURNING *', [req.user.orgId, req.user.id, limpar(req.body?.reason, 1000)]);
    await audit({ ...ator(req), action: 'pediu o cancelamento do serviço', entity: 'empresa', entityId: req.user.orgId, after: { pedido: r.id } });
    const destino = fornecedor().email;
    if (destino) {
      await sendEmail(req.partner, { to: destino, subject: `Pedido de cancelamento nº ${r.id}`, title: 'Pedido de cancelamento', intro: `A empresa ${req.user.orgName || ''} pediu o cancelamento do serviço. Veja no console da plataforma.` }).catch((err) =>
        console.error('[cancelamento] aviso falhou', err.message),
      );
    }
    res.status(201).json({ pedido: cancelamentoJson(r) });
  }));

  app.post('/api/conta/cancelamento/:id/desistir', requireOrg(), h(async (req, res) => {
    if (soDono(req, res)) return;
    const r = await db.get("UPDATE cancellation_requests SET status = 'desistiu', done_at = now() WHERE id = $1 AND org_id = $2 AND status = 'pendente' RETURNING *", [Number(req.params.id), req.user.orgId]);
    if (!r) return res.status(404).json({ error: 'Pedido não encontrado.' });
    await audit({ ...ator(req), action: 'desistiu do pedido de cancelamento', entity: 'empresa', entityId: req.user.orgId, after: { pedido: r.id } });
    res.json({ pedido: cancelamentoJson(r) });
  }));

  // ---------- Console da plataforma (EC11) ----------
  app.get('/api/platform/privacidade', requirePlataforma, h(async (req, res) => {
    const pedidos = await db.all('SELECT id, name, email, kind, detail, status, response, due_at, created_at, done_at FROM privacy_requests WHERE partner_id = $1 ORDER BY (status = \'pendente\') DESC, id DESC LIMIT 200', [req.user.partnerId]);
    const exclusoes = await db.all(
      `SELECT r.id, r.org_id, o.name AS org_name, r.reason, r.due_at, r.created_at
         FROM lgpd_requests r JOIN organizations o ON o.id = r.org_id
        WHERE r.kind = 'exclusao_empresa' AND r.status = 'pendente' AND o.partner_id = $1 ORDER BY r.due_at`,
      [req.user.partnerId],
    );
    const cancelamentos = await db.all(
      `SELECT c.id, c.reason, c.created_at, o.name AS org_name FROM cancellation_requests c JOIN organizations o ON o.id = c.org_id
        WHERE c.status = 'pendente' AND o.partner_id = $1 ORDER BY c.id`,
      [req.user.partnerId],
    );
    res.json({
      cancelamentos: cancelamentos.map((c) => ({ id: c.id, empresa: c.org_name, motivo: c.reason, em: c.created_at })),
      pedidos: pedidos.map((p) => ({ id: p.id, nome: p.name, email: p.email, tipo: p.kind, detalhe: p.detail, status: p.status, resposta: p.response, prazo: p.due_at, em: p.created_at, concluidoEm: p.done_at })),
      exclusoes: exclusoes.map((e) => ({ id: e.id, orgId: e.org_id, empresa: e.org_name, motivo: e.reason, prazo: e.due_at, em: e.created_at })),
    });
  }));

  app.post('/api/platform/privacidade/:id/responder', requirePlataforma, h(async (req, res) => {
    const resposta = limpar(req.body?.response, 4000);
    if (!resposta) return res.status(400).json({ error: 'Registre a resposta dada à pessoa.' });
    const status = req.body?.status === 'recusada' ? 'recusada' : 'concluida';
    const r = await db.get(
      "UPDATE privacy_requests SET status = $3, response = $4, done_at = now(), done_by = $5 WHERE id = $1 AND partner_id = $2 AND status = 'pendente' RETURNING id",
      [Number(req.params.id), req.user.partnerId, status, resposta, req.user.id],
    );
    if (!r) return res.status(404).json({ error: 'Pedido não encontrado ou já respondido.' });
    if (req.user.orgId) await audit({ ...ator(req), action: `respondeu o pedido de titular nº ${r.id} recebido pelo site`, entity: 'privacidade', entityId: r.id });
    res.json({ ok: true });
  }));

  app.post('/api/platform/cancelamentos/:id/concluir', requirePlataforma, h(async (req, res) => {
    const resposta = limpar(req.body?.response, 2000);
    if (!resposta) return res.status(400).json({ error: 'Registre o que foi feito (data de encerramento, reembolso, se houver).' });
    const r = await db.get(
      `UPDATE cancellation_requests c SET status = 'concluida', response = $3, done_at = now()
         FROM organizations o WHERE c.id = $1 AND o.id = c.org_id AND o.partner_id = $2 AND c.status = 'pendente' RETURNING c.id, c.org_id`,
      [Number(req.params.id), req.user.partnerId, resposta],
    );
    if (!r) return res.status(404).json({ error: 'Pedido não encontrado ou já concluído.' });
    await audit({ orgId: r.org_id, actorType: 'pessoa', actorId: null, actorLabel: 'EC11', action: 'concluiu o cancelamento do serviço', entity: 'empresa', entityId: r.org_id, after: { pedido: r.id, resposta } });
    res.json({ ok: true });
  }));

  // Exclusão definitiva da empresa: apaga a empresa e tudo o que é dela (cascata no banco). A trilha de auditoria fica
  // (não tem chave para a empresa e o banco nega DELETE nela), como prova do que foi feito e por quem.
  app.post('/api/platform/exclusoes/:id/executar', requirePlataforma, h(async (req, res) => {
    if (String(req.body?.confirm || '') !== 'EXCLUIR') return res.status(400).json({ error: 'Para confirmar, digite EXCLUIR.' });
    const pedido = await db.get(
      `SELECT r.id, r.org_id, r.created_at, r.due_at, o.name, COALESCE(o.is_studio, false) AS is_studio
         FROM lgpd_requests r JOIN organizations o ON o.id = r.org_id
        WHERE r.id = $1 AND r.kind = 'exclusao_empresa' AND r.status = 'pendente' AND o.partner_id = $2`,
      [Number(req.params.id), req.user.partnerId],
    );
    if (!pedido) return res.status(404).json({ error: 'Pedido de exclusão não encontrado ou já tratado.' });
    if (pedido.is_studio) return res.status(400).json({ error: 'A empresa da EC11 não pode ser excluída por aqui.' });
    if (pedido.org_id === req.user.orgId) return res.status(400).json({ error: 'Você não pode excluir a própria empresa.' });
    await db.run('DELETE FROM organizations WHERE id = $1', [pedido.org_id]);
    const registro = { pedido: pedido.id, empresa: pedido.name, pedidoEm: pedido.created_at, prazo: pedido.due_at, executadoEm: new Date().toISOString() };
    await audit({ orgId: pedido.org_id, actorType: 'pessoa', actorId: null, actorLabel: 'EC11', action: 'excluiu os dados da empresa a pedido do dono (LGPD)', entity: 'empresa', entityId: pedido.org_id, after: registro });
    if (req.user.orgId) await audit({ ...ator(req), action: `executou a exclusão dos dados da empresa ${pedido.name} (LGPD)`, entity: 'empresa', entityId: pedido.org_id, after: registro });
    eventoSeguranca(req, 'empresa_excluida', { pedido: pedido.id });
    res.json({ ok: true });
  }));
}
