// Organograma desenhado pela empresa: caixas livres em árvore, validação sem ciclo, isolamento e auditoria.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { normalizar, desenhar, doMapa, quebrar, mapaDoOrganograma, OrganogramaError } from '../../domain/organograma.js';

const arvore = [
  { id: 'ceo', titulo: 'CEO', cor: 'azul' },
  { id: 'd1', titulo: 'Diretor 1', parentId: 'ceo' },
  { id: 'd2', titulo: 'Diretor 2', parentId: 'ceo' },
  { id: 'd3', titulo: 'Diretor 3', parentId: 'ceo' },
  { id: 'g1', titulo: 'Gerente', parentId: 'd1' },
  { id: 'g2', titulo: 'Gerente', parentId: 'd1' },
  { id: 'a1', titulo: 'Assessor', parentId: 'ceo', assessoria: true },
];

describe('organograma: domínio', () => {
  it('normaliza e recusa ciclo, id repetido e caixa vazia', () => {
    const n = normalizar(arvore);
    assert.equal(n.length, 7);
    assert.equal(n[0].cor, 'azul');
    assert.equal(n[1].cor, 'azul', 'cor desconhecida ou ausente vira azul');
    assert.throws(() => normalizar([{ id: 'a', titulo: 'A', parentId: 'b' }, { id: 'b', titulo: 'B', parentId: 'a' }]), OrganogramaError);
    assert.throws(() => normalizar([{ id: 'a', titulo: 'A' }, { id: 'a', titulo: 'B' }]), OrganogramaError);
    assert.throws(() => normalizar([{ id: 'a' }]), OrganogramaError);
    assert.throws(() => normalizar([{ id: 'x', titulo: 'X' }, { id: 'y', titulo: 'Y', parentId: 'x', assessoria: true }, { id: 'z', titulo: 'Z', parentId: 'y' }]), OrganogramaError);
    assert.equal(normalizar([{ id: 'a', titulo: 'A', parentId: 'sumiu' }])[0].parentId, null);
  });

  it('desenha de cima para baixo: pai centrado sobre os filhos, sem sobreposição', () => {
    const d = desenhar(normalizar(arvore));
    const p = (id) => d.pos.get(id);
    assert.ok(p('d1').y > p('ceo').y && p('g1').y > p('d1').y);
    assert.equal(p('d1').y, p('d3').y);
    const centro = (id) => p(id).x + p(id).w / 2;
    assert.ok(Math.abs(centro('d1') - (centro('g1') + centro('g2')) / 2) < 0.01, 'diretor centrado sobre os gerentes');
    const caixas = [...d.pos.values()];
    for (let i = 0; i < caixas.length; i += 1) {
      for (let j = i + 1; j < caixas.length; j += 1) {
        const a = caixas[i];
        const b = caixas[j];
        const sobrepoe = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        assert.equal(sobrepoe, false, 'caixas não se sobrepõem');
      }
    }
    assert.ok(d.ligacoes.some((l) => l.tipo === 'staff' && l.para === 'a1'), 'assessoria ligada ao lado');
    assert.ok(p('a1').y < p('d1').y, 'assessoria entre o superior e a linha de baixo');
  });

  it('monta a partir do mapa de responsáveis e quebra textos longos', () => {
    const n = doMapa([
      { id: 1, name: 'Dona', role: 'owner', jobTitle: '', superiorIds: [] },
      { id: 2, name: 'Ana', role: 'colaborador', jobTitle: 'Caixa', superiorIds: [1, 3] },
      { id: 3, name: 'Beto', role: 'superior', jobTitle: 'Gerente', superiorId: 1 },
    ]);
    assert.deepEqual(n.map((x) => [x.id, x.parentId, x.titulo]), [['p1', null, 'Dono'], ['p2', 'p1', 'Caixa'], ['p3', 'p1', 'Gerente'], ['p2s3', 'p3', 'Caixa']]);
    assert.ok(normalizar(n));
    assert.deepEqual(mapaDoOrganograma(n).get(2).superiorIds, [1, 3], 'ida e volta mantém os dois superiores');
    assert.deepEqual(quebrar('Coordenador(a) de treinamento e desenvolvimento', 22, 2).length, 2);
    assert.ok(quebrar('Coordenador(a) de treinamento e desenvolvimento humano', 22, 2)[1].endsWith('…'));
  });
});

