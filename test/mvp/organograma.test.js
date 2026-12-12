// Organograma desenhado pela empresa: quadro livre (blocos em qualquer lugar, ligados por setas), sem ciclo,
// isolamento entre empresas, auditoria e ida e volta com o mapa de responsáveis.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { normalizar, desenhar, organizar, doMapa, quebrar, mapaDoOrganograma, aplicarPessoa, OrganogramaError } from '../../domain/organograma.js';

const caixa = (id, titulo, x, y, extra = {}) => ({ id, tipo: 'cargo', titulo, x, y, ...extra });
const seta = (from, to, extra = {}) => ({ id: `e${from}${to}`, from, to, ...extra });

const quadro = {
  nodes: [
    caixa('ceo', 'CEO', 400, 0, { cor: 'azul' }),
    caixa('d1', 'Diretor 1', 100, 160),
    caixa('d2', 'Diretor 2', 400, 160),
    caixa('d3', 'Diretor 3', 700, 160),
    caixa('g1', 'Gerente', 0, 320),
    caixa('g2', 'Gerente', 220, 320),
    caixa('a1', 'Assessor', 640, 70),
    { id: 'n1', tipo: 'nota', titulo: 'Rever em março', x: 900, y: 0 },
  ],
  edges: [seta('ceo', 'd1'), seta('ceo', 'd2'), seta('ceo', 'd3'), seta('d1', 'g1'), seta('d1', 'g2'), seta('ceo', 'a1', { tipo: 'funcional' })],
};

