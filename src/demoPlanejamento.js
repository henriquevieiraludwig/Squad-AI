// Demonstração sem servidor do Planejamento Estratégico: mesmas regras (domain/rascunhos.js, domain/diagnostico.js,
// domain/planejamento.js). A "IA" da demonstração é um texto fictício e não usa número nenhum (RN-01).
import { ApiError } from './api.js';
import { RascunhoError, TIPOS_RASCUNHO, STATUS_RASCUNHO, checarDecisao, checarAjuste, proximaVersao } from '../domain/rascunhos.js';
import { QUESTIONARIO, limparRespostas, faltando, checarCompleto } from '../domain/diagnostico.js';
import { lerPlanejamento } from '../domain/planejamento.js';
import { avaliarMeta } from '../domain/estrategia.js';

// Mesma regra do servidor: tipos com ajustador registrado (server/planejamento.js e server/planos.js); 'acao' não tem.
const COM_AJUSTADOR = new Set(['diagnostico', 'planejamento', 'plano_geral', 'plano_setor']);
const hoje = () => new Date().toISOString().slice(0, 10);
const fimDoSemestre = () => {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() + 6);
  return d.toISOString().slice(0, 10);
};

function iaDiagnostico(respostas, pedido) {
  return {
    resumo: `Rascunho fictício da demonstração. A empresa descreve o negócio assim: "${(respostas.oQueFaz || '').slice(0, 160)}". O ponto mais sensível apontado foi: "${(respostas.gargalos || '').slice(0, 160)}".${pedido ? ` Ajuste pedido: ${pedido}.` : ''}`,
    forcas: [respostas.diferencial || 'Diferencial informado pelo dono'],
    fraquezas: [respostas.dependencia ? `Dependência do dono: ${respostas.dependencia}` : 'Dependência do dono na operação'],
    oportunidades: [respostas.aquisicao ? `Ampliar o canal atual: ${respostas.aquisicao}` : 'Ampliar canais de venda'],
    riscos: ['Controle financeiro sem fonte única'],
    prioridades: ['Organizar o financeiro com fonte aprovada', 'Delegar a rotina da operação', 'Escrever as rotinas principais'],
  };
}

function iaPlanejamento(pedido) {
  return {
    missao: 'Entregar ao cliente o que prometemos, com gestão organizada.',
    visao: 'Ser referência no nosso segmento na região, com a operação rodando sem depender do dono.',
    valores: ['Clareza', 'Responsabilidade', 'Cuidado com o cliente'],
    objetivos: [
      { title: 'Organizar o financeiro', why: 'O diagnóstico mostrou controle sem fonte única.', start: hoje(), end: fimDoSemestre(), metas: [{ title: 'Fechar o mês com a carga aprovada na Fundação', kind: 'tarefas' }] },
      { title: pedido ? `Delegar a operação (${pedido.slice(0, 60)})` : 'Delegar a operação', why: 'A rotina ainda depende do dono.', start: hoje(), end: fimDoSemestre(), metas: [{ title: 'Nomear responsáveis em todas as áreas ativas', kind: 'tarefas' }] },
    ],
  };
}

