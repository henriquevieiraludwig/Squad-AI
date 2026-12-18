// Planos de ação em cascata: Plano Geral (dono) → Planos dos Setores. A IA propõe; nada vale antes da aprovação do
// dono (server/rascunhos.js). Aqui ficam só as regras de leitura e validação do que a IA propõe, as mesmas na hora
// de propor e na hora de aprovar. Sem dependência de server/.
//
// Ação (5W2H, RN-06): o quê (what), por quê (why), onde (where), quando (dueDate), quem (responsibleId),
// como (how), quanto (howMuch). Nível = prioridade da ação (crítico, importante, rotina).
import { newTask, TaskError } from './tasks.js';
import { novoObjetivo, novaMeta, EstrategiaError } from './estrategia.js';
import { RascunhoError } from './rascunhos.js';
import { valoresDasFontes } from './numeros.js';

const t = (v, max) => String(v ?? '').trim().slice(0, max);
// Data AAAA-MM-DD que existe no calendário (2027-13-01 e 2027-02-30 não passam).
export const dataValida = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const idDe = (v) => (v === null || v === undefined || v === '' ? null : Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : NaN);
export const MAX_ACOES_GERAL = 20;
export const MAX_OBJETIVOS_SETOR = 4;
export const MAX_ACOES_OBJETIVO = 6;
export const MAX_METAS_SETOR = 3;

// Uma ação 5W2H. quem: ids permitidos como responsável. ate: último dia aceito (fim do objetivo), opcional.
export function lerAcao5w2h(b, { quem = [], hoje, ate = null } = {}) {
  const quando = b?.dueDate ?? b?.quando;
  if (!dataValida(quando)) throw new RascunhoError(`Prazo inválido (${String(quando ?? '').slice(0, 20) || 'vazio'}): use uma data AAAA-MM-DD que exista.`, 422);
  let task;
  try {
    task = newTask({
      what: b?.what ?? b?.oQue,
      why: b?.why ?? b?.porQue,
      where: b?.where ?? b?.onde,
      dueDate: quando,
      responsibleId: b?.responsibleId ?? b?.quem,
      how: b?.how ?? b?.como,
      howMuch: b?.howMuch ?? b?.quanto,
      level: b?.level || 'importante',
    });
  } catch (e) {
    if (e instanceof TaskError) throw new RascunhoError(e.message, 422);
    throw e;
  }
  if (!task.where || !task.how) throw new RascunhoError('Toda ação do plano tem o 5W2H completo. Falta: onde e como.', 422);
  if (!quem.map(Number).includes(task.responsibleId)) throw new RascunhoError('O responsável precisa ser alguém da equipe desta empresa (e da área, no plano do setor).', 422);
  if (hoje && task.dueDate < hoje) throw new RascunhoError(`O prazo ${task.dueDate} já passou.`, 422);
  if (ate && task.dueDate > ate) throw new RascunhoError(`O prazo ${task.dueDate} passa do fim do objetivo (${ate}).`, 422);
  const { state, ...acao } = task;
  return acao;
}

const comIndice = (rotulo, i, fn) => {
  try {
    return fn();
  } catch (e) {
    if (e instanceof RascunhoError) throw new RascunhoError(`${rotulo} ${i + 1}: ${e.message}`, e.status);
    if (e instanceof EstrategiaError) throw new RascunhoError(`${rotulo} ${i + 1}: ${e.message}`, 422);
    throw e;
  }
};

