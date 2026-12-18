// Demonstração sem servidor dos planos de ação em cascata (Plano Geral → Setores e ação avulsa): mesmas regras de
// domain/planos.js e domain/rascunhos.js. A "IA" da demonstração é um texto fictício, sem número nenhum (RN-01).
// Usa as mesmas coleções da demonstração do Planejamento (s.drafts, s.objetivos) e as tarefas da demonstração.
import { ApiError } from './api.js';
import { RascunhoError, TIPOS_RASCUNHO, checarDecisao, checarAjuste, proximaVersao } from '../domain/rascunhos.js';
import { lerPlanoGeral, lerPlanoSetor, lerAcaoAvulsa } from '../domain/planos.js';
import { schedule } from '../domain/tasks.js';
import { AREAS_PENN, AREA_BY_ID, areaIdDe } from '../shared/catalogoAreas.js';

const KINDS = ['plano_geral', 'plano_setor', 'acao'];
const ESTADOS = { 1: 'Entrada', 2: 'Agenda', 3: 'Lembrete', 4: 'Execução', 5: 'Validação', 6: 'Fechamento' };
const hoje = () => new Date().toISOString().slice(0, 10);
const somaDias = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const prazo = (o, frac) => {
  const ini = o.start > hoje() ? o.start : hoje();
  const dias = Math.max(0, Math.round((Date.parse(o.end) - Date.parse(ini)) / 864e5 * frac));
  return somaDias(ini, dias);
};

