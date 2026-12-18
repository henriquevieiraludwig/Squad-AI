// Três conselhos (Governança). As regras ficam em domain/conselho.js.
// - Fiscal: mês fechado, números com origem, consolidação (comparação, desvios contra as metas, alertas).
// - Consultivo Menor (mensal, SWOT obrigatória) e Consultivo Maior (trimestral, PESTAL obrigatória).
// Ao fechar, a ata guarda os números e cada decisão vira tarefa agendada (RN-06).
// Recomendações da IA nascem rascunho; só o dono aceita (vira decisão em rascunho na ata) ou recusa com motivo.
import { db, json } from '../db.js';
import { requireOrg, can } from '../auth.js';
import { inserirRascunho, auditarCriacao, draftView } from '../rascunhos.js';
import { contextoDaAcao } from '../planos.js';
import { lerAcaoAvulsa } from '../../domain/planos.js';
import { RascunhoError } from '../../domain/rascunhos.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { leituraFinanceira } from '../dados.js';
import { podeVerNumeros, escopoDe, ehDonoDoEscopo } from '../escopo.js';
import { pode } from '../../domain/acesso.js';
import { areaIdDe } from '../../shared/catalogoAreas.js';
import { numerosSemOrigem } from '../../domain/numeros.js';
import { completar } from '../agent/completar.js';
import { AgentError } from '../agent/runtime.js';
import {
  ConselhoError,
  checarMes,
  limparRascunho,
  fecharAta,
  tipoConselho,
  ehConsultivo,
  TIPOS_CONSELHO,
  limparAnalise,
  checarAnalise,
  objetivosDaAta,
  periodoDoConselho,
  rotuloPeriodo,
  mesesDoPeriodo,
  mesAnteriorA,
  consolidarFiscal,
  lerRecomendacoes,
  decidirRecomendacao,
  fontesParaRecomendar,
  mesEmBrasilia,
  acaoDaRecomendacao,
  acaoDoApontamento,
  apontamentoPorChave,
  checarPodeLevar,
  levadaAtiva,
  SWOT,
  PESTEL,
  SEM_NUMEROS_FISCAL,
} from '../../domain/conselho.js';

const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const ehDono = (u) => u.role === 'owner';

const hc = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof ConselhoError) return res.status(err.status || 400).json({ error: err.message });
      if (err instanceof RascunhoError) return res.status(err.status || 400).json({ error: err.message });
      if (err instanceof AgentError) return res.status(err.status || 502).json({ error: err.message });
      throw err;
    }
  });

const view = (r) => {
  const kind = tipoConselho(r.kind);
  return {
    id: r.id,
    month: r.month,
    kind,
    label: TIPOS_CONSELHO[kind].label,
    periodLabel: rotuloPeriodo(kind, r.month),
    analysis: ehConsultivo(kind) ? r.analysis || null : null,
    participants: r.participants,
    agenda: r.agenda,
    notes: r.notes,
    decisions: r.decisions,
    numbers: r.numbers,
    recommendations: r.recommendations || [],
    apontamentosLevados: r.apontamentos_levados || {},
    status: r.status,
    closedAt: r.closed_at,
    createdAt: r.created_at,
  };
};

