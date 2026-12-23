// Diagnóstico PENN da empresa (9 capítulos) e o roteiro da EC11. Quem tem a função 'planejamento' vê e responde;
// só o dono confirma a síntese e reabre capítulo (o PENN nunca avança sem a confirmação dele). Tudo auditado.
import { db, json } from '../db.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { studioOrgIds } from '../estudio.js';
import { chamarModelo, ModeloError } from '../comercial/modelo.js';
import { soProprietario } from './metodo.js';
import { assertCanRunAgent, recordUsage, LimitError } from '../usage.js';
import {
  CAPITULOS,
  CICLO,
  REGRAS,
  DECLARACAO,
  PennError,
  roteiro,
  limparRoteiro,
  estado,
  exigirAberto,
  limparRespostas,
  respondidas,
  numerosSemFonte,
  limparSintese,
  pedidoDeAnalise,
  lerAnalise,
  relatorio,
  progressoTexto,
  limparParada,
} from '../../domain/pennDiagnostico.js';

const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const soDono = (req, res, next) => (req.user.role === 'owner' ? next() : res.status(403).json({ error: 'Só o dono confirma o capítulo: o PENN nunca avança sem a confirmação dele.' }));
const hp = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof PennError) return res.status(err.status).json({ error: err.message });
      if (err instanceof LimitError) return res.status(402).json({ error: err.message });
      if (err instanceof ModeloError) return res.status(502).json({ error: 'A IA não respondeu agora. Suas respostas estão salvas; tente de novo em instantes.' });
      throw err;
    }
  });

// O roteiro vem da EC11 (id do estúdio pelo servidor, nunca pela entrada).
async function roteiroEfetivo() {
  const ids = await studioOrgIds();
  const linhas = ids.length ? await db.all('SELECT capitulo, contexto, perguntas FROM penn_roteiro WHERE org_id = $1', [ids[0]]) : [];
  return roteiro(linhas);
}
const linhasDa = (orgId) => db.all('SELECT * FROM penn_capitulos WHERE org_id = $1 ORDER BY capitulo', [orgId]);
const numeroDe = (req) => {
  const n = Number(req.params.n);
  if (!Number.isInteger(n) || n < 1 || n > 9) throw new PennError('Capítulo não encontrado.', 404);
  return n;
};

function vista(rot, linhas, est) {
  const por = new Map(linhas.map((l) => [l.capitulo, l]));
  return {
    ciclo: CICLO,
    regras: REGRAS,
    declaracao: DECLARACAO,
    atual: est.atual,
    confirmados: est.confirmados,
    percentual: est.percentual,
    concluido: est.concluido,
    progresso: est.atual ? progressoTexto(est.atual, rot[est.atual - 1].titulo) : 'Os 9 capítulos estão confirmados',
    capitulos: rot.map((c) => {
      const l = por.get(c.n);
      const e = est.capitulos[c.n - 1];
      return {
        n: c.n,
        titulo: c.titulo,
        decide: c.decide,
        entrega: c.entrega,
        enfrentar: c.enfrentar || null,
        ferramentas: c.ferramentas || null,
        parada: l?.parada || null,
        contexto: c.contexto,
        perguntas: c.perguntas,
        status: e.status,
        aberto: e.aberto,
        respostas: l?.respostas || {},
        analise: l?.analise || null,
        sintese: l?.sintese || '',
        confirmadoEm: l?.confirmado_em || null,
        versao: l?.versao || 0,
      };
    }),
  };
}