export function planejamentoDemo(s, path, method, body, { requireUser, nextId }) {
  const [p, q = ''] = path.split('?');
  if (!/^\/(planejamento|drafts|estrategia)/.test(p)) return undefined;
  const u = requireUser();
  const org = u.orgId;
  const dono = u.role === 'owner';
  s.drafts ??= [];
  s.diagAnswers ??= {};
  s.objetivos ??= [];
  s.audit ??= [];
  const log = (action, after) => s.audit.unshift({ id: nextId(), orgId: org, actorType: 'pessoa', actorLabel: u.name, action, entity: 'rascunho', after, at: new Date().toISOString() });
  const meus = () => s.drafts.filter((d) => d.orgId === org);
  const view = (d) => ({ ...d, kindLabel: TIPOS_RASCUNHO[d.kind].label, aceitaAjuste: COM_AJUSTADOR.has(d.kind) });
  const vigente = (kind) => meus().filter((d) => d.kind === kind && d.status === 'aprovado').sort((a, b) => b.id - a.id)[0] || null;
  const soDono = () => {
    if (!dono) throw new ApiError('Só o dono da empresa conduz o planejamento com a IA.', 403);
  };
  const criar = (kind, title, content, extra = {}) => {
    const aberto = meus().find((d) => d.kind === kind && d.status === 'rascunho');
    let version = 1;
    let groupId = null;
    if (aberto) {
      ({ version, groupId } = proximaVersao({ version: aberto.version, group_id: aberto.groupId, id: aberto.id }));
      aberto.status = 'substituido';
    }
    const id = nextId();
    const d = { id, orgId: org, kind, area: null, title, content, version, groupId: groupId || id, status: 'rascunho', reason: null, request: null, origin: 'ia', originId: null, result: null, createdAt: new Date().toISOString(), decidedAt: null, ...extra };
    s.drafts.push(d);
    return d;
  };
  const get = (id) => meus().find((d) => d.id === Number(id)) || (() => { throw new ApiError('Rascunho não encontrado.', 404); })();
  let m;
  try {
    if (p === '/planejamento' && method === 'GET') {
      const respostas = s.diagAnswers[org]?.respostas || {};
      const abertos = {};
      for (const d of meus().filter((x) => x.status === 'rascunho')) abertos[d.kind] = (abertos[d.kind] || 0) + 1;
      const dg = vigente('diagnostico');
      const pl = vigente('planejamento');
      return { questionario: QUESTIONARIO, respostas, respostasSalvasEm: s.diagAnswers[org]?.em || null, faltando: faltando(respostas).map((x) => x.id), diagnostico: dg && view(dg), planejamento: pl && view(pl), rascunhosAbertos: abertos, podeDecidir: dono };
    }
    if (p === '/planejamento/diagnostico/respostas' && method === 'PUT') {
      soDono();
      const respostas = limparRespostas(body.respostas);
      s.diagAnswers[org] = { respostas, em: new Date().toISOString() };
      log('respondeu o diagnóstico guiado', { perguntas: Object.keys(respostas).length });
      return { respostas, faltando: faltando(respostas).map((x) => x.id) };
    }
    if (p === '/planejamento/diagnostico/gerar' && method === 'POST') {
      soDono();
      const respostas = s.diagAnswers[org]?.respostas || {};
      checarCompleto(respostas);
      return { draft: view(criar('diagnostico', 'Diagnóstico da empresa', iaDiagnostico(respostas))) };
    }
    if (p === '/planejamento/estrategia/gerar' && method === 'POST') {
      soDono();
      if (!vigente('diagnostico')) throw new RascunhoError('Aprove o diagnóstico antes: o planejamento nasce dele.', 409);
      return { draft: view(criar('planejamento', 'Planejamento estratégico', lerPlanejamento(iaPlanejamento()))) };
    }
    if (p === '/drafts' && method === 'GET') {
      const st = new URLSearchParams(q).get('status');
      const kind = new URLSearchParams(q).get('kind');
      const lista = meus()
        .filter((d) => (st && STATUS_RASCUNHO[st] ? d.status === st : d.status !== 'substituido'))
        .filter((d) => !kind || d.kind === kind)
        .sort((a, b) => (b.status === 'rascunho') - (a.status === 'rascunho') || b.id - a.id);
      return { drafts: lista.map(view), podeDecidir: dono };
    }
    if ((m = p.match(/^\/drafts\/(\d+)$/)) && method === 'GET') {
      const d = get(m[1]);
      return { draft: view(d), versions: meus().filter((x) => x.groupId === d.groupId).sort((a, b) => b.version - a.version).map(view), podeDecidir: dono };
    }
    if ((m = p.match(/^\/drafts\/(\d+)\/(approve|reject|adjust)$/)) && method === 'POST') {
      const d = get(m[1]);
      if (m[2] === 'adjust') {
        const pedido = checarAjuste(d, { pedido: body.pedido, ehDono: dono });
        const content = d.kind === 'diagnostico' ? iaDiagnostico(s.diagAnswers[org]?.respostas || {}, pedido) : lerPlanejamento(iaPlanejamento(pedido));
        const novo = criar(d.kind, d.title, content, { request: pedido });
        log(`pediu ajuste no rascunho: ${TIPOS_RASCUNHO[d.kind].label}`, { version: novo.version });
        return { draft: view(novo) };
      }
      const dec = checarDecisao(d, { aprovar: m[2] === 'approve', motivo: body.reason, ehDono: dono });
      Object.assign(d, dec, { decidedAt: new Date().toISOString() });
      if (dec.status === 'aprovado' && d.kind === 'planejamento') {
        // Substitui o vigente: os objetivos do planejamento anterior ficam encerrados (nada é apagado).
        for (const o of s.objetivos) if (o.orgId === org && o.origin === 'planejamento' && o.status !== 'cancelado') o.status = 'cancelado';
        const ids = d.content.objetivos.map((o) => {
          const id = nextId();
          s.objetivos.push({ id, orgId: org, ...o, origin: 'planejamento' });
          return id;
        });
        d.result = { objetivos: ids };
      }
      log(`${dec.status === 'aprovado' ? 'aprovou' : 'recusou'} rascunho da IA: ${TIPOS_RASCUNHO[d.kind].label}`, { motivo: dec.reason });
      return { draft: view(d) };
    }
    if (p === '/estrategia' && method === 'GET') {
      const objetivos = s.objetivos
        .filter((o) => o.orgId === org && o.status !== 'cancelado')
        .map((o) => ({
          id: o.id,
          title: o.title,
          why: o.why,
          area: null,
          areaLabel: null,
          parentId: null,
          start: o.start,
          end: o.end,
          ownerId: u.id,
          ownerName: u.name,
          status: 'ativo',
          origin: o.origin,
          metas: (o.metas || []).map((mt, i) => ({ id: o.id * 100 + i, title: mt.title, kind: mt.kind, kpiArea: mt.kpiArea, kpiId: mt.kpiId, kpiLabel: null, target: mt.target, baseline: null, direction: mt.direction, avaliacao: avaliarMeta(mt, { start: o.start, end: o.end }) })),
        }));
      return { objetivos, podeEmpresa: false, areasQuePodeAgir: [], indicadores: [], people: [] };
    }
  } catch (e) {
    if (e instanceof RascunhoError) throw new ApiError(e.message, e.status || 400);
    throw e;
  }
  return undefined;
}
