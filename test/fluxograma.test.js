// Fluxograma dos processos: limpeza do desenho, conversão em etapas e rota com isolamento entre empresas.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { cleanDiagram, stepsFromDiagram, diagramFromSteps, DiagramError, LIMITS } from '../shared/fluxograma.js';

describe('fluxograma (regras)', () => {
  it('descarta formas desconhecidas, ligações quebradas, duplicadas e para si mesma', () => {
    const d = cleanDiagram({
      nodes: [
        { id: 'a', type: 'start', x: 0, y: 0, text: 'Início', extra: 'x' },
        { id: 'b', type: 'step', x: 10.4, y: 'oi', text: 'Pedir recibo' },
        { id: 'c', type: 'virus', x: 0, y: 0 },
        { id: 'b', type: 'step', x: 0, y: 0 },
      ],
      edges: [
        { id: '1', from: 'a', to: 'b' },
        { id: '2', from: 'a', to: 'b' },
        { id: '3', from: 'b', to: 'b' },
        { id: '4', from: 'b', to: 'zz' },
      ],
    });
    assert.deepEqual(d.nodes.map((n) => n.id), ['a', 'b']);
    assert.equal(d.nodes[1].x, 10);
    assert.equal(d.nodes[1].y, 0);
    assert.equal(d.nodes[0].extra, undefined);
    assert.equal(d.edges.length, 1);
  });

  it('recusa formato errado e desenho grande demais', () => {
    assert.throws(() => cleanDiagram({ nodes: 'x', edges: [] }), DiagramError);
    const nodes = Array.from({ length: LIMITS.nodes + 1 }, (_, i) => ({ id: `n${i}`, type: 'step', x: 0, y: 0 }));
    assert.throws(() => cleanDiagram({ nodes, edges: [] }), DiagramError);
    assert.equal(cleanDiagram(null), null);
  });

  it('vira etapas na ordem do fluxo, com o caminho da decisão', () => {
    const d = {
      nodes: [
        { id: 's', type: 'start', x: 0, y: 0, text: 'Início' },
        { id: 'r', type: 'step', x: 0, y: 100, text: 'Pedir o recibo', agentId: 7 },
        { id: 'q', type: 'decision', x: 0, y: 200, text: 'Valor acima de R$ 300?' },
        { id: 'y', type: 'step', x: -200, y: 350, text: 'Pedir aprovação da diretoria' },
        { id: 'n', type: 'step', x: 200, y: 350, text: 'Lançar o reembolso' },
        { id: 'f', type: 'end', x: 0, y: 500, text: 'Fim' },
        { id: 'p', type: 'note', x: 500, y: 0, text: 'Lembrar do prazo' },
        { id: 'solta', type: 'step', x: 0, y: 900, text: 'Arquivar' },
      ],
      edges: [
        { from: 's', to: 'r' },
        { from: 'r', to: 'q' },
        { from: 'q', to: 'y', label: 'Sim' },
        { from: 'q', to: 'n', label: 'Não' },
        { from: 'y', to: 'f' },
        { from: 'n', to: 'f' },
      ],
    };
    assert.deepEqual(stepsFromDiagram(d), [
      { text: 'Pedir o recibo', agentId: 7 },
      { text: 'Decidir: Valor acima de R$ 300?', agentId: null },
      { text: 'Se sim: Pedir aprovação da diretoria', agentId: null },
      { text: 'Se não: Lançar o reembolso', agentId: null },
      { text: 'Arquivar', agentId: null },
    ]);
  });

  it('desenha a partir das etapas e volta às mesmas etapas', () => {
    const d = diagramFromSteps(['Pedir o recibo', 'Conferir valor'], [3, null]);
    assert.equal(d.nodes[0].type, 'start');
    assert.equal(d.nodes.at(-1).type, 'end');
    assert.equal(d.edges.length, 3);
    assert.deepEqual(stepsFromDiagram(d), [
      { text: 'Pedir o recibo', agentId: 3 },
      { text: 'Conferir valor', agentId: null },
    ]);
  });
});

describe('fluxograma (API)', () => {
  let P;
  before(async () => {
    P = await startPlatform();
  });
  after(async () => {
    await P.stop();
  });

  it('salva o desenho só na própria empresa e limpa o gestor de outra empresa', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Ana', company: 'Empresa A', email: 'ana@a.com', password: 'senhaforte1' });
    const b = P.client();
    await b.post('/api/auth/signup', { name: 'Beto', company: 'Empresa B', email: 'beto@b.com', password: 'senhaforte1' });
    const agB = (await b.post('/api/agents', { name: 'Fin B', area: 'Financeiro' })).body.agent;
    const proc = (await a.post('/api/processes', { title: 'Reembolso', steps: ['Pedir recibo'] })).body.process;
    assert.equal(proc.diagram, null);

    const diagram = diagramFromSteps(['Pedir recibo'], [agB.id]);
    const saved = await a.put(`/api/processes/${proc.id}/diagram`, { diagram });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.diagram.nodes.find((n) => n.type === 'step').agentId, undefined, 'gestor de outra empresa removido');

    const list = (await a.get('/api/processes')).body.processes;
    assert.equal(list[0].diagram.nodes.length, 3);
    assert.deepEqual(list[0].steps, ['Pedir recibo'], 'as etapas acompanham o desenho');

    // Processo criado só com o nome (nasce pelo quadro) e etapas vindas do desenho.
    const vazio = (await a.post('/api/processes', { title: 'Admissão', steps: [] })).body.process;
    assert.deepEqual(vazio.steps, []);
    const desenhado = await a.put(`/api/processes/${vazio.id}/diagram`, { diagram: diagramFromSteps(['Pedir documentos', 'Cadastrar no sistema']) });
    assert.deepEqual(desenhado.body.process.steps, ['Pedir documentos', 'Cadastrar no sistema']);

    assert.equal((await b.put(`/api/processes/${proc.id}/diagram`, { diagram })).status, 404, 'outra empresa não altera');
    assert.equal((await a.put(`/api/processes/${proc.id}/diagram`, { diagram: { nodes: 1 } })).status, 400);
    assert.equal((await a.put(`/api/processes/${proc.id}/diagram`, { diagram: null })).status, 200, 'apagar o desenho');
  });
});
