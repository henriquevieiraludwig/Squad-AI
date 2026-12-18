// Planos de ação em cascata: Plano Geral (dono) → Planos dos Setores, e a ação avulsa ('acao', por exemplo uma
// recomendação de conselho levada para o plano). A IA só gera rascunhos (server/rascunhos.js); nada vira objetivo,
// meta ou tarefa antes da aprovação do dono. As regras de leitura ficam em domain/planos.js e valem duas vezes:
// na proposta e de novo na aprovação, contra o banco daquele momento.
// RN-01: a proposta não pode trazer número sem origem (dados do sistema, respostas do dono, pedido de ajuste).
import { db } from './db.js';
import { limitsFor } from './usage.js';
import { AREAS_PENN, AREA_BY_ID, AREA_IDS, areaIdDe, areaContratada } from '../shared/catalogoAreas.js';
import { RascunhoError } from '../domain/rascunhos.js';
import { lerPlanoGeral, lerPlanoSetor, lerAcaoAvulsa, quantiasSemOrigem } from '../domain/planos.js';
import { schedule } from '../domain/tasks.js';
import { criarRascunho, registrarAplicador, registrarAjustador, registrarConferencia, vigente, recusasRecentes } from './rascunhos.js';
import { contextoDaEmpresa, indicadorExiste, pedirComBarreira as pedirComBarreiraComum, pedidosDoGrupo, conferirAlvos, valoresDeIndicador } from './planejamento.js';
// Fonte de ALVO de meta: só valores de indicador com origem, alvos das metas oficiais e pedidos do dono (nunca contagens).
const fontesDeAlvo = (contexto, pais, pedidos) => [valoresDeIndicador(contexto), JSON.stringify(pais.flatMap((o) => o.metas.map((m) => m.target)).filter((v) => v !== null)), ...pedidos];

const hojeISO = () => new Date().toISOString().slice(0, 10);
const dia = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

// ---------- Dados da própria empresa (q = db ou a transação da aprovação) ----------
export async function objetivosAtivos(q, orgId, { area } = {}) {
  const objs = await q.all(
    `SELECT id, title, why, area, parent_id, period_start, period_end FROM objectives
      WHERE org_id = $1 AND status = 'ativo' AND ${area === undefined ? 'TRUE' : area === null ? 'area IS NULL' : 'area = $2'} ORDER BY id`,
    area ? [orgId, area] : [orgId],
  );
  const ids = objs.map((o) => o.id);
  const metas = ids.length ? await q.all('SELECT id, objective_id, title, kind, kpi_area, kpi_id, target, direction FROM goals WHERE org_id = $1 AND objective_id = ANY($2::int[]) ORDER BY id', [orgId, ids]) : [];
  return objs.map((o) => ({
    id: o.id,
    title: o.title,
    why: o.why,
    area: o.area,
    parentId: o.parent_id,
    start: dia(o.period_start),
    end: dia(o.period_end),
    metas: metas.filter((m) => m.objective_id === o.id).map((m) => ({ id: m.id, title: m.title, kind: m.kind, kpiArea: m.kpi_area, kpiId: m.kpi_id, target: m.target === null ? null : Number(m.target), direction: m.direction })),
  }));
}

export async function equipeDaEmpresa(q, orgId) {
  const rows = await q.all('SELECT id, name, role, area, job_title FROM users WHERE org_id = $1 ORDER BY id', [orgId]);
  return rows.map((u) => ({ id: u.id, nome: u.name, cargo: u.job_title || '', area: areaIdDe(u.area), dono: u.role === 'owner' }));
}

// Áreas ativas e contratadas da empresa, com quem pode responder pelas ações de cada uma.
export async function areasAtivas(q, orgId) {
  const [cfg, limits] = await Promise.all([q.all('SELECT area, active, responsavel_id FROM area_settings WHERE org_id = $1', [orgId]), limitsFor(orgId, q)]);
  return AREAS_PENN.filter((a) => areaContratada(a, limits.modules) && cfg.find((c) => c.area === a.id)?.active !== false).map((a) => ({ id: a.id, label: a.label, responsavelId: cfg.find((c) => c.area === a.id)?.responsavel_id || null }));
}

