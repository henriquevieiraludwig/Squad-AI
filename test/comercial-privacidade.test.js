// Gestor Comercial IA, fase 5.4: consumo do plano (cotas aplicadas no código), exportação e exclusão por contato,
// retenção configurável. Exclusão = anonimização: some o dado pessoal e o conteúdo; ficam as contagens.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { assinar, payload, prepararEmpresa, CONFIG_AGENTE, saidaAgente } from './comercial-helpers.js';
import { limparRetencao, contatoVencido, cota, cotaPermite, REMOVIDO } from '../domain/privacidadeComercial.js';

const SEMPRE = { dias: [0, 1, 2, 3, 4, 5, 6], inicio: '00:00', fim: '23:59', fuso: 'America/Sao_Paulo' };

describe('Comercial IA: cotas e retenção (puro)', () => {
  it('cota: ok, perto (80%), esgotada; sem limite', () => {
    assert.deepEqual(cota(10, 100), { usado: 10, limite: 100, percentual: 10, estado: 'ok', resta: 90 });
    assert.equal(cota(80, 100).estado, 'perto');
    assert.equal(cota(100, 100).estado, 'esgotado');
    assert.equal(cota(0, 0).estado, 'esgotado', 'limite zero bloqueia');
    assert.equal(cota(5, 1_000_000_000).limite, null, 'empresa sem limite');
    assert.equal(cotaPermite(99, 100), true);
    assert.equal(cotaPermite(100, 100), false);
  });

  it('retenção: opções fixas; prazo por contato vale sobre o da empresa', () => {
    assert.deepEqual(limparRetencao(null), { ok: true, dias: null });
    assert.deepEqual(limparRetencao(365), { ok: true, dias: 365 });
    assert.equal(limparRetencao(45).ok, false);
    const agora = new Date('2026-12-20T12:00:00Z');
    assert.equal(contatoVencido({ ultimaAtividade: new Date('2026-09-01'), retencaoDias: 90, agora }), true);
    assert.equal(contatoVencido({ ultimaAtividade: new Date('2026-11-01'), retencaoDias: 90, agora }), false);
    assert.equal(contatoVencido({ ultimaAtividade: new Date('2020-01-01'), retencaoDias: null, agora }), false, 'sem prazo, fica');
    assert.equal(contatoVencido({ ultimaAtividade: new Date('2026-12-19'), retencaoDias: null, retencaoAte: '2026-12-10', agora }), true);
    assert.equal(contatoVencido({ ultimaAtividade: new Date('2020-01-01'), retencaoDias: 90, anonimizadoEm: new Date(), agora }), false);
  });
});

