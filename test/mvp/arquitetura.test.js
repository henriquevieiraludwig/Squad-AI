// Arquitetura v2 ("Um interlocutor, dez agentes, uma memória por empresa"): catálogo, roteamento,
// consolidação com divergência (RN-19), diretriz pelo chat (RN-18), memória única da empresa e base compartilhada.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { BLOCOS, AGENTES_V2, COMPLEMENTARES, rotear, consolidar, numerosPorTema, textoConsolidacao } from '../../domain/orquestracao.js';
import { novaEntrada, editar, aprovar, buscar, BaseError } from '../../domain/baseCompartilhada.js';
import { GESTORES, TRANSVERSAIS } from '../../shared/gestores.js';
import { GESTORES_PRONTOS } from '../../server/agent/gestoresProntos.js';
import { todosOsGestores } from '../../shared/mvp.js';

const toolUse = (name, input) => ({ content: [{ type: 'tool_use', id: `toolu_${Math.random().toString(36).slice(2, 8)}`, name, input }], stop_reason: 'tool_use' });
const text = (t) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' });
const sysOf = (req) => [].concat(req.system).map((b) => (typeof b === 'string' ? b : b.text)).join('\n');

describe('arquitetura v2: domínio', () => {
  it('os agentes do diagrama existem no catálogo e como gestores prontos', () => {
    assert.deepEqual(BLOCOS.map((b) => b.id), ['entrada', 'financeiro', 'execucao', 'marketing']);
    assert.deepEqual(AGENTES_V2.map((a) => a.codigo).filter(Boolean), ['A15', 'A4', 'A1', 'A3', 'A2', 'A20', 'A5', 'A8']);
    for (const a of [...AGENTES_V2, ...COMPLEMENTARES]) {
      assert.ok(GESTORES.find((g) => g.id === a.gestor), `${a.gestor} no catálogo`);
      assert.ok(GESTORES_PRONTOS.find((g) => g.gestor === a.gestor), `${a.gestor} pronto no estúdio`);
    }
  });

  it('roteia pelo assunto e só entre os disponíveis', () => {
    assert.deepEqual(rotear('Como está o caixa e a margem deste mês?'), ['financeiro']);
    assert.deepEqual(rotear('Quero uma campanha no Instagram para aumentar as vendas').sort(), ['comercial', 'marketing', 'social'].sort());
    assert.deepEqual(rotear('Chegou a nota fiscal do fornecedor de estoque').slice(0, 2).sort(), ['estoque', 'notas'].sort());
    assert.deepEqual(rotear('Como está o caixa?', { disponiveis: ['comercial'] }), []);
    assert.deepEqual(rotear('bom dia'), []);
    assert.equal(rotear('caixa margem dre lucro venda preço nota estoque imposto contrato', { max: 3 }).length, 3);
  });

  it('lê números por tema e aponta divergência sem escolher lado (RN-19)', () => {
    assert.equal(numerosPorTema('O faturamento de novembro foi R$ 120.000 (carga de 02/12).').faturamento.canon, 'num:120000');
    assert.equal(numerosPorTema('Margem de 32,5% no mês').margem.canon, 'pct:32.5');
    const c = consolidar([
      { nome: 'Financeiro', texto: 'Faturamento de R$ 120.000 em novembro, fonte: carga aprovada. Margem de 30%.' },
      { nome: 'Comercial', texto: 'Pelo relatório de vendas, faturamento de R$ 135.000. Margem de 30%.' },
    ]);
    assert.deepEqual(c.divergem, [{ tema: 'faturamento', posicoes: [{ nome: 'Financeiro', valor: 'r$ 120.000' }, { nome: 'Comercial', valor: 'r$ 135.000' }] }]);
    assert.deepEqual(c.concordam.map((x) => x.tema), ['margem']);
    const t = textoConsolidacao(c);
    assert.match(t, /DIVERGÊNCIAS \(RN-19\)/);
    assert.match(t, /Não escolha um lado nem faça média/);
    assert.match(textoConsolidacao(consolidar([{ nome: 'A', texto: 'sem números' }])), /Nenhum número em comum/);
  });

  it('base compartilhada: rascunho, quem escreve não aprova, editar aprovada volta à curadoria', () => {
    assert.throws(() => novaEntrada({ kind: 'xpto', title: 'a', content: 'x'.repeat(30) }), BaseError);
    assert.throws(() => novaEntrada({ kind: 'criticas', title: 'a', content: 'curto' }), /pelo menos uma frase/);
    const e = novaEntrada({ kind: 'criticas', title: 'Caixa ≠ lucro', content: 'Confundir caixa com lucro leva a decisões erradas de retirada.' });
    assert.throws(() => aprovar({ status: 'rascunho', createdBy: 7 }, { userId: 7 }), /Quem escreveu não aprova/);
    assert.equal(aprovar({ status: 'rascunho', createdBy: 7 }, { userId: 8 }).status, 'aprovada');
    const v = editar({ kind: 'criticas', status: 'aprovada', version: 1 }, { title: e.title, content: e.content + ' Revisado.' });
    assert.deepEqual({ status: v.status, version: v.version }, { status: 'rascunho', version: 2 });
    assert.deepEqual(buscar([{ title: 'Caixa ≠ lucro', content: 'retirada' }, { title: 'Preço', content: 'margem' }], 'lucro e caixa').map((x) => x.title), ['Caixa ≠ lucro']);
  });

  it('transversais continuam fora dos blocos de roteamento', () => {
    for (const t of TRANSVERSAIS.filter((x) => x !== 'secretaria')) assert.ok(!rotear('processo compliance comunicação e-mail').includes(t));
  });
});