// Quem pode ser responsável por ação do setor: as pessoas da área, o responsável nomeado da área e o dono.
export const quemDaArea = (equipe, area) => equipe.filter((p) => p.area === area.id || p.id === area.responsavelId || p.dono).map((p) => p.id);

// ---------- Pedido à IA com barreira RN-01 ----------
const REGRAS = `Você é o PENN, conselheiro de gestão de pequenas e médias empresas brasileiras, trabalhando junto com o dono.
Escreva em português do Brasil, direto e concreto.
Regra de números (RN-01): use só números que aparecem nos DADOS enviados ou no pedido do dono. Nunca estime nem invente
valores, percentuais ou quantias (inclusive no "quanto" das ações). Se não souber o custo, escreva "a definir com o dono".
Toda ação tem 5W2H completo: what (o quê), why (por quê), where (onde), dueDate (quando, AAAA-MM-DD), responsibleId (quem:
o id de uma pessoa da lista enviada), how (como), howMuch (quanto) e level (critico, importante ou rotina = prioridade).
Tudo o que você escrever é um RASCUNHO que o dono vai revisar e aprovar.
Responda só com um objeto JSON, sem texto fora dele.`;

// Barreira RN-01: a mesma do planejamento (server/planejamento.js), com as instruções e o limite dos planos e sem os
// rótulos copiados do banco na conferência.
const pedirComBarreira = (args) => pedirComBarreiraComum({ system: REGRAS, maxTokens: 6000, preparar: semRotulos, ...args });
// Dados oficiais que valem como fonte: objetivos e metas aprovados (com os alvos), sem texto da IA.
const oficiaisTexto = (objs) => JSON.stringify(objs.map((o) => ({ title: o.title, metas: o.metas.map((m) => ({ title: m.title, alvo: m.target })) })));

// Plano geral aprovado como fonte do setor: só os campos de texto (nunca datas, ids nem o JSON inteiro, que fariam de
// "2027-03-15" ou de um id números "conhecidos").
const textoDoGeral = (c) => JSON.stringify({ resumo: c?.resumo || '', prioridades: c?.prioridades || [], acoes: (c?.acoes || []).map((a) => [a.what, a.why, a.where, a.how, a.howMuch]) });
// Conferências extras dos planos: alvos das metas (só fontes oficiais) e todo número do "quanto" das ações.
const conferirQuantias = (o, fontes) => quantiasSemOrigem(o, fontes);

// O plano geral só vale se foi aprovado depois do planejamento vigente: um planejamento novo encerra os objetivos do
// anterior, e o plano geral feito sobre eles deixa de liberar os planos dos setores. q = db ou a transação.
export async function planoGeralVigente(q, orgId) {
  const [geral, plan] = await Promise.all([
    q.get("SELECT * FROM ai_drafts WHERE org_id = $1 AND kind = 'plano_geral' AND status = 'aprovado' ORDER BY decided_at DESC, id DESC LIMIT 1", [orgId]),
    q.get("SELECT decided_at FROM ai_drafts WHERE org_id = $1 AND kind = 'planejamento' AND status = 'aprovado' ORDER BY decided_at DESC, id DESC LIMIT 1", [orgId]),
  ]);
  if (!geral) return null;
  if (plan && new Date(geral.decided_at) < new Date(plan.decided_at)) return null;
  return geral;
}

const recusasTexto = (motivos) => (motivos.length ? `\nO dono recusou propostas anteriores por estes motivos (leve em conta):\n${motivos.map((m) => `- ${m}`).join('\n')}` : '');
const ajusteTexto = (atual, pedido, oQue) => (atual ? `\n# VERSÃO ATUAL DO RASCUNHO\n${JSON.stringify(atual, null, 1)}\n\n# AJUSTE PEDIDO PELO DONO\n${pedido}\nDevolva ${oQue} inteiro já ajustado.` : '');
const pessoasTexto = (equipe) => equipe.map((p) => ({ id: p.id, nome: p.nome, cargo: p.cargo, area: p.area ? AREA_BY_ID[p.area]?.label : null, dono: p.dono || undefined }));
// Campos que o servidor acrescenta para a tela (nomes); não voltam para a IA.
const semRotulos = (c) => JSON.parse(JSON.stringify(c || {}, (k, v) => (['objetivoTitulo', 'metaTitulo', 'responsavelNome', 'parentTitulo', 'areaLabel', 'metaTituloIndice'].includes(k) ? undefined : v)));

