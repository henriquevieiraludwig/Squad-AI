// Arquitetura v2 na tela: o mapa vivo (A0, blocos, agentes liberados nesta empresa, regras e camadas),
// a memória única da empresa e a base compartilhada da EC11 (curadoria humana; cliente só lê).
import { db } from '../db.js';
import { requireOrg, can } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { studioOrgIds } from '../estudio.js';
import { saveCompanyMemory, deleteCompanyMemory, MEMORY_MAX_CHARS } from '../agent/memory.js';
import { A0, BLOCOS, COMPLEMENTARES, APOIO, REGRAS, CAMADAS } from '../../domain/orquestracao.js';
import { TIPOS_BASE, BaseError, novaEntrada, editar, aprovar, aposentar } from '../../domain/baseCompartilhada.js';

const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const hb = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof BaseError) return res.status(err.status || 400).json({ error: err.message });
      throw err;
    }
  });
// Base compartilhada: só o proprietário da EC11 escreve e faz a curadoria (manutenção da plataforma). Os demais
// perfis da EC11 leem a base aprovada, como um cliente.
const soEstudio = (req, res, next) => (req.user?.isProprietario ? next() : res.status(403).json({ error: 'A base compartilhada é mantida pela EC11, com curadoria humana.' }));

const entradaView = (r) => ({ id: r.id, kind: r.kind, kindLabel: TIPOS_BASE[r.kind]?.label, title: r.title, content: r.content, status: r.status, version: r.version, createdBy: r.created_by, createdByName: r.created_by_name || null, approvedByName: r.approved_by_name || null, approvedAt: r.approved_at, updatedAt: r.updated_at });

