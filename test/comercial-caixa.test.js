// Gestor Comercial IA, fase 2: caixa (lista, conversa, resposta manual, responsável, notas), configuração e modo
// sombra, com papéis da matriz e isolamento entre empresas.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { assinar, payload, prepararEmpresa } from './comercial-helpers.js';

describe('Comercial IA: caixa e configuração', () => {
  let P;
  let A;
  let B;
  let leitor;
  let conversa;
  const entrar = async (E, id, from, texto) => {
    const body = payload(id, from, texto);
    assert.equal(await P.raw('POST', `/api/webhooks/whatsapp/${E.key}`, body, assinar(body)), 200);
  };

  before(async () => {
    P = await startPlatform();
    A = await prepararEmpresa(P, { email: 'dona@a.test', empresa: 'Loja A' });
    B = await prepararEmpresa(P, { email: 'dona@b.test', empresa: 'Loja B' });
    // Leitor: colaborador com leads_ver na matriz da empresa A.
    await P.db.run('UPDATE organizations SET permissions = $2 WHERE id = $1', [A.orgId, JSON.stringify({ colaborador: ['conversar', 'leads_ver'] })]);
    await A.c.post('/api/team/invites', { email: 'leitor@a.test', role: 'colaborador' });
    await P.drainJobs();
    leitor = P.client();
    await leitor.post(`/api/invites/${P.lastLink('leitor@a.test', '/convite')}/accept`, { name: 'Lia Leitora', password: 'senhaforte1' });
    // Leitora da área Comercial (responsável e colaborador só veem o módulo com acesso à área).
    await P.db.run("UPDATE users SET area = 'Comercial' WHERE email = 'leitor@a.test'");
    await entrar(A, 'wamid.C1', '5511988887777', 'Oi, quero conhecer o produto');
    await P.drainJobs();
    conversa = (await P.db.get('SELECT id FROM com_conversas WHERE org_id = $1', [A.orgId])).id;
  });
  after(async () => {
    await P.stop();
  });

  it('configuração: começa em sombra; aprovação só com o agente configurado; automático fica para a fase 5', async () => {
    const g = await A.c.get('/api/comercial/config');
    assert.equal(g.status, 200);
    assert.equal(g.body.config.modo, 'sombra');
    assert.equal(g.body.canais.whatsapp.assinatura, true);
    assert.equal(g.body.canais.google.suportado, false);
    const ap = await A.c.put('/api/comercial/config', { modo: 'aprovacao' });
    assert.equal(ap.status, 400);
    assert.match(ap.body.error, /Configure o agente/);
    const au = await A.c.put('/api/comercial/config', { modo: 'automatico' });
    assert.equal(au.status, 400);
    assert.match(au.body.error, /fase 5/);
    assert.equal((await A.c.put('/api/comercial/config', { emailProvedor: 'google' })).status, 400);
    assert.match((await A.c.put('/api/comercial/config', { emailAtivo: true })).body.error, /Microsoft 365/);
    const ok = await A.c.put('/api/comercial/config', { limiteEnviosHora: 30, templates: [{ nome: 'retomada', variaveis: 1 }, { nome: 'Inválido!' }] });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.config.limiteEnviosHora, 30);
    assert.deepEqual(ok.body.config.templates.map((t) => t.nome), ['retomada']);
    assert.equal((await A.c.put('/api/comercial/config', { limiteEnviosHora: 0 })).status, 400);
    const aud = await P.db.get("SELECT COUNT(*)::int AS n FROM audit_log WHERE org_id = $1 AND action = 'comercial.config_alterada'", [A.orgId]);
    assert.equal(aud.n, 1);
  });

  it('configuração: WhatsApp só liga com a chave secreta do app (assinatura das mensagens)', async () => {
    const C = await prepararEmpresa(P, { email: 'dona@c.test', empresa: 'Loja C', ativo: false, assinatura: false });
    const r = await C.c.put('/api/comercial/config', { whatsappAtivo: true });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /chave secreta/);
    // E, mesmo ligado à força, o webhook do Comercial recusa mensagem sem assinatura possível.
    await P.db.run('UPDATE com_config SET whatsapp_ativo = true WHERE org_id = $1', [C.orgId]);
    const body = payload('wamid.X', '5511900000000', 'oi');
    assert.equal(await P.raw('POST', `/api/webhooks/whatsapp/${C.key}`, body), 401);
  });

  it('quem tem a função, mas é de outra área, não vê o Comercial', async () => {
    await A.c.post('/api/team/invites', { email: 'fin@a.test', role: 'colaborador' });
    await P.drainJobs();
    const fin = P.client();
    await fin.post(`/api/invites/${P.lastLink('fin@a.test', '/convite')}/accept`, { name: 'Fábio Fin', password: 'senhaforte1' });
    await P.db.run("UPDATE users SET area = 'Financeiro' WHERE email = 'fin@a.test'");
    assert.equal((await fin.get('/api/comercial/conversas')).status, 403);
    assert.equal((await fin.get('/api/comercial/contatos')).status, 403);
  });

  it('configurar é só para quem tem leads_configurar', async () => {
    assert.equal((await leitor.put('/api/comercial/config', { limiteEnviosHora: 5 })).status, 403);
    assert.equal((await leitor.get('/api/comercial/config')).status, 200);
  });

  it('caixa: a conversa aparece com não lidas, etapa e janela aberta; leitor vê o número mascarado', async () => {
    const l = await A.c.get('/api/comercial/conversas');
    assert.equal(l.status, 200);
    assert.equal(l.body.conversas.length, 1);
    const c = l.body.conversas[0];
    assert.equal(c.naoLidas, 1);
    assert.equal(c.lead.etapa, 'novo');
    assert.equal(c.janela.aberta, true);
    assert.equal(c.contato.endereco, '5511988887777');
    assert.equal(c.ultimo.texto, 'Oi, quero conhecer o produto');
    const lv = await leitor.get('/api/comercial/conversas');
    assert.equal(lv.body.conversas[0].contato.endereco, '*********7777');
    // Leitor abre sem zerar as não lidas.
    assert.equal((await leitor.get(`/api/comercial/conversas/${conversa}`)).body.podeOperar, false);
    assert.equal((await A.c.get('/api/comercial/conversas?naoLidas=1')).body.conversas.length, 1);
  });

  it('abrir a conversa (quem opera) mostra o histórico e zera as não lidas', async () => {
    const r = await A.c.get(`/api/comercial/conversas/${conversa}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.mensagens.length, 1);
    assert.equal(r.body.mensagens[0].status, 'processada');
    assert.equal(r.body.modo, 'sombra');
    assert.equal((await A.c.get('/api/comercial/conversas?naoLidas=1')).body.conversas.length, 0);
  });

  it('resposta manual: sai pelo ponto único de envio e quem respondeu vira responsável', async () => {
    assert.equal((await leitor.post(`/api/comercial/conversas/${conversa}/mensagens`, { texto: 'oi' })).status, 403);
    const r = await A.c.post(`/api/comercial/conversas/${conversa}/mensagens`, { texto: 'Olá! Que bom ter você aqui.' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(P.fakes.whatsapp.sent.at(-1).text.body, 'Olá! Que bom ter você aqui.');
    const donaId = (await P.db.get("SELECT id FROM users WHERE email = 'dona@a.test'")).id;
    assert.equal((await A.c.get('/api/comercial/conversas?responsavel=eu')).body.conversas[0].responsavelId, donaId);
    assert.equal((await P.db.get('SELECT estado FROM com_conversas WHERE id = $1', [conversa])).estado, 'com_pessoa');
    assert.equal((await A.c.get('/api/comercial/conversas?responsavel=ninguem')).body.conversas.length, 0);
  });

  it('resposta bloqueada volta 422 com o motivo (fora da janela, sem modelo)', async () => {
    await P.db.run("UPDATE com_conversas SET ultima_entrada_em = now() - interval '2 days' WHERE id = $1", [conversa]);
    const r = await A.c.post(`/api/comercial/conversas/${conversa}/mensagens`, { texto: 'Ainda por aí?' });
    assert.equal(r.status, 422);
    assert.match(r.body.error, /24 horas/);
    const ok = await A.c.post(`/api/comercial/conversas/${conversa}/mensagens`, { template: { nome: 'retomada', parametros: ['Marina'] } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const det = await A.c.get(`/api/comercial/conversas/${conversa}`);
    assert.equal(det.body.janela.aberta, false);
    assert.ok(det.body.mensagens.some((m) => m.status === 'bloqueada' && /24 horas/.test(m.motivo)));
  });

  it('notas internas, assumir, encerrar e reabrir', async () => {
    assert.equal((await A.c.post(`/api/comercial/conversas/${conversa}/notas`, { texto: 'Pediu proposta para 40 pessoas.' })).status, 201);
    assert.equal((await A.c.post(`/api/comercial/conversas/${conversa}/notas`, { texto: '   ' })).status, 400);
    assert.equal((await A.c.patch(`/api/comercial/conversas/${conversa}`, { estado: 'com_pessoa' })).status, 200);
    assert.equal((await A.c.patch(`/api/comercial/conversas/${conversa}`, { estado: 'encerrada' })).status, 200);
    assert.equal((await A.c.post(`/api/comercial/conversas/${conversa}/mensagens`, { texto: 'oi' })).status, 409);
    assert.equal((await A.c.get('/api/comercial/conversas')).body.conversas.length, 0);
    assert.equal((await A.c.get('/api/comercial/conversas?estado=encerrada')).body.conversas.length, 1);
    // Mensagem nova do mesmo contato abre outra conversa; reabrir a antiga dá conflito.
    await entrar(A, 'wamid.C2', '5511988887777', 'Voltei');
    const re = await A.c.patch(`/api/comercial/conversas/${conversa}`, { estado: 'aberta' });
    assert.equal(re.status, 409);
    const det = await A.c.get(`/api/comercial/conversas/${conversa}`);
    assert.equal(det.body.notas[0].texto, 'Pediu proposta para 40 pessoas.');
    assert.equal((await A.c.patch(`/api/comercial/conversas/${conversa}`, { responsavelId: 999999 })).status, 400);
  });

  it('isolamento: B não lista, não abre, não responde, não altera e não anota a conversa de A', async () => {
    assert.equal((await B.c.get('/api/comercial/conversas')).body.conversas.length, 0);
    assert.equal((await B.c.get(`/api/comercial/conversas/${conversa}`)).status, 404);
    assert.equal((await B.c.post(`/api/comercial/conversas/${conversa}/mensagens`, { texto: 'x' })).status, 404);
    assert.equal((await B.c.patch(`/api/comercial/conversas/${conversa}`, { estado: 'aberta' })).status, 404);
    assert.equal((await B.c.post(`/api/comercial/conversas/${conversa}/notas`, { texto: 'x' })).status, 404);
    const donaB = (await P.db.get("SELECT id FROM users WHERE email = 'dona@b.test'")).id;
    const outra = (await P.db.get("SELECT id FROM com_conversas WHERE org_id = $1 AND estado <> 'encerrada'", [A.orgId])).id;
    assert.equal((await A.c.patch(`/api/comercial/conversas/${outra}`, { responsavelId: donaB })).status, 400);
  });
});
