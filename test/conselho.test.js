// Onda 4: Conselho Fiscal e ata. Decisão vira tarefa com responsável e 5W2H (RN-06); ata fechada não muda.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { fecharAta, ConselhoError } from '../domain/conselho.js';

describe('Conselho Fiscal (regras)', () => {
  it('não fecha sem participantes, sem decisão ou com decisão sem responsável', () => {
    assert.throws(() => fecharAta({ participantes: [], decisoes: [{}] }), ConselhoError);
    assert.throws(() => fecharAta({ participantes: ['Ana'], decisoes: [] }), ConselhoError);
    assert.throws(() => fecharAta({ participantes: ['Ana'], decisoes: [{ what: 'Rever preço', why: 'Margem caiu', dueDate: '2026-12-20' }] }), /Decisão 1: .*responsável/);
    const [t] = fecharAta({ participantes: ['Ana'], decisoes: [{ what: 'Rever preço', why: 'Margem caiu', responsibleId: 3, dueDate: '2026-12-20' }] }, { equipe: [3] });
    assert.equal(t.state, 2, 'decisão entra na agenda');
    assert.throws(() => fecharAta({ status: 'fechada', participantes: ['Ana'], decisoes: [{}] }), /não muda/);
  });
});

describe('Conselho Fiscal (API)', () => {
  let P;
  before(async () => {
    P = await startPlatform();
  });
  after(async () => {
    await P.stop();
  });

  it('abre, registra decisões, fecha a ata, gera tarefas e isola entre empresas', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Ana', company: 'Empresa A', email: 'ana@a.com', password: 'senhaforte1' });
    const b = P.client();
    await b.post('/api/auth/signup', { name: 'Beto', company: 'Empresa B', email: 'beto@b.com', password: 'senhaforte1' });
    const anaId = (await a.get('/api/people')).body.people[0].id;
    // Prazo sempre à frente: perto do prazo a tarefa avança sozinha para Lembrete e Execução (advanceByDate).
    const prazo = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

    const c = (await a.post('/api/councils', { month: '2026-11' })).body.council;
    assert.equal((await a.post('/api/councils', { month: '2026-11' })).status, 400, 'um por mês');
    assert.equal((await b.get(`/api/councils/${c.id}`)).status, 404, 'outra empresa não vê');

    await a.put(`/api/councils/${c.id}`, { participants: ['Ana', 'Contador'], notes: 'Margem abaixo do esperado.', decisions: [{ what: 'Rever preço do prato executivo', why: 'Margem caiu', dueDate: prazo }] });
    assert.equal((await a.post(`/api/councils/${c.id}/close`)).status, 400, 'decisão sem responsável (RN-06)');

    await a.put(`/api/councils/${c.id}`, { participants: ['Ana', 'Contador'], notes: 'Margem abaixo do esperado.', decisions: [{ what: 'Rever preço do prato executivo', why: 'Margem caiu', responsibleId: anaId, dueDate: prazo, how: 'Comparar com concorrentes' }] });
    const closed = await a.post(`/api/councils/${c.id}/close`);
    assert.equal(closed.status, 200);
    assert.equal(closed.body.tasks.length, 1);

    const tasks = (await a.get('/api/tasks')).body.tasks;
    const t = tasks.find((x) => x.id === closed.body.tasks[0]);
    assert.equal(t.what, 'Rever preço do prato executivo');
    assert.equal(t.state, 2);
    assert.deepEqual((await b.get('/api/tasks')).body.tasks, [], 'tarefa só na própria empresa');

    assert.equal((await a.put(`/api/councils/${c.id}`, { notes: 'mudar' })).status, 400, 'ata fechada não muda');
    const ata = (await a.get(`/api/councils/${c.id}/minutes`)).body.text;
    assert.match(ata, /Rever preço do prato executivo/);
    assert.match(ata, /sem fonte de dados aprovada/);
  });
});
