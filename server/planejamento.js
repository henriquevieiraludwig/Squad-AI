// Planejamento Estratégico (dono + IA): diagnóstico guiado e proposta de planejamento. A IA só gera rascunhos
// (server/rascunhos.js); nada vira objetivo ou meta antes da aprovação do dono.
// Barreira de números (RN-01): a proposta não pode trazer número que não esteja nas respostas do dono, no pedido
// de ajuste ou nos dados do sistema enviados (com origem). A IA refaz uma vez; se insistir, nada é gravado.
import { db } from './db.js';
import { leituraFinanceira } from './dados.js';
import { podeVerNumeros } from './escopo.js';
import { completar } from './agent/completar.js';
import { AREAS_PENN, AREA_BY_ID } from '../shared/catalogoAreas.js';
import { numerosSemOrigem } from '../domain/numeros.js';
import { RascunhoError, extrairJson } from '../domain/rascunhos.js';
import { QUESTIONARIO, limparRespostas, checarCompleto, respostasEmTexto, lerDiagnostico } from '../domain/diagnostico.js';
import { lerPlanejamento, alvosSemOrigem } from '../domain/planejamento.js';
import { criarRascunho, registrarAplicador, registrarAjustador, registrarConferencia, vigente, recusasRecentes } from './rascunhos.js';

const hoje = () => new Date().toISOString().slice(0, 10);
export const indicadorExiste = (area, id) => Boolean(AREA_BY_ID[area]?.piso.some((p) => p.id === id));

// ---------- Respostas do diagnóstico ----------
export async function respostasAtuais(orgId) {
  const r = await db.get('SELECT answers, created_at FROM diagnostic_answers WHERE org_id = $1 ORDER BY id DESC LIMIT 1', [orgId]);
  return r ? { respostas: r.answers, salvasEm: r.created_at } : { respostas: {}, salvasEm: null };
}

export async function salvarRespostas(orgId, userId, bruto) {
  const respostas = limparRespostas(bruto);
  await db.run('INSERT INTO diagnostic_answers (org_id, questionnaire, answers, created_by) VALUES ($1, $2, $3, $4)', [orgId, QUESTIONARIO.versao, JSON.stringify(respostas), userId]);
  return respostas;
}

// ---------- Dados do sistema com origem (o que a IA pode citar) ----------
export async function contextoDaEmpresa(user) {
  const orgId = user.orgId;
  const ctx = {};
  const ult = await db.get("SELECT period FROM data_loads WHERE org_id = $1 AND status = 'aprovada' ORDER BY period DESC LIMIT 1", [orgId]);
  if (ult && (await podeVerNumeros(user))) {
    const l = await leituraFinanceira(orgId, ult.period);
    if (l.status === 'ok') {
      const c = l.origem?.cargas?.[0];
      ctx.financeiro = {
        origem: `cargas aprovadas na Fundação (${c?.rotulo || c?.porta || 'fonte aprovada'}${c?.fonte ? `: ${c.fonte}` : ''})`,
        periodo: ult.period,
        indicadores: Object.fromEntries(Object.entries(l.kpis).map(([k, v]) => [k, { valor: v.valor, formula: v.formula }])),
      };
    }
  }
  const [cfg, pessoas, tarefas, objetivos] = await Promise.all([
    db.all('SELECT s.area, s.active, u.name AS responsavel FROM area_settings s LEFT JOIN users u ON u.id = s.responsavel_id AND u.org_id = s.org_id WHERE s.org_id = $1', [orgId]),
    db.all('SELECT area FROM users WHERE org_id = $1', [orgId]),
    db.get(
      `SELECT COUNT(*) FILTER (WHERE state BETWEEN 2 AND 4)::int AS abertas,
              COUNT(*) FILTER (WHERE state BETWEEN 2 AND 4 AND due_date < current_date)::int AS atrasadas,
              COUNT(*) FILTER (WHERE state = 6)::int AS validadas
         FROM tasks WHERE org_id = $1`,
      [orgId],
    ),
    db.all("SELECT id, title, area FROM objectives WHERE org_id = $1 AND status = 'ativo' ORDER BY id LIMIT 20", [orgId]),
  ]);
  const metas = objetivos.length ? await db.all('SELECT objective_id, title, kind, kpi_area, kpi_id, target, direction FROM goals WHERE org_id = $1 AND objective_id = ANY($2::int[]) ORDER BY id', [orgId, objetivos.map((o) => o.id)]) : [];
  ctx.areas = {
    origem: 'cadastro de áreas da empresa',
    lista: AREAS_PENN.map((a) => {
      const c = cfg.find((x) => x.area === a.id);
      return { id: a.id, nome: a.label, ativa: c?.active !== false, responsavel: c?.responsavel || null, indicadores: a.piso.map((p) => p.id) };
    }),
  };
  ctx.equipe = { origem: 'cadastro de pessoas', total: pessoas.length };
  ctx.tarefas = { origem: 'plano de ação', ...tarefas };
  if (objetivos.length) {
    ctx.objetivosAtivos = {
      origem: 'planejamento estratégico aprovado (objetivos e metas oficiais)',
      lista: objetivos.map((o) => ({
        objetivo: o.title,
        area: o.area || 'empresa',
        metas: metas
          .filter((m) => m.objective_id === o.id)
          .map((m) => (m.kind === 'indicador' ? { meta: m.title, indicador: `${m.kpi_area}.${m.kpi_id}`, alvo: Number(m.target), sentido: m.direction } : { meta: m.title, medida: 'tarefas do plano' })),
      })),
    };
  }
  return ctx;
}

