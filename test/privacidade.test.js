// Auditoria de conformidade (19/12/2026), bloco 3: aceite dos termos, consentimento de cookies, pedidos do titular,
// retenção e exclusão da empresa executada pela EC11 com a trilha de auditoria preservada.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { DOCUMENTOS, ACEITE_OBRIGATORIO, COOKIES, PEDIDOS_TITULAR } from '../shared/legal.js';
import { RETENCAO } from '../shared/retencao.js';

describe('Privacidade (API)', () => {
  let P;
  let chefe;
  before(async () => {
    P = await startPlatform();
    const { createToken } = await import('../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'chefe@ec11.test', role: 'partner_admin', ttlMs: 60_000 });
    chefe = P.client();
    assert.equal((await chefe.post(`/api/invites/${raw}/accept`, { name: 'Chefe', password: 'senhaforte1' })).status, 201);
    assert.equal((await chefe.post('/api/platform/my-company', { name: 'EC11 Matriz' })).status, 201);
  });
  after(async () => {
    delete process.env.LEGAL_CNPJ;
    await P.stop();
  });

  it('cadastro sem aceite é recusado; com aceite, grava versão, data e prova sem e-mail em claro', async () => {
    const sem = await P.client().post('/api/auth/signup', { name: 'Sem', company: 'Sem Aceite', email: 'sem@x.com', password: 'senhaforte1', acceptTerms: false });
    assert.equal(sem.status, 400);
    assert.ok(sem.body.fields.acceptTerms);
    assert.ok(!(await P.db.get("SELECT 1 FROM users WHERE email = 'sem@x.com'")));

    const a = P.client();
    assert.equal((await a.post('/api/auth/signup', { name: 'Ana', company: 'Aceita', email: 'ana@aceita.com', password: 'senhaforte1' })).status, 201);
    const rows = await P.db.all("SELECT a.* FROM legal_acceptances a JOIN users u ON u.id = a.user_id WHERE u.email = 'ana@aceita.com' ORDER BY document");
    assert.deepEqual(rows.map((r) => r.document), [...ACEITE_OBRIGATORIO].sort());
    for (const r of rows) {
      assert.equal(r.version, DOCUMENTOS[r.document].versao);
      assert.equal(r.context, 'cadastro');
      assert.ok(r.org_id);
      assert.ok(!JSON.stringify(r).includes('ana@aceita.com'), 'e-mail só como hash');
    }
    assert.deepEqual((await a.get('/api/legal/pendentes')).body.pendentes, []);
  });

  it('convite também pede o aceite', async () => {
    const dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Dono', company: 'Convida', email: 'dono@convida.com', password: 'senhaforte1' });
    await dono.post('/api/team/invites', { email: 'rui@convida.com', role: 'member' });
    await P.drainJobs();
    const token = P.lastLink('rui@convida.com', '/convite');
    assert.equal((await P.client().post(`/api/invites/${token}/accept`, { name: 'Rui', password: 'senhaforte1', acceptTerms: false })).status, 400);
    assert.equal((await P.client().post(`/api/invites/${token}/accept`, { name: 'Rui', password: 'senhaforte1' })).status, 201);
    const n = await P.db.get("SELECT COUNT(*)::int AS n FROM legal_acceptances a JOIN users u ON u.id = a.user_id WHERE u.email = 'rui@convida.com' AND a.context = 'convite'");
    assert.equal(n.n, ACEITE_OBRIGATORIO.length);
  });

  it('nova versão do documento volta a pedir aceite', async () => {
    const b = P.client();
    await b.post('/api/auth/signup', { name: 'Bia', company: 'Versao', email: 'bia@versao.com', password: 'senhaforte1' });
    await P.db.run("UPDATE legal_acceptances SET version = 'antiga' WHERE document = 'termos' AND user_id = (SELECT id FROM users WHERE email = 'bia@versao.com')").catch(() => {});
    // legal_acceptances aceita UPDATE só neste teste de bancada; em produção o registro nunca muda (prova).
    const pend = (await b.get('/api/legal/pendentes')).body.pendentes;
    assert.deepEqual(pend.map((p) => p.id), ['termos']);
    assert.equal((await b.post('/api/legal/aceitar', { documentos: ['inexistente'] })).status, 400);
    const ok = await b.post('/api/legal/aceitar', { documentos: ['termos'] });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.pendentes, []);
  });

  it('documentos e fornecedor: nada inventado, o que falta vem vazio', async () => {
    delete process.env.LEGAL_CNPJ;
    const r = (await P.client().get('/api/legal')).body;
    assert.equal(r.fornecedor.cnpj, null, 'sem variável, sem CNPJ');
    assert.ok(r.documentos.privacidade.rota);
    assert.equal(r.cookies.versao, COOKIES.versao);
    process.env.LEGAL_CNPJ = '00.000.000/0000-00';
    assert.equal((await P.client().get('/api/legal')).body.fornecedor.cnpj, '00.000.000/0000-00');
  });

  it('consentimento de cookies: registro novo a cada escolha, necessários sempre ligados, sem IP em claro', async () => {
    const id = 'visitante_abcdefghijk1234';
    assert.equal((await P.client().post('/api/consent', { visitorId: 'curto', choices: {} })).status, 400);
    const r1 = await P.client().post('/api/consent', { visitorId: id, choices: { necessarios: false, medicao: true, inventada: true } });
    assert.equal(r1.status, 201);
    assert.deepEqual(r1.body.registro.escolhas, { necessarios: true, medicao: true });
    await P.client().post('/api/consent', { visitorId: id, choices: { medicao: false } });
    const hist = (await P.client().get(`/api/consent/${id}`)).body.registros;
    assert.equal(hist.length, 2);
    assert.equal(hist[0].escolhas.medicao, false, 'mais recente primeiro');
    const raw = await P.db.all('SELECT * FROM consent_records');
    assert.ok(!JSON.stringify(raw).includes(id), 'identificador só como hash');
    assert.ok(!JSON.stringify(raw).includes('127.0.0.1'), 'IP só como hash');
  });

  it('pedido do titular dentro da empresa: a pessoa pede, o dono responde, outra empresa não vê', async () => {
    const dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Marta', company: 'Titular SA', email: 'marta@tit.com', password: 'senhaforte1' });
    await dono.post('/api/team/invites', { email: 'leo@tit.com', role: 'member' });
    await P.drainJobs();
    const leo = P.client();
    await leo.post(`/api/invites/${P.lastLink('leo@tit.com', '/convite')}/accept`, { name: 'Leo', password: 'senhaforte1' });

    assert.equal((await leo.post('/api/lgpd/titular', { kind: 'inventado' })).status, 400);
    const r = await leo.post('/api/lgpd/titular', { kind: 'correcao', detail: 'Meu cargo está errado.' });
    assert.equal(r.status, 201);
    const prazoDias = (new Date(r.body.request.dueAt) - Date.now()) / 86_400_000;
    assert.ok(prazoDias > 14 && prazoDias <= 15);
    assert.equal((await leo.get('/api/lgpd/titular')).body.requests.length, 1);

    const lista = (await dono.get('/api/lgpd/requests')).body.requests;
    assert.equal(lista[0].subjectName, 'Leo');
    assert.equal(lista[0].detail, 'Meu cargo está errado.');

    const outra = P.client();
    await outra.post('/api/auth/signup', { name: 'Zé', company: 'Outra Ltda', email: 'ze@outra.com', password: 'senhaforte1' });
    assert.equal((await outra.post(`/api/lgpd/requests/${r.body.request.id}/responder`, { response: 'x' })).status, 404, 'isolamento');
    assert.equal((await leo.post(`/api/lgpd/requests/${r.body.request.id}/responder`, { response: 'x' })).status, 403, 'membro não responde');
    assert.equal((await dono.post(`/api/lgpd/requests/${r.body.request.id}/responder`, {})).status, 400);
    assert.equal((await dono.post(`/api/lgpd/requests/${r.body.request.id}/responder`, { response: 'Cargo corrigido.' })).status, 200);
    const meu = (await leo.get('/api/lgpd/titular')).body.requests[0];
    assert.equal(meu.status, 'concluida');
    assert.equal(meu.response, 'Cargo corrigido.');

    const export_ = (await leo.get('/api/lgpd/me')).body;
    assert.equal(export_.aceites.length, ACEITE_OBRIGATORIO.length);
    assert.equal(export_.pedidos.length, 1);
  });

  it('pedido pelo site: público, validado, com protocolo; só a plataforma vê e responde', async () => {
    const vazio = await P.client().post('/api/privacidade/solicitacao', {});
    assert.equal(vazio.status, 400);
    const r = await P.client().post('/api/privacidade/solicitacao', { name: 'Cliente Final', email: 'cf@x.com', kind: 'confirmacao_acesso', detail: 'Vocês têm meus dados?' });
    assert.equal(r.status, 201);
    assert.ok(r.body.protocolo);

    const comum = P.client();
    await comum.post('/api/auth/signup', { name: 'Comum', company: 'Comum', email: 'comum@c.com', password: 'senhaforte1' });
    assert.equal((await comum.get('/api/platform/privacidade')).status, 403);
    const lista = (await chefe.get('/api/platform/privacidade')).body.pedidos;
    assert.ok(lista.some((p) => p.id === r.body.protocolo && p.tipo === 'confirmacao_acesso'));
    assert.equal((await chefe.post(`/api/platform/privacidade/${r.body.protocolo}/responder`, { response: 'Respondido por e-mail.' })).status, 200);
    assert.equal((await chefe.post(`/api/platform/privacidade/${r.body.protocolo}/responder`, { response: 'De novo.' })).status, 404, 'uma vez só');
    assert.ok(Object.keys(PEDIDOS_TITULAR).length >= 9);
  });

  it('exclusão da empresa: o dono pede, a EC11 executa, os dados somem e a auditoria fica', async () => {
    const dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Paula', company: 'Vai Sair', email: 'paula@sai.com', password: 'senhaforte1' });
    const orgId = (await dono.get('/api/auth/me')).body.user.orgId;
    await dono.post('/api/tasks', { title: 'Tarefa qualquer' });
    const pedido = (await dono.post('/api/lgpd/deletion', { confirm: 'EXCLUIR' })).body.request;
    assert.ok(pedido.id);

    const comum = P.client();
    await comum.post('/api/auth/signup', { name: 'Intruso', company: 'Intrusa', email: 'intruso@i.com', password: 'senhaforte1' });
    assert.equal((await comum.post(`/api/platform/exclusoes/${pedido.id}/executar`, { confirm: 'EXCLUIR' })).status, 403);

    const fila = (await chefe.get('/api/platform/privacidade')).body.exclusoes;
    assert.ok(fila.some((e) => e.id === pedido.id && e.empresa === 'Vai Sair'));
    assert.equal((await chefe.post(`/api/platform/exclusoes/${pedido.id}/executar`, {})).status, 400, 'pede confirmação');
    const ex = await chefe.post(`/api/platform/exclusoes/${pedido.id}/executar`, { confirm: 'EXCLUIR' });
    assert.equal(ex.status, 200, JSON.stringify(ex.body));

    assert.ok(!(await P.db.get('SELECT 1 FROM organizations WHERE id = $1', [orgId])));
    assert.ok(!(await P.db.get("SELECT 1 FROM users WHERE email = 'paula@sai.com'")));
    assert.equal((await dono.get('/api/auth/me')).body.user, null, 'sessão caiu junto');
    const trilha = await P.db.all('SELECT action FROM audit_log WHERE org_id = $1 ORDER BY id', [orgId]);
    assert.ok(trilha.some((t) => t.action.includes('pediu a exclusão')), 'o pedido continua na trilha');
    assert.ok(trilha.some((t) => t.action.includes('excluiu os dados da empresa')), 'a execução também');
    assert.equal((await chefe.post(`/api/platform/exclusoes/${pedido.id}/executar`, { confirm: 'EXCLUIR' })).status, 404);
  });

  it('retenção: apaga o vencido e mantém o resto; toda regra tem implementação', async () => {
    const { aplicarRetencao } = await import('../server/retencao.js');
    await P.db.run("INSERT INTO leads (name, email, created_at) VALUES ('Velho', 'velho@x.com', now() - interval '400 days'), ('Novo', 'novo@x.com', now())");
    await P.db.run("INSERT INTO jobs (kind, status, updated_at) VALUES ('x', 'concluida', now() - interval '40 days'), ('y', 'pendente', now() - interval '40 days')");
    const u = await P.db.get("SELECT id FROM users WHERE email = 'ana@aceita.com'");
    await P.db.run("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ('vencida', $1, now() - interval '1 day')", [u.id]);
    const n = await aplicarRetencao();
    assert.deepEqual(Object.keys(n).sort(), RETENCAO.map((r) => r.tabela).sort());
    assert.ok(!(await P.db.get("SELECT 1 FROM leads WHERE email = 'velho@x.com'")));
    assert.ok(await P.db.get("SELECT 1 FROM leads WHERE email = 'novo@x.com'"));
    assert.ok(!(await P.db.get("SELECT 1 FROM jobs WHERE kind = 'x'")));
    assert.ok(await P.db.get("SELECT 1 FROM jobs WHERE kind = 'y'"), 'pendente não sai');
    assert.ok(!(await P.db.get("SELECT 1 FROM sessions WHERE token_hash = 'vencida'")));
    assert.ok((await P.db.get('SELECT COUNT(*)::int AS n FROM audit_log')).n > 0, 'auditoria intocada');
  });
});