describe('Comercial IA: consumo, exportação e exclusão por contato, retenção', () => {
  let P;
  let A;
  let B;
  let n = 0;
  const entrar = async (E, from, texto, nome = 'Marina Souza') => {
    const body = payload(`wamid.PR${++n}`, from, texto, { nome });
    assert.equal(await P.raw('POST', `/api/webhooks/whatsapp/${E.key}`, body, assinar(body)), 200);
    await P.drainJobs();
    return P.db.get("SELECT c.id, c.contato_id, c.estado, c.handoff FROM com_conversas c JOIN com_contatos k ON k.id = c.contato_id WHERE k.endereco = $1 AND c.org_id = $2 ORDER BY c.id DESC LIMIT 1", [from, E.orgId]);
  };
  const limites = (E, l) => P.db.run('UPDATE organizations SET limits = $2 WHERE id = $1', [E.orgId, JSON.stringify(l)]);

  before(async () => {
    P = await startPlatform();
    A = await prepararEmpresa(P, { email: 'dona@privacidade.test', empresa: 'Privacidade A' });
    B = await prepararEmpresa(P, { email: 'dona@privacidade-b.test', empresa: 'Privacidade B' });
    assert.equal((await A.c.put('/api/comercial/agente', { ...CONFIG_AGENTE, horario: SEMPRE })).status, 200);
    assert.equal((await A.c.put('/api/comercial/config', { modo: 'aprovacao' })).status, 200);
  });
  after(() => P.stop());

  it('consumo do mês contra os limites do plano', async () => {
    const r = await A.c.get('/api/comercial/consumo');
    assert.equal(r.status, 200);
    assert.equal(r.body.respostasDoAgente.limite, 2000, 'limite padrão');
    assert.equal(r.body.mensagensDoAgente.limite, 3000);
    assert.ok(r.body.fonte);
  });

  it('cota de respostas esgotada: o modelo não é chamado e a conversa vai para uma pessoa', async () => {
    await limites(A, { comercialRespostasMes: 1 });
    P.fakes.claude.queue.push(saidaAgente({ acao: 'perguntar', mensagem: 'Quantas pessoas da equipe fariam o curso?' }));
    const c1 = await entrar(A, '5511977770001', 'Quero saber dos cursos');
    assert.equal((await P.db.get("SELECT count(*)::int AS n FROM com_agente_execucoes WHERE org_id = $1", [A.orgId])).n, 1);
    const antes = P.fakes.claude.requests.length;
    const c2 = await entrar(A, '5511977770002', 'Olá, tudo bem?');
    assert.equal(P.fakes.claude.requests.length, antes, 'sem chamada ao modelo');
    assert.equal(c2.estado, 'com_pessoa');
    assert.match(c2.handoff.motivo, /Cota do plano/);
    assert.ok(await P.db.get("SELECT 1 FROM audit_log WHERE org_id = $1 AND action = 'comercial.cota_atingida'", [A.orgId]));
    const consumo = (await A.c.get('/api/comercial/consumo')).body;
    assert.equal(consumo.respostasDoAgente.estado, 'esgotado');
    A.c1 = c1;
  });

  it('cota de mensagens do agente esgotada: o rascunho não sai; a equipe ainda responde', async () => {
    await limites(A, { comercialEnviosMes: 0 });
    const rasc = await P.db.get("SELECT id FROM com_mensagens WHERE conversa_id = $1 AND status = 'rascunho'", [A.c1.id]);
    const r = await A.c.post(`/api/comercial/conversas/${A.c1.id}/rascunhos/${rasc.id}/aprovar`, {});
    assert.equal(r.status, 422);
    assert.match(r.body.error, /Cota do plano/);
    const p = await A.c.post(`/api/comercial/conversas/${A.c1.id}/mensagens`, { texto: 'Oi, aqui é a Dona.' });
    assert.equal(p.status, 201, JSON.stringify(p.body));
    await limites(A, {});
  });

  it('exportação dos dados do contato (acesso do titular), com auditoria', async () => {
    await A.c.post(`/api/comercial/conversas/${A.c1.id}/notas`, { texto: 'Prefere contato à tarde.' });
    const r = await A.c.get(`/api/comercial/contatos/${A.c1.contato_id}/exportar`);
    assert.equal(r.status, 200);
    assert.match(r.headers['content-disposition'], /contato-\d+\.json/);
    assert.equal(r.body.contato.endereco, '5511977770001');
    const msgs = r.body.conversas[0].mensagens.map((m) => m.texto);
    assert.ok(msgs.includes('Quero saber dos cursos'));
    assert.equal(r.body.conversas[0].notas[0].texto, 'Prefere contato à tarde.');
    assert.ok(await P.db.get("SELECT 1 FROM audit_log WHERE org_id = $1 AND action = 'comercial.contato_exportado'", [A.orgId]));
    assert.equal((await B.c.get(`/api/comercial/contatos/${A.c1.contato_id}/exportar`)).status, 404, 'outra empresa não vê');
  });

  it('exclusão por contato: confirma, anonimiza tudo e guarda só as contagens', async () => {
    const id = A.c1.contato_id;
    assert.equal((await A.c.post(`/api/comercial/contatos/${id}/anonimizar`, {})).status, 400, 'sem confirmação');
    assert.equal((await B.c.post(`/api/comercial/contatos/${id}/anonimizar`, { confirmar: true })).status, 404, 'outra empresa não exclui');
    const r = await A.c.post(`/api/comercial/contatos/${id}/anonimizar`, { confirmar: true, motivo: 'pedido do titular por e-mail' });
    assert.equal(r.status, 200);
    assert.ok(r.body.mensagens >= 2);
    const k = await P.db.get('SELECT * FROM com_contatos WHERE id = $1', [id]);
    assert.equal(k.nome, '');
    assert.equal(k.endereco, `anonimizado:${id}`);
    assert.ok(k.anonimizado_em);
    const textos = await P.db.all('SELECT DISTINCT texto FROM com_mensagens WHERE conversa_id = $1', [A.c1.id]);
    assert.deepEqual(textos.map((t) => t.texto), [REMOVIDO]);
    assert.equal((await P.db.get('SELECT texto FROM com_notas WHERE conversa_id = $1', [A.c1.id])).texto, REMOVIDO);
    const ex = await P.db.get('SELECT bruto, saida FROM com_agente_execucoes WHERE conversa_id = $1', [A.c1.id]);
    assert.equal(ex.bruto, null);
    assert.equal(ex.saida, null);
    assert.equal((await P.db.get('SELECT qualificacao FROM com_leads WHERE contato_id = $1', [id])).qualificacao.tamanho_equipe, undefined);
    const aud = await P.db.get("SELECT after FROM audit_log WHERE org_id = $1 AND action = 'comercial.contato_anonimizado'", [A.orgId]);
    assert.equal(aud.after.motivo, 'pedido do titular por e-mail');
    assert.ok(!JSON.stringify(aud.after).includes('5511977770001'), 'auditoria sem o dado pessoal');
    assert.equal((await A.c.post(`/api/comercial/contatos/${id}/anonimizar`, { confirmar: true })).body.jaEstava, true);
    // A mesma pessoa escrevendo de novo começa do zero, como contato novo.
    await A.c.put('/api/comercial/config', { modo: 'sombra' });
    const novo = await entrar(A, '5511977770001', 'Oi de novo');
    assert.notEqual(novo.contato_id, id);
  });

  it('retenção configurável: contato sem atividade além do prazo é anonimizado pelo job diário', async () => {
    assert.equal((await A.c.put('/api/comercial/config', { retencaoDias: 45 })).status, 400);
    const r = await A.c.put('/api/comercial/config', { retencaoDias: 90 });
    assert.equal(r.status, 200);
    assert.equal(r.body.config.retencaoDias, 90);
    const velho = await entrar(A, '5511977770010', 'Mensagem antiga');
    const recente = await entrar(A, '5511977770011', 'Mensagem recente');
    await P.db.run("UPDATE com_contatos SET atualizado_em = now() - interval '120 days' WHERE id = $1", [velho.contato_id]);
    await P.db.run("UPDATE com_conversas SET ultima_mensagem_em = now() - interval '120 days' WHERE contato_id = $1", [velho.contato_id]);
    const bVelho = await entrar(B, '5511977770020', 'B antigo');
    await P.db.run("UPDATE com_contatos SET atualizado_em = now() - interval '400 days' WHERE id = $1", [bVelho.contato_id]);
    await P.db.run("UPDATE com_conversas SET ultima_mensagem_em = now() - interval '400 days' WHERE contato_id = $1", [bVelho.contato_id]);
    const { aplicarRetencaoComercial } = await import('../server/comercial/privacidade.js');
    const n = await aplicarRetencaoComercial();
    assert.equal(n[A.orgId], 1);
    assert.equal(n[B.orgId], undefined, 'empresa B não configurou retenção: nada sai');
    assert.ok((await P.db.get('SELECT anonimizado_em FROM com_contatos WHERE id = $1', [velho.contato_id])).anonimizado_em);
    assert.equal((await P.db.get('SELECT anonimizado_em FROM com_contatos WHERE id = $1', [recente.contato_id])).anonimizado_em, null);
    assert.equal((await P.db.get('SELECT anonimizado_em FROM com_contatos WHERE id = $1', [bVelho.contato_id])).anonimizado_em, null);
    assert.deepEqual(await aplicarRetencaoComercial(), {}, 'rodar de novo não refaz');
  });
});