// ---------- Pedido à IA com barreira RN-01 ----------
const REGRAS_COMUNS = `Você é o PENN, conselheiro de gestão de pequenas e médias empresas brasileiras, trabalhando junto com o dono.
Escreva em português do Brasil, direto e concreto.
Regra de números (RN-01): use só números que aparecem nas respostas do dono, no pedido de ajuste ou nos DADOS DO SISTEMA enviados.
Número que só aparece num diagnóstico ou plano escrito pela IA (mesmo aprovado) não tem origem: não o repita.
Nunca estime, arredonde nem invente valores, percentuais ou metas em números. Se faltar o número, escreva sem ele.
Tudo o que você escrever é um RASCUNHO que o dono vai revisar e aprovar.
Responda só com um objeto JSON, sem texto fora dele.`;

// Barreira RN-01 única para tudo o que a IA propõe no planejamento (diagnóstico, estratégia e planos em cascata).
// fontes: só o que tem origem humana ou do sistema (respostas do dono, pedidos de ajuste, dados do sistema, objetivos e
// metas oficiais). Nunca o prompt, as instruções nem texto da IA, mesmo aprovado (diagnóstico, plano geral, versões).
// preparar(obj): o que entra na conferência (ex.: tirar rótulos copiados do banco). conferir(obj, fontes): conferência
// extra do tipo (ex.: alvos das metas, de qualquer tamanho); devolve os textos sem origem. A IA refaz uma vez; se insistir, nada é gravado (422).
export async function pedirComBarreira({ orgId, system, prompt, fontes, ler, conferir = null, preparar = (o) => o, maxTokens = 4000 }) {
  let aviso = '';
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const texto = await completar({ orgId, system, prompt: aviso ? `${prompt}\n\n${aviso}` : prompt, maxTokens });
    let obj;
    try {
      obj = ler(extrairJson(texto));
    } catch (e) {
      if (!(e instanceof RascunhoError) || tentativa === 1) throw e;
      aviso = `Sua resposta anterior não serviu: ${e.message} Devolva só o JSON no formato pedido.`;
      continue;
    }
    const sem = [...numerosSemOrigem(JSON.stringify(preparar(obj)), fontes).map((n) => n.texto), ...(conferir ? conferir(obj, fontes) : [])];
    if (!sem.length) return obj;
    if (tentativa === 1) {
      throw new RascunhoError(`A proposta da IA trazia números sem origem (${sem.join(', ')}) e foi barrada pela RN-01. Nada foi gravado. Tente de novo ou informe esses números nas respostas ou no pedido de ajuste.`, 422);
    }
    aviso = `Barreira de números (RN-01): ${sem.join(', ')} não veio das respostas do dono, do pedido de ajuste nem dos dados do sistema. Refaça sem esses números. Nunca estime; sem alvo informado, use meta por tarefas.`;
  }
  throw new RascunhoError('A IA não conseguiu montar a proposta. Tente de novo.', 502);
}