describe('Cancelamento e documentos (API)', () => {
  let P;
  let chefe;
  before(async () => {
    P = await startPlatform();
    // O limite de cadastros por IP (10 por hora) já foi gasto pelo grupo anterior, no mesmo processo.
    const { resetRateLimit } = await import('../server/auth.js');
    for (const ip of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) resetRateLimit(`signup:${ip}`);
    const { createToken } = await import('../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'chefe2@ec11.test', role: 'partner_admin', ttlMs: 60_000 });
    chefe = P.client();
    await chefe.post(`/api/invites/${raw}/accept`, { name: 'Chefe', password: 'senhaforte1' });
    await chefe.post('/api/platform/my-company', { name: 'EC11 Matriz' });
  });
  after(async () => P.stop());

  it('dono pede cancelamento em um passo, pode desistir; a EC11 conclui e a empresa vê a resposta', async () => {
    const dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Caio', company: 'Cancela', email: 'caio@cancela.com', password: 'senhaforte1' });
    await dono.post('/api/team/invites', { email: 'mel@cancela.com', role: 'member' });
    await P.drainJobs();
    const mel = P.client();
    await mel.post(`/api/invites/${P.lastLink('mel@cancela.com', '/convite')}/accept`, { name: 'Mel', password: 'senhaforte1' });
    assert.equal((await mel.post('/api/conta/cancelamento', {})).status, 403, 'só o dono');

    const p1 = await dono.post('/api/conta/cancelamento', {});
    assert.equal(p1.status, 201, 'sem motivo obrigatório');
    assert.equal((await dono.post('/api/conta/cancelamento', {})).status, 400, 'um aberto por vez');
    assert.equal((await dono.post(`/api/conta/cancelamento/${p1.body.pedido.id}/desistir`)).status, 200);
    const p2 = (await dono.post('/api/conta/cancelamento', { reason: 'Fechando a loja' })).body.pedido;

    const outra = P.client();
    await outra.post('/api/auth/signup', { name: 'Ivo', company: 'Outra Cancela', email: 'ivo@outra.com', password: 'senhaforte1' });
    assert.equal((await outra.post(`/api/conta/cancelamento/${p2.id}/desistir`)).status, 404, 'isolamento');

    const fila = (await chefe.get('/api/platform/privacidade')).body.cancelamentos;
    assert.ok(fila.some((c) => c.id === p2.id && c.empresa === 'Cancela'));
    assert.equal((await chefe.post(`/api/platform/cancelamentos/${p2.id}/concluir`, {})).status, 400);
    assert.equal((await chefe.post(`/api/platform/cancelamentos/${p2.id}/concluir`, { response: 'Encerrado em 31/12.' })).status, 200);
    const visto = (await dono.get('/api/conta/cancelamento')).body.pedido;
    assert.equal(visto.status, 'concluida');
    assert.equal(visto.resposta, 'Encerrado em 31/12.');
    const trilha = await P.db.all("SELECT action FROM audit_log WHERE action LIKE '%cancelamento%'");
    assert.ok(trilha.length >= 3);
  });

  it('/api/legal traz suboperadores com país e contrato marcados', async () => {
    const r = (await P.client().get('/api/legal')).body;
    assert.ok(r.suboperadores.some((s) => s.nome.startsWith('Anthropic')));
    assert.ok(r.suboperadores.every((s) => s.pais && s.dpa));
  });
});