// Plano Geral. objetivos: objetivos ativos da empresa [{ id, end, metas: [{ id }] }]; equipe: ids da empresa.
// Formato: { resumo, prioridades: [texto], acoes: [{ objetivoId, metaId|null, what, why, where, dueDate,
// responsibleId, how, howMuch, level }] }.
// exigirTodos: na proposta, todo objetivo ativo precisa de ação; na aprovação, um objetivo criado depois não barra.
export function lerPlanoGeral(obj, { objetivos = [], equipe = [], hoje, exigirTodos = true } = {}) {
  const resumo = t(obj?.resumo, 1500);
  const prioridades = (Array.isArray(obj?.prioridades) ? obj.prioridades : []).map((p) => t(p, 300)).filter(Boolean).slice(0, 8);
  const brutas = Array.isArray(obj?.acoes) ? obj.acoes.slice(0, MAX_ACOES_GERAL) : [];
  if (!resumo) throw new RascunhoError('O plano geral precisa de um resumo dos rumos.', 422);
  if (!brutas.length) throw new RascunhoError('O plano geral precisa de ao menos uma ação.', 422);
  const acoes = brutas.map((b, i) =>
    comIndice('Ação', i, () => {
      const objetivoId = idDe(b?.objetivoId);
      const o = objetivos.find((x) => x.id === objetivoId);
      if (!o) throw new RascunhoError('a ação precisa estar ligada a um objetivo ativo da empresa.', 422);
      const metaId = idDe(b?.metaId);
      if (Number.isNaN(metaId) || (metaId !== null && !(o.metas || []).some((m) => m.id === metaId))) throw new RascunhoError('a meta indicada não é deste objetivo.', 422);
      return { objetivoId, metaId, ...lerAcao5w2h(b, { quem: equipe, hoje, ate: o.end }) };
    }),
  );
  const semAcao = !exigirTodos ? [] : objetivos.filter((o) => !acoes.some((a) => a.objetivoId === o.id));
  if (semAcao.length) throw new RascunhoError(`Todo objetivo da empresa precisa de ao menos uma ação. Sem ação: ${semAcao.map((o) => o.title || `nº ${o.id}`).join(', ')}.`, 422);
  return { resumo, prioridades, acoes };
}

// Plano do Setor. area: id da área; pais: objetivos ativos da empresa [{ id, start, end }]; quem: ids aceitos como
// responsável (pessoas da área, o responsável da área e o dono). indicadorExiste(area, id): catálogo das áreas.
// Formato: { resumo, objetivos: [{ parentId, title, why, start, end, metas: [meta], acoes: [{ metaIndice|null, ...5W2H }] }] }.
export function lerPlanoSetor(obj, { area, pais = [], quem = [], hoje, indicadorExiste = () => true } = {}) {
  if (!area) throw new RascunhoError('O plano do setor precisa da área.', 422);
  const resumo = t(obj?.resumo, 1500);
  const brutos = Array.isArray(obj?.objetivos) ? obj.objetivos.slice(0, MAX_OBJETIVOS_SETOR) : [];
  if (!resumo) throw new RascunhoError('O plano do setor precisa de um resumo.', 422);
  if (!brutos.length) throw new RascunhoError('O plano do setor precisa de ao menos um objetivo da área.', 422);
  const objetivos = brutos.map((b, i) =>
    comIndice('Objetivo', i, () => {
      const start = b?.start ?? b?.inicio;
      const end = b?.end ?? b?.fim;
      if (!dataValida(start) || !dataValida(end)) throw new RascunhoError('período inválido: use datas AAAA-MM-DD que existam.', 422);
      const o = novoObjetivo({ title: b?.title ?? b?.titulo, why: b?.why ?? b?.porque, start, end, area, parentId: idDe(b?.parentId) || null });
      const pai = pais.find((p) => p.id === o.parentId);
      if (!pai) throw new RascunhoError('o objetivo da área precisa nascer de um objetivo ativo da empresa.', 422);
      if (o.start < pai.start || o.end > pai.end) throw new RascunhoError(`o período precisa caber no do objetivo da empresa (${pai.start} a ${pai.end}).`, 422);
      const metas = (Array.isArray(b?.metas) ? b.metas : []).slice(0, MAX_METAS_SETOR).map((m, j) =>
        comIndice('meta', j, () => {
          const meta = novaMeta({ ...m, title: m?.title ?? m?.titulo });
          if (meta.kind === 'indicador' && !indicadorExiste(meta.kpiArea, meta.kpiId)) throw new RascunhoError('indicador fora do catálogo das áreas.', 422);
          return meta;
        }),
      );
      const acoesBrutas = Array.isArray(b?.acoes) ? b.acoes.slice(0, MAX_ACOES_OBJETIVO) : [];
      if (!acoesBrutas.length) throw new RascunhoError('todo objetivo da área precisa de ao menos uma ação.', 422);
      const acoes = acoesBrutas.map((a, k) =>
        comIndice('ação', k, () => {
          const mi = a?.metaIndice === null || a?.metaIndice === undefined || a?.metaIndice === '' ? null : Number(a.metaIndice);
          if (mi !== null && !(Number.isInteger(mi) && mi >= 0 && mi < metas.length)) throw new RascunhoError('a meta indicada não existe neste objetivo.', 422);
          return { metaIndice: mi, ...lerAcao5w2h(a, { quem, hoje, ate: o.end }) };
        }),
      );
      return { parentId: o.parentId, title: o.title, why: o.why, start: o.start, end: o.end, metas, acoes };
    }),
  );
  return { resumo, objetivos };
}