// Pedidos de ajuste já feitos no grupo do rascunho: o que o dono escreveu vale como fonte em todas as versões.
export async function pedidosDoGrupo(orgId, draft) {
  if (!draft) return [];
  const rows = await db.all('SELECT request FROM ai_drafts WHERE org_id = $1 AND group_id = $2 AND request IS NOT NULL', [orgId, draft.group_id || draft.id]);
  return rows.map((r) => r.request);
}
// Fonte para ALVOS de meta: só valores de indicador com origem (indicadores do financeiro e alvos das metas oficiais).
// Contagens do contexto (pessoas, tarefas), períodos e fórmulas não servem de alvo.
export function valoresDeIndicador(contexto) {
  const fin = Object.values(contexto?.financeiro?.indicadores || {}).map((i) => i.valor);
  const metas = (contexto?.objetivosAtivos?.lista || []).flatMap((o) => (o.metas || []).map((m) => m.alvo)).filter((v) => v !== undefined && v !== null);
  return JSON.stringify([...fin, ...metas]);
}
export const conferirAlvos = (obj, fontes) => alvosSemOrigem(obj, fontes).map((a) => `alvo ${a.alvo.toLocaleString('pt-BR')} da meta "${a.meta}"`);

const recusasTexto = (motivos) => (motivos.length ? `\nO dono recusou propostas anteriores por estes motivos (leve em conta):\n${motivos.map((m) => `- ${m}`).join('\n')}` : '');

// ---------- Diagnóstico ----------
const FORMATO_DIAGNOSTICO = `Formato: {"resumo": "um parágrafo", "forcas": ["..."], "fraquezas": ["..."], "oportunidades": ["..."], "riscos": ["..."], "prioridades": ["até 6 prioridades, a mais importante primeiro"]}`;

function promptDiagnostico({ respostas, contexto, motivos, atual = null, pedido = null }) {
  return [
    'Faça o diagnóstico da empresa a partir das respostas do dono ao questionário e dos dados do sistema.',
    FORMATO_DIAGNOSTICO,
    '',
    '# RESPOSTAS DO DONO',
    respostasEmTexto(respostas),
    '',
    '# DADOS DO SISTEMA (cada bloco com a origem)',
    JSON.stringify(contexto, null, 1),
    recusasTexto(motivos),
    atual ? `\n# VERSÃO ATUAL DO RASCUNHO\n${JSON.stringify(atual, null, 1)}\n\n# AJUSTE PEDIDO PELO DONO\n${pedido}\nDevolva o diagnóstico inteiro já ajustado.` : '',
  ].join('\n');
}

export async function gerarDiagnostico(user, { draft = null, pedido = null } = {}) {
  const { respostas } = await respostasAtuais(user.orgId);
  checarCompleto(respostas);
  const contexto = await contextoDaEmpresa(user);
  const motivos = await recusasRecentes(user.orgId, 'diagnostico');
  const prompt = promptDiagnostico({ respostas, contexto, motivos, atual: draft?.content || null, pedido });
  const pedidos = [...(await pedidosDoGrupo(user.orgId, draft)), pedido || ''];
  return pedirComBarreira({ orgId: user.orgId, system: REGRAS_COMUNS, prompt, fontes: [JSON.stringify(respostas), JSON.stringify(contexto), ...pedidos], ler: lerDiagnostico });
}

// ---------- Planejamento estratégico ----------
function formatoPlanejamento() {
  const ind = AREAS_PENN.map((a) => `${a.id}: ${a.piso.map((p) => p.id).join(', ')}`).join(' | ');
  return `Formato: {"missao": "...", "visao": "...", "valores": ["..."], "objetivos": [{"title": "...", "why": "por quê, ligado ao diagnóstico", "start": "AAAA-MM-DD", "end": "AAAA-MM-DD", "metas": [{"title": "...", "kind": "tarefas"} ou {"title": "...", "kind": "indicador", "kpiArea": "área", "kpiId": "indicador", "target": número, "direction": "subir" ou "descer"}]}]}
Até 6 objetivos da empresa, cada um com até 4 metas. Períodos a partir de ${hoje()}.
Meta por indicador só com alvo que o dono informou em números; sem alvo informado, use meta por tarefas.
Indicadores existentes (área: ids): ${ind}`;
}