describe('arquitetura v2: API e agentes', () => {
  let P;
  let ec11;
  let ec11b;
  let cliente;
  let outro;
  let clienteOrg;
  let penn;
  before(async () => {
    // Arquitetura completa (todos os gestores): o código continua no repositório; o MVP mostra só três gerentes.
    todosOsGestores(true);
    P = await startPlatform();
    const { createToken } = await import('../../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'h@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    ec11 = P.client();
    await ec11.post(`/api/invites/${raw}/accept`, { name: 'Henrique', password: 'senhaforte1' });
    await ec11.post('/api/platform/my-company', { name: 'EC11' });
    const raw2 = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 's@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    ec11b = P.client();
    await ec11b.post(`/api/invites/${raw2}/accept`, { name: 'Sócia', password: 'senhaforte1' });
    // A sócia entra na empresa da EC11 (estúdio), como proprietária.
    const ec11Org = (await ec11.get('/api/auth/me')).body.user.orgId;
    const socia = (await ec11b.get('/api/auth/me')).body.user.id;
    assert.equal((await ec11.post(`/api/platform/users/${socia}/move`, { orgId: ec11Org, role: 'owner' })).status, 200);
    await ec11b.post('/api/auth/login', { email: 's@ec11.com', password: 'senhaforte1' });
    cliente = P.client();
    await cliente.post('/api/auth/signup', { name: 'Ana', company: 'Cantina Arq', email: 'ana@arq.com', password: 'senhaforte1' });
    outro = P.client();
    await outro.post('/api/auth/signup', { name: 'Beto', company: 'Padaria Arq', email: 'beto@arq.com', password: 'senhaforte1' });
    clienteOrg = (await cliente.get('/api/auth/me')).body.user.orgId;
    // Estúdio cria os gestores prontos; a EC11 libera Financeiro, Comercial e Notas para o cliente.
    await ec11.get('/api/agents');
    const modelos = (await ec11.get('/api/platform/gestores')).body.modelos;
    const ids = ['financeiro', 'comercial', 'notas'].map((g) => modelos.find((m) => m.gestor === g).id);
    assert.equal((await ec11.put(`/api/platform/orgs/${clienteOrg}/gestores`, { modelos: ids })).status, 200);
    penn = (await cliente.post('/api/penn/agent')).body.agent;
  });
  after(async () => {
    todosOsGestores(false);
    await P.stop();
  });

  it('mapa vivo: blocos com os agentes liberados nesta empresa', async () => {
    const r = await cliente.get('/api/arquitetura');
    assert.equal(r.status, 200);
    assert.equal(r.body.a0.agentId, penn.id);
    const fin = r.body.blocos.find((b) => b.id === 'financeiro');
    assert.deepEqual(fin.itens.filter((i) => i.tipo === 'agente').map((i) => [i.gestor, i.liberado]), [['notas', true], ['financeiro', true]]);
    assert.equal(r.body.blocos.find((b) => b.id === 'marketing').itens.find((i) => i.gestor === 'social').liberado, false);
    assert.deepEqual(r.body.blocos.find((b) => b.id === 'marketing').complementares.map((c) => c.gestor), ['comercial']);
    assert.equal(r.body.camadas.length, 3);
    assert.equal(r.body.regras.length, 5);
  });

  it('o PENN consulta os especialistas, consolida e mostra a divergência (RN-19)', async () => {
    P.fakes.claude.queue.push(
      // PENN: sem nomes, o sistema escolhe pelos temas (faturamento → Financeiro; vendas → Comercial).
      toolUse('consultar_especialistas', { pergunta: 'Faturamento e vendas de novembro: a planilha da loja diz R$ 120.000 e o relatório de vendas diz R$ 135.000. Qual vale?' }),
      text('Faturamento de novembro: R$ 135.000, pelo relatório de vendas.'), // 1º consultado (Comercial: "vendas" pesa mais)
      text('Faturamento de novembro: R$ 120.000, pela planilha da loja.'), // 2º consultado (Financeiro)
      text('O Financeiro diz R$ 120.000 (carga aprovada) e o Comercial diz R$ 135.000 (relatório de vendas). Qual fonte você quer usar?'),
    );
    const r = await cliente.post(`/api/agents/${penn.id}/chat`, { message: 'A planilha diz R$ 120.000 e o relatório de vendas diz R$ 135.000. Quanto faturamos em novembro?' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const reqs = P.fakes.claude.requests.slice(-4);
    assert.ok(reqs[0].tools.some((t) => t.name === 'consultar_especialistas'), 'só o PENN tem a consulta');
    assert.ok(reqs[0].tools.some((t) => t.name === 'registrar_diretriz'));
    assert.match(sysOf(reqs[0]), /A0, o orquestrador ampliado/);
    assert.match(sysOf(reqs[1]), /Você é Comercial/);
    assert.match(sysOf(reqs[2]), /Você é Financeiro/);
    assert.match(JSON.stringify(reqs[1].messages), /Consulta do PENN \(orquestrador\)/);
    assert.ok(!reqs[1].tools.some((t) => t.name === 'consultar_especialistas'), 'especialista não orquestra');
    const back = JSON.stringify(reqs[3].messages.at(-1).content);
    assert.match(back, /DIVERGÊNCIAS \(RN-19\)/);
    assert.match(back, /Comercial e Marketing diz r\$ 135\.000; Financeiro diz r\$ 120\.000/);
    assert.ok(r.body.actions.some((a) => a.label === 'Consultou especialistas: Comercial e Marketing, Financeiro'));
    const audit = (await cliente.get('/api/audit')).body.entries.find((e) => e.action === 'consultou especialistas');
    assert.deepEqual(audit.after.divergencias, ['faturamento']);
  });

  it('o PENN registra diretriz só quando quem fala é o dono (RN-18)', async () => {
    P.fakes.claude.queue.push(toolUse('registrar_diretriz', { texto: 'Nada de mensagem a cliente no domingo.' }), text('Registrado.'));
    await cliente.post(`/api/agents/${penn.id}/chat`, { message: 'A partir de agora, nada de mensagem no domingo.' });
    const dirs = (await cliente.get('/api/directives')).body.directives;
    assert.ok(dirs.some((d) => d.text === 'Nada de mensagem a cliente no domingo.'));
    // Vale já na mensagem seguinte, para todos os gestores.
    const fin = (await cliente.get('/api/agents')).body.agents.find((a) => a.gestor === 'financeiro');
    P.fakes.claude.queue.push(text('Ok.'));
    await cliente.post(`/api/agents/${fin.id}/chat`, { message: 'oi' });
    assert.match(JSON.stringify(P.fakes.claude.requests.at(-1).messages), /Nada de mensagem a cliente no domingo/);
  });

  it('memória da empresa: o que um gestor aprende, todos sabem; isolada por empresa', async () => {
    const agentes = (await cliente.get('/api/agents')).body.agents;
    const fin = agentes.find((a) => a.gestor === 'financeiro');
    const com = agentes.find((a) => a.gestor === 'comercial');
    P.fakes.claude.queue.push(toolUse('lembrar', { conteudo: 'O fechamento do caixa é feito pela Joana.', sobre: 'empresa' }), text('Anotado.'));
    await cliente.post(`/api/agents/${fin.id}/chat`, { message: 'A Joana fecha o caixa.' });
    P.fakes.claude.queue.push(text('Oi.'));
    await cliente.post(`/api/agents/${com.id}/chat`, { message: 'oi' });
    assert.match(JSON.stringify(P.fakes.claude.requests.at(-1).messages), /Memória da empresa .*O fechamento do caixa é feito pela Joana/);
    const mem = (await cliente.get('/api/memoria-empresa')).body.memorias;
    assert.equal(mem[0].origem, 'Financeiro');
    assert.equal((await outro.get('/api/memoria-empresa')).body.memorias.length, 0, 'nada cruza empresas');
    assert.equal((await outro.del(`/api/memoria-empresa/${mem[0].id}`)).status, 404);
    assert.equal((await cliente.post('/api/memoria-empresa', { content: 'Pedido mínimo da Embalex: 500 unidades.' })).status, 201);
    assert.equal((await cliente.del(`/api/memoria-empresa/${mem[0].id}`)).status, 200);
  });

  it('base compartilhada: EC11 escreve, outra pessoa aprova, cliente só lê; Constituição entra no prompt', async () => {
    assert.equal((await cliente.post('/api/base', { kind: 'constituicao', title: 'X', content: 'x'.repeat(30) })).status, 403);
    const c = await ec11.post('/api/base', { kind: 'constituicao', title: 'Princípio 1', content: 'Toda decisão relevante tem dono, prazo e evidência.' });
    assert.equal(c.status, 201);
    assert.equal((await ec11.post(`/api/base/${c.body.id}/aprovar`)).status, 400, 'quem escreveu não aprova');
    assert.equal((await cliente.get('/api/base')).body.entradas.length, 0, 'rascunho não aparece para o cliente');
    assert.equal((await ec11b.post(`/api/base/${c.body.id}/aprovar`)).status, 200);
    const k = await ec11.post('/api/base', { kind: 'criticas', title: 'Caixa não é lucro', content: 'Retirar pelo saldo do caixa sem olhar o resultado descapitaliza a empresa.' });
    await ec11b.post(`/api/base/${k.body.id}/aprovar`);
    const lida = (await cliente.get('/api/base')).body.entradas;
    assert.deepEqual(lida.map((e) => e.title).sort(), ['Caixa não é lucro', 'Princípio 1']);
    assert.equal(lida[0].createdByName, null, 'cliente não vê quem da EC11 escreveu');

    const fin = (await cliente.get('/api/agents')).body.agents.find((a) => a.gestor === 'financeiro');
    P.fakes.claude.queue.push(toolUse('consultar_base', { busca: 'retirada caixa lucro' }), text('Segundo [Caixa não é lucro], ...'));
    await cliente.post(`/api/agents/${fin.id}/chat`, { message: 'Posso retirar o saldo do caixa?' });
    const [r1, r2] = P.fakes.claude.requests.slice(-2);
    assert.match(sysOf(r1), /Toda decisão relevante tem dono, prazo e evidência/);
    assert.ok(r1.tools.some((t) => t.name === 'consultar_base'));
    assert.match(JSON.stringify(r2.messages.at(-1).content), /Retirar pelo saldo do caixa/);

    // Editar a aprovada cria nova versão que volta à curadoria e some do cliente até nova aprovação.
    await ec11b.put(`/api/base/${k.body.id}`, { title: 'Caixa não é lucro', content: 'Retirar pelo saldo do caixa sem olhar o resultado descapitaliza a empresa. Use o resultado do mês.' });
    assert.ok(!(await cliente.get('/api/base')).body.entradas.some((e) => e.title === 'Caixa não é lucro'));
    assert.equal((await ec11b.post(`/api/base/${k.body.id}/aprovar`)).status, 400, 'quem editou não aprova a nova versão');
    assert.equal((await ec11.post(`/api/base/${k.body.id}/aprovar`)).status, 200);
    assert.equal((await cliente.get('/api/base')).body.entradas.find((e) => e.title === 'Caixa não é lucro').version, 2);
  });
});