// ---------- Plano Geral ----------
const fontesDoGeral = ({ contexto, objetivos, diag, pedidos }) => [JSON.stringify(contexto), oficiaisTexto(objetivos), diag ? JSON.stringify(diag.content) : '', ...pedidos];

async function gerarPlanoGeral(user, { draft = null, pedido = null } = {}) {
  const orgId = user.orgId;
  const atual = draft?.content || null;
  const objetivos = await objetivosAtivos(db, orgId, { area: null });
  if (!objetivos.length) throw new RascunhoError('Aprove o planejamento estratégico antes: o plano geral nasce dos objetivos da empresa.', 409);
  const [equipe, diag, contexto, motivos] = await Promise.all([equipeDaEmpresa(db, orgId), vigente(orgId, 'diagnostico'), contextoDaEmpresa(user), recusasRecentes(orgId, 'plano_geral')]);
  const prompt = [
    'Proponha o PLANO DE AÇÃO GERAL do dono: a visão global da empresa para cumprir os objetivos estratégicos aprovados.',
    'Formato: {"resumo": "os rumos do plano em um parágrafo", "prioridades": ["rumos/prioridades, a mais importante primeiro"], "acoes": [{"objetivoId": id, "metaId": id ou null, "what": "...", "why": "...", "where": "...", "dueDate": "AAAA-MM-DD", "responsibleId": id, "how": "...", "howMuch": "...", "level": "critico|importante|rotina"}]}',
    `Todo objetivo precisa de ao menos uma ação. No máximo 20 ações. Prazos entre ${hojeISO()} e o fim do objetivo. metaId só de uma meta do próprio objetivo.`,
    '',
    '# OBJETIVOS DA EMPRESA APROVADOS (com as metas)',
    JSON.stringify(objetivos.map(({ id, title, why, start, end, metas }) => ({ id, title, why, inicio: start, fim: end, metas: metas.map((m) => ({ id: m.id, title: m.title })) })), null, 1),
    '',
    '# EQUIPE (quem pode ser responsável)',
    JSON.stringify(pessoasTexto(equipe), null, 1),
    diag ? `\n# DIAGNÓSTICO APROVADO\n${JSON.stringify(diag.content, null, 1)}` : '',
    '',
    '# DADOS DO SISTEMA (cada bloco com a origem)',
    JSON.stringify(contexto, null, 1),
    recusasTexto(motivos),
    ajusteTexto(atual && semRotulos(atual), pedido, 'o plano'),
  ].join('\n');
  const ctx = { objetivos, equipe: equipe.map((p) => p.id), hoje: hojeISO() };
  const pedidos = [...(await pedidosDoGrupo(orgId, draft)), pedido || ''];
  const plano = await pedirComBarreira({ orgId, prompt, fontes: fontesDoGeral({ contexto, objetivos, diag, pedidos }), ler: (o) => lerPlanoGeral(o, ctx), conferir: conferirQuantias });
  return rotularGeral(plano, objetivos, equipe);
}

function rotularGeral(plano, objetivos, equipe) {
  return {
    ...plano,
    acoes: plano.acoes.map((a) => {
      const o = objetivos.find((x) => x.id === a.objetivoId);
      return { ...a, objetivoTitulo: o?.title || '', metaTitulo: o?.metas.find((m) => m.id === a.metaId)?.title || null, responsavelNome: equipe.find((p) => p.id === a.responsibleId)?.nome || '' };
    }),
  };
}

export async function proporPlanoGeral(user) {
  const content = await gerarPlanoGeral(user);
  return criarRascunho({ orgId: user.orgId, kind: 'plano_geral', title: 'Plano de ação geral', content, origin: 'ia', userId: user.id, userName: user.name, grupoUnico: true });
}