async function load(req) {
  const r = await db.get('SELECT * FROM councils WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.user.orgId]);
  if (!r) throw Object.assign(new ConselhoError('Conselho não encontrado.'), { status: 404 });
  return r;
}

// Números (e as recomendações do Fiscal, que falam deles) só para quem vê números (podeVerNumeros, em
// server/escopo.js: a matriz, para todos, inclusive o dono). A recomendação aceita
// vira decisão com o "porquê" escrito sobre os números: no Fiscal, esse porquê também fica oculto (na tela, na
// lista e na ata). A tarefa criada ao fechar leva o porquê inteiro: quem fecha é o dono ou quem age nas áreas
// das decisões, e o responsável escolhido pelo dono precisa do motivo para executar (RN-06).
const SEM_NUMEROS = { status: 'sem_acesso', kpis: {}, dre: [], avisos: ['Os números do financeiro são vistos por quem tem acesso à área Financeiro.'] };
export const PORQUE_OCULTO = 'Motivo com números do financeiro: visível só para quem vê a área Financeiro.';
const mascarar = (decisoes) => (decisoes || []).map((d) => (d.recomendacaoId ? { ...d, why: PORQUE_OCULTO } : d));
function ocultar(c, ve) {
  if (ve) return c;
  const sem = { ...c, numbers: c.numbers ? SEM_NUMEROS : c.numbers };
  return c.kind === 'fiscal' ? { ...sem, recommendations: [], apontamentosLevados: {}, decisions: mascarar(c.decisions) } : sem;
}
async function comNumeros(req, c) {
  return ocultar(c, await podeVerNumeros(req.user));
}

// Metas de indicador do Financeiro (objetivos ativos) que o Fiscal confronta com o mês.
async function metasDoFinanceiro(orgId) {
  const rows = await db.all(
    `SELECT g.id, g.title, g.kpi_id, g.target, g.direction FROM goals g JOIN objectives o ON o.id = g.objective_id AND o.org_id = g.org_id
      WHERE g.org_id = $1 AND g.kind = 'indicador' AND g.kpi_area = 'financeiro' AND o.status <> 'cancelado' ORDER BY g.id`,
    [orgId],
  );
  return rows.map((g) => ({ id: g.id, title: g.title, kpiId: g.kpi_id, target: g.target === null ? null : Number(g.target), direction: g.direction }));
}

// Leitura do mês do Fiscal com a consolidação (mês anterior e metas). Tudo vem das cargas aprovadas.
async function numerosDoFiscal(orgId, mes) {
  const atual = await leituraFinanceira(orgId, mes);
  if (atual.status !== 'ok') return { ...atual, consolidacao: consolidarFiscal({ mes, atual }) };
  const anterior = await leituraFinanceira(orgId, mesAnteriorA(mes));
  return { ...atual, consolidacao: consolidarFiscal({ mes, atual, anterior, metas: await metasDoFinanceiro(orgId) }) };
}

// Itens levados ao plano: o estado vem do último rascunho do grupo na fila (aguardando, aprovado com a tarefa,
// recusado com o motivo). O estado é lido, nunca gravado (semEstado antes de gravar).
async function comEstadoDasLevadas(q, orgId, c) {
  const marcas = [...(c.recommendations || []).map((r) => r.levadaAoPlano), ...Object.values(c.apontamentosLevados || {})].filter(Boolean);
  if (!marcas.length) return c;
  const ids = [...new Set(marcas.map((m) => Number(m.draftId)))];
  const rows = await q.all(
    `SELECT d.id AS draft_id, u.id AS ultimo, u.status, u.reason, u.result FROM ai_drafts d
       JOIN LATERAL (SELECT id, status, reason, result FROM ai_drafts x WHERE x.org_id = d.org_id AND x.group_id = d.group_id ORDER BY x.version DESC LIMIT 1) u ON true
      WHERE d.org_id = $1 AND d.id = ANY($2::int[])`,
    [orgId, ids],
  );
  const est = (m) => {
    const r = rows.find((x) => x.draft_id === Number(m.draftId));
    return r ? { ...m, estado: { status: r.status, motivo: r.reason || '', tarefa: r.result?.tarefas?.[0] || null, rascunho: r.ultimo } } : m;
  };
  return {
    ...c,
    recommendations: (c.recommendations || []).map((r) => (r.levadaAoPlano ? { ...r, levadaAoPlano: est(r.levadaAoPlano) } : r)),
    apontamentosLevados: Object.fromEntries(Object.entries(c.apontamentosLevados || {}).map(([k, m]) => [k, est(m)])),
  };
}
const semEstadoMarca = (m) => {
  if (!m) return m;
  const { estado, ...resto } = m;
  return resto;
};
const semEstado = (recs) => recs.map((r) => (r.levadaAoPlano ? { ...r, levadaAoPlano: semEstadoMarca(r.levadaAoPlano) } : r));
const ESTADO_LEVADA = { rascunho: 'aguarda aprovação na fila', aprovado: 'aprovada', recusado: 'recusada na fila', substituido: 'substituída' };
const textoLevada = (m) => `rascunho nº ${m.estado?.rascunho || m.draftId} · ${ESTADO_LEVADA[m.estado?.status] || 'aguarda aprovação na fila'}${m.estado?.tarefa ? ` · tarefa nº ${m.estado.tarefa}` : ''}${m.estado?.status === 'recusado' && m.estado.motivo ? `: ${m.estado.motivo}` : ''}`;

// Grava o rascunho 'acao' (com os rótulos para a fila: responsável, objetivo, meta) na transação aberta.
async function rascunhoDaAcao(t, req, cv, { titulo, content }) {
  const orgId = req.user.orgId;
  const { equipe, objetivos, ctx } = await contextoDaAcao(t, orgId);
  const acao = lerAcaoAvulsa(content, ctx); // mesma regra da aprovação: 5W2H completo, equipe, objetivo e meta desta empresa
  const obj = objetivos.find((o) => o.id === acao.objectiveId);
  const rotulado = {
    ...acao,
    origem: { ...content.origem, ...acao.origem },
    responsavelNome: equipe.find((p) => p.id === acao.responsibleId)?.nome || null,
    objetivoTitulo: obj?.title || null,
    metaTitulo: obj?.metas?.find((m) => m.id === acao.goalId)?.title || null,
  };
  return inserirRascunho(t, { orgId, kind: 'acao', area: acao.area, title: titulo, content: rotulado, origin: 'conselho', originId: cv.id, userId: req.user.id });
}

const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Texto da ata: o que foi decidido, por quem, com as tarefas geradas e os números com origem.
function minutesText(c, org, people) {
  const nome = (id) => people.find((p) => p.id === id)?.name || '—';
  const linhas = [`Ata do ${c.label} · ${org} · ${c.periodLabel}`, '', `Participantes: ${c.participants.join(', ')}`];
  if (ehConsultivo(c.kind)) {
    const a = c.analysis || {};
    const sec = (titulo, obj, lista) => {
      // Na ordem da análise (o JSONB do banco não guarda a ordem das chaves).
      const itens = lista.filter(([k]) => obj?.[k]);
      if (itens.length) linhas.push('', `${titulo}:`, ...itens.map(([k, label]) => `- ${label}: ${obj[k]}`));
    };
    sec('SWOT', a.swot, SWOT);
    sec('PESTAL', a.pestel, PESTEL);
  } else if (c.numbers?.status === 'ok') {
    linhas.push('', `Números de ${c.month} (fonte: cargas aprovadas):`);
    for (const [k, v] of Object.entries(c.numbers.kpis)) linhas.push(`- ${k}: ${brl(v.valor)} (${v.formula})`);
    const al = c.numbers.consolidacao?.alertas || [];
    if (al.length) linhas.push('', 'Alertas:', ...al.map((x) => `- ${x.texto}`));
  } else if (c.numbers?.status === 'sem_acesso') linhas.push('', `Números do mês: ${c.numbers.avisos[0]}`);
  else linhas.push('', 'Números do mês: sem fonte de dados aprovada para o período.');
  if (c.agenda) linhas.push('', `Pauta: ${c.agenda}`);
  if (c.notes) linhas.push('', `Discussão: ${c.notes}`);
  const decididas = (c.recommendations || []).filter((r) => r.status !== 'rascunho');
  if (decididas.length) {
    linhas.push('', 'Recomendações da IA (decididas pelo dono):');
    for (const r of decididas) linhas.push(`- ${r.texto} · ${r.status === 'aceita' ? 'aceita' : `recusada: ${r.motivo}`}`);
  }
  const levadas = (c.recommendations || []).filter((r) => r.levadaAoPlano);
  const aps = Object.entries(c.apontamentosLevados || {});
  if (levadas.length || aps.length) {
    linhas.push('', 'Levados para o plano de ação:');
    for (const r of levadas) linhas.push(`- Recomendação: ${r.texto} · ${textoLevada(r.levadaAoPlano)}`);
    const al = c.numbers?.consolidacao?.alertas || [];
    for (const [k, m] of aps) linhas.push(`- Apontamento: ${al.find((x) => x.chave === k)?.texto || k} · ${textoLevada(m)}`);
  }
  linhas.push('', 'Decisões:');
  c.decisions.forEach((d, i) => linhas.push(`${i + 1}. ${d.what}. Por quê: ${d.why}. Responsável: ${nome(d.responsibleId)}. Prazo: ${d.dueDate}.${d.taskId ? ` Tarefa nº ${d.taskId}.` : ''}${d.objectiveId ? ` Virou objetivo da empresa nº ${d.objectiveId}.` : ''}`));
  return linhas.join('\n');
}

// Pedido ao modelo: só os dados do conselho, com a instrução de não trazer número que não esteja neles.
const SISTEMA_RECOMENDACOES = `Você é o PENN, o gestor de IA que apoia os conselhos de uma pequena ou média empresa brasileira.
Leia os dados do conselho e proponha de 3 a 6 recomendações práticas para o dono decidir.
Regras: use só o que está nos dados; não invente números (se citar um número, ele precisa estar nos dados, escrito igual);
cada recomendação é uma ação concreta, curta, em português do Brasil.
Responda SOMENTE com um JSON: [{"texto": "o que fazer", "porque": "o motivo, com base nos dados"}].`;

function dadosParaRecomendar(c) {
  if (c.kind === 'fiscal') {
    const n = c.numbers;
    if (n?.status !== 'ok') throw new ConselhoError('Sem números aprovados do mês: o PENN não recomenda sem fonte. Aprove a carga do mês na Fundação.');
    const con = n.consolidacao || {};
    return {
      conselho: c.label,
      mes: c.month,
      resultados: (con.resultados || []).map((r) => ({ indicador: r.label, valor: r.valor, mesAnterior: r.mesAnterior, valorAnterior: r.anterior, variacaoPercentual: r.variacao })),
      desviosContraMetas: (con.desvios || []).map((d) => ({ meta: d.titulo, alvo: d.alvo, valor: d.valor, diferenca: d.diferenca })),
      alertas: (con.alertas || []).map((a) => a.texto),
      discussao: c.notes || '',
    };
  }
  const a = c.analysis || {};
  const tem = (o) => Object.values(o || {}).some((v) => String(v || '').trim());
  if (!tem(a.swot) && !tem(a.pestel) && !String(c.notes || '').trim()) {
    throw new ConselhoError(`Escreva a análise ${c.kind === 'consultivo_menor' ? 'SWOT' : 'PESTAL'} ou a discussão antes de pedir recomendações.`);
  }
  const bloco = (o, lista) => Object.fromEntries(lista.filter(([k]) => o?.[k]).map(([k, l]) => [l, o[k]]));
  return { conselho: c.label, periodo: c.periodLabel, swot: bloco(a.swot, SWOT), pestal: bloco(a.pestel, PESTEL), pauta: c.agenda || '', discussao: c.notes || '' };
}

export function registerConselhoRoutes(app) {
  app.get('/api/councils', requireOrg('conselho'), hc(async (req, res) => {
    const kind = tipoConselho(req.query.kind);
    const rows = await db.all("SELECT * FROM councils WHERE org_id = $1 AND COALESCE(kind, 'fiscal') = $2 ORDER BY month DESC", [req.user.orgId, kind]);
    const ve = await podeVerNumeros(req.user);
    res.json({ councils: rows.map(view).map((c) => ocultar(c, ve)) });
  }));

  app.post('/api/councils', requireOrg('conselho'), hc(async (req, res) => {
    const kind = tipoConselho(req.body?.kind);
    const month = periodoDoConselho(kind, checarMes(String(req.body?.month || '')));
    const label = TIPOS_CONSELHO[kind].label;
    if (kind === 'fiscal' && month >= mesEmBrasilia()) throw new ConselhoError('O Conselho Fiscal olha um mês já fechado. Escolha um mês anterior ao atual.');
    const meses = mesesDoPeriodo(kind, month);
    if (await db.get("SELECT 1 FROM councils WHERE org_id = $1 AND COALESCE(kind, 'fiscal') = $2 AND month BETWEEN $3 AND $4", [req.user.orgId, kind, meses[0], meses[meses.length - 1]])) {
      throw new ConselhoError(`Já existe o ${label} de ${rotuloPeriodo(kind, month)}.`);
    }
    const r = await db.get('INSERT INTO councils (org_id, month, participants, created_by, kind) VALUES ($1, $2, $3, $4, $5) RETURNING *', [req.user.orgId, month, json([req.user.name]), req.user.id, kind]);
    await audit({ ...actor(req), action: `abriu ${label}`, entity: 'conselho', entityId: r.id, after: { month, kind } });
    res.status(201).json({ council: view(r) });
  }));

  app.get('/api/councils/:id', requireOrg('conselho'), hc(async (req, res) => {
    const c = view(await load(req));
    const numbers = c.kind !== 'fiscal' ? null : c.status === 'fechada' ? c.numbers : await numerosDoFiscal(req.user.orgId, c.month);
    res.json({ council: await comNumeros(req, await comEstadoDasLevadas(db, req.user.orgId, { ...c, numbers })) });
  }));

  app.put('/api/councils/:id', requireOrg('conselho'), hc(async (req, res) => {
    const c = await load(req);
    if (c.status === 'fechada') throw new ConselhoError('Esta ata já foi fechada e não muda mais.');
    const d = limparRascunho({ participantes: req.body?.participants, pauta: req.body?.agenda, notas: req.body?.notes, decisoes: req.body?.decisions });
    // Quem não vê o financeiro recebeu o porquê oculto: ao salvar, o porquê guardado volta (não grava a máscara).
    if (tipoConselho(c.kind) === 'fiscal' && !(await podeVerNumeros(req.user))) {
      d.decisoes = d.decisoes.map((x) => {
        const antes = x.recomendacaoId && (c.decisions || []).find((y) => Number(y.recomendacaoId) === x.recomendacaoId);
        return antes ? { ...x, why: antes.why } : x.why === PORQUE_OCULTO ? { ...x, why: '' } : x;
      });
    }
    const analysis = ehConsultivo(c.kind) && req.body?.analysis ? limparAnalise(req.body.analysis, c.kind) : null;
    const r = await db.get('UPDATE councils SET participants = $3, agenda = $4, notes = $5, decisions = $6, analysis = COALESCE($7::jsonb, analysis) WHERE id = $1 AND org_id = $2 RETURNING *', [c.id, req.user.orgId, json(d.participantes), d.pauta, d.notas, json(d.decisoes), analysis ? json(analysis) : null]);
    res.json({ council: await comNumeros(req, view(r)) });
  }));

  // Fechar a ata: valida (SWOT no Menor, PESTAL no Maior), guarda os números e cria as tarefas (estado 2, agenda).
  app.post('/api/councils/:id/close', requireOrg('conselho'), hc(async (req, res) => {
    const c = await load(req);
    const kind = tipoConselho(c.kind);
    if (c.status === 'fechada') throw new ConselhoError('Esta ata já foi fechada e não muda mais.');
    checarAnalise(kind, c.analysis);
    const pessoas = await db.all('SELECT id, area FROM users WHERE org_id = $1', [req.user.orgId]);
    const equipe = pessoas.map((u) => u.id);
    // Cada decisão vira tarefa na área de quem a executa (escopo por área).
    const areaDe = (id) => areaIdDe(pessoas.find((u) => u.id === id)?.area) || null;
    const tarefas = fecharAta({ status: c.status, participantes: c.participants, decisoes: c.decisions }, { equipe });
    const consultivo = ehConsultivo(kind);
    const label = TIPOS_CONSELHO[kind].label;
    const numbers = consultivo ? null : await numerosDoFiscal(req.user.orgId, c.month);
    // Consultivos: decisões marcadas viram objetivos da empresa (retroalimentam o planejamento estratégico).
    const objetivos = consultivo ? objetivosDaAta(c.decisions, { hoje: new Date().toISOString().slice(0, 10) }) : [];
    // Quem fecha cria as tarefas: o dono, ou quem age em todas as áreas que as decisões tocam (mesma regra de
    // POST /api/tasks). Objetivo da empresa é estratégia: só o dono.
    const esc = await escopoDe(req.user);
    if (!ehDonoDoEscopo(esc)) {
      const fora = tarefas.some((s) => {
        if (esc.abaixo.includes(s.responsibleId)) return false;
        const area = areaDe(s.responsibleId);
        return !area || !pode(esc, area, 'agir') || esc.soPropriasTarefas;
      });
      if (fora || objetivos.length) return res.status(403).json({ error: 'Só o dono, ou quem responde por todas as áreas das decisões, fecha esta ata.' });
    }
    const decisions = await db.tx(async (t) => {
      const out = [];
      for (let i = 0; i < tarefas.length; i++) {
        const s = tarefas[i];
        const row = await t.get(
          `INSERT INTO tasks (org_id, what, why, where_text, how, how_much, responsible_id, level, state, due_date, origin, created_by, area)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'conselho', $11, $12) RETURNING id`,
          [req.user.orgId, s.what, s.why, s.where, s.how, s.howMuch, s.responsibleId, s.level, s.state, s.dueDate, req.user.id, areaDe(s.responsibleId)],
        );
        out.push({ ...c.decisions[i], taskId: row.id });
      }
      for (const o of objetivos) {
        const obj = await t.get(
          `INSERT INTO objectives (org_id, area, parent_id, title, why, period_start, period_end, owner_id, created_by, origin, origin_id)
           VALUES ($1, NULL, NULL, $2, $3, $4, $5, $6, $7, 'conselho', $8) RETURNING id`,
          [req.user.orgId, o.title, o.why, o.start, o.end, o.ownerId, req.user.id, c.id],
        );
        out[o.indice] = { ...out[o.indice], objectiveId: obj.id };
      }
      await t.run("UPDATE councils SET status = 'fechada', decisions = $3, numbers = $4, closed_by = $5, closed_at = now() WHERE id = $1 AND org_id = $2", [c.id, req.user.orgId, json(out), json(numbers), req.user.id]);
      return out;
    });
    await audit({ ...actor(req), action: `fechou a ata do ${label}`, entity: 'conselho', entityId: c.id, before: { status: 'aberta' }, after: { status: 'fechada', month: c.month, tarefas: decisions.map((d) => d.taskId), objetivos: decisions.map((d) => d.objectiveId).filter(Boolean) } });
    res.json({ ok: true, tasks: decisions.map((d) => d.taskId), objectives: decisions.map((d) => d.objectiveId).filter(Boolean) });
  }));

  // Recomendações da IA: só o dono pede. Nascem rascunho; as ainda não decididas são trocadas pelas novas.
  // O modelo responde fora da transação; a gravação relê o conselho com trava e preserva o que já foi decidido.
  app.post('/api/councils/:id/recommendations', requireOrg('conselho'), hc(async (req, res) => {
    if (!ehDono(req.user)) return res.status(403).json({ error: 'Só o dono pede recomendações ao PENN.' });
    const row = await load(req);
    if (row.status === 'fechada') throw new ConselhoError('Esta ata já foi fechada e não muda mais.');
    // As recomendações do Fiscal falam dos números do mês: quem não os vê (a matriz vale para o dono) não as pede.
    if (tipoConselho(row.kind) === 'fiscal' && !(await podeVerNumeros(req.user))) return res.status(403).json({ error: SEM_NUMEROS_FISCAL });
    const c = view(row);
    if (c.kind === 'fiscal') c.numbers = await numerosDoFiscal(req.user.orgId, c.month);
    const dados = dadosParaRecomendar(c);
    const prompt = `Dados do conselho (JSON):\n${JSON.stringify(dados, null, 2)}`;
    const texto = await completar({ orgId: req.user.orgId, system: SISTEMA_RECOMENDACOES, prompt, maxTokens: 1500 });
    const { recomendacoes, barradas } = lerRecomendacoes(texto, { fontes: fontesParaRecomendar(dados), numerosSemOrigem });
    const agora = new Date().toISOString();
    const { lista, novas } = await db.tx(async (t) => {
      const atual = await t.get('SELECT status, recommendations FROM councils WHERE id = $1 AND org_id = $2 FOR UPDATE', [c.id, req.user.orgId]);
      if (!atual || atual.status === 'fechada') throw new ConselhoError('Esta ata já foi fechada e não muda mais.');
      const existentes = atual.recommendations || [];
      let prox = existentes.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
      const nv = recomendacoes.map((r) => ({ id: ++prox, texto: r.texto, porque: r.porque, status: 'rascunho', motivo: '', origem: 'ia', geradaEm: agora, decididaPor: null, decididaEm: null }));
      const l = [...existentes.filter((r) => r.status !== 'rascunho' || r.levadaAoPlano), ...nv];
      await t.run('UPDATE councils SET recommendations = $3 WHERE id = $1 AND org_id = $2', [c.id, req.user.orgId, json(l)]);
      return { lista: l, novas: nv };
    });
    await audit({ orgId: req.user.orgId, actorType: 'agente', actorLabel: 'PENN', action: `propôs recomendações ao ${c.label}`, entity: 'conselho', entityId: c.id, after: { rascunhos: novas.map((r) => r.id), barradasPelaRN01: barradas, pedidoPor: req.user.name } });
    res.json({ recommendations: lista, barradas });
  }));

  // Decisão do dono: aceitar vira decisão em rascunho na ata (responsável e prazo ainda a completar); recusar exige motivo.
  // Ler, decidir e gravar com o conselho travado: duas decisões ao mesmo tempo não duplicam a decisão da ata.
  app.post('/api/councils/:id/recommendations/:rid/decide', requireOrg('conselho'), hc(async (req, res) => {
    if (!ehDono(req.user)) return res.status(403).json({ error: 'Só o dono aceita ou recusa recomendações da IA.' });
    const row0 = await load(req); // 404 para conselho de outra empresa
    // Ninguém decide o que não vê: recomendação do Fiscal pede acesso ao financeiro (a matriz vale para o dono).
    if (tipoConselho(row0.kind) === 'fiscal' && !(await podeVerNumeros(req.user))) return res.status(403).json({ error: SEM_NUMEROS_FISCAL });
    const rid = Number(req.params.rid);
    const { c, depois, lista, decisions } = await db.tx(async (t) => {
      const row = await t.get('SELECT * FROM councils WHERE id = $1 AND org_id = $2 FOR UPDATE', [Number(req.params.id), req.user.orgId]);
      if (row.status === 'fechada') throw new ConselhoError('Esta ata já foi fechada e não muda mais.');
      const cv = await comEstadoDasLevadas(t, req.user.orgId, view(row));
      const antes = cv.recommendations.find((r) => Number(r.id) === rid);
      const dep = { ...decidirRecomendacao(antes, { aceitar: Boolean(req.body?.aceitar), motivo: req.body?.motivo }), decididaPor: req.user.id, decididaEm: new Date().toISOString() };
      if (dep.levadaAoPlano && !levadaAtiva(dep.levadaAoPlano)) delete dep.levadaAoPlano; // recusada na fila: decidida aqui agora
      const l = semEstado(cv.recommendations.map((r) => (Number(r.id) === rid ? dep : r)));
      let dec = cv.decisions;
      if (dep.status === 'aceita' && !dec.some((d) => Number(d.recomendacaoId) === rid)) {
        dec = limparRascunho({ decisoes: [...dec.filter((d) => d.what || d.why), { what: dep.texto, why: dep.porque, level: 'importante', recomendacaoId: rid }] }).decisoes;
      }
      await t.run('UPDATE councils SET recommendations = $3, decisions = $4 WHERE id = $1 AND org_id = $2', [cv.id, req.user.orgId, json(l), json(dec)]);
      return { c: cv, depois: dep, lista: l, decisions: dec };
    });
    await audit({ ...actor(req), action: depois.status === 'aceita' ? `aceitou recomendação da IA no ${c.label}` : `recusou recomendação da IA no ${c.label}`, entity: 'conselho', entityId: c.id, before: { recomendacao: rid, status: 'rascunho' }, after: { recomendacao: rid, status: depois.status, motivo: depois.motivo || undefined } });
    res.json({ recommendation: depois, council: await comNumeros(req, { ...c, recommendations: lista, decisions }) });
  }));

  // "Levar para o plano": a recomendação (ou o apontamento do Fiscal) vira rascunho de ação ('acao') na fila do
  // Planejamento, com o 5W2H que o dono completou. Nenhuma tarefa nasce aqui: ela nasce quando o dono aprovar o
  // rascunho (aplicador 'acao'). Conselho travado: o mesmo item não vai duas vezes. Vale com a ata fechada.
  async function podeLevar(req, kind) {
    checarPodeLevar({ dono: ehDono(req.user), temPlanejamento: can(req.user, 'planejamento'), veNumeros: kind !== 'fiscal' || (await podeVerNumeros(req.user)) });
  }

  app.post('/api/councils/:id/recommendations/:rid/levar-ao-plano', requireOrg('conselho'), hc(async (req, res) => {
    const row0 = await load(req); // 404 para conselho de outra empresa
    await podeLevar(req, tipoConselho(row0.kind));
    const rid = Number(req.params.rid);
    const orgId = req.user.orgId;
    const { draft, c } = await db.tx(async (t) => {
      const row = await t.get('SELECT * FROM councils WHERE id = $1 AND org_id = $2 FOR UPDATE', [row0.id, orgId]);
      const cv = await comEstadoDasLevadas(t, orgId, view(row));
      const rec = cv.recommendations.find((r) => Number(r.id) === rid);
      const d = await rascunhoDaAcao(t, req, cv, acaoDaRecomendacao(rec, req.body || {}, { conselho: cv }));
      const l = cv.recommendations.map((r) => (Number(r.id) === rid ? { ...r, levadaAoPlano: { draftId: d.id, em: new Date().toISOString(), por: req.user.id } } : r));
      await t.run('UPDATE councils SET recommendations = $3 WHERE id = $1 AND org_id = $2', [cv.id, orgId, json(semEstado(l))]);
      return { draft: d, c: await comEstadoDasLevadas(t, orgId, { ...cv, recommendations: semEstado(l) }) };
    });
    await auditarCriacao(draft, { userId: req.user.id, userName: req.user.name });
    await audit({ ...actor(req), action: `levou recomendação do ${c.label} para o plano`, entity: 'conselho', entityId: c.id, after: { recomendacao: rid, rascunho: draft.id } });
    res.status(201).json({ draft: draftView(draft), council: await comNumeros(req, c) });
  }));

  // Apontamento do Fiscal (alerta da consolidação): o servidor relê o alerta pela chave (números guardados na ata
  // fechada, ou a leitura de agora com a ata aberta). O texto do alerta nunca vem do cliente: é o "por quê".
  app.post('/api/councils/:id/apontamentos/levar-ao-plano', requireOrg('conselho'), hc(async (req, res) => {
    const row0 = await load(req);
    if (tipoConselho(row0.kind) !== 'fiscal') throw new ConselhoError('Apontamentos de números são do Conselho Fiscal.');
    await podeLevar(req, 'fiscal');
    const orgId = req.user.orgId;
    const chave = String(req.body?.chave || '');
    const numeros = row0.status === 'fechada' ? row0.numbers : await numerosDoFiscal(orgId, row0.month);
    const ap = apontamentoPorChave(numeros?.consolidacao, chave);
    const { draft, c } = await db.tx(async (t) => {
      const row = await t.get('SELECT * FROM councils WHERE id = $1 AND org_id = $2 FOR UPDATE', [row0.id, orgId]);
      const cv = await comEstadoDasLevadas(t, orgId, view(row));
      const d = await rascunhoDaAcao(t, req, cv, acaoDoApontamento(ap, req.body || {}, { conselho: cv, marca: cv.apontamentosLevados[chave] }));
      const marcas = { ...Object.fromEntries(Object.entries(cv.apontamentosLevados).map(([k, m]) => [k, semEstadoMarca(m)])), [chave]: { draftId: d.id, em: new Date().toISOString(), por: req.user.id } };
      await t.run('UPDATE councils SET apontamentos_levados = $3 WHERE id = $1 AND org_id = $2', [cv.id, orgId, json(marcas)]);
      return { draft: d, c: await comEstadoDasLevadas(t, orgId, { ...cv, apontamentosLevados: marcas, numbers: numeros }) };
    });
    await auditarCriacao(draft, { userId: req.user.id, userName: req.user.name });
    await audit({ ...actor(req), action: `levou apontamento do ${c.label} para o plano`, entity: 'conselho', entityId: c.id, after: { apontamento: chave, rascunho: draft.id } });
    res.status(201).json({ draft: draftView(draft), council: await comNumeros(req, c) });
  }));

  app.get('/api/councils/:id/minutes', requireOrg('conselho'), hc(async (req, res) => {
    const c = await load(req);
    const [org, people] = await Promise.all([db.get('SELECT name FROM organizations WHERE id = $1', [req.user.orgId]), db.all('SELECT id, name FROM users WHERE org_id = $1', [req.user.orgId])]);
    // Ata aberta do Fiscal: os números de agora (como na tela); fechada: os guardados no fechamento.
    const v = view(c);
    if (v.kind === 'fiscal' && v.status !== 'fechada') v.numbers = await numerosDoFiscal(req.user.orgId, v.month);
    res.json({ status: c.status, text: minutesText(await comNumeros(req, await comEstadoDasLevadas(db, req.user.orgId, v)), org.name, people) });
  }));
}
