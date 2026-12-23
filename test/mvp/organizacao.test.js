// Arquitetura organizacional: estratégia, departamentos, processos com quem executa / decide / aprova,
// painel do dono, "hoje", Conselho Consultivo e agentes transversais.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { escopo, pode } from '../../domain/acesso.js';
import { AREAS_PENN, AREA_IDS } from '../../shared/catalogoAreas.js';
import { novoObjetivo, novaMeta, avaliarMeta, ritmo, EstrategiaError } from '../../domain/estrategia.js';
import { podeAgendar, podeValidar, podeExecutar, exigirExecutor, RaciError } from '../../domain/raci.js';
import { objetivosDaAta, limparAnalise, limparRascunho } from '../../domain/conselho.js';
import { TRANSVERSAIS, ehTransversal, GESTORES } from '../../shared/gestores.js';
import { todasAsAreas } from '../../shared/mvp.js';

// Arquivo da arquitetura completa: liga as oito áreas (no MVP a tela mostra só Financeiro, Comercial e Marketing).
before(() => todasAsAreas(true));
after(() => todasAsAreas(false));

const AFETA = Object.fromEntries(AREAS_PENN.map((a) => [a.id, a.afeta]));
const base = { afeta: AFETA, todas: AREA_IDS };

describe('organização: domínio', () => {
  it('objetivo da área nasce de um objetivo da empresa e tem período', () => {
    assert.throws(() => novoObjetivo({ title: 'X', why: 'Y' }), EstrategiaError);
    assert.throws(() => novoObjetivo({ title: 'X', why: 'Y', start: '2026-01-01', end: '2026-12-31', area: 'comercial' }), /nascer de um objetivo da empresa/);
    assert.throws(() => novoObjetivo({ title: 'X', why: 'Y', start: '2026-12-31', end: '2026-01-01' }), /antes do início/);
    assert.equal(novoObjetivo({ title: 'X', why: 'Y', start: '2026-01-01', end: '2026-12-31', area: 'comercial', parentId: 3 }).parentId, 3);
  });

  it('meta por indicador sem fonte fica "Aguardando fonte"; com fonte mede contra o ritmo', () => {
    const m = novaMeta({ title: 'Faturar 1,2 mi', kind: 'indicador', kpiArea: 'financeiro', kpiId: 'faturamento', target: 1200000, baseline: 0 });
    const periodo = { start: '2026-01-01', end: '2026-12-31', hoje: new Date('2026-07-02T12:00:00Z') };
    assert.equal(avaliarMeta(m, { ...periodo, kpi: null }).estado, 'aguardando_fonte');
    assert.equal(avaliarMeta(m, { ...periodo, kpi: { valor: 900000 } }).estado, 'aguardando_fonte', 'número sem origem não conta');
    const a = avaliarMeta(m, { ...periodo, kpi: { valor: 300000, origem: { rotulo: 'Carga aprovada' } } });
    assert.equal(a.estado, 'ok');
    assert.equal(a.tom, 'danger');
  });

  it('régua de cor: no ritmo verde, até 10 pontos âmbar, além vermelho', () => {
    assert.equal(ritmo(0.5, 0.5).tom, 'ok');
    assert.equal(ritmo(0.42, 0.5).tom, 'warn');
    assert.equal(ritmo(0.3, 0.5).tom, 'danger');
  });

  it('meta por tarefas mede as validadas', () => {
    const m = novaMeta({ title: 'Plano', kind: 'tarefas' });
    const a = avaliarMeta(m, { start: '2026-01-01', end: '2026-12-31', hoje: new Date('2026-01-02T00:00:00Z'), tarefas: [{ state: 6 }, { state: 3 }] });
    assert.equal(a.feitas, 1);
    assert.equal(a.total, 2);
  });

  it('responsável nomeado age na área; área desativada some para quem não é dono', () => {
    const pessoas = [{ id: 1 }, { id: 9, superiorId: 1, areaId: null }];
    const e = escopo({ ...base, user: { id: 9, role: 'colaborador' }, pessoas, responsavelDe: ['comercial'], inativas: ['juridico'] });
    assert.ok(pode(e, 'comercial', 'agir'));
    assert.equal(e.soPropriasTarefas, false);
    assert.equal(pode(e, AFETA.comercial[0], 'indicadores'), false, 'responsável não vê outras áreas, nem indicadores');
    const dono = escopo({ ...base, user: { id: 1, role: 'owner' }, pessoas, inativas: ['juridico'] });
    assert.ok(pode(dono, 'juridico', 'agir'));
    const resp = escopo({ ...base, user: { id: 9, role: 'colaborador' }, pessoas, responsavelDe: ['juridico'], inativas: ['juridico'] });
    assert.equal(pode(resp, 'juridico', 'indicadores'), false);
  });

  it('processo: só executor da lista executa; decisor ou dono aprova; com aprovação do dono, só o dono', () => {
    const p = { title: 'Caixa', executorIds: [2, 3], decisorId: 4, ownerApproval: false };
    assert.ok(podeExecutar(p, 2));
    assert.equal(podeExecutar(p, 5), false);
    assert.throws(() => exigirExecutor(p, 5), RaciError);
    assert.ok(podeAgendar(p, { id: 4, role: 'responsavel' }));
    assert.equal(podeValidar(p, { id: 2, role: 'responsavel' }), false);
    assert.ok(podeValidar(p, { id: 1, role: 'owner' }));
    const dono = { ...p, ownerApproval: true };
    assert.equal(podeValidar(dono, { id: 4, role: 'responsavel' }), false);
    assert.ok(podeValidar(dono, { id: 1, role: 'owner' }));
    assert.ok(podeAgendar(null, { id: 7 }), 'sem processo valem as regras gerais');
  });

  it('Conselho Consultivo: análise só com texto das pessoas; decisão marcada vira objetivo', () => {
    const a = limparAnalise({ swot: { forcas: ' Marca forte ', xpto: 'ignorado' }, pestel: { legal: 'Nova lei' } });
    assert.equal(a.swot.forcas, 'Marca forte');
    assert.equal(a.swot.xpto, undefined);
    assert.equal(a.pestel.legal, 'Nova lei');
    const d = limparRascunho({ decisoes: [{ what: 'Abrir loja', why: 'Crescer', responsibleId: 1, dueDate: '2027-06-30', virarObjetivo: true }, { what: 'Rotina', why: 'x', responsibleId: 1, dueDate: '2027-01-10' }] }).decisoes;
    const objs = objetivosDaAta(d, { hoje: '2026-12-08' });
    assert.equal(objs.length, 1);
    assert.deepEqual({ t: objs[0].title, s: objs[0].start, e: objs[0].end }, { t: 'Abrir loja', s: '2026-12-08', e: '2027-06-30' });
  });

  it('agentes transversais existem e ficam fora das áreas', () => {
    assert.deepEqual(TRANSVERSAIS, ['secretaria', 'processos', 'compliance', 'comunicacao']);
    for (const id of TRANSVERSAIS) assert.ok(GESTORES.find((g) => g.id === id)?.transversal, id);
    assert.ok(ehTransversal({ gestor: 'compliance' }));
    assert.equal(ehTransversal({ gestor: 'financeiro' }), false);
    assert.equal(GESTORES.find((g) => g.id === 'compliance').maxLevel, 1);
    for (const a of AREAS_PENN) for (const g of a.gestores) assert.ok(!TRANSVERSAIS.includes(g), `${a.id} não tem transversal como gestor da área`);
  });
});

