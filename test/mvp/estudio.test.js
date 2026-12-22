// Estúdio EC11: a EC11 cria e treina os gestores (instruções, skills, contexto, processos);
// o cliente só usa os gestores liberados para ele, sempre na versão mais nova do modelo.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { todosOsGestores } from '../../shared/mvp.js';

const text = (t) => ({ id: `msg_${Math.random()}`, type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: t }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } });

describe('estúdio EC11', () => {
  let P;
  let ec11;
  let cliente;
  let outro;
  let modelos;
  before(async () => {
    // Arquitetura completa (todos os gestores): o código continua no repositório; o MVP mostra só três gerentes.
    todosOsGestores(true);
    P = await startPlatform();
    const { createToken } = await import('../../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'henrique@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    ec11 = P.client();
    await ec11.post(`/api/invites/${raw}/accept`, { name: 'Henrique', password: 'senhaforte1' });
    await ec11.post('/api/platform/my-company', { name: 'EC11' });
    cliente = P.client();
    await cliente.post('/api/auth/signup', { name: 'Ana', company: 'Cantina', email: 'ana@cantina.com', password: 'senhaforte1' });
    outro = P.client();
    await outro.post('/api/auth/signup', { name: 'Beto', company: 'Padaria', email: 'beto@padaria.com', password: 'senhaforte1' });
  });
  after(async () => {
    todosOsGestores(false);
    await P.stop();
  });

  it('a EC11 é o estúdio e começa com os gestores prontos e os especialistas das áreas; o cliente começa sem nenhum', async () => {
    assert.equal((await ec11.get('/api/auth/me')).body.user.isStudio, true);
    assert.equal((await cliente.get('/api/auth/me')).body.user.isStudio, false);
    const lista = (await ec11.get('/api/agents')).body.agents;
    assert.deepEqual(lista.map((a) => a.gestor).filter(Boolean).sort(), ['atendimento', 'comercial', 'compliance', 'comunicacao', 'ensino', 'especialista_marketing', 'estoque', 'financeiro', 'fiscal', 'juridico', 'marketing', 'notas', 'pessoas', 'processos', 'projetos', 'secretaria', 'site', 'social']);
    assert.deepEqual((await cliente.get('/api/agents')).body.agents.filter((a) => a.gestor), []);
    modelos = (await ec11.get('/api/platform/gestores')).body.modelos;
    assert.equal(modelos.length, 18);
    assert.equal((await cliente.get('/api/platform/gestores')).status, 403, 'cliente não vê o console');
  });

  it('só a EC11 treina: cliente não cria gestor, não edita, não mexe em contexto, processo nem skill', async () => {
    assert.equal((await cliente.post('/api/agents', { name: 'Meu', area: 'Financeiro', roleDescription: 'x'.repeat(30) })).status, 403);
    assert.equal((await cliente.post('/api/knowledge', { title: 'Doc', content: 'conteúdo do documento' })).status, 403);
    assert.equal((await cliente.post('/api/processes', { title: 'Proc', steps: ['a'] })).status, 403);
    const fin = modelos.find((m) => m.gestor === 'financeiro');
    assert.equal((await cliente.post(`/api/agents/${fin.id}/skills`, { name: 'X', description: 'y', instructions: 'z' })).status, 403, 'cliente não treina');

    const sk = await ec11.post(`/api/agents/${fin.id}/skills`, { name: 'Análise de margem', description: 'Quando pedirem para entender a margem do mês.', instructions: 'Leia o mês com ler_financeiro, compare com o anterior e liste 3 causas prováveis com o número de cada uma.' });
    assert.equal(sk.status, 201);
    const up = await ec11.put(`/api/agents/${fin.id}/skills/${sk.body.skill.id}`, { instructions: 'Versão 2: leia o mês com ler_financeiro e compare com os dois meses anteriores, sempre com fonte.' });
    assert.equal(up.body.skill.version, 2);
  });

  it('a EC11 libera gestores para o cliente, que usa o modelo atualizado sem ver as instruções', async () => {
    const fin = modelos.find((m) => m.gestor === 'financeiro');
    const sec = modelos.find((m) => m.gestor === 'secretaria');
    const org = (await cliente.get('/api/auth/me')).body.user.orgId;
    const r = await ec11.put(`/api/platform/orgs/${org}/gestores`, { modelos: [fin.id, sec.id] });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.liberados.sort(), [fin.id, sec.id].sort());

    const meus = (await cliente.get('/api/agents')).body.agents.filter((a) => a.gestor);
    assert.deepEqual(meus.map((a) => a.gestor).sort(), ['financeiro', 'secretaria']);
    assert.deepEqual((await outro.get('/api/agents')).body.agents.filter((a) => a.gestor), [], 'a outra empresa não recebeu');

    const meuFin = meus.find((a) => a.gestor === 'financeiro');
    const det = (await cliente.get(`/api/agents/${meuFin.id}`)).body.agent;
    assert.equal(det.roleDescription, '', 'instruções da EC11 não aparecem para o cliente');
    assert.equal(det.managedByEc11, true);
    assert.equal((await cliente.put(`/api/agents/${meuFin.id}`, { roleDescription: 'y'.repeat(40) })).status, 403);

    // A conversa usa as instruções e a skill do modelo, na versão mais nova.
    P.fakes.claude.queue.push(text('Pronto.'));
    const chat = await cliente.post(`/api/agents/${meuFin.id}/chat`, { message: 'Como está a margem?' });
    assert.equal(chat.status, 200);
    const req = P.fakes.claude.requests.at(-1);
    const sys = JSON.stringify(req.system);
    assert.match(sys, /Gestor Financeiro/);
    assert.ok(req.tools.some((t) => t.name === 'usar_skill'));
    assert.match(JSON.stringify(req.messages), /Análise de margem/);

    // Retirar: o gestor some da lista e não responde mais.
    await ec11.put(`/api/platform/orgs/${org}/gestores`, { modelos: [sec.id] });
    assert.deepEqual((await cliente.get('/api/agents')).body.agents.filter((a) => a.gestor).map((a) => a.gestor), ['secretaria']);
    assert.equal((await cliente.post(`/api/agents/${meuFin.id}/chat`, { message: 'oi' })).status, 404);
    const audit = JSON.stringify((await cliente.get('/api/audit')).body);
    assert.ok(audit.includes('mudou os gestores liberados'));
  });

  it('a EC11 traz sócios cadastrados em outra empresa para a dela', async () => {
    const jose = P.client();
    await jose.post('/api/auth/signup', { name: 'José Luiz', company: 'Empresa do José', email: 'jose@ec11.com', password: 'senhaforte1' });
    const achados = (await ec11.get(`/api/platform/users?q=${encodeURIComponent('josé')}`)).body.users;
    assert.equal(achados.length, 1);
    const orgEc11 = (await ec11.get('/api/auth/me')).body.user.orgId;
    assert.equal((await cliente.post(`/api/platform/users/${achados[0].id}/move`, { orgId: orgEc11 })).status, 403);
    const mv = await ec11.post(`/api/platform/users/${achados[0].id}/move`, { orgId: orgEc11, role: 'owner' });
    assert.equal(mv.status, 200);
    assert.equal(mv.body.origemVazia.name, 'Empresa do José');
    assert.equal((await jose.get('/api/auth/me')).body.user, null, 'precisa entrar de novo');
    const pessoas = (await ec11.get('/api/people')).body.people;
    const j = pessoas.find((p) => p.name === 'José Luiz');
    assert.ok(j);
    assert.equal(j.role, 'owner', 'chega como proprietário, como pedido');
    const j2 = P.client();
    await j2.post('/api/auth/login', { email: 'jose@ec11.com', password: 'senhaforte1' });
    const meJ = (await j2.get('/api/auth/me')).body.user;
    assert.equal(meJ.isStudio, true, 'sócio também treina os gestores');
    assert.equal(meJ.isPlatformAdmin, true, 'e administra os clientes no console');
    assert.equal(meJ.roleLabel, 'Proprietário');
  });
});