describe('organograma: API', () => {
  let P;
  let dono;
  let colab;
  let outra;
  before(async () => {
    P = await startPlatform();
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Dona', company: 'Padaria Org', email: 'dona@org.com', password: 'senhaforte1' });
    await dono.post('/api/team/members', { name: 'Colab', email: 'colab@org.com', role: 'colaborador', password: 'senhaforte1' });
    colab = P.client();
    await colab.post('/api/auth/login', { email: 'colab@org.com', password: 'senhaforte1' });
    outra = P.client();
    await outra.post('/api/auth/signup', { name: 'Outro', company: 'Oficina Org', email: 'outro@org.com', password: 'senhaforte1' });
  });
  after(async () => {
    await P.stop();
  });

  it('dono desenha e salva; colaborador vê mas não edita; outra empresa não vê', async () => {
    const ini = (await dono.get('/api/organograma')).body;
    assert.equal(ini.salvo, false, 'sem desenho salvo, nasce do mapa');
    assert.deepEqual(ini.nodes.map((n) => n.nome).sort(), ['Colab', 'Dona']);
    const r = await dono.put('/api/organograma', { nodes: arvore });
    assert.equal(r.status, 200);
    assert.equal(r.body.nodes.length, 7);
    const v = await colab.get('/api/organograma');
    assert.equal(v.body.nodes.length, 7);
    assert.equal(v.body.updatedByName, 'Dona');
    assert.equal((await colab.put('/api/organograma', { nodes: [] })).status, 403);
    const daOutra = (await outra.get('/api/organograma')).body;
    assert.equal(daOutra.salvo, false);
    assert.deepEqual(daOutra.nodes.map((n) => n.nome), ['Outro'], 'isolamento: só a própria equipe');
    const log = await P.db.get("SELECT * FROM audit_log WHERE entity = 'organograma' ORDER BY id DESC LIMIT 1");
    assert.equal(log.action, 'desenhou o organograma');
  });

  it('recusa ciclo e não liga caixa a pessoa de outra empresa', async () => {
    assert.equal((await dono.put('/api/organograma', { nodes: [{ id: 'a', titulo: 'A', parentId: 'b' }, { id: 'b', titulo: 'B', parentId: 'a' }] })).status, 400);
    const outroId = (await outra.get('/api/auth/me')).body.user.id;
    const r = await dono.put('/api/organograma', { nodes: [{ id: 'a', titulo: 'A', nome: 'X', pessoaId: outroId }] });
    assert.equal(r.status, 200);
    assert.equal(r.body.nodes[0].pessoaId, null);
  });

  it('salvar o organograma preenche o mapa; mudar a tabela atualiza o organograma', async () => {
    const donoId = (await dono.get('/api/auth/me')).body.user.id;
    const colabId = (await colab.get('/api/auth/me')).body.user.id;
    await dono.post('/api/team/members', { name: 'Gerente', email: 'ger@org.com', role: 'superior', password: 'senhaforte1' });
    const gerId = (await dono.get('/api/people')).body.people.find((p) => p.name === 'Gerente').id;
    // Diretoria (sem pessoa) no topo; Dona abaixo; Gerente abaixo da Dona; Colab em duas caixas (Dona e Gerente).
    const nodes = [
      { id: 'dir', titulo: 'Diretoria' },
      { id: 'dona', titulo: 'CEO', nome: 'Dona', pessoaId: donoId, parentId: 'dir', detalhe: 'Diretoria' },
      { id: 'ger', titulo: 'Gerente comercial', nome: 'Gerente', pessoaId: gerId, parentId: 'dona', detalhe: 'Comercial' },
      { id: 'c1', titulo: 'Vendedor(a)', nome: 'Colab', pessoaId: colabId, parentId: 'ger', detalhe: 'Comercial' },
      { id: 'c2', titulo: 'Vendedor(a)', nome: 'Colab', pessoaId: colabId, parentId: 'dona', detalhe: 'Comercial' },
    ];
    const r = await dono.put('/api/organograma', { nodes });
    assert.equal(r.status, 200);
    assert.equal(r.body.pessoasAtualizadas, 3);
    const mapa = Object.fromEntries((await dono.get('/api/people')).body.people.map((p) => [p.id, p]));
    assert.equal(mapa[donoId].jobTitle, 'CEO');
    assert.deepEqual(mapa[donoId].superiorIds, [], 'caixa sem pessoa acima não vira superior');
    assert.deepEqual(mapa[gerId].superiorIds, [donoId]);
    assert.equal(mapa[gerId].area, 'Comercial');
    assert.deepEqual(mapa[colabId].superiorIds, [gerId, donoId], 'duas caixas, dois superiores');
    const log = await P.db.get("SELECT * FROM audit_log WHERE entity = 'user' AND entity_id = $1 ORDER BY id DESC LIMIT 1", [String(gerId)]);
    assert.equal(log.after.origem, 'organograma');

    // Pessoa acima e abaixo de outra em caixas diferentes: recusado.
    const ciclo = [...nodes, { id: 'x', titulo: 'CEO', nome: 'Dona', pessoaId: donoId, parentId: 'ger' }];
    assert.equal((await dono.put('/api/organograma', { nodes: ciclo })).status, 400);

    // Tabela → organograma: cargo, área e superior principal.
    await dono.put(`/api/people/${gerId}`, { jobTitle: 'Diretor(a) comercial', area: 'Comercial', superiorIds: [] });
    const org = (await dono.get('/api/organograma')).body.nodes;
    const caixaGer = org.find((n) => n.id === 'ger');
    assert.equal(caixaGer.titulo, 'Diretor(a) comercial');
    assert.equal(caixaGer.parentId, null, 'sem superior, a caixa vai para o topo');
    await dono.put(`/api/people/${gerId}`, { jobTitle: 'Diretor(a) comercial', area: 'Comercial', superiorIds: [donoId] });
    assert.equal((await dono.get('/api/organograma')).body.nodes.find((n) => n.id === 'ger').parentId, 'dona');
  });
});
