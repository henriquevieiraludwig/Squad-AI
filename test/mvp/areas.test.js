// Arquitetura dos três andares: catálogo de áreas e acesso indicador × registro.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { escopo, pode, indicador } from '../../domain/acesso.js';
import { AREAS_PENN, AREA_IDS, areaIdDe, areaContratada } from '../../shared/catalogoAreas.js';
import { todasAsAreas } from '../../shared/mvp.js';

// Arquivo da arquitetura completa: liga as oito áreas (no MVP a tela mostra só Financeiro, Comercial e Marketing).
before(() => todasAsAreas(true));
after(() => todasAsAreas(false));

const AFETA = Object.fromEntries(AREAS_PENN.map((a) => [a.id, a.afeta]));
const base = { afeta: AFETA, todas: AREA_IDS };

describe('áreas: domínio de acesso', () => {
  const pessoas = [
    { id: 1, superiorId: null, areaId: null },
    { id: 2, superiorId: 1, areaId: 'operacoes' },
    { id: 3, superiorId: 2, areaId: 'financeiro' },
    { id: 4, superiorId: 3, areaId: 'financeiro' },
    { id: 5, superiorId: 1, areaId: 'juridico' },
  ];
  it('dono age em tudo', () => {
    const e = escopo({ ...base, user: { id: 1, role: 'owner' }, pessoas });
    assert.ok(AREA_IDS.every((a) => pode(e, a, 'agir')));
  });
  it('superior age nas áreas abaixo e vê o consolidado delas', () => {
    const e = escopo({ ...base, user: { id: 2, role: 'superior', areaId: 'operacoes' }, pessoas });
    assert.deepEqual(e.consolidado.sort(), ['financeiro', 'operacoes']);
    assert.ok(pode(e, 'financeiro', 'agir'));
    assert.equal(pode(e, 'juridico', 'indicadores'), false);
  });
  it('com dois superiores, os dois agem na área de quem está abaixo', () => {
    const duas = [...pessoas, { id: 6, superiorIds: [2, 5], areaId: 'estoque' }];
    const e2 = escopo({ ...base, user: { id: 2, role: 'superior', areaId: 'operacoes' }, pessoas: duas });
    const e5 = escopo({ ...base, user: { id: 5, role: 'superior', areaId: 'juridico' }, pessoas: duas });
    assert.ok(pode(e2, 'estoque', 'agir'));
    assert.ok(pode(e5, 'estoque', 'agir'));
  });
  it('responsável age na própria área e não vê as outras, nem indicadores', () => {
    const e = escopo({ ...base, user: { id: 3, role: 'responsavel', areaId: 'financeiro' }, pessoas });
    assert.ok(pode(e, 'financeiro', 'agir'));
    assert.equal(pode(e, 'comercial', 'indicadores'), false);
    assert.equal(pode(e, 'comercial', 'registros'), false);
    assert.equal(pode(e, 'juridico', 'indicadores'), false);
  });
  it('colaborador só vê as próprias tarefas da área', () => {
    const e = escopo({ ...base, user: { id: 4, role: 'colaborador', areaId: 'financeiro' }, pessoas });
    assert.ok(e.soPropriasTarefas);
    assert.ok(pode(e, 'financeiro', 'registros'));
    assert.equal(pode(e, 'financeiro', 'agir'), false);
    assert.equal(pode(e, 'comercial', 'indicadores'), false);
  });
  it('indicador sem origem vira "Aguardando fonte"', () => {
    assert.equal(indicador({ id: 'x', label: 'X', kpi: { valor: 10 } }).estado, 'aguardando_fonte');
    assert.equal(indicador({ id: 'x', label: 'X', kpi: { valor: 10, origem: { rotulo: 'Dado nativo' } } }).valor, 10);
  });
  it('área de texto livre vira id do catálogo; só o Financeiro segue o plano', () => {
    assert.equal(areaIdDe('Operação'), 'operacoes');
    assert.equal(areaIdDe('RH'), 'pessoas');
    assert.equal(areaIdDe('Finanças'), 'financeiro');
    assert.equal(areaIdDe('xpto'), null);
    assert.equal(areaContratada(AREAS_PENN.find((a) => a.id === 'juridico'), ['financeiro']), true);
    assert.equal(areaContratada(AREAS_PENN.find((a) => a.id === 'comercial'), ['financeiro']), true);
    assert.equal(areaContratada(AREAS_PENN.find((a) => a.id === 'financeiro'), ['financeiro']), true);
    assert.equal(areaContratada(AREAS_PENN.find((a) => a.id === 'financeiro'), ['conselho_fiscal']), false);
  });
});