describe('organização: API', () => {
  let P;
  let dono;
  let resp;
  let colab;
  let outra;
  let respId;
  let colabId;
  let donoId;
  before(async () => {
    P = await startPlatform();
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Dona', company: 'Padaria Org', email: 'dona@org.com', password: 'senhaforte1' });
    donoId = (await dono.get('/api/auth/me')).body.user.id;
    await dono.post('/api/team/invites', { email: 'resp@org.com', role: 'responsavel' });
    await dono.post('/api/team/invites', { email: 'colab@org.com', role: 'colaborador' });
    await P.drainJobs();
    resp = P.client();
    await resp.post(`/api/invites/${P.lastLink('resp@org.com', '/convite')}/accept`, { name: 'Resp', password: 'senhaforte1' });
    colab = P.client();
    await colab.post(`/api/invites/${P.lastLink('colab@org.com', '/convite')}/accept`, { name: 'Colab', password: 'senhaforte1' });
    respId = (await resp.get('/api/auth/me')).body.user.id;
    colabId = (await colab.get('/api/auth/me')).body.user.id;
    await dono.put(`/api/people/${respId}`, { area: 'Comercial', jobTitle: 'Vendas', superiorId: donoId, responsibilities: 'Fecha propostas' });
    await dono.put(`/api/people/${colabId}`, { area: 'Comercial', jobTitle: 'Vendedor', superiorId: respId });
    outra = P.client();
    await outra.post('/api/auth/signup', { name: 'Outro', company: 'Oficina Org', email: 'outro@org.com', password: 'senhaforte1' });
  });
  after(async () => {
    await P.stop();
  });

  it('responsabilidades da pessoa ficam no mapa', async () => {
    const r = await dono.get('/api/people');
    assert.equal(r.body.people.find((p) => p.id === respId).responsibilities, 'Fecha propostas');
  });

  it('departamentos: só o dono configura; responsável nomeado age; área desativada some para a equipe', async () => {
    assert.equal((await resp.get('/api/departamentos')).status, 403);
    assert.equal((await resp.put('/api/departamentos/comercial', { responsavelId: respId })).status, 403);
    const r = await dono.put('/api/departamentos/comercial', { responsavelId: respId });
    assert.equal(r.status, 200);
    assert.equal((await dono.put('/api/departamentos/comercial', { responsavelId: 999999 })).status, 400);
    const areasResp = (await resp.get('/api/areas')).body.areas;
    assert.equal(areasResp.find((a) => a.id === 'comercial').acesso, 'agir');
    await dono.put('/api/departamentos/juridico', { active: false });
    assert.ok(!(await colab.get('/api/areas')).body.areas.some((a) => a.id === 'juridico'));
    const doDono = (await dono.get('/api/areas')).body.areas.find((a) => a.id === 'juridico');
    assert.equal(doDono.ativa, false);
    const audit = (await dono.get('/api/audit')).body.entries;
    assert.ok(audit.some((e) => e.action === 'configurou o departamento'));
  });

  let objEmpresa;
  it('estratégia: objetivo da empresa só pelo dono; área desdobra e mede', async () => {
    const corpo = { title: 'Crescer 20%', why: 'Abrir a segunda loja', start: '2026-01-01', end: '2026-12-31' };
    assert.equal((await resp.post('/api/estrategia/objetivos', corpo)).status, 403);
    const r = await dono.post('/api/estrategia/objetivos', corpo);
    assert.equal(r.status, 201);
    objEmpresa = r.body.id;
    assert.equal((await dono.post(`/api/estrategia/objetivos/${objEmpresa}/metas`, { title: 'Faturar', kind: 'indicador', kpiArea: 'financeiro', kpiId: 'faturamento', target: 1000000 })).status, 201);
    assert.equal((await dono.post(`/api/estrategia/objetivos/${objEmpresa}/metas`, { title: 'X', kind: 'indicador', kpiArea: 'financeiro', kpiId: 'inventado', target: 1 })).status, 400);
    // Responsável desdobra na própria área, não na dos outros.
    assert.equal((await resp.post('/api/estrategia/objetivos', { ...corpo, area: 'estoque', parentId: objEmpresa })).status, 403);
    const daArea = await resp.post('/api/estrategia/objetivos', { ...corpo, title: 'Vender mais', area: 'comercial', parentId: objEmpresa });
    assert.equal(daArea.status, 201);
    const meta = await resp.post(`/api/estrategia/objetivos/${daArea.body.id}/metas`, { title: 'Plano comercial', kind: 'tarefas' });
    assert.equal(meta.status, 201);
    const e = (await dono.get('/api/estrategia')).body;
    const fat = e.objetivos.find((o) => o.id === objEmpresa).metas[0];
    assert.equal(fat.avaliacao.estado, 'aguardando_fonte', 'sem carga aprovada, sem número');
    // Outra empresa não vê nada (isolamento).
    assert.equal((await outra.get('/api/estrategia')).body.objetivos.length, 0);
    assert.equal((await outra.post(`/api/estrategia/objetivos/${objEmpresa}/metas`, { title: 'x', kind: 'tarefas' })).status, 404);
  });

  let procId;
  it('processos da área: executor, decisor e aprovação do dono; área não mexe na outra', async () => {
    const semDecisor = await resp.post('/api/areas/comercial/processos', { title: 'Proposta', steps: ['Montar'], executorIds: [colabId] });
    assert.equal(semDecisor.status, 400);
    const soEle = await resp.post('/api/areas/comercial/processos', { title: 'Proposta', steps: ['Montar'], executorIds: [respId], decisorId: respId });
    assert.equal(soEle.status, 400, 'quem decide não pode ser o único que executa');
    const r = await resp.post('/api/areas/comercial/processos', { title: 'Proposta comercial', steps: ['Montar a proposta', 'Enviar'], executorIds: [colabId], decisorId: respId, ownerApproval: false });
    assert.equal(r.status, 201);
    procId = r.body.id;
    assert.equal((await resp.post('/api/areas/estoque/processos', { title: 'X', steps: ['a'], executorIds: [colabId], decisorId: respId })).status, 404);
    assert.equal((await resp.put(`/api/areas/estoque/processos/${procId}`, { title: 'X', steps: ['a'], executorIds: [colabId], decisorId: respId })).status, 404);
    assert.equal((await colab.post('/api/areas/comercial/processos', { title: 'Y', steps: ['a'], executorIds: [colabId], decisorId: respId })).status, 404, 'colaborador não edita processo');
    const lista = (await colab.get('/api/areas/comercial/processos')).body;
    assert.equal(lista.podeEditar, false);
    assert.equal(lista.processos[0].decisor, 'Resp');
    assert.equal((await outra.get('/api/areas/comercial/processos')).body.processos.length, 0);
  });

  it('tarefa do processo: responsável precisa ser executor; só o decisor valida', async () => {
    const amanha = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const tarefa = { what: 'Montar proposta X', why: 'Cliente pediu', dueDate: amanha, level: 'importante', processId: procId };
    assert.equal((await dono.post('/api/tasks', { ...tarefa, responsibleId: respId })).status, 400);
    const t = await dono.post('/api/tasks', { ...tarefa, responsibleId: colabId });
    assert.equal(t.status, 201);
    const id = t.body.id;
    const conf = await colab.post(`/api/tasks/${id}/confirm`, { note: 'Proposta enviada', file: 'proposta.pdf' });
    assert.equal(conf.status, 200, JSON.stringify(conf.body));
    const lista = (await resp.get('/api/tasks')).body.tasks.find((x) => x.id === id);
    assert.equal(lista.canValidate, true);
    assert.equal(lista.processTitle, 'Proposta comercial');
    // Dono pode; decisor pode. Outro responsável não (teste com processo que exige o dono abaixo).
    assert.equal((await resp.post(`/api/tasks/${id}/validate`, { approved: true })).status, 200);
  });

  it('processo que depende do dono: tarefa de outro entra como proposta e só o dono aprova', async () => {
    const amanha = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const p = await resp.post('/api/areas/comercial/processos', { title: 'Desconto especial', steps: ['Pedir', 'Aplicar'], executorIds: [colabId], decisorId: respId, ownerApproval: true });
    assert.equal(p.status, 201);
    const t = await resp.post('/api/tasks', { what: 'Desconto para Y', why: 'Fechar contrato', dueDate: amanha, level: 'importante', responsibleId: colabId, processId: p.body.id });
    assert.equal(t.status, 201);
    assert.equal(t.body.aguardaAprovacao, true);
    const negado = await resp.post(`/api/tasks/${t.body.id}/schedule`);
    assert.equal(negado.status, 403);
    assert.match(negado.body.error, /aprovação do dono/);
    assert.equal((await dono.post(`/api/tasks/${t.body.id}/schedule`)).status, 200);
    await colab.post(`/api/tasks/${t.body.id}/confirm`, { note: 'Aplicado', file: 'x.pdf' });
    assert.equal((await resp.post(`/api/tasks/${t.body.id}/validate`, { approved: true })).status, 403);
    assert.equal((await dono.post(`/api/tasks/${t.body.id}/validate`, { approved: true })).status, 200);
  });

  it('painel do dono só para o dono, com áreas, objetivos e pontos de atenção', async () => {
    assert.equal((await resp.get('/api/dono/painel')).status, 403);
    const r = await dono.get('/api/dono/painel');
    assert.equal(r.status, 200);
    const com = r.body.areas.find((a) => a.id === 'comercial');
    assert.equal(com.responsavel, 'Resp');
    assert.ok(com.processos >= 2);
    assert.equal(r.body.areas.find((a) => a.id === 'juridico').active, false);
    assert.equal(r.body.geral.financeiro.aviso !== undefined, true, 'sem carga, o financeiro aparece sem número');
    assert.ok(r.body.objetivos.some((o) => o.id === objEmpresa));
    assert.ok(Array.isArray(r.body.atencao));
  });

  it('hoje: cada pessoa vê as próprias tarefas e próximas ações', async () => {
    const r = await colab.get('/api/hoje');
    assert.equal(r.status, 200);
    for (const k of ['atrasadas', 'deHoje', 'aConfirmar', 'atencao', 'metas', 'emAndamento', 'proximas']) assert.ok(Array.isArray(r.body[k]), k);
    const o = await outra.get('/api/hoje');
    assert.equal(o.body.atrasadas.length + o.body.deHoje.length, 0);
  });

  it('Conselho Consultivo: separado do Fiscal; decisão marcada vira objetivo da empresa', async () => {
    const f = await dono.post('/api/councils', { month: '2026-11' });
    assert.equal(f.status, 201);
    const c = await dono.post('/api/councils', { month: '2026-11', kind: 'consultivo' });
    assert.equal(c.status, 201, 'mesmo mês, tipo diferente');
    assert.equal((await dono.post('/api/councils', { month: '2026-11', kind: 'consultivo' })).status, 400);
    assert.equal((await dono.get('/api/councils?kind=consultivo')).body.councils.length, 1);
    assert.equal((await dono.get('/api/councils')).body.councils.every((x) => x.kind === 'fiscal'), true);
    const id = c.body.council.id;
    await dono.put(`/api/councils/${id}`, {
      participants: ['Dona', 'Conselheiro'],
      // Consultivo antigo = Consultivo Maior: só fecha com a PESTAL completa.
      analysis: { swot: { forcas: 'Marca conhecida no bairro' }, pestel: { politico: 'Ano eleitoral', economico: 'Juros altos', social: 'Bairro cresce', tecnologico: 'Pedidos por app', ambiental: 'não se aplica', legal: 'Nova regra sanitária' } },
      decisions: [{ what: 'Abrir a segunda loja', why: 'Demanda reprimida', responsibleId: donoId, dueDate: '2027-06-30', virarObjetivo: true }],
    });
    const fechou = await dono.post(`/api/councils/${id}/close`);
    assert.equal(fechou.status, 200, JSON.stringify(fechou.body));
    assert.equal(fechou.body.objectives.length, 1);
    const e = (await dono.get('/api/estrategia')).body.objetivos.find((o) => o.id === fechou.body.objectives[0]);
    assert.equal(e.origin, 'conselho');
    assert.equal(e.title, 'Abrir a segunda loja');
    const ata = (await dono.get(`/api/councils/${id}/minutes`)).body.text;
    assert.match(ata, /Conselho Consultivo/);
    assert.match(ata, /Marca conhecida/);
    assert.match(ata, /Virou objetivo da empresa/);
  });

  it('agentes transversais não aparecem na aba Pessoas e Agentes das áreas', async () => {
    const r = await dono.get('/api/areas/comercial/pessoas');
    assert.equal(r.status, 200);
    assert.ok(!(r.body.agentes || r.body.agents || []).some((a) => TRANSVERSAIS.includes(a.gestor)));
  });
});
