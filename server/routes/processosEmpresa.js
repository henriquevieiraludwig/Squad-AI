// Processos da empresa: criar (do catálogo da EC11 ou pela entrevista de 7 perguntas), editar os nove campos,
// confirmar o desenho (o responsável do processo ou o dono), ativar e pausar, rodar agora e ver o registro de cada
// rodada (passo, quem, estado, prova, data). Função 'planejamento'; a outra empresa nunca vê (org_id da sessão).
import { db, json } from '../db.js';
import { requireOrg, can } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { gerarRodada } from '../processos.js';
import { LEVELS, STATES } from '../../domain/tasks.js';
import {
  AREAS,
  AUTONOMIA,
  GERENTES,
  CADENCIAS,
  DIAS_SEMANA,
  ENTREVISTA,
  CATALOGO,
  ProcessoError,
  limparProcesso,
  passosDoCaso,
  rascunhoDoModelo,
  rodadaManual,
  descreverCadencia,
  estadoDoMetodo,
} from '../../domain/processos.js';

const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const hp = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof ProcessoError) return res.status(err.status).json({ error: err.message });
      throw err;
    }
  });
const equipeDa = (orgId) => db.all('SELECT id, name, area, role FROM users WHERE org_id = $1 ORDER BY name', [orgId]);
// Quem tem a função 'planejamento' vê e mexe em todos; o responsável por um processo vê e confirma o dele.
const planeja = (req) => can(req.user, 'planejamento');
async function doOrg(req, { soPlanejamento = true } = {}) {
  const p = await db.get('SELECT * FROM processos_empresa WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
  if (!p) throw new ProcessoError('Processo não encontrado.', 404);
  if (!planeja(req) && (soPlanejamento || p.dados.responsavelId !== req.user.id)) throw new ProcessoError('Você não tem acesso a este processo.', 403);
  return p;
}
async function rodadasFechadas(orgId, procId) {
  const r = await db.get(
    `SELECT COUNT(*)::int AS n FROM processo_rodadas r WHERE r.org_id = $1 AND r.processo_id = $2
       AND EXISTS (SELECT 1 FROM tasks t WHERE t.rodada_id = r.id) AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.rodada_id = r.id AND t.state < 6)`,
    [orgId, procId],
  );
  return r.n;
}
const resumo = (p, fechadas) => ({
  id: p.id,
  titulo: p.titulo,
  area: p.area,
  status: p.status,
  ativo: p.ativo,
  versao: p.versao,
  origem: p.origem,
  cadencia: descreverCadencia(p.dados.cadencia),
  passos: p.dados.passos.length,
  passosGerente: p.dados.passos.filter((x) => x.executor.tipo === 'gerente').length,
  metodo: estadoDoMetodo(p.status, fechadas),
  confirmadoEm: p.confirmado_em,
});

export function registerProcessosEmpresaRoutes(app) {
  const acesso = requireOrg('planejamento');

  app.get('/api/processos-empresa', requireOrg(), hp(async (req, res) => {
    const [todos, equipe, gerentes] = await Promise.all([
      db.all('SELECT * FROM processos_empresa WHERE org_id = $1 ORDER BY area, titulo', [req.user.orgId]),
      equipeDa(req.user.orgId),
      db.all("SELECT gestor FROM agents WHERE org_id = $1 AND gestor = ANY($2::text[]) AND status <> 'retirado'", [req.user.orgId, Object.keys(GERENTES)]),
    ]);
    const procs = planeja(req) ? todos : todos.filter((p) => p.dados.responsavelId === req.user.id);
    const lista = [];
    for (const p of procs) lista.push(resumo(p, await rodadasFechadas(req.user.orgId, p.id)));
    const adotados = new Set(procs.map((p) => p.origem));
    res.json({
      podeCriar: planeja(req),
      processos: lista,
      catalogo: CATALOGO.map((m) => ({ id: m.id, area: m.area, titulo: m.titulo, objetivo: m.objetivo, cadencia: descreverCadencia(m.cadencia), passos: m.passos.length, adotado: adotados.has(`modelo:${m.id}`) })),
      areas: AREAS,
      autonomia: AUTONOMIA,
      niveis: Object.fromEntries(Object.entries(LEVELS).map(([k, v]) => [k, { titulo: v.label, prova: v.evidence }])),
      gerentes: Object.fromEntries(Object.entries(GERENTES).map(([k, v]) => [k, { nome: v, liberado: gerentes.some((g) => g.gestor === k) }])),
      cadencias: CADENCIAS,
      diasSemana: DIAS_SEMANA,
      entrevista: ENTREVISTA,
      equipe: equipe.map((u) => ({ id: u.id, nome: u.name, area: u.area })),
    });
  }));

  // Rascunho para o editor: do modelo do catálogo, ou da entrevista (o caso real vira os passos sugeridos).
  app.post('/api/processos-empresa/rascunho', acesso, hp(async (req, res) => {
    if (req.body?.modelo) {
      const m = CATALOGO.find((x) => x.id === req.body.modelo);
      if (!m) throw new ProcessoError('Modelo não encontrado.', 404);
      return res.json({ rascunho: { ...rascunhoDoModelo(m), responsavelId: null, origem: `modelo:${m.id}` } });
    }
    const e = req.body?.entrevista || {};
    const area = AREAS.some((a) => a.id === e.area) ? e.area : 'financeiro';
    const passos = passosDoCaso(e.caso).map((p) => ({ ...p, nivel: 'importante', autonomia: 'C', prova: String(e.prova || '').slice(0, 300), risco: '', instrucao: '', executor: { tipo: 'pessoa', id: null } }));
    if (!passos.length) throw new ProcessoError('Conte o caso real com mais detalhe: cada etapa vira um passo.');
    res.json({
      rascunho: {
        titulo: String(e.titulo || '').slice(0, 120),
        area,
        objetivo: String(e.objetivo || '').slice(0, 1000),
        kpis: e.kpi ? [{ nome: String(e.kpi).slice(0, 120), formula: '', fonte: '', meta: '', frequencia: '' }] : [],
        gatilhos: String(e.cadencia || '').slice(0, 600),
        cadencia: { tipo: 'semanal', diaSemana: 1, prazoDias: 2 },
        passos,
        correcoes: e.riscos ? `Riscos apontados na entrevista: ${String(e.riscos).slice(0, 1500)}` : '',
        responsavelId: null,
        origem: 'entrevista',
        entrevista: Object.fromEntries(ENTREVISTA.map((q) => [q.id, String(e[q.id] || '').slice(0, 3000)])),
      },
    });
  }));

  app.post('/api/processos-empresa', acesso, hp(async (req, res) => {
    const equipeIds = (await equipeDa(req.user.orgId)).map((u) => u.id);
    const d = limparProcesso(req.body, { equipeIds });
    const origem = /^modelo:[a-z-]+$/.test(req.body?.origem || '') ? req.body.origem : req.body?.origem === 'entrevista' ? 'entrevista' : 'manual';
    const r = await db.get(
      `INSERT INTO processos_empresa (org_id, titulo, area, dados, origem, entrevista, criado_por) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [req.user.orgId, d.titulo, d.area, json(d), origem, req.body?.entrevista ? json(req.body.entrevista) : null, req.user.id],
    );
    await audit({ ...actor(req), action: 'descreveu um processo', entity: 'processo', entityId: r.id, after: { titulo: d.titulo, origem, passos: d.passos.length } });
    res.status(201).json({ id: r.id });
  }));

  app.get('/api/processos-empresa/:id', requireOrg(), hp(async (req, res) => {
    const p = await doOrg(req, { soPlanejamento: false });
    const rodadas = await db.all('SELECT id, codigo, rotulo, prazo, versao, manual, criado_em FROM processo_rodadas WHERE org_id = $1 AND processo_id = $2 ORDER BY criado_em DESC LIMIT 12', [req.user.orgId, p.id]);
    const tarefas = rodadas.length
      ? await db.all(
          `SELECT t.id, t.rodada_id, t.passo, t.state, t.level, t.due_date, t.evidence, t.confirmed_at, t.validated_at, t.adjust_note, u.name AS responsavel, a.name AS agente
             FROM tasks t JOIN users u ON u.id = t.responsible_id LEFT JOIN agents a ON a.id = t.agent_id
            WHERE t.org_id = $1 AND t.rodada_id = ANY($2::int[]) ORDER BY t.passo`,
          [req.user.orgId, rodadas.map((r) => r.id)],
        )
      : [];
    const fechadas = await rodadasFechadas(req.user.orgId, p.id);
    res.json({
      processo: { ...resumo(p, fechadas), dados: p.dados, entrevista: p.entrevista, podeEditar: planeja(req), podeConfirmar: req.user.role === 'owner' || req.user.id === p.dados.responsavelId },
      rodadas: rodadas.map((r) => ({
        ...r,
        tarefas: tarefas
          .filter((t) => t.rodada_id === r.id)
          .map((t) => ({ id: t.id, passo: t.passo, estado: STATES[t.state - 1].label, fechada: t.state === 6, nivel: t.level, prazo: t.due_date, responsavel: t.responsavel, agente: t.agente, prova: t.evidence?.note || t.evidence?.file || '', provaEm: t.confirmed_at, validadaEm: t.validated_at, nota: t.adjust_note })),
      })),
    });
  }));

  // Editar volta o processo para "falado": o responsável precisa ver o desenho de novo antes de rodar.
  app.put('/api/processos-empresa/:id', acesso, hp(async (req, res) => {
    const p = await doOrg(req);
    const equipeIds = (await equipeDa(req.user.orgId)).map((u) => u.id);
    const d = limparProcesso(req.body, { equipeIds });
    await db.run("UPDATE processos_empresa SET titulo = $3, area = $4, dados = $5, status = 'falado', versao = versao + 1, confirmado_por = NULL, confirmado_em = NULL, atualizado_em = now() WHERE id = $1 AND org_id = $2", [p.id, req.user.orgId, d.titulo, d.area, json(d)]);
    await audit({ ...actor(req), action: 'alterou um processo', entity: 'processo', entityId: p.id, before: { versao: p.versao }, after: { versao: p.versao + 1, motivo: String(req.body?.motivo || '').slice(0, 300) } });
    res.json({ ok: true });
  }));

  app.post('/api/processos-empresa/:id/confirmar', requireOrg(), hp(async (req, res) => {
    const p = await doOrg(req, { soPlanejamento: false });
    if (req.user.role !== 'owner' && req.user.id !== p.dados.responsavelId) throw new ProcessoError('Quem confirma o desenho é o responsável pelo processo (ou o dono).', 403);
    if (p.status === 'confirmado') throw new ProcessoError('O processo já está confirmado.', 409);
    await db.run("UPDATE processos_empresa SET status = 'confirmado', confirmado_por = $3, confirmado_em = now(), atualizado_em = now() WHERE id = $1 AND org_id = $2", [p.id, req.user.orgId, req.user.id]);
    await audit({ ...actor(req), action: 'confirmou o desenho do processo', entity: 'processo', entityId: p.id, after: { versao: p.versao } });
    res.json({ ok: true });
  }));

  app.post('/api/processos-empresa/:id/ativo', acesso, hp(async (req, res) => {
    const p = await doOrg(req);
    const ativo = req.body?.ativo === true;
    await db.run('UPDATE processos_empresa SET ativo = $3, atualizado_em = now() WHERE id = $1 AND org_id = $2', [p.id, req.user.orgId, ativo]);
    await audit({ ...actor(req), action: ativo ? 'retomou o processo' : 'pausou o processo', entity: 'processo', entityId: p.id });
    res.json({ ok: true });
  }));

  app.post('/api/processos-empresa/:id/rodar', acesso, hp(async (req, res) => {
    const p = await doOrg(req);
    if (p.status !== 'confirmado') throw new ProcessoError('O responsável precisa confirmar o desenho antes de o processo rodar.', 409);
    const id = await gerarRodada(p, rodadaManual(p.dados.cadencia), { manual: true, por: req.user.id });
    if (!id) throw new ProcessoError('A rodada deste período já foi gerada. Veja as tarefas no registro abaixo.', 409);
    res.json({ ok: true, rodadaId: id });
  }));

  app.delete('/api/processos-empresa/:id', acesso, hp(async (req, res) => {
    const p = await doOrg(req);
    if (req.user.role !== 'owner') throw new ProcessoError('Só o dono exclui um processo.', 403);
    await db.run('DELETE FROM processos_empresa WHERE id = $1 AND org_id = $2', [p.id, req.user.orgId]);
    await audit({ ...actor(req), action: 'excluiu um processo', entity: 'processo', entityId: p.id, before: { titulo: p.titulo } });
    res.json({ ok: true });
  }));
}