// ---------- Plano do Setor ----------
async function areaAtiva(q, orgId, area) {
  const a = (await areasAtivas(q, orgId)).find((x) => x.id === area);
  if (!a) throw new RascunhoError(AREA_BY_ID[area] ? `A área ${AREA_BY_ID[area].label} não está ativa nesta empresa.` : 'Área desconhecida.', AREA_BY_ID[area] ? 409 : 404);
  return a;
}

async function gerarPlanoSetor(user, area, { draft = null, pedido = null } = {}) {
  const orgId = user.orgId;
  const atual = draft?.content || null;
  const a = await areaAtiva(db, orgId, area);
  const geral = await planoGeralVigente(db, orgId);
  if (!geral) throw new RascunhoError('Aprove o plano geral (feito sobre o planejamento vigente) antes: os planos dos setores nascem dele.', 409);
  const pais = await objetivosAtivos(db, orgId, { area: null });
  if (!pais.length) throw new RascunhoError('Não há objetivo ativo da empresa para ligar o plano do setor.', 409);
  const [equipe, oficiais, contexto, motivos] = await Promise.all([equipeDaEmpresa(db, orgId), objetivosAtivos(db, orgId, { area }), contextoDaEmpresa(user), recusasRecentes(orgId, 'plano_setor', area)]);
  const quem = quemDaArea(equipe, a);
  const ind = AREAS_PENN.map((x) => `${x.id}: ${x.piso.map((p) => p.id).join(', ')}`).join(' | ');
  const prompt = [
    `Proponha o PLANO DE AÇÃO DO SETOR ${a.label} (área "${a.id}"), derivado do plano geral aprovado e ligado aos objetivos da empresa.`,
    'Formato: {"resumo": "...", "objetivos": [{"parentId": id do objetivo da empresa, "title": "...", "why": "...", "start": "AAAA-MM-DD", "end": "AAAA-MM-DD", "metas": [{"title": "...", "kind": "tarefas"} ou {"title": "...", "kind": "indicador", "kpiArea": "área", "kpiId": "indicador", "target": número, "direction": "subir" ou "descer"}], "acoes": [{"metaIndice": posição da meta neste objetivo (0, 1...) ou null, "what": "...", "why": "...", "where": "...", "dueDate": "AAAA-MM-DD", "responsibleId": id, "how": "...", "howMuch": "...", "level": "critico|importante|rotina"}]}]}',
    `Até 4 objetivos da área, cada um com até 3 metas e de 1 a 6 ações. O período do objetivo da área cabe no do objetivo da empresa. Prazos a partir de ${hojeISO()}.`,
    'Meta por indicador só com alvo que já esteja nos dados enviados; sem alvo, use meta por tarefas.',
    `Indicadores existentes (área: ids): ${ind}`,
    '',
    '# OBJETIVOS DA EMPRESA ATIVOS (pais possíveis)',
    JSON.stringify(pais.map(({ id, title, why, start, end, metas }) => ({ id, title, why, inicio: start, fim: end, metas: metas.map((m) => ({ title: m.title, alvo: m.target, indicador: m.kpiId })) })), null, 1),
    '',
    '# PLANO GERAL APROVADO',
    JSON.stringify(semRotulos(geral.content), null, 1),
    oficiais.length ? `\n# OBJETIVOS OFICIAIS QUE A ÁREA JÁ TEM (não repita)\n${JSON.stringify(oficiais.map((o) => ({ title: o.title, fim: o.end })), null, 1)}` : '',
    '',
    '# QUEM PODE SER RESPONSÁVEL NESTA ÁREA',
    JSON.stringify(pessoasTexto(equipe.filter((p) => quem.includes(p.id))), null, 1),
    '',
    '# DADOS DO SISTEMA (cada bloco com a origem)',
    JSON.stringify(contexto, null, 1),
    recusasTexto(motivos),
    ajusteTexto(atual && semRotulos(atual), pedido, 'o plano do setor'),
  ].join('\n');
  const ctx = { area, pais, quem, hoje: hojeISO(), indicadorExiste };
  const pedidos = [...(await pedidosDoGrupo(orgId, draft)), pedido || ''];
  const fontesAlvo = [JSON.stringify(contexto), oficiaisTexto(pais), ...pedidos];
  const plano = await pedirComBarreira({
    orgId,
    prompt,
    fontes: [...fontesAlvo, textoDoGeral(geral.content)],
    ler: (o) => lerPlanoSetor(o, ctx),
    // Alvos das metas do setor: só dados do sistema, metas oficiais e pedidos do dono (o plano geral é texto da IA).
    conferir: (o, fontes) => [...conferirAlvos(o, fontesDeAlvo(contexto, pais, pedidos)), ...conferirQuantias(o, fontes)],
  });
  return rotularSetor(plano, a, pais, equipe);
}

