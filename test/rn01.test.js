// RN-01 (sem alucinação): número sem origem na conversa barra a resposta; o número que veio de ler_financeiro passa.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { numerosSemOrigem } from '../domain/numeros.js';

const toolUse = (name, input) => ({ content: [{ type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 8)}`, name, input }], stop_reason: 'tool_use' });
const text = (t) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' });

describe('RN-01 (regra)', () => {
  it('confere reais, percentuais e números grandes; ignora anos, datas e números pequenos', () => {
    const fontes = ['{"faturamento":{"valor":48000},"margem":{"percentual":52}}'];
    assert.deepEqual(numerosSemOrigem('Faturou R$ 48.000,00 com margem de 52% em 2026, dia 05/11, 3 lojas.', fontes), []);
    assert.deepEqual(numerosSemOrigem('O lucro foi R$ 12.345,00.', fontes).map((n) => n.texto), ['R$ 12.345,00']);
    assert.deepEqual(numerosSemOrigem('Cresceu 15%.', fontes).map((n) => n.texto), ['15%']);
  });
});

describe('RN-01 (gestor)', () => {
  let P;
  before(async () => {
    P = await startPlatform();
  });
  after(async () => {
    await P.stop();
  });

  it('resposta com número inventado é refeita e, se insistir, barrada; número da ferramenta passa', async () => {
    const c = P.client();
    await c.post('/api/auth/signup', { name: 'Ana', company: 'Loja Lua', email: 'ana@lua.com', password: 'senhaforte1' });
    const agentId = (await c.post('/api/agents', { name: 'Fin', area: 'Financeiro' })).body.agent.id;

    // 1) Inventa, é avisado e refaz sem o número.
    P.fakes.claude.queue.push(text('Seu faturamento foi R$ 87.000,00.'), text('Ainda não tenho a fonte de dados aprovada para dizer o faturamento.'));
    let r = await c.post(`/api/agents/${agentId}/chat`, { message: 'Quanto faturei?' });
    assert.equal(r.body.reply, 'Ainda não tenho a fonte de dados aprovada para dizer o faturamento.');
    const aviso = JSON.stringify(P.fakes.claude.requests.at(-1).messages);
    assert.match(aviso, /Barreira de números \(RN-01\)/);

    // 2) Insiste no número inventado: a resposta é barrada.
    P.fakes.claude.queue.push(text('Foi R$ 87.000,00.'), text('Confirmo: R$ 87.000,00.'));
    r = await c.post(`/api/agents/${agentId}/chat`, { message: 'Tem certeza?' });
    assert.match(r.body.reply, /prefiro não passar valores sem origem/);

    // 3) Consulta ler_financeiro: sem fonte, a ferramenta diz isso; a resposta sem número passa.
    P.fakes.claude.queue.push(toolUse('ler_financeiro', { periodo: '2026-11' }), text('Sem fonte de dados aprovada, não há número de novembro.'));
    r = await c.post(`/api/agents/${agentId}/chat`, { message: 'E novembro?' });
    assert.equal(r.body.reply, 'Sem fonte de dados aprovada, não há número de novembro.');
    const toolResult = JSON.stringify(P.fakes.claude.requests.at(-1).messages);
    assert.match(toolResult, /sem_fonte/);

    const log = (await c.get('/api/audit')).body.entries.map((e) => e.action);
    assert.ok(log.includes('resposta barrada pela RN-01'));
  });
});