function promptPlanejamento({ diagnostico, respostas, contexto, motivos, atual = null, pedido = null }) {
  return [
    'Proponha o Planejamento Estratégico da empresa a partir do diagnóstico aprovado pelo dono.',
    formatoPlanejamento(),
    '',
    '# DIAGNÓSTICO APROVADO',
    JSON.stringify(diagnostico, null, 1),
    '',
    '# RESPOSTAS DO DONO',
    respostasEmTexto(respostas),
    '',
    '# DADOS DO SISTEMA (cada bloco com a origem)',
    JSON.stringify(contexto, null, 1),
    recusasTexto(motivos),
    atual ? `\n# VERSÃO ATUAL DO RASCUNHO\n${JSON.stringify(atual, null, 1)}\n\n# AJUSTE PEDIDO PELO DONO\n${pedido}\nDevolva o planejamento inteiro já ajustado.` : '',
  ].join('\n');
}

export async function gerarPlanejamento(user, { draft = null, pedido = null } = {}) {
  const atual = draft?.content || null;
  const diag = await vigente(user.orgId, 'diagnostico');
  if (!diag) throw new RascunhoError('Aprove o diagnóstico antes: o planejamento nasce dele.', 409);
  const { respostas } = await respostasAtuais(user.orgId);
  const contexto = await contextoDaEmpresa(user);
  const motivos = await recusasRecentes(user.orgId, 'planejamento');
  const prompt = promptPlanejamento({ diagnostico: diag.content, respostas, contexto, motivos, atual, pedido });
  const pedidos = [...(await pedidosDoGrupo(user.orgId, draft)), pedido || ''];
  return pedirComBarreira({
    orgId: user.orgId,
    system: REGRAS_COMUNS,
    prompt,
    // O diagnóstico vai no prompt como contexto, mas é texto da IA: não é fonte de número (RN-01).
    fontes: [JSON.stringify(respostas), JSON.stringify(contexto), ...pedidos],
    ler: (obj) => lerPlanejamento(obj, { indicadorExiste }),
    // Alvos: só respostas, pedidos e dados do sistema (o diagnóstico é texto da IA, mesmo aprovado).
    conferir: (obj) => conferirAlvos(obj, [JSON.stringify(respostas), valoresDeIndicador(contexto), ...pedidos]),
  });
}

// ---------- Rascunhos: criar, ajustar e aplicar ----------
export async function proporDiagnostico(user) {
  const content = await gerarDiagnostico(user);
  return criarRascunho({ orgId: user.orgId, kind: 'diagnostico', title: 'Diagnóstico da empresa', content, origin: 'ia', userId: user.id, userName: user.name, grupoUnico: true });
}

export async function proporPlanejamento(user) {
  const content = await gerarPlanejamento(user);
  return criarRascunho({ orgId: user.orgId, kind: 'planejamento', title: 'Planejamento estratégico', content, origin: 'ia', userId: user.id, userName: user.name, grupoUnico: true });
}

registrarAjustador('diagnostico', async ({ draft, pedido, user }) => ({ content: await gerarDiagnostico(user, { draft, pedido }) }));
registrarAjustador('planejamento', async ({ draft, pedido, user }) => ({ content: await gerarPlanejamento(user, { draft, pedido }) }));

// Diagnóstico aprovado passa a ser o vigente: nada mais a criar.
registrarAplicador('diagnostico', async () => ({ vigente: true }));

