// Habilidades = processos com ciclo de vida (prova, versão, curadoria humana) e o PENN nexialista.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { proposta, decidir, enviar, novaVersao, aposentar, HabilidadeError } from '../../domain/habilidades.js';

const toolUse = (name, input) => ({ content: [{ type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 8)}`, name, input }], stop_reason: 'tool_use' });
const text = (t) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' });
const sysOf = (req) => [].concat(req.system).map((b) => (typeof b === 'string' ? b : b.text)).join('\n');
const toolNames = (req) => (req.tools || []).map((t) => t.name);

describe('habilidades: domínio', () => {
  const prova = 'Usado no fechamento de novembro; o caixa bateu com o extrato.';
  it('proposta sem prova não entra na curadoria', () => {
    assert.throws(() => proposta({ titulo: 'Fechar caixa', etapas: ['Somar'], prova: 'funcionou' }), HabilidadeError);
    assert.equal(proposta({ titulo: 'Fechar caixa', etapas: ['Somar'], prova }).status, 'em_curadoria');
  });
  it('quem propôs não aprova; só pessoa decide; devolver exige nota', () => {
    const h = { status: 'em_curadoria', steps: ['a'], proof: prova, submittedBy: 7 };
    assert.throws(() => decidir(h, { decisao: 'aprovar', quem: { userId: 7 } }), /não pode aprová-la/);
    assert.throws(() => decidir(h, { decisao: 'aprovar', quem: {} }), /Só uma pessoa/);
    assert.throws(() => decidir(h, { decisao: 'devolver', quem: { userId: 8 } }), /Diga o que falta/);
    assert.equal(decidir(h, { decisao: 'aprovar', quem: { userId: 8 } }).status, 'aprovada');
    assert.equal(decidir(h, { decisao: 'devolver', nota: 'Falta a fonte', quem: { userId: 8 } }).status, 'rascunho');
  });
  it('enviar exige prova; mudar aprovada gera versão; aposentar uma vez só', () => {
    assert.throws(() => enviar({ status: 'rascunho', steps: ['a'], proof: '' }, {}), /prova/);
    assert.equal(novaVersao({ status: 'aprovada', version: 2, title: 'A', steps: ['x'] }, { title: 'A', steps: ['x', 'y'] }), 3);
    assert.equal(novaVersao({ status: 'aprovada', version: 2, title: 'A', steps: ['x'] }, { title: 'A', steps: ['x'] }), 2);
    assert.throws(() => aposentar({ status: 'aposentada' }), HabilidadeError);
  });
});

describe('habilidades e PENN: API e comportamento', () => {
  let P;
  let ec11;
  let colega;
  let fin;
  let cliente;
  before(async () => {
    P = await startPlatform();
    const { createToken } = await import('../../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'henrique@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    ec11 = P.client();
    await ec11.post(`/api/invites/${raw}/accept`, { name: 'Henrique', password: 'senhaforte1' });
    await ec11.post('/api/platform/my-company', { name: 'EC11' });
    fin = (await ec11.get('/api/agents')).body.agents.find((a) => a.gestor === 'financeiro');
    // Curadoria é manutenção da plataforma: quem aprova é outro proprietário da EC11.
    await ec11.post('/api/team/invites', { email: 'curadora@ec11.com', role: 'owner' });
    await P.drainJobs();
    colega = P.client();
    await colega.post(`/api/invites/${P.lastLink('curadora@ec11.com', '/convite')}/accept`, { name: 'Curadora', password: 'senhaforte1' });
    cliente = P.client();
    await cliente.post('/api/auth/signup', { name: 'Ana', company: 'Cantina Hab', email: 'ana@hab.com', password: 'senhaforte1' });
  });
  after(async () => {
    await P.stop();
  });

  it('o gestor propõe uma habilidade: nasce em curadoria e não entra no conhecimento', async () => {
    P.fakes.claude.queue.push(
      toolUse('propor_habilidade', { nome: 'Fechamento semanal do caixa', gatilho: 'toda sexta', etapas: ['Somar entradas', 'Conferir com o extrato'], prova: 'Feito na sexta 04/12: o caixa bateu com o extrato do banco.' }),
      text('Enviei para a curadoria.'),
    );
    const r = await ec11.post(`/api/agents/${fin.id}/chat`, { message: 'guarda esse jeito de fechar o caixa' });
    assert.equal(r.status, 200);
    assert.ok(toolNames(P.fakes.claude.requests.at(-2)).includes('propor_habilidade'));
    const lista = (await ec11.get('/api/processes')).body.processes;
    const h = lista.find((p) => p.title === 'Fechamento semanal do caixa');
    assert.equal(h.status, 'em_curadoria');
    assert.equal(h.active, false);
    assert.equal(h.proposedByAgent, fin.id);
    // Em curadoria, o gestor não segue a habilidade.
    P.fakes.claude.queue.push(text('Oi'));
    await ec11.post(`/api/agents/${fin.id}/chat`, { message: 'oi' });
    assert.doesNotMatch(sysOf(P.fakes.claude.requests.at(-1)), /Fechamento semanal do caixa/);
  });

  it('uma pessoa aprova e a habilidade passa a valer; editar gera nova versão', async () => {
    const h = (await ec11.get('/api/processes')).body.processes.find((p) => p.title === 'Fechamento semanal do caixa');
    const ok = await ec11.post(`/api/processes/${h.id}/curadoria`, { decisao: 'aprovar' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.process.status, 'aprovada');
    P.fakes.claude.queue.push(text('Oi'));
    await ec11.post(`/api/agents/${fin.id}/chat`, { message: 'oi de novo' });
    assert.match(sysOf(P.fakes.claude.requests.at(-1)), /Fechamento semanal do caixa/);
    const v2 = await ec11.put(`/api/processes/${h.id}`, { title: h.title, trigger: h.trigger, steps: [...h.steps, 'Registrar a diferença'], proof: h.proof, active: true });
    assert.equal(v2.body.process.version, 2);
    const log = await P.db.get("SELECT * FROM audit_log WHERE action = 'habilidade_nova_versao' ORDER BY id DESC LIMIT 1");
    assert.equal(log.entity_id, String(h.id));
  });

  it('quem enviou para a curadoria não aprova; outra pessoa aprova', async () => {
    const c = await ec11.post('/api/processes', { title: 'Conferência de notas', steps: ['Conferir'], active: true });
    const id = c.body.process.id;
    await ec11.post(`/api/processes/${id}/aposentar`);
    await P.db.run("UPDATE processes SET status = 'rascunho', proof = 'Usado em novembro, sem divergência.' WHERE id = $1", [id]);
    assert.equal((await ec11.post(`/api/processes/${id}/enviar`)).status, 200);
    const eu = await ec11.post(`/api/processes/${id}/curadoria`, { decisao: 'aprovar' });
    assert.equal(eu.status, 400);
    assert.match(eu.body.error, /não pode aprová-la/);
    assert.equal((await colega.post(`/api/processes/${id}/curadoria`, { decisao: 'aprovar' })).status, 200);
  });

  it('cliente não faz curadoria e a cópia do cliente não propõe habilidade', async () => {
    const h = (await ec11.get('/api/processes')).body.processes[0];
    assert.equal((await cliente.post(`/api/processes/${h.id}/curadoria`, { decisao: 'aprovar' })).status, 403);
  });

  it('o PENN é nexialista: liga as áreas e não mostra número sem fonte', async () => {
    const a = (await cliente.post('/api/penn/agent')).body.agent;
    P.fakes.claude.queue.push(text('Isso é do Financeiro e afeta Estoque.'));
    await cliente.post(`/api/agents/${a.id}/chat`, { message: 'as vendas caíram, e agora?' });
    const req = P.fakes.claude.requests.at(-1);
    const sys = sysOf(req);
    assert.match(sys, /nexialista/);
    assert.match(sys, /Aguardando fonte/);
    assert.match(sys, /Financeiro: /);
    assert.match(sys, /Quem executa não valida/);
    assert.ok(!toolNames(req).includes('propor_habilidade'), 'cópia do cliente não propõe habilidade');
  });
});