export function registerPennDiagnosticoRoutes(app) {
  app.get('/api/penn/diagnostico', requireOrg('planejamento'), hp(async (req, res) => {
    const [rot, linhas] = await Promise.all([roteiroEfetivo(), linhasDa(req.user.orgId)]);
    res.json({ ...vista(rot, linhas, estado(linhas)), podeConfirmar: req.user.role === 'owner' });
  }));

  // Salva as respostas (uma ou várias). Capítulo confirmado não muda sem reabrir.
  app.put('/api/penn/diagnostico/:n/respostas', requireOrg('planejamento'), hp(async (req, res) => {
    const n = numeroDe(req);
    const [rot, linhas] = await Promise.all([roteiroEfetivo(), linhasDa(req.user.orgId)]);
    exigirAberto(estado(linhas), n);
    const atual = linhas.find((l) => l.capitulo === n);
    if (atual?.status === 'confirmado') throw new PennError('Este capítulo já foi confirmado. Peça ao dono para reabrir antes de mudar.', 409);
    const novas = limparRespostas(req.body?.respostas, rot[n - 1].perguntas.length);
    const respostas = { ...(atual?.respostas || {}), ...novas };
    for (const [k, v] of Object.entries(req.body?.respostas || {})) if (String(v ?? '').trim() === '') delete respostas[k];
    await db.run(
      `INSERT INTO penn_capitulos (org_id, capitulo, respostas, atualizado_por) VALUES ($1, $2, $3, $4)
       ON CONFLICT (org_id, capitulo) DO UPDATE SET respostas = EXCLUDED.respostas, status = 'em_andamento', atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()`,
      [req.user.orgId, n, json(respostas), req.user.id],
    );
    res.json({ ok: true, respondidas: respondidas(respostas, rot[n - 1].perguntas.length) });
  }));

  // Análise da IA: insights, confronto de cada resposta, lacunas e a síntese proposta. Exige todas as respostas.
  app.post('/api/penn/diagnostico/:n/analisar', requireOrg('planejamento'), hp(async (req, res) => {
    const n = numeroDe(req);
    const [rot, linhas] = await Promise.all([roteiroEfetivo(), linhasDa(req.user.orgId)]);
    exigirAberto(estado(linhas), n);
    const cap = rot[n - 1];
    const l = linhas.find((x) => x.capitulo === n);
    if (l?.status === 'confirmado') throw new PennError('Este capítulo já foi confirmado.', 409);
    const respostas = l?.respostas || {};
    const faltam = cap.perguntas.length - respondidas(respostas, cap.perguntas.length);
    if (faltam > 0) throw new PennError(`Responda as ${cap.perguntas.length} perguntas-guia antes da análise (faltam ${faltam}). Uma por vez: não precisa ser perfeito, o PENN ajuda a melhorar.`);
    const empresa = (await db.get('SELECT name FROM organizations WHERE id = $1', [req.user.orgId]))?.name;
    const anteriores = linhas.filter((x) => x.status === 'confirmado' && x.capitulo < n).map((x) => ({ n: x.capitulo, sintese: x.sintese }));
    const pedido = pedidoDeAnalise({ capitulo: cap, perguntas: cap.perguntas, respostas, empresa, anteriores });
    await assertCanRunAgent(req.user.orgId); // a análise conta no limite de uso do plano
    const r = await chamarModelo({ ...pedido, maxTokens: 2500, analise: true });
    await recordUsage({ orgId: req.user.orgId, agentId: null, conversationId: null, channel: 'penn_diagnostico', model: r.modelo, totals: { input: r.uso.entrada, output: r.uso.saida, cacheRead: r.uso.cacheLeitura || 0, cacheWrite: r.uso.cacheEscrita || 0 } });
    const analise = lerAnalise(r.conteudo.filter((b) => b.tipo === 'texto').map((b) => b.texto).join('\n'), cap.perguntas.length);
    const fontes = [...Object.values(respostas), ...anteriores.map((a) => a.sintese)];
    analise.numerosSemFonte = numerosSemFonte(analise.sintese, fontes);
    analise.geradaEm = new Date().toISOString();
    await db.run("UPDATE penn_capitulos SET analise = $3, status = 'em_revisao', atualizado_por = $4, atualizado_em = now() WHERE org_id = $1 AND capitulo = $2", [req.user.orgId, n, json(analise), req.user.id]);
    await audit({ ...actor(req), action: 'pediu a análise do capítulo do Diagnóstico PENN', entity: 'penn_diagnostico', entityId: n, after: { lacunas: analise.lacunas.length, numerosSemFonte: analise.numerosSemFonte.length, custoUsd: r.custoUsd } });
    res.json({ analise });
  }));

  // Confirmação do dono: a síntese (editada por ele) vira o capítulo e libera o próximo.
  app.post('/api/penn/diagnostico/:n/confirmar', requireOrg('planejamento'), soDono, hp(async (req, res) => {
    const n = numeroDe(req);
    const [rot, linhas] = await Promise.all([roteiroEfetivo(), linhasDa(req.user.orgId)]);
    exigirAberto(estado(linhas), n);
    const l = linhas.find((x) => x.capitulo === n);
    const cap = rot[n - 1];
    if (!l || respondidas(l.respostas, cap.perguntas.length) < cap.perguntas.length) throw new PennError('Responda as perguntas-guia antes de confirmar.');
    if (l.status === 'confirmado') throw new PennError('Este capítulo já foi confirmado.', 409);
    const sintese = limparSintese(req.body?.sintese);
    const fontes = [...Object.values(l.respostas), ...linhas.filter((x) => x.status === 'confirmado').map((x) => x.sintese)];
    const semFonte = numerosSemFonte(sintese, fontes);
    if (semFonte.length && req.body?.conferiNumeros !== true) {
      return res.status(409).json({ error: `A síntese tem número que não aparece nas suas respostas (${semFonte.join(', ')}). Confira e marque que conferiu, ou tire o número.`, numerosSemFonte: semFonte });
    }
    await db.tx(async (t) => {
      await t.run("UPDATE penn_capitulos SET status = 'confirmado', parada = NULL, sintese = $3, versao = versao + 1, confirmado_por = $4, confirmado_em = now(), atualizado_por = $4, atualizado_em = now() WHERE org_id = $1 AND capitulo = $2", [req.user.orgId, n, sintese, req.user.id]);
      // O PENN informal sobe junto: a síntese e cada resposta viram fragmentos do capítulo.
      await t.run("DELETE FROM penn_fragments WHERE org_id = $1 AND chapter = $2 AND origin = 'Diagnóstico PENN'", [req.user.orgId, n]);
      const textos = [sintese, ...cap.perguntas.map((q, i) => `${q} ${l.respostas[i]}`)];
      for (const tx of textos) await t.run("INSERT INTO penn_fragments (org_id, chapter, text, origin, created_by) VALUES ($1, $2, $3, 'Diagnóstico PENN', $4)", [req.user.orgId, n, tx.slice(0, 1000), req.user.id]);
    });
    await audit({ ...actor(req), action: 'confirmou o capítulo do Diagnóstico PENN', entity: 'penn_diagnostico', entityId: n, after: { capitulo: n, titulo: cap.titulo, numerosConferidos: semFonte } });
    const est = estado(await linhasDa(req.user.orgId));
    res.json({ ok: true, atual: est.atual, progresso: est.atual ? progressoTexto(est.atual, rot[est.atual - 1].titulo) : 'Os 9 capítulos estão confirmados' });
  }));

  app.post('/api/penn/diagnostico/:n/reabrir', requireOrg('planejamento'), soDono, hp(async (req, res) => {
    const n = numeroDe(req);
    const r = await db.get("UPDATE penn_capitulos SET status = 'em_andamento', atualizado_por = $3, atualizado_em = now() WHERE org_id = $1 AND capitulo = $2 AND status = 'confirmado' RETURNING capitulo", [req.user.orgId, n, req.user.id]);
    if (!r) throw new PennError('Só dá para reabrir um capítulo confirmado.', 409);
    await audit({ ...actor(req), action: 'reabriu o capítulo do Diagnóstico PENN', entity: 'penn_diagnostico', entityId: n });
    res.json({ ok: true });
  }));

  // O método sabe parar: o dono registra o que falta e quem decide; o capítulo seguinte continua fechado.
  app.post('/api/penn/diagnostico/:n/parar', requireOrg('planejamento'), soDono, hp(async (req, res) => {
    const n = numeroDe(req);
    const linhas = await linhasDa(req.user.orgId);
    exigirAberto(estado(linhas), n);
    if (linhas.find((l) => l.capitulo === n)?.status === 'confirmado') throw new PennError('Capítulo confirmado não para: reabra antes.', 409);
    const p = { ...limparParada(req.body), em: new Date().toISOString() };
    await db.run(
      `INSERT INTO penn_capitulos (org_id, capitulo, parada, atualizado_por) VALUES ($1, $2, $3, $4)
       ON CONFLICT (org_id, capitulo) DO UPDATE SET parada = EXCLUDED.parada, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()`,
      [req.user.orgId, n, json(p), req.user.id],
    );
    await audit({ ...actor(req), action: 'parou o capítulo do Diagnóstico PENN por falta de informação', entity: 'penn_diagnostico', entityId: n, after: p });
    res.json({ parada: p });
  }));

  app.post('/api/penn/diagnostico/:n/retomar', requireOrg('planejamento'), soDono, hp(async (req, res) => {
    const n = numeroDe(req);
    const r = await db.get('UPDATE penn_capitulos SET parada = NULL, atualizado_por = $3, atualizado_em = now() WHERE org_id = $1 AND capitulo = $2 AND parada IS NOT NULL RETURNING capitulo', [req.user.orgId, n, req.user.id]);
    if (!r) throw new PennError('Este capítulo não está parado.', 409);
    await audit({ ...actor(req), action: 'retomou o capítulo do Diagnóstico PENN', entity: 'penn_diagnostico', entityId: n });
    res.json({ ok: true });
  }));

  app.get('/api/penn/diagnostico/relatorio', requireOrg('planejamento'), hp(async (req, res) => {
    const [rot, linhas] = await Promise.all([roteiroEfetivo(), linhasDa(req.user.orgId)]);
    const empresa = (await db.get('SELECT name FROM organizations WHERE id = $1', [req.user.orgId]))?.name || 'Empresa';
    const md = relatorio({ empresa, roteiroEfetivo: rot, linhas, geradoEm: new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) });
    res.json({ markdown: md });
  }));

  // ---------- Roteiro do PENN (EC11) ----------
  app.get('/api/metodo/penn-roteiro', requireOrg(), soProprietario, hp(async (req, res) => {
    const linhas = await db.all('SELECT capitulo, contexto, perguntas, versao, atualizado_em FROM penn_roteiro WHERE org_id = $1', [req.user.orgId]);
    const rot = roteiro(linhas);
    res.json({ capitulos: rot.map((c) => ({ n: c.n, titulo: c.titulo, decide: c.decide, entrega: c.entrega, contexto: c.contexto, perguntas: c.perguntas, personalizado: c.personalizado, inicial: CAPITULOS[c.n - 1].perguntas })) });
  }));

  app.put('/api/metodo/penn-roteiro/:n', requireOrg(), soProprietario, hp(async (req, res) => {
    const n = numeroDe(req);
    const { contexto, perguntas } = limparRoteiro(req.body);
    await db.run(
      `INSERT INTO penn_roteiro (org_id, capitulo, contexto, perguntas, atualizado_por) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (org_id, capitulo) DO UPDATE SET contexto = EXCLUDED.contexto, perguntas = EXCLUDED.perguntas, versao = penn_roteiro.versao + 1, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()`,
      [req.user.orgId, n, contexto, json(perguntas), req.user.id],
    );
    await audit({ ...actor(req), action: 'atualizou o roteiro do Diagnóstico PENN', entity: 'penn_roteiro', entityId: n, after: { perguntas: perguntas.length } });
    res.json({ ok: true });
  }));

  app.delete('/api/metodo/penn-roteiro/:n', requireOrg(), soProprietario, hp(async (req, res) => {
    const n = numeroDe(req);
    await db.run('DELETE FROM penn_roteiro WHERE org_id = $1 AND capitulo = $2', [req.user.orgId, n]);
    await audit({ ...actor(req), action: 'voltou o roteiro do capítulo ao inicial', entity: 'penn_roteiro', entityId: n });
    res.json({ ok: true });
  }));
}