// Ação avulsa (kind 'acao'), por exemplo uma recomendação de conselho levada para o plano.
// Formato do content: { what, why, where, dueDate, responsibleId, how, howMuch, level, area|null, objectiveId|null,
// goalId|null, origem|null }. ctx: equipe (ids), areas (ids válidos), objetivos ativos [{ id, area, end, metas: [{ id }] }].
// Sem objetivo, a ação entra no plano sem vínculo; com meta, a meta precisa ser do objetivo (ou define o objetivo).
export function lerAcaoAvulsa(obj, { equipe = [], areas = [], objetivos = [], hoje } = {}) {
  let objectiveId = idDe(obj?.objectiveId);
  const goalId = idDe(obj?.goalId);
  if (Number.isNaN(objectiveId) || Number.isNaN(goalId)) throw new RascunhoError('Objetivo ou meta inválidos.', 422);
  if (goalId !== null) {
    const dono = objetivos.find((o) => (o.metas || []).some((m) => m.id === goalId));
    if (!dono) throw new RascunhoError('A meta indicada não é de um objetivo ativo desta empresa.', 422);
    if (objectiveId !== null && objectiveId !== dono.id) throw new RascunhoError('A meta indicada não é deste objetivo.', 422);
    objectiveId = dono.id;
  }
  const o = objectiveId === null ? null : objetivos.find((x) => x.id === objectiveId);
  if (objectiveId !== null && !o) throw new RascunhoError('O objetivo indicado não está ativo nesta empresa.', 422);
  const area = obj?.area ? t(obj.area, 40) : o?.area || null;
  if (area && !areas.includes(area)) throw new RascunhoError('Área desconhecida.', 422);
  const acao = lerAcao5w2h(obj, { quem: equipe, hoje, ate: o?.end || null });
  const origem = obj?.origem && typeof obj.origem === 'object' ? { tipo: t(obj.origem.tipo, 40), id: idDe(obj.origem.id) || null, rotulo: t(obj.origem.rotulo, 200) } : null;
  return { ...acao, area, objectiveId, goalId, origem };
}

// ---------- RN-01 no "quanto" das ações ----------
// Todo número escrito no "quanto" (howMuch) precisa estar nas fontes, em qualquer tamanho e com ou sem "R$":
// "800 reais", "5 mil" (precisa de 5.000 nas fontes), "R$ 1.200". Texto sem número ("a definir com o dono") passa.
const MULT = { mil: 1e3, milhao: 1e6, milhoes: 1e6, milhão: 1e6, milhões: 1e6 };
export function acoesDoPlano(plano) {
  if (Array.isArray(plano?.acoes)) return plano.acoes;
  if (Array.isArray(plano?.objetivos)) return plano.objetivos.flatMap((o) => o.acoes || []);
  return plano && typeof plano === 'object' && 'howMuch' in plano ? [plano] : [];
}
export function quantiasSemOrigem(plano, fontes = []) {
  const conhecidos = valoresDasFontes(fontes);
  const out = [];
  for (const a of acoesDoPlano(plano)) {
    const txt = String(a?.howMuch ?? '');
    for (const m of txt.matchAll(/(-?\d+(?:[.,]\d+)*)(\s*(mil|milh[aã]o|milh[oõ]es)\b)?/gi)) {
      const base = [...valoresDasFontes([m[1]])];
      const mult = m[3] ? MULT[m[3].toLowerCase()] || 1 : 1;
      const candidatos = mult === 1 ? base : base.map((v) => Math.round(v * mult * 100) / 100);
      if (!candidatos.some((v) => conhecidos.has(v))) out.push(`"${m[0].trim()}" no quanto da ação "${a.what}"`);
    }
  }
  return out;
}