function rotularSetor(plano, a, pais, equipe) {
  return {
    ...plano,
    areaLabel: a.label,
    objetivos: plano.objetivos.map((o) => ({
      ...o,
      parentTitulo: pais.find((p) => p.id === o.parentId)?.title || '',
      acoes: o.acoes.map((x) => ({ ...x, metaTitulo: x.metaIndice === null ? null : o.metas[x.metaIndice]?.title || null, responsavelNome: equipe.find((p) => p.id === x.responsibleId)?.nome || '' })),
    })),
  };
}

export async function proporPlanoSetor(user, area) {
  const id = String(area || '');
  if (!AREA_IDS.includes(id)) throw new RascunhoError('Área desconhecida.', 404);
  const content = await gerarPlanoSetor(user, id);
  return criarRascunho({ orgId: user.orgId, kind: 'plano_setor', area: id, title: `Plano de ação · ${AREA_BY_ID[id].label}`, content, origin: 'ia', userId: user.id, userName: user.name, grupoUnico: true });
}

registrarAjustador('plano_geral', async ({ draft, pedido, user }) => ({ content: await gerarPlanoGeral(user, { draft, pedido }) }));
registrarAjustador('plano_setor', async ({ draft, pedido, user }) => ({ content: await gerarPlanoSetor(user, draft.area, { draft, pedido }) }));

// Antes de aprovar um plano do setor: os alvos das metas ainda têm origem (RN-01) nos dados de agora, nas metas
// oficiais e nos pedidos do dono? Sem origem: não aprova e nada muda.
registrarConferencia('plano_setor', async (draft, { user }) => {
  const [contexto, pais, pedidos, geral] = await Promise.all([contextoDaEmpresa(user), objetivosAtivos(db, user.orgId, { area: null }), pedidosDoGrupo(user.orgId, draft), planoGeralVigente(db, user.orgId)]);
  if (!geral) throw new RascunhoError('Não dá para aprovar: o plano geral vigente mudou ou foi feito sobre um planejamento já substituído. Aprove o plano geral de novo e peça nova proposta do setor.', 409);
  const fontesAlvo = [JSON.stringify(contexto), oficiaisTexto(pais), ...pedidos];
  const sem = [...conferirAlvos(draft.content, fontesDeAlvo(contexto, pais, pedidos)), ...conferirQuantias(draft.content, [...fontesAlvo, textoDoGeral(geral.content)])];
  if (sem.length) throw new RascunhoError(`Não dá para aprovar: ${sem.join(', ')} não tem origem nos dados do sistema, nas metas oficiais nem nos seus pedidos de ajuste (RN-01). Peça ajuste informando o número.`, 409);
});

// Antes de aprovar o plano geral: todo número do "quanto" ainda tem origem nos dados de agora? (RN-01)
registrarConferencia('plano_geral', async (draft, { user }) => {
  const [contexto, objetivos, pedidos, diag] = await Promise.all([contextoDaEmpresa(user), objetivosAtivos(db, user.orgId, { area: null }), pedidosDoGrupo(user.orgId, draft), vigente(user.orgId, 'diagnostico')]);
  const sem = conferirQuantias(draft.content, fontesDoGeral({ contexto, objetivos, diag, pedidos }));
  if (sem.length) throw new RascunhoError(`Não dá para aprovar: ${sem.join(', ')} não tem origem nos dados do sistema nem nos seus pedidos de ajuste (RN-01). Peça ajuste informando o número.`, 409);
});