describe('áreas: API', () => {
  let P;
  let dono;
  let colab;
  let outra;
  let colabId;
  before(async () => {
    P = await startPlatform();
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Dona', company: 'Padaria Areas', email: 'dona@areas.com', password: 'senhaforte1' });
    await dono.post('/api/team/invites', { email: 'colab@areas.com', role: 'colaborador' });
    await P.drainJobs();
    colab = P.client();
    await colab.post(`/api/invites/${P.lastLink('colab@areas.com', '/convite')}/accept`, { name: 'Colab', password: 'senhaforte1' });
    colabId = (await colab.get('/api/auth/me')).body.user.id;
    await dono.put(`/api/people/${colabId}`, { area: 'Financeiro', jobTitle: 'Auxiliar' });
    outra = P.client();
    await outra.post('/api/auth/signup', { name: 'Outro', company: 'Oficina Areas', email: 'outro@areas.com', password: 'senhaforte1' });
  });
  after(async () => {
    await P.stop();
  });

  it('lista as áreas com Financeiro primeiro e todas liberadas', async () => {
    const r = await dono.get('/api/areas');
    assert.equal(r.status, 200);
    assert.equal(r.body.areas[0].id, 'financeiro');
    assert.equal(r.body.areas[0].contratada, true);
    assert.ok(r.body.areas.every((a) => a.contratada));
    const bi = await dono.get('/api/areas/juridico/bi');
    assert.equal(bi.body.contratada, true);
    assert.ok(bi.body.indicadores.every((i) => i.estado === 'aguardando_fonte'));
  });

  it('BI sem carga aprovada mostra "Aguardando fonte", nunca número', async () => {
    const r = await dono.get('/api/areas/financeiro/bi?period=2026-11');
    assert.equal(r.status, 200);
    assert.ok(r.body.indicadores.length >= 4);
    assert.ok(r.body.indicadores.every((i) => i.estado === 'aguardando_fonte' && i.valor === null));
  });

  it('tarefa com área aparece em Ações; colaborador vê só as próprias', async () => {
    const meId = (await dono.get('/api/auth/me')).body.user.id;
    const amanha = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const t1 = await dono.post('/api/tasks', { what: 'Conciliar o caixa', why: 'Fechar o mês com fonte', responsibleId: colabId, dueDate: amanha, level: 'importante', area: 'financeiro', requestedByArea: 'operacoes' });
    assert.equal(t1.status, 201);
    await dono.post('/api/tasks', { what: 'Revisar contrato do aluguel', why: 'Vence no mês', responsibleId: meId, dueDate: amanha, level: 'importante', area: 'financeiro' });
    const d = await dono.get('/api/areas/financeiro/acoes');
    assert.equal(d.body.tasks.length, 2);
    assert.equal(d.body.tasks.find((t) => t.id === t1.body.id).requestedByArea, 'operacoes');
    const c = await colab.get('/api/areas/financeiro/acoes');
    assert.equal(c.status, 200);
    assert.deepEqual(c.body.tasks.map((t) => t.id), [t1.body.id]);
    assert.equal(c.body.podeAgir, false);
    // Fora da própria área, o colaborador não enxerga nada.
    assert.equal((await colab.get('/api/areas/comercial/bi')).status, 404);
    assert.equal((await colab.get('/api/areas/financeiro/config')).status, 404);
  });

  it('configuração da área é auditada e não vaza para outra empresa', async () => {
    const r = await dono.put('/api/areas/financeiro/config', { rigor: 'reforcado', freeKpis: ['Inadimplência'], evidenceRequired: true });
    assert.equal(r.status, 200);
    assert.equal(r.body.settings.rigor, 'reforcado');
    const bi = await dono.get('/api/areas/financeiro/bi');
    assert.equal(bi.body.livres[0].texto, 'Aguardando fonte');
    const log = await P.db.get("SELECT * FROM audit_log WHERE entity = 'area' ORDER BY id DESC LIMIT 1");
    assert.equal(log.action, 'configurou a área');
    // Isolamento: a outra empresa vê o padrão e nenhuma tarefa da primeira.
    assert.equal((await outra.get('/api/areas/financeiro/config')).body.settings.rigor, 'padrao');
    assert.equal((await outra.get('/api/areas/financeiro/acoes')).body.tasks.length, 0);
  });

  it('mapa de responsáveis aceita mais de um superior, sem ciclo e sem gente de fora', async () => {
    const donoId = (await dono.get('/api/auth/me')).body.user.id;
    await dono.post('/api/team/members', { name: 'Sócio Dois', email: 'socio2@areas.com', role: 'superior', password: 'senhaforte1' });
    const pessoas = (await dono.get('/api/people')).body.people;
    const socio = pessoas.find((p) => p.name === 'Sócio Dois');
    const r = await dono.put(`/api/people/${colabId}`, { area: 'Financeiro', jobTitle: 'Auxiliar', superiorIds: [donoId, socio.id] });
    assert.equal(r.status, 200);
    const colabView = (await dono.get('/api/people')).body.people.find((p) => p.id === colabId);
    assert.deepEqual(colabView.superiorIds, [donoId, socio.id]);
    assert.deepEqual(colabView.superiorNames, ['Dona', 'Sócio Dois']);
    assert.equal(colabView.superiorId, donoId, 'o primeiro é o principal');
    // Ciclo: o colaborador não pode ficar acima de quem já está acima dele.
    assert.equal((await dono.put(`/api/people/${socio.id}`, { jobTitle: 'Sócio(a)', superiorIds: [colabId] })).status, 400);
    assert.equal((await dono.put(`/api/people/${colabId}`, { superiorIds: [colabId] })).status, 400);
    // Pessoa de outra empresa não entra como superior.
    const outroId = (await outra.get('/api/auth/me')).body.user.id;
    assert.equal((await dono.put(`/api/people/${colabId}`, { superiorIds: [socio.id, outroId] })).status, 400);
    // O sócio, como superior do colaborador, age no Financeiro.
    const s2 = P.client();
    await s2.post('/api/auth/login', { email: 'socio2@areas.com', password: 'senhaforte1' });
    assert.equal((await s2.get('/api/areas/financeiro/acoes')).status, 200);
    // Tirar todos os superiores volta a deixar o mapa pendente.
    await dono.put(`/api/people/${colabId}`, { area: 'Financeiro', jobTitle: 'Auxiliar', superiorIds: [] });
    assert.deepEqual((await dono.get('/api/people')).body.people.find((p) => p.id === colabId).superiorIds, []);
  });
});