export function planosDemo(s, path, method, body, { requireUser, nextId }) {
  const [p] = path.split('?');
  let m = p.match(/^\/drafts\/(\d+)\/(approve|adjust)$/);
  const ehMeu = p.startsWith('/planos') || (m && method === 'POST' && KINDS.includes((s.drafts || []).find((d) => d.id === Number(m[1]))?.kind));
  if (!ehMeu) return undefined;
  const u = requireUser();
  const org = u.orgId;
  const dono = u.role === 'owner';
  s.drafts ??= [];
  s.objetivos ??= [];
  s.objetivosSetor ??= [];
  s.tasks ??= [];
  s.audit ??= [];
  const log = (action, after) => s.audit.unshift({ id: nextId(), orgId: org, actorType: 'pessoa', actorLabel: u.name, action, entity: 'rascunho', after, at: new Date().toISOString() });
  const equipe = s.users.filter((x) => x.orgId === org).map((x) => ({ id: x.id, nome: x.name, area: areaIdDe(x.area), dono: x.role === 'owner' }));
  const nome = (id) => equipe.find((x) => x.id === id)?.nome || '—';
  // Objetivos da empresa da demonstração (os do planejamento aprovado), com as metas numeradas como em /estrategia.
  const empresa = () => s.objetivos.filter((o) => o.orgId === org && o.status !== 'cancelado').map((o) => ({ id: o.id, title: o.title, why: o.why, area: null, start: o.start, end: o.end, metas: (o.metas || []).map((mt, i) => ({ id: o.id * 100 + i, title: mt.title, kind: mt.kind })) }));
  const setorDe = (area) => s.objetivosSetor.filter((o) => o.orgId === org && o.area === area);
  const areas = AREAS_PENN.slice(0, 4).map((a) => ({ id: a.id, label: a.label }));
  const quem = (area) => equipe.filter((x) => x.area === area || x.dono).map((x) => x.id);
  const meus = () => s.drafts.filter((d) => d.orgId === org);
  const view = (d) => d && { ...d, kindLabel: TIPOS_RASCUNHO[d.kind].label, aceitaAjuste: d.kind !== 'acao' };
  const soDono = () => {
    if (!dono) throw new ApiError('Só o dono da empresa pede à IA os planos de ação.', 403);
  };
  const criar = (kind, area, title, content, extra = {}) => {
    const aberto = meus().find((d) => d.kind === kind && (d.area || null) === (area || null) && d.status === 'rascunho');
    let version = 1;
    let groupId = null;
    if (aberto) {
      ({ version, groupId } = proximaVersao({ version: aberto.version, group_id: aberto.groupId, id: aberto.id }));
      aberto.status = 'substituido';
    }
    const id = nextId();
    const d = { id, orgId: org, kind, area: area || null, title, content, version, groupId: groupId || id, status: 'rascunho', reason: null, request: null, origin: 'ia', originId: null, result: null, createdAt: new Date().toISOString(), decidedAt: null, ...extra };
    s.drafts.push(d);
    log(`propôs rascunho: ${TIPOS_RASCUNHO[kind].label}`, { version });
    return d;
  };
  const rotularGeral = (c, objs) => ({ ...c, acoes: c.acoes.map((a) => ({ ...a, objetivoTitulo: objs.find((o) => o.id === a.objetivoId)?.title, metaTitulo: objs.flatMap((o) => o.metas).find((x) => x.id === a.metaId)?.title || null, responsavelNome: nome(a.responsibleId) })) });
  const iaGeral = (pedido) => {
    const objs = empresa();
    const plano = lerPlanoGeral(
      {
        resumo: `Rascunho fictício da demonstração: primeiro arrumar a base, depois delegar.${pedido ? ` Ajuste pedido: ${pedido}.` : ''}`,
        prioridades: objs.map((o) => o.title),
        acoes: objs.map((o) => ({ objetivoId: o.id, metaId: o.metas[0]?.id || null, what: `Dar o primeiro passo em "${o.title}"`, why: o.why, where: 'Na empresa', dueDate: prazo(o, 0.3), responsibleId: u.id, how: 'Reunião curta com a equipe e lista de tarefas', howMuch: 'a definir com o dono', level: 'importante' })),
      },
      { objetivos: objs, equipe: equipe.map((x) => x.id), hoje: hoje() },
    );
    return rotularGeral(plano, objs);
  };
  const iaSetor = (area, pedido) => {
    const pais = empresa();
    const label = AREA_BY_ID[area].label;
    const resp = equipe.find((x) => x.area === area)?.id || u.id;
    const plano = lerPlanoSetor(
      {
        resumo: `Rascunho fictício da demonstração para ${label}.${pedido ? ` Ajuste pedido: ${pedido}.` : ''}`,
        objetivos: pais.slice(0, 2).map((o) => ({ parentId: o.id, title: `${label}: contribuir para "${o.title}"`, why: `Desdobramento do objetivo da empresa em ${label}.`, start: o.start, end: o.end, metas: [{ title: `Rotina de ${label} documentada`, kind: 'tarefas' }], acoes: [{ metaIndice: 0, what: `Escrever a rotina principal de ${label}`, why: 'Tirar a rotina da cabeça das pessoas', where: label, dueDate: prazo(o, 0.4), responsibleId: resp, how: 'Passo a passo com a equipe', howMuch: 'a definir com o dono', level: 'importante' }] })),
      },
      { area, pais, quem: quem(area), hoje: hoje() },
    );
    return { ...plano, areaLabel: label, objetivos: plano.objetivos.map((o) => ({ ...o, parentTitulo: pais.find((x) => x.id === o.parentId)?.title, acoes: o.acoes.map((a) => ({ ...a, metaTitulo: o.metas[a.metaIndice]?.title || null, responsavelNome: nome(a.responsibleId) })) })) };
  };
  const novaTarefa = (a, extra) => {
    const id = nextId();
    s.tasks.push({ ...schedule({ ...a, state: 1 }), id, orgId: org, origin: 'planejamento', createdAt: new Date().toISOString(), ...extra });
    return id;
  };
  const acoesDe = (oid) => s.tasks.filter((t) => t.orgId === org && t.objectiveId === oid).map((t) => ({ id: t.id, what: t.what, state: t.state, estado: ESTADOS[t.state], dueDate: t.dueDate, responsavel: nome(t.responsibleId), metaId: t.goalId || null, level: t.level, atrasada: t.state >= 2 && t.state <= 4 && t.dueDate < hoje() }));
  // Plano geral só vale se aprovado depois do planejamento vigente (um planejamento novo encerra os objetivos).
  const geralVigente = () => {
    const g = ultimo('plano_geral', null, 'aprovado');
    const pl = ultimo('planejamento', null, 'aprovado');
    return g && (!pl || g.decidedAt >= pl.decidedAt) ? g : null;
  };
  const ultimo = (kind, area, status) => meus().filter((d) => d.kind === kind && (d.area || null) === (area || null) && d.status === status).sort((a, b) => b.id - a.id)[0] || null;

  try {
    if (p === '/planos' && method === 'GET') {
      const objs = empresa();
      return {
        geral: { objetivos: objs.map((o) => ({ ...o, acoes: acoesDe(o.id) })), aprovado: view(ultimo('plano_geral', null, 'aprovado')), vigente: Boolean(geralVigente()), aberto: view(ultimo('plano_geral', null, 'rascunho')) },
        setores: areas.map((a) => ({
          ...a,
          responsavel: equipe.find((x) => x.area === a.id)?.nome || null,
          objetivos: setorDe(a.id).map((o) => {
            const pai = s.objetivos.find((x) => x.orgId === org && x.id === o.parentId);
            return { ...o, parentTitulo: pai?.title || null, paiEncerrado: !pai || pai.status === 'cancelado', acoes: acoesDe(o.id) };
          }),
          aprovado: view(ultimo('plano_setor', a.id, 'aprovado')),
          aberto: view(ultimo('plano_setor', a.id, 'rascunho')),
        })),
        podeDecidir: dono,
      };
    }
    if (p === '/planos/geral/gerar' && method === 'POST') {
      soDono();
      if (!empresa().length) throw new RascunhoError('Aprove o planejamento estratégico antes: o plano geral nasce dos objetivos da empresa.', 409);
      return { draft: view(criar('plano_geral', null, 'Plano de ação geral', iaGeral())) };
    }
    if ((m = p.match(/^\/planos\/setores\/([a-z_]+)\/gerar$/)) && method === 'POST') {
      soDono();
      if (!areas.some((a) => a.id === m[1])) throw new RascunhoError('Área desconhecida.', 404);
      if (!geralVigente()) throw new RascunhoError('Aprove o plano geral (feito sobre o planejamento vigente) antes: os planos dos setores nascem dele.', 409);
      return { draft: view(criar('plano_setor', m[1], `Plano de ação · ${AREA_BY_ID[m[1]].label}`, iaSetor(m[1]))) };
    }
    if ((m = p.match(/^\/drafts\/(\d+)\/(approve|adjust)$/))) {
      const d = meus().find((x) => x.id === Number(m[1]));
      if (!d) throw new RascunhoError('Rascunho não encontrado.', 404);
      if (m[2] === 'adjust') {
        const pedido = checarAjuste(d, { pedido: body.pedido, ehDono: dono });
        if (d.kind === 'acao') throw new RascunhoError('Este tipo de rascunho não aceita ajuste pela IA.');
        const content = d.kind === 'plano_geral' ? iaGeral(pedido) : iaSetor(d.area, pedido);
        return { draft: view(criar(d.kind, d.area, d.title, content, { request: pedido })) };
      }
      checarDecisao(d, { aprovar: true, ehDono: dono });
      const objs = empresa();
      if (d.kind === 'plano_geral') {
        const plano = lerPlanoGeral(d.content, { objetivos: objs, equipe: equipe.map((x) => x.id), hoje: hoje(), exigirTodos: false });
        d.result = { tarefas: plano.acoes.map((a) => novaTarefa(a, { objectiveId: a.objetivoId, goalId: a.metaId, area: equipe.find((x) => x.id === a.responsibleId)?.area || null })) };
      } else if (d.kind === 'plano_setor') {
        if (!geralVigente()) throw new RascunhoError('Não dá para aprovar: o plano geral vigente mudou. Aprove o plano geral de novo e peça nova proposta do setor.', 409);
        const plano = lerPlanoSetor(d.content, { area: d.area, pais: objs, quem: quem(d.area), hoje: hoje() });
        const out = { objetivos: [], tarefas: [] };
        for (const o of plano.objetivos) {
          const id = nextId();
          s.objetivosSetor.push({ id, orgId: org, area: d.area, parentId: o.parentId, title: o.title, why: o.why, start: o.start, end: o.end, metas: o.metas.map((mt, i) => ({ id: id * 100 + i, title: mt.title, kind: mt.kind, kpiId: mt.kpiId })) });
          out.objetivos.push(id);
          for (const a of o.acoes) out.tarefas.push(novaTarefa(a, { objectiveId: id, goalId: a.metaIndice === null ? null : id * 100 + a.metaIndice, area: d.area }));
        }
        d.result = out;
      } else {
        const a = lerAcaoAvulsa(d.content, { equipe: equipe.map((x) => x.id), areas: AREAS_PENN.map((x) => x.id), objetivos: objs, hoje: hoje() });
        d.result = { tarefas: [novaTarefa(a, { objectiveId: a.objectiveId, goalId: a.goalId, area: a.area, origin: d.origin === 'conselho' ? 'conselho' : 'planejamento' })] };
      }
      Object.assign(d, { status: 'aprovado', decidedAt: new Date().toISOString() });
      log(`aprovou rascunho da IA: ${TIPOS_RASCUNHO[d.kind].label}`, d.result);
      return { draft: view(d) };
    }
  } catch (e) {
    if (e instanceof RascunhoError) throw new ApiError(e.message, e.status || 400);
    throw e;
  }
  return undefined;
}