export function registerArquiteturaRoutes(app) {
  app.get('/api/arquitetura', requireOrg(), h(async (req, res) => {
    const o = req.user.orgId;
    const ids = await studioOrgIds();
    const [agentes, mem, base, diretrizes] = await Promise.all([
      db.all("SELECT id, name, gestor, area, avatar FROM agents WHERE org_id = $1 AND status <> 'retirado'", [o]),
      db.get('SELECT COUNT(*)::int AS n FROM company_memories WHERE org_id = $1', [o]),
      ids.length ? db.all("SELECT kind, COUNT(*)::int AS n FROM shared_base WHERE status = 'aprovada' AND org_id = ANY($1::int[]) GROUP BY kind", [ids]) : [],
      db.get('SELECT COUNT(*)::int AS n FROM directives WHERE org_id = $1 AND revoked_at IS NULL', [o]),
    ]);
    const deGestor = (g) => {
      const a = agentes.find((x) => x.gestor === g);
      return a ? { liberado: true, agentId: a.id, nome: a.name, avatar: a.avatar } : { liberado: false };
    };
    const penn = agentes.find((a) => a.area === 'Interlocutor');
    res.json({
      a0: { ...A0, agentId: penn?.id || null },
      blocos: BLOCOS.map((b) => ({
        ...b,
        itens: b.itens.map((i) => (i.tipo === 'agente' ? { ...i, ...deGestor(i.gestor) } : i)),
        complementares: COMPLEMENTARES.filter((c) => c.bloco === b.id).map((c) => ({ ...c, ...deGestor(c.gestor) })).filter((c) => c.liberado),
      })),
      apoio: APOIO.map((a) => ({ ...a, ...deGestor(a.gestor) })),
      regras: REGRAS,
      camadas: CAMADAS.map((c) => ({
        ...c,
        resumo:
          c.id === 'memoria'
            ? `${mem.n} lembrança(s) da empresa · ${diretrizes.n} diretriz(es) ativa(s)`
            : c.id === 'base'
              ? Object.values(TIPOS_BASE).map((t) => `${t.label}: ${base.find((x) => x.kind === t.id)?.n || 0}`).join(' · ')
              : null,
      })),
      podeEditarMemoria: can(req.user, 'diretrizes'),
      ec11: Boolean(req.user.isProprietario),
    });
  }));

  // ---------- Memória da empresa (uma por empresa, a mesma para todos os agentes) ----------
  app.get('/api/memoria-empresa', requireOrg(), h(async (req, res) => {
    const rows = await db.all(
      `SELECT m.id, m.content, m.created_at, a.name AS agent_name, u.name AS user_name FROM company_memories m
         LEFT JOIN agents a ON a.id = m.source_agent_id LEFT JOIN users u ON u.id = m.created_by
        WHERE m.org_id = $1 ORDER BY m.id DESC LIMIT 300`,
      [req.user.orgId],
    );
    res.json({ memorias: rows.map((r) => ({ id: r.id, content: r.content, createdAt: r.created_at, origem: r.agent_name || r.user_name || '—' })) });
  }));

  app.post('/api/memoria-empresa', requireOrg('diretrizes'), h(async (req, res) => {
    const text = String(req.body?.content || '').trim();
    if (text.length < 5) return res.status(400).json({ error: 'Escreva o que os gestores devem saber.' });
    if (text.length > MEMORY_MAX_CHARS) return res.status(400).json({ error: `Até ${MEMORY_MAX_CHARS} caracteres por lembrança.` });
    const id = await saveCompanyMemory({ orgId: req.user.orgId, userId: req.user.id, content: text });
    await audit({ ...actor(req), action: 'memória da empresa: incluiu', entity: 'company_memory', entityId: id, after: { content: text } });
    res.status(201).json({ id });
  }));

  app.delete('/api/memoria-empresa/:id', requireOrg('diretrizes'), h(async (req, res) => {
    const before = await db.get('SELECT content FROM company_memories WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
    if (!before) return res.status(404).json({ error: 'Lembrança não encontrada.' });
    await deleteCompanyMemory({ orgId: req.user.orgId, id: req.params.id });
    await audit({ ...actor(req), action: 'memória da empresa: apagou', entity: 'company_memory', entityId: Number(req.params.id), before });
    res.json({ ok: true });
  }));

  // ---------- Base compartilhada da EC11 ----------
  app.get('/api/base', requireOrg(), h(async (req, res) => {
    const ids = await studioOrgIds();
    if (!ids.length) return res.json({ entradas: [], tipos: Object.values(TIPOS_BASE), ec11: Boolean(req.user.isProprietario) });
    const rows = await db.all(
      `SELECT b.*, c.name AS created_by_name, a.name AS approved_by_name FROM shared_base b
         LEFT JOIN users c ON c.id = b.created_by LEFT JOIN users a ON a.id = b.approved_by
        WHERE b.org_id = ANY($1::int[]) ${req.user.isProprietario ? '' : "AND b.status = 'aprovada'"} ORDER BY b.kind, b.status, b.title`,
      [ids],
    );
    // O cliente lê o conteúdo aprovado sem saber quem da EC11 escreveu.
    const view = (r) => (req.user.isProprietario ? entradaView(r) : { ...entradaView(r), createdBy: null, createdByName: null, approvedByName: null });
    res.json({ entradas: rows.map(view), tipos: Object.values(TIPOS_BASE), ec11: Boolean(req.user.isProprietario) });
  }));

  app.post('/api/base', requireOrg(), soEstudio, hb(async (req, res) => {
    const e = novaEntrada(req.body || {});
    const r = await db.get('INSERT INTO shared_base (org_id, kind, title, content, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id', [req.user.orgId, e.kind, e.title, e.content, req.user.id]);
    await audit({ ...actor(req), action: 'base compartilhada: rascunho', entity: 'shared_base', entityId: r.id, after: { kind: e.kind, title: e.title } });
    res.status(201).json({ id: r.id });
  }));

  const carregar = async (req) => {
    const ids = await studioOrgIds();
    const r = await db.get('SELECT * FROM shared_base WHERE id = $1 AND org_id = ANY($2::int[])', [Number(req.params.id), ids]);
    if (!r) throw Object.assign(new BaseError('Entrada não encontrada.'), { status: 404 });
    return r;
  };

  app.put('/api/base/:id', requireOrg(), soEstudio, hb(async (req, res) => {
    const atual = await carregar(req);
    const e = editar({ kind: atual.kind, status: atual.status, version: atual.version }, req.body || {});
    // Quem edita passa a ser o autor desta versão (não pode aprová-la).
    await db.run('UPDATE shared_base SET title = $2, content = $3, status = $4, version = $5, created_by = $6, approved_by = NULL, approved_at = NULL, updated_at = now() WHERE id = $1', [atual.id, e.title, e.content, e.status, e.version, req.user.id]);
    await audit({ ...actor(req), action: 'base compartilhada: editou', entity: 'shared_base', entityId: atual.id, before: { title: atual.title, version: atual.version, status: atual.status }, after: { title: e.title, version: e.version, status: e.status } });
    res.json({ ok: true });
  }));

  app.post('/api/base/:id/aprovar', requireOrg(), soEstudio, hb(async (req, res) => {
    const atual = await carregar(req);
    const d = aprovar({ status: atual.status, createdBy: atual.created_by }, { userId: req.user.id });
    await db.run('UPDATE shared_base SET status = $2, approved_by = $3, approved_at = now(), updated_at = now() WHERE id = $1', [atual.id, d.status, d.approvedBy]);
    await audit({ ...actor(req), action: 'base compartilhada: aprovou', entity: 'shared_base', entityId: atual.id, after: { title: atual.title, version: atual.version } });
    res.json({ ok: true });
  }));

  app.post('/api/base/:id/aposentar', requireOrg(), soEstudio, hb(async (req, res) => {
    const atual = await carregar(req);
    aposentar({ status: atual.status });
    await db.run("UPDATE shared_base SET status = 'aposentada', updated_at = now() WHERE id = $1", [atual.id]);
    await audit({ ...actor(req), action: 'base compartilhada: aposentou', entity: 'shared_base', entityId: atual.id, before: { status: atual.status } });
    res.json({ ok: true });
  }));
}