// ---------- Aprovação: cria os registros oficiais na transação ----------
async function inserirTarefa(t, { orgId, userId, acao, area, goalId = null, objectiveId = null, origin = 'planejamento' }) {
  const s = schedule({ ...acao, state: 1 }); // agenda (estado 2), como as decisões do conselho
  const r = await t.get(
    `INSERT INTO tasks (org_id, what, why, where_text, how, how_much, responsible_id, level, state, due_date, origin, created_by, area, goal_id, objective_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
    [orgId, s.what, s.why, s.where, s.how, s.howMuch, s.responsibleId, s.level, s.state, s.dueDate, origin, userId, area, goalId, objectiveId],
  );
  return r.id;
}

// Plano Geral aprovado: cada ação vira tarefa agendada, ligada ao objetivo (e à meta, quando houver), na área de
// quem executa. Revalida contra o banco: objetivo ainda ativo, meta do objetivo, responsável da empresa.
registrarAplicador('plano_geral', async (t, draft, { user }) => {
  const orgId = draft.org_id;
  const [objetivos, equipe] = await Promise.all([objetivosAtivos(t, orgId, { area: null }), equipeDaEmpresa(t, orgId)]);
  const plano = lerPlanoGeral(draft.content, { objetivos, equipe: equipe.map((p) => p.id), hoje: hojeISO(), exigirTodos: false });
  const tarefas = [];
  for (const a of plano.acoes) {
    const area = equipe.find((p) => p.id === a.responsibleId)?.area || null;
    tarefas.push(await inserirTarefa(t, { orgId, userId: user.id, acao: a, area, goalId: a.metaId, objectiveId: a.objetivoId }));
  }
  return { tarefas };
});

// Plano do Setor aprovado: objetivos da área (com o pai da empresa), metas e tarefas da área.
registrarAplicador('plano_setor', async (t, draft, { user }) => {
  const orgId = draft.org_id;
  const a = await areaAtiva(t, orgId, draft.area);
  if (!(await planoGeralVigente(t, orgId))) throw new RascunhoError('Não dá para aprovar: o plano geral vigente mudou. Aprove o plano geral de novo e peça nova proposta do setor.', 409);
  const [pais, equipe] = await Promise.all([objetivosAtivos(t, orgId, { area: null }), equipeDaEmpresa(t, orgId)]);
  const plano = lerPlanoSetor(draft.content, { area: a.id, pais, quem: quemDaArea(equipe, a), hoje: hojeISO(), indicadorExiste });
  const out = { objetivos: [], metas: [], tarefas: [] };
  for (const o of plano.objetivos) {
    const ob = await t.get(
      `INSERT INTO objectives (org_id, area, parent_id, title, why, period_start, period_end, owner_id, created_by, origin, origin_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'planejamento', $10) RETURNING id`,
      [orgId, a.id, o.parentId, o.title, o.why, o.start, o.end, a.responsavelId || user.id, user.id, draft.id],
    );
    out.objetivos.push(ob.id);
    const metas = [];
    for (const m of o.metas) {
      const g = await t.get(
        `INSERT INTO goals (org_id, objective_id, title, kind, kpi_area, kpi_id, target, baseline, direction, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [orgId, ob.id, m.title, m.kind, m.kpiArea, m.kpiId, m.target, m.baseline, m.direction, user.id],
      );
      metas.push(g.id);
    }
    out.metas.push(...metas);
    for (const x of o.acoes) out.tarefas.push(await inserirTarefa(t, { orgId, userId: user.id, acao: x, area: a.id, goalId: x.metaIndice === null ? null : metas[x.metaIndice], objectiveId: ob.id }));
  }
  return out;
});

// Ação avulsa aprovada (por exemplo, recomendação de conselho levada para o plano): vira tarefa agendada.
export async function contextoDaAcao(q, orgId) {
  const [equipe, objetivos, areas] = await Promise.all([equipeDaEmpresa(q, orgId), objetivosAtivos(q, orgId), areasAtivas(q, orgId)]);
  return { equipe, objetivos, ctx: { equipe: equipe.map((p) => p.id), areas: areas.map((a) => a.id), objetivos, hoje: hojeISO() } };
}