// "Levar para o plano" na demonstração: a recomendação de conselho vira rascunho de ação ('acao') com o 5W2H que o
// dono completou, validado pela mesma regra do servidor (domain/planos.js lerAcaoAvulsa). A tarefa só nasce ao aprovar.
export function rascunhoDeAcaoDemo(s, { u, nextId, titulo, content, originId }) {
  const org = u.orgId;
  s.drafts ??= [];
  s.objetivos ??= [];
  s.audit ??= [];
  const pessoas = s.users.filter((x) => x.orgId === org);
  const ativos = s.objetivos.filter((o) => o.orgId === org && (o.status || 'ativo') === 'ativo');
  const objetivos = ativos.map((o) => ({ id: o.id, area: null, end: o.end, metas: (o.metas || []).map((mt, i) => ({ id: o.id * 100 + i, title: mt.title })) }));
  try {
    const a = lerAcaoAvulsa(content, { equipe: pessoas.map((x) => x.id), areas: AREAS_PENN.map((x) => x.id), objetivos, hoje: hoje() });
    const obj = ativos.find((o) => o.id === a.objectiveId);
    const rotulado = {
      ...a,
      origem: { ...content.origem, ...a.origem },
      responsavelNome: pessoas.find((x) => x.id === a.responsibleId)?.name || null,
      objetivoTitulo: obj?.title || null,
      metaTitulo: objetivos.find((o) => o.id === a.objectiveId)?.metas.find((mt) => mt.id === a.goalId)?.title || null,
    };
    const id = nextId();
    const d = { id, orgId: org, kind: 'acao', area: a.area, title: titulo || a.what, content: rotulado, version: 1, groupId: id, status: 'rascunho', reason: null, request: null, origin: 'conselho', originId, result: null, createdAt: new Date().toISOString(), decidedAt: null };
    s.drafts.push(d);
    s.audit.unshift({ id: nextId(), orgId: org, actorType: 'pessoa', actorLabel: u.name, action: `propôs rascunho: ${TIPOS_RASCUNHO.acao.label}`, entity: 'rascunho', after: { origem: 'conselho' }, at: new Date().toISOString() });
    return { ...d, kindLabel: TIPOS_RASCUNHO.acao.label, aceitaAjuste: false };
  } catch (e) {
    if (e instanceof RascunhoError) throw new ApiError(e.message, e.status || 400);
    throw e;
  }
}
