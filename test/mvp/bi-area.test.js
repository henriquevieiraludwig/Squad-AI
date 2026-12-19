// BI da área: painel de execução calculado do plano de ação (porta nativa), com fonte, período e filtro.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { painelExecucaoArea } from '../../domain/biArea.js';

const HOJE = new Date('2026-12-16T12:00:00Z'); // quarta-feira
const t = (o) => ({ id: 1, what: 'T', state: 2, level: 'rotina', dueDate: '2026-12-20', createdAt: '2026-12-10T10:00:00Z', validatedAt: null, responsavel: 'Ana', ...o });

describe('painel de execução (domain)', () => {
  it('conta abertas, atrasadas, vencendo, concluídas e no prazo só com o registrado', () => {
    const p = painelExecucaoArea({
      areaLabel: 'Comercial',
      hoje: HOJE,
      tarefas: [
        t({ id: 1, dueDate: '2026-12-01', level: 'critico', what: 'Antiga' }), // 15 dias atrasada
        t({ id: 2, dueDate: '2026-12-14', responsavel: 'Bruno' }), // 2 dias atrasada
        t({ id: 3, dueDate: '2026-12-20', state: 5 }), // vence em 4 dias, em validação
        t({ id: 4, dueDate: '2027-02-01' }),
        t({ id: 5, state: 6, dueDate: '2026-12-10', createdAt: '2026-12-01T00:00:00Z', validatedAt: '2026-12-09T00:00:00Z' }), // no prazo, 8 dias
        t({ id: 6, state: 6, dueDate: '2026-12-05', createdAt: '2026-12-01T00:00:00Z', validatedAt: '2026-12-07T00:00:00Z' }), // fora, 6 dias
      ],
    });
    const k = Object.fromEntries(p.kpis.map((x) => [x.label, x.value]));
    assert.equal(k['Em aberto'], '4');
    assert.equal(k.Atrasadas, '2');
    assert.equal(k['Vencem em 7 dias'], '1');
    assert.equal(k['Concluídas em 30 dias'], '2');
    assert.equal(k['Concluídas no prazo'], '50%');
    assert.equal(k['Tempo médio até concluir'], '7 dias');
    assert.equal(p.origem.porta, 'nativo');
    assert.match(p.source, /Área Comercial/);

    const etapa = p.charts.find((c) => c.title === 'Abertas por etapa');
    assert.deepEqual(etapa.series[0].data, [0, 3, 0, 0, 1]);
    const prazo = p.charts.find((c) => c.title === 'Prazo das abertas');
    assert.deepEqual(prazo.series[0].data, [1, 1, 1, 0, 1]);
    const semana = p.charts.find((c) => c.type === 'linha');
    assert.equal(semana.labels.length, 8);
    assert.equal(semana.labels.at(-1), '14/12', 'semana começa na segunda');
    assert.equal(semana.series[1].data.reduce((a, b) => a + b, 0), 2);
    assert.equal(p.tables[0].rows[0][0], 'Antiga', 'mais atrasada primeiro');
    assert.ok(p.insights.some((i) => i.includes('2 de 4')));
    assert.ok(p.insights.some((i) => i.includes('crítica')));
  });

  it('sem tarefas: vazio, sem gráfico e sem porcentagem inventada', () => {
    const p = painelExecucaoArea({ areaLabel: 'Fiscal', tarefas: [], hoje: HOJE });
    assert.equal(p.vazio, true);
    assert.equal(p.charts.length, 0);
    assert.equal(p.kpis.find((x) => x.label === 'Concluídas no prazo').value, '—');
  });
});

describe('BI da área (API)', () => {
  let P;
  before(async () => {
    P = await startPlatform();
  });
  after(async () => P.stop());

  it('traz o painel de execução filtrado pela empresa e pela área', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Dona', company: 'BI A', email: 'dona@bia.com', password: 'senhaforte1' });
    const me = (await a.get('/api/auth/me')).body.user;
    const due = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
    const r = await a.post('/api/tasks', { what: 'Ligar para clientes', why: 'x', responsibleId: me.id, dueDate: due, level: 'critico', area: 'comercial' });
    assert.ok([200, 201].includes(r.status), JSON.stringify(r.body));

    const b = P.client();
    await b.post('/api/auth/signup', { name: 'Outro', company: 'BI B', email: 'outro@bib.com', password: 'senhaforte1' });

    const bi = (await a.get('/api/areas/comercial/bi')).body;
    assert.ok(bi.execucao, 'painel presente');
    assert.equal(bi.execucao.kpis.find((k) => k.label === 'Atrasadas').value, '1');
    assert.equal(bi.execucao.origem.porta, 'nativo');
    const outra = (await b.get('/api/areas/comercial/bi')).body;
    assert.equal(outra.execucao?.kpis.find((k) => k.label === 'Em aberto').value, '0', 'a outra empresa não vê');
    assert.ok(!JSON.stringify(outra).includes('Ligar para clientes'));
  });
});