registrarAplicador('acao', async (t, draft, { user }) => {
  const orgId = draft.org_id;
  const { equipe, ctx } = await contextoDaAcao(t, orgId);
  const a = lerAcaoAvulsa(draft.content, ctx);
  const area = a.area || equipe.find((p) => p.id === a.responsibleId)?.area || null;
  const origin = draft.origin === 'conselho' ? 'conselho' : 'planejamento';
  return { tarefas: [await inserirTarefa(t, { orgId, userId: user.id, acao: a, area, goalId: a.goalId, objectiveId: a.objectiveId, origin })] };
});

// ---------- Leitura para as abas Plano geral e Setores ----------
const ESTADOS = { 1: 'Entrada', 2: 'Agenda', 3: 'Lembrete', 4: 'Execução', 5: 'Validação', 6: 'Fechamento' };

export async function planosDaEmpresa(orgId) {
  const [objetivos, equipe, areas, tarefas, abertos, aprovados, geralVigente] = await Promise.all([
    objetivosAtivos(db, orgId),
    equipeDaEmpresa(db, orgId),
    areasAtivas(db, orgId),
    db.all('SELECT id, what, state, due_date, responsible_id, objective_id, goal_id, area, level FROM tasks WHERE org_id = $1 AND (objective_id IS NOT NULL OR goal_id IS NOT NULL) ORDER BY due_date, id', [orgId]),
    db.all("SELECT * FROM ai_drafts WHERE org_id = $1 AND kind IN ('plano_geral', 'plano_setor') AND status = 'rascunho' ORDER BY id DESC", [orgId]),
    db.all("SELECT DISTINCT ON (kind, area) * FROM ai_drafts WHERE org_id = $1 AND kind IN ('plano_geral', 'plano_setor') AND status = 'aprovado' ORDER BY kind, area, decided_at DESC, id DESC", [orgId]),
    planoGeralVigente(db, orgId),
  ]);
  // Pais dos objetivos de setor, inclusive os encerrados (planejamento substituído): a tela pede revisão.
  const paiIds = [...new Set(objetivos.filter((o) => o.area && o.parentId).map((o) => o.parentId))];
  const pais = paiIds.length ? await db.all('SELECT id, title, status FROM objectives WHERE org_id = $1 AND id = ANY($2::int[])', [orgId, paiIds]) : [];
  const nome = (id) => equipe.find((p) => p.id === id)?.nome || '—';
  const metaDe = new Map(objetivos.flatMap((o) => o.metas.map((m) => [m.id, o.id])));
  const acoesDe = (o) =>
    tarefas
      .filter((x) => x.objective_id === o.id || (!x.objective_id && metaDe.get(x.goal_id) === o.id))
      .map((x) => ({ id: x.id, what: x.what, state: x.state, estado: ESTADOS[x.state], dueDate: dia(x.due_date), responsavel: nome(x.responsible_id), metaId: x.goal_id, level: x.level, atrasada: x.state >= 2 && x.state <= 4 && dia(x.due_date) < hojeISO() }));
  const vista = (o) => ({ ...o, acoes: acoesDe(o) });
  const empresa = objetivos.filter((o) => !o.area).map(vista);
  return {
    // aprovado: o último aprovado (histórico); vigente: se ele ainda vale (aprovado depois do planejamento vigente).
    geral: { objetivos: empresa, aprovado: aprovados.find((d) => d.kind === 'plano_geral') || null, vigente: Boolean(geralVigente), aberto: abertos.find((d) => d.kind === 'plano_geral') || null },
    setores: areas.map((a) => ({
      id: a.id,
      label: a.label,
      responsavel: a.responsavelId ? nome(a.responsavelId) : null,
      objetivos: objetivos
        .filter((o) => o.area === a.id)
        .map((o) => {
          const pai = pais.find((p) => p.id === o.parentId);
          return { ...vista(o), parentTitulo: pai?.title || null, paiEncerrado: !pai || pai.status !== 'ativo' };
        }),
      aprovado: aprovados.find((d) => d.kind === 'plano_setor' && d.area === a.id) || null,
      aberto: abertos.find((d) => d.kind === 'plano_setor' && d.area === a.id) || null,
    })),
  };
}