// Antes de aprovar o planejamento: os alvos das metas ainda têm origem (RN-01)? Confere contra as respostas atuais,
// os pedidos de ajuste do grupo e os dados do sistema de agora. Sem origem: não aprova e nada muda.
registrarConferencia('planejamento', async (draft, { user }) => {
  const p = lerPlanejamento(draft.content, { indicadorExiste });
  const { respostas } = await respostasAtuais(user.orgId);
  const contexto = await contextoDaEmpresa(user);
  const sem = conferirAlvos(p, [JSON.stringify(respostas), valoresDeIndicador(contexto), ...(await pedidosDoGrupo(user.orgId, draft))]);
  if (sem.length) throw new RascunhoError(`Não dá para aprovar: ${sem.join(', ')} não tem origem nas suas respostas, nos pedidos de ajuste nem nos dados do sistema (RN-01). Peça ajuste informando o número.`, 409);
});

// Planejamento aprovado: substitui o vigente. Os objetivos da empresa criados pelo planejamento anterior (origem
// 'planejamento') são encerrados como 'cancelado', com auditoria; nada é apagado. Objetivos de setor e tarefas
// ligados a eles continuam como estão (o vínculo com o objetivo encerrado fica registrado) e são revistos nos
// planos dos setores. Depois cria os objetivos e as metas novos. Revalida tudo na hora da aprovação.
registrarAplicador('planejamento', async (t, draft, { user, auditar }) => {
  const p = lerPlanejamento(draft.content, { indicadorExiste });
  const encerrados = await t.all(
    "UPDATE objectives SET status = 'cancelado', updated_at = now() WHERE org_id = $1 AND area IS NULL AND origin = 'planejamento' AND status = 'ativo' AND origin_id <> $2 RETURNING id, title",
    [draft.org_id, draft.id],
  );
  for (const o of encerrados) {
    auditar({ action: 'encerrou objetivo do planejamento anterior', entity: 'objective', entityId: o.id, before: { status: 'ativo', title: o.title }, after: { status: 'cancelado', substituidoPor: draft.id } });
  }
  // O que fica pendurado nos encerrados (planos em cascata): objetivos de setor (parent_id) e tarefas ligadas
  // (tasks.objective_id, do objetivo encerrado ou do setor). Continuam valendo: cada tarefa tem responsável e prazo, e
  // só o dono decide encerrá-las. Ficam listados no resultado e na auditoria para revisão nos planos dos setores.
  const idsEnc = encerrados.map((o) => o.id);
  const filhos = idsEnc.length ? await t.all("SELECT id FROM objectives WHERE org_id = $1 AND parent_id = ANY($2::int[]) AND status = 'ativo'", [draft.org_id, idsEnc]) : [];
  const ligados = [...idsEnc, ...filhos.map((f) => f.id)];
  const tarefas = ligados.length ? await t.all('SELECT id FROM tasks WHERE org_id = $1 AND objective_id = ANY($2::int[]) AND state < 6', [draft.org_id, ligados]) : [];
  if (filhos.length || tarefas.length) {
    auditar({ action: 'planejamento novo: itens ligados ao anterior continuam para revisão', entity: 'rascunho', entityId: draft.id, after: { objetivosDeSetor: filhos.map((f) => f.id), tarefas: tarefas.map((x) => x.id) } });
  }
  const objetivos = [];
  const metas = [];
  for (const o of p.objetivos) {
    const r = await t.get(
      `INSERT INTO objectives (org_id, area, parent_id, title, why, period_start, period_end, owner_id, created_by, origin, origin_id)
       VALUES ($1, NULL, NULL, $2, $3, $4, $5, $6, $6, 'planejamento', $7) RETURNING id`,
      [draft.org_id, o.title, o.why, o.start, o.end, user.id, draft.id],
    );
    objetivos.push(r.id);
    for (const m of o.metas) {
      const g = await t.get(
        `INSERT INTO goals (org_id, objective_id, title, kind, kpi_area, kpi_id, target, baseline, direction, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [draft.org_id, r.id, m.title, m.kind, m.kpiArea, m.kpiId, m.target, m.baseline, m.direction, user.id],
      );
      metas.push(g.id);
    }
  }
  return { objetivos, metas, missao: p.missao, visao: p.visao, encerrados: encerrados.map((o) => o.id), setoresLigadosAosEncerrados: filhos.map((f) => f.id), tarefasLigadasAosEncerrados: tarefas.map((x) => x.id) };
});