describe('organograma: domínio', () => {
  it('normaliza blocos e setas; recusa ciclo e id repetido', () => {
    const d = normalizar(quadro);
    assert.equal(d.nodes.length, 8);
    assert.equal(d.edges.length, 6);
    assert.equal(d.nodes[0].cor, 'azul');
    assert.equal(d.nodes[1].cor, 'azul', 'cor desconhecida ou ausente vira azul');
    assert.equal(d.nodes[7].tipo, 'nota');
    assert.equal(d.nodes[1].w, 200, 'tamanho padrão');
    assert.equal(d.edges[5].tipo, 'funcional');
    assert.throws(() => normalizar({ nodes: [caixa('a', 'A', 0, 0), caixa('b', 'B', 0, 0)], edges: [seta('a', 'b'), seta('b', 'a')] }), OrganogramaError);
    assert.throws(() => normalizar({ nodes: [caixa('a', 'A', 0, 0), caixa('a', 'B', 0, 0)], edges: [] }), OrganogramaError);
    // Seta pontilhada em ciclo não é hierarquia: pode.
    assert.ok(normalizar({ nodes: [caixa('a', 'A', 0, 0), caixa('b', 'B', 0, 0)], edges: [seta('a', 'b'), seta('b', 'a', { tipo: 'funcional' })] }));
    // Seta para bloco que não existe, repetida ou para si mesma é descartada.
    assert.equal(normalizar({ nodes: [caixa('a', 'A', 0, 0)], edges: [seta('a', 'sumiu'), seta('a', 'a')] }).edges.length, 0);
  });

  it('lê o formato antigo (árvore com parentId) como quadro com setas', () => {
    const d = normalizar([{ id: 'x', titulo: 'X' }, { id: 'y', titulo: 'Y', parentId: 'x' }]);
    assert.deepEqual(d.edges.map((e) => [e.from, e.to, e.tipo]), [['x', 'y', 'linha']]);
    assert.ok(d.nodes[1].y > d.nodes[0].y, 'subordinado abaixo');
  });

  it('desenho automático: pai centrado sobre os filhos, sem sobreposição; organizar usa as setas', () => {
    const d = desenhar([{ id: 'r' }, { id: 'a', parentId: 'r' }, { id: 'b', parentId: 'r' }, { id: 'c', parentId: 'a' }]);
    const centro = (id) => d.pos.get(id).x + d.pos.get(id).w / 2;
    assert.ok(Math.abs(centro('r') - (centro('a') + centro('b')) / 2) < 1);
    const org = organizar(normalizar(quadro));
    const p = (id) => org.nodes.find((n) => n.id === id);
    assert.equal(p('d1').y, p('d2').y);
    assert.ok(p('g1').y > p('d1').y);
    assert.deepEqual([p('n1').x, p('n1').y], [900, 0], 'nota fica onde estava');
    const cargos = org.nodes.filter((n) => n.tipo === 'cargo');
    for (let i = 0; i < cargos.length; i += 1) {
      for (let j = i + 1; j < cargos.length; j += 1) {
        const a = cargos[i];
        const b = cargos[j];
        assert.equal(a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h, false, 'blocos não se sobrepõem');
      }
    }
  });

  it('monta a partir do mapa: um bloco por pessoa, uma seta por superior', () => {
    const d = doMapa([
      { id: 1, name: 'Dona', role: 'owner', jobTitle: '', superiorIds: [] },
      { id: 2, name: 'Ana', role: 'colaborador', jobTitle: 'Caixa', superiorIds: [1, 3] },
      { id: 3, name: 'Beto', role: 'superior', jobTitle: 'Gerente', superiorId: 1 },
    ]);
    assert.deepEqual(d.nodes.map((x) => [x.id, x.titulo]), [['p1', 'Dono'], ['p2', 'Caixa'], ['p3', 'Gerente']]);
    assert.deepEqual(d.edges.map((e) => `${e.from}>${e.to}`), ['p1>p2', 'p3>p2', 'p1>p3']);
    assert.deepEqual(mapaDoOrganograma(d).get(2).superiorIds, [1, 3], 'ida e volta mantém os dois superiores');
    assert.equal(quebrar('Coordenador(a) de treinamento e desenvolvimento', 22, 2).length, 2);
  });

  it('superiores pelas setas: atravessa bloco sem pessoa, ignora a pontilhada', () => {
    const d = normalizar({
      nodes: [caixa('dir', 'Diretoria', 0, 0), caixa('ceo', 'CEO', 0, 100, { pessoaId: 1 }), caixa('grp', 'Comercial', 0, 200), caixa('v', 'Vendedor', 0, 300, { pessoaId: 2 }), caixa('x', 'Consultor', 200, 300, { pessoaId: 3 })],
      edges: [seta('dir', 'ceo'), seta('ceo', 'grp'), seta('grp', 'v'), seta('v', 'x', { tipo: 'funcional' })],
    });
    const m = mapaDoOrganograma(d);
    assert.deepEqual(m.get(1).superiorIds, []);
    assert.deepEqual(m.get(2).superiorIds, [1]);
    assert.deepEqual(m.get(3).superiorIds, [], 'pontilhada não vira superior');
  });

  it('mudança na tabela mexe nas setas da pessoa', () => {
    const d = normalizar({
      nodes: [caixa('a', 'CEO', 0, 0, { pessoaId: 1 }), caixa('b', 'Diretor', 0, 100, { pessoaId: 2 }), caixa('c', 'Gerente', 0, 200, { pessoaId: 3 })],
      edges: [seta('a', 'b'), seta('b', 'c')],
    });
    const trocado = aplicarPessoa(d, { pessoaId: 3, titulo: 'Gerente geral', area: 'Operações', superiorIds: [1] });
    assert.deepEqual(mapaDoOrganograma(trocado).get(3).superiorIds, [1]);
    assert.equal(trocado.nodes.find((n) => n.id === 'c').titulo, 'Gerente geral');
    const dois = aplicarPessoa(trocado, { pessoaId: 3, superiorIds: [1, 2] });
    assert.deepEqual(mapaDoOrganograma(dois).get(3).superiorIds.sort(), [1, 2]);
    const ciclo = aplicarPessoa(d, { pessoaId: 1, superiorIds: [3] });
    assert.deepEqual(mapaDoOrganograma(ciclo).get(1).superiorIds, [], 'não cria ciclo');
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
    assert.ok(Array.isArray(ini.edges));
    const r = await dono.put('/api/organograma', quadro);
    assert.equal(r.status, 200);
    assert.equal(r.body.nodes.length, 8);
    assert.equal(r.body.edges.length, 6);
    const v = await colab.get('/api/organograma');
    assert.equal(v.body.nodes.length, 8);
    assert.equal(v.body.edges.length, 6);
    assert.deepEqual(v.body.nodes.find((n) => n.id === 'g2'), { id: 'g2', tipo: 'cargo', titulo: 'Gerente', x: 220, y: 320, w: 200, h: 80, nome: '', detalhe: '', pessoaId: null, cor: 'azul' }, 'posição guardada');
    assert.equal(v.body.updatedByName, 'Dona');
    assert.equal((await colab.put('/api/organograma', { nodes: [], edges: [] })).status, 403);
    const daOutra = (await outra.get('/api/organograma')).body;
    assert.equal(daOutra.salvo, false);
    assert.deepEqual(daOutra.nodes.map((n) => n.nome), ['Outro'], 'isolamento: só a própria equipe');
    const log = await P.db.get("SELECT * FROM audit_log WHERE entity = 'organograma' ORDER BY id DESC LIMIT 1");
    assert.equal(log.action, 'desenhou o organograma');
    assert.equal(log.after.setas, 6);
  });

  it('recusa ciclo e não liga bloco a pessoa de outra empresa', async () => {
    const ciclo = { nodes: [caixa('a', 'A', 0, 0), caixa('b', 'B', 0, 0)], edges: [seta('a', 'b'), seta('b', 'a')] };
    assert.equal((await dono.put('/api/organograma', ciclo)).status, 400);
    const outroId = (await outra.get('/api/auth/me')).body.user.id;
    const r = await dono.put('/api/organograma', { nodes: [caixa('a', 'A', 0, 0, { nome: 'X', pessoaId: outroId })], edges: [] });
    assert.equal(r.status, 200);
    assert.equal(r.body.nodes[0].pessoaId, null);
  });

  it('salvar o organograma preenche o mapa; mudar a tabela atualiza as setas', async () => {
    const donoId = (await dono.get('/api/auth/me')).body.user.id;
    const colabId = (await colab.get('/api/auth/me')).body.user.id;
    await dono.post('/api/team/members', { name: 'Gerente', email: 'ger@org.com', role: 'superior', password: 'senhaforte1' });
    const gerId = (await dono.get('/api/people')).body.people.find((p) => p.name === 'Gerente').id;
    // Diretoria (sem pessoa) no topo; Dona abaixo; Gerente abaixo da Dona; Colab com duas setas (Gerente e Dona).
    const doc = {
      nodes: [
        caixa('dir', 'Diretoria', 300, 0),
        caixa('dona', 'CEO', 300, 140, { nome: 'Dona', pessoaId: donoId, detalhe: 'Diretoria' }),
        caixa('ger', 'Gerente comercial', 100, 280, { nome: 'Gerente', pessoaId: gerId, detalhe: 'Comercial' }),
        caixa('c1', 'Vendedor(a)', 100, 420, { nome: 'Colab', pessoaId: colabId, detalhe: 'Comercial' }),
      ],
      edges: [seta('dir', 'dona'), seta('dona', 'ger'), seta('ger', 'c1'), seta('dona', 'c1')],
    };
    const r = await dono.put('/api/organograma', doc);
    assert.equal(r.status, 200);
    assert.equal(r.body.pessoasAtualizadas, 3);
    const mapa = Object.fromEntries((await dono.get('/api/people')).body.people.map((p) => [p.id, p]));
    assert.equal(mapa[donoId].jobTitle, 'CEO');
    assert.deepEqual(mapa[donoId].superiorIds, [], 'bloco sem pessoa acima não vira superior');
    assert.deepEqual(mapa[gerId].superiorIds, [donoId]);
    assert.equal(mapa[gerId].area, 'Comercial');
    assert.deepEqual(mapa[colabId].superiorIds, [gerId, donoId], 'duas setas, dois superiores');
    const log = await P.db.get("SELECT * FROM audit_log WHERE entity = 'user' AND entity_id = $1 ORDER BY id DESC LIMIT 1", [String(gerId)]);
    assert.equal(log.after.origem, 'organograma');

    // Pessoa acima e abaixo de outra em blocos diferentes: recusado.
    const ciclo = { nodes: [...doc.nodes, caixa('x', 'CEO', 0, 0, { pessoaId: donoId })], edges: [...doc.edges, seta('ger', 'x')] };
    assert.equal((await dono.put('/api/organograma', ciclo)).status, 400);

    // Tabela → organograma: cargo, área e setas.
    await dono.put(`/api/people/${gerId}`, { jobTitle: 'Diretor(a) comercial', area: 'Comercial', superiorIds: [] });
    let org = (await dono.get('/api/organograma')).body;
    assert.equal(org.nodes.find((n) => n.id === 'ger').titulo, 'Diretor(a) comercial');
    assert.equal(org.edges.filter((e) => e.to === 'ger').length, 0, 'sem superior, a seta sai');
    await dono.put(`/api/people/${gerId}`, { jobTitle: 'Diretor(a) comercial', area: 'Comercial', superiorIds: [donoId] });
    org = (await dono.get('/api/organograma')).body;
    assert.deepEqual(org.edges.filter((e) => e.to === 'ger').map((e) => e.from), ['dona']);
  });
});
