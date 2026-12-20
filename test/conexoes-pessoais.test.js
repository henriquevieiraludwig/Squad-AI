// Integrações por pessoa (20/12/2026): cada pessoa conecta as próprias contas; as ações dos gestores saem da conta
// de quem pediu, sem cair para a da empresa; o Telegram é o bot da empresa com o chat de cada pessoa vinculado;
// quem administra vê a conexão mascarada e revoga; remover a pessoa derruba as conexões; só o dono conecta o ERP.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';

const toolUse = (name, input, id = `toolu_${Math.random().toString(36).slice(2, 8)}`) => ({ content: [{ type: 'tool_use', id, name, input }], stop_reason: 'tool_use' });
const text = (t) => ({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' });
const futuro = () => Date.now() + 3_600_000;

describe('Integrações por pessoa', () => {
  let P;
  let dono;
  let col;
  let sup;
  let orgId;
  let donoId;
  let colId;
  let agentId;
  let C;

  before(async () => {
    P = await startPlatform();
    C = await import('../server/connectors/index.js');
    dono = P.client();
    assert.equal((await dono.post('/api/auth/signup', { name: 'Dona Ana', company: 'Conexões SA', email: 'ana@conexoes.test', password: 'senhaforte1' })).status, 201);
    ({ org_id: orgId, id: donoId } = await P.db.get("SELECT id, org_id FROM users WHERE email = 'ana@conexoes.test'"));
    for (const [email, role] of [['col@conexoes.test', 'colaborador'], ['sup@conexoes.test', 'superior']]) await dono.post('/api/team/invites', { email, role });
    await P.drainJobs();
    col = P.client();
    await col.post(`/api/invites/${P.lastLink('col@conexoes.test', '/convite')}/accept`, { name: 'Carlos Col', password: 'senhaforte1' });
    sup = P.client();
    await sup.post(`/api/invites/${P.lastLink('sup@conexoes.test', '/convite')}/accept`, { name: 'Sara Sup', password: 'senhaforte1' });
    colId = (await P.db.get("SELECT id FROM users WHERE email = 'col@conexoes.test'")).id;
    const ag = await dono.post('/api/agents', { name: 'Agente Financeiro', area: 'Financeiro', roleDescription: 'Cuida de e-mails e agenda.' });
    assert.equal(ag.status, 201, JSON.stringify(ag.body));
    agentId = ag.body.agent.id;
    // Carlos e Sara ficam na área Financeiro (a do gestor de teste).
    const supId = (await P.db.get("SELECT id FROM users WHERE email = 'sup@conexoes.test'")).id;
    for (const id of [colId, supId]) assert.equal((await dono.put(`/api/people/${id}`, { area: 'Financeiro' })).status, 200);
  });
  after(async () => {
    await P.stop();
  });

  it('conta da pessoa e da empresa ficam separadas e uma não cai na outra', async () => {
    await C.saveIntegration(orgId, 'google', { creds: { access_token: 'tok-empresa', expires_at: futuro() }, accountLabel: 'comercial@conexoes.test', userId: donoId });
    await C.saveIntegration(orgId, 'google', { creds: { access_token: 'tok-carlos', expires_at: futuro() }, accountLabel: 'carlos@gmail.com', userId: colId, pessoaId: colId });
    assert.equal((await C.credentialsFor(orgId, 'google')).access_token, 'tok-empresa');
    assert.equal((await C.credentialsFor(orgId, 'google', { pessoaId: colId })).access_token, 'tok-carlos');
    // Sem conta pessoal: erro claro, nunca a conta da empresa.
    await assert.rejects(C.credentialsFor(orgId, 'google', { pessoaId: donoId }), /Você ainda não conectou sua conta de Google Workspace/);
    assert.equal(C.pessoaDaAcao('slack', colId), null, 'Slack é só da empresa');
    assert.equal(C.pessoaDaAcao('google', colId), colId);
    await assert.rejects(C.saveIntegration(orgId, 'slack', { creds: {}, userId: colId, pessoaId: colId }), /só da empresa/);

    const minhas = (await col.get('/api/conexoes')).body;
    assert.equal(minhas.providers.find((p) => p.id === 'google').connected, true);
    assert.equal(minhas.providers.find((p) => p.id === 'google').accountLabel, 'carlos@gmail.com');
    assert.equal((await dono.get('/api/conexoes')).body.providers.find((p) => p.id === 'google').connected, false);
    // A tela de Integrações (empresa) mostra só a conta da empresa.
    const emp = (await dono.get('/api/integrations')).body.providers.find((p) => p.id === 'google');
    assert.equal(emp.accountLabel, 'comercial@conexoes.test');
  });

  it('o gestor usa a conta de quem pede: sem conta pessoal, a ferramenta some e ele orienta a conectar', async () => {
    // Liberar ferramenta é treino da EC11 (estúdio); aqui vai direto no banco.
    await P.db.run("INSERT INTO agent_tools (agent_id, action_id, mode) VALUES ($1, 'gmail_send_email', 'approval')", [agentId]);
    const ferramentas = () => (P.fakes.claude.requests.at(-1).tools || []).map((t) => t.name);
    const contexto = () => JSON.stringify(P.fakes.claude.requests.at(-1));

    P.fakes.claude.queue.push(text('Certo.'));
    assert.equal((await dono.post(`/api/agents/${agentId}/chat`, { message: 'Mande um e-mail para o fornecedor' })).status, 200);
    assert.ok(!ferramentas().includes('gmail_send_email'), 'a dona não conectou o Google dela: a conta da empresa não é usada');
    assert.match(contexto(), /Minha conta > Conexões/);

    P.fakes.claude.queue.push(toolUse('gmail_send_email', { to: 'forn@x.test', subject: 'Pedido', body: 'Olá' }), text('Pedido registrado.'));
    const r = await col.post(`/api/agents/${agentId}/chat`, { message: 'Mande um e-mail para o fornecedor' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(P.fakes.claude.requests.at(-2).tools.some((t) => t.name === 'gmail_send_email'), 'Carlos conectou o Google dele');
    const run = await P.db.get("SELECT id, requested_by, status FROM action_runs WHERE org_id = $1 AND action_id = 'gmail_send_email' ORDER BY id DESC LIMIT 1", [orgId]);
    assert.equal(run.status, 'pendente');
    assert.equal(run.requested_by, colId, 'o pedido guarda quem pediu');

    // Carlos desconecta antes da aprovação: a ação não sai pela conta da empresa.
    assert.equal((await col.del('/api/conexoes/google')).status, 200);
    const dec = await dono.post(`/api/approvals/${run.id}`, { approve: true });
    assert.equal(dec.status, 200);
    assert.equal(dec.body.status, 'erro');
    assert.match(JSON.stringify(dec.body.result), /ainda não conectou sua conta de Google Workspace/);
  });

  it('administração vê as conexões pessoais mascaradas e revoga; colaborador não vê as dos outros', async () => {
    await C.saveIntegration(orgId, 'microsoft', { creds: { access_token: 'm', expires_at: futuro() }, accountLabel: 'Carlos <carlos.col@empresa.com.br>', userId: colId, pessoaId: colId });
    assert.equal((await col.get('/api/integrations/pessoais')).status, 403);
    const lista = (await dono.get('/api/integrations/pessoais')).body;
    const ms = lista.conexoes.find((c) => c.provider === 'microsoft');
    assert.equal(ms.pessoa.nome, 'Carlos Col');
    assert.equal(ms.conta, 'Carlos <c***@empresa.com.br>');
    assert.ok(!JSON.stringify(lista).includes('carlos.col@') && !JSON.stringify(lista).includes('credentials'), 'sem endereço nem credencial');
    assert.equal((await dono.del(`/api/integrations/pessoais/${ms.id}`)).status, 200);
    assert.equal((await col.get('/api/conexoes')).body.providers.find((p) => p.id === 'microsoft').connected, false);
    assert.ok(await P.db.get("SELECT 1 FROM audit_log WHERE org_id = $1 AND action LIKE 'revogou a conexão de Microsoft 365%'", [orgId]));
    // Conta da empresa não se revoga por esta rota.
    const empresa = await P.db.get("SELECT id FROM integrations WHERE org_id = $1 AND provider = 'google' AND user_id IS NULL", [orgId]);
    assert.equal((await dono.del(`/api/integrations/pessoais/${empresa.id}`)).status, 404);
    const { mascararConta } = await import('../server/routes/conexoes.js');
    assert.equal(mascararConta('Loja (+55 11 98888-7777)'), 'Loja (*********7777)');
  });

  it('Telegram: a pessoa vincula o próprio chat ao bot da empresa e fala com as permissões dela', async () => {
    assert.equal((await col.post('/api/conexoes/telegram/codigo')).status, 409, 'sem bot da empresa');
    const tg = await dono.post('/api/integrations/telegram', { botToken: '123456789:ABCdefGHIjklMNOpqrSTUvwxyz' });
    assert.equal(tg.status, 201, JSON.stringify(tg.body));
    await dono.put('/api/channels/telegram', { agentId });
    const integ = await P.db.get("SELECT webhook_key, webhook_secret FROM integrations WHERE org_id = $1 AND provider = 'telegram'", [orgId]);
    const enviar = (chat, t, nome = 'Carlos') => P.raw('POST', `/api/webhooks/telegram/${integ.webhook_key}`, { message: { text: t, chat: { id: chat }, from: { first_name: nome } } }, { 'X-Telegram-Bot-Api-Secret-Token': integ.webhook_secret });

    const cod = (await col.post('/api/conexoes/telegram/codigo')).body;
    assert.match(cod.link, /^https:\/\/t\.me\/empresa_bot\?start=/);
    assert.ok(!(await P.db.get('SELECT 1 FROM telegram_vinculos WHERE codigo_hash = $1', [cod.codigo])), 'o código é guardado só como hash');
    assert.equal(await enviar(777, `/start ${cod.codigo}`), 200);
    await P.drainJobs();
    assert.match(P.fakes.telegram.sent.at(-1).text, /Pronto, Carlos/);
    assert.equal((await col.get('/api/conexoes')).body.telegram.vinculado, true);

    // O mesmo código não serve duas vezes.
    await enviar(888, `/start ${cod.codigo}`, 'Intruso');
    await P.drainJobs();
    assert.match(P.fakes.telegram.sent.at(-1).text, /Código inválido ou vencido/);

    // Mensagem do chat vinculado: o gestor sabe que é o Carlos, da equipe.
    P.fakes.claude.queue.push(text('Oi, Carlos!'));
    await enviar(777, 'Bom dia');
    await P.drainJobs();
    assert.match(JSON.stringify(P.fakes.claude.requests.at(-1)), /conversando com Carlos Col/);
    assert.equal(P.fakes.telegram.sent.at(-1).text, 'Oi, Carlos!');

    // Código de outra empresa não vincula neste bot.
    const outra = P.client();
    await outra.post('/api/auth/signup', { name: 'Outro', company: 'Outra SA', email: 'o@outra.test', password: 'senhaforte1' });
    await outra.post('/api/integrations/telegram', { botToken: '987654321:ABCdefGHIjklMNOpqrSTUvwxyz' });
    const codOutra = (await outra.post('/api/conexoes/telegram/codigo')).body.codigo;
    await enviar(999, `/start ${codOutra}`, 'Outro');
    await P.drainJobs();
    assert.match(P.fakes.telegram.sent.at(-1).text, /Código inválido/);

    // A administração vê o vínculo e revoga; depois disso o chat vira contato comum.
    const v = (await dono.get('/api/integrations/pessoais')).body.telegram;
    assert.equal(v.length, 1);
    assert.equal((await dono.del(`/api/integrations/telegram-vinculos/${v[0].id}`)).status, 200);
    P.fakes.claude.queue.push(text('Olá!'));
    await enviar(777, 'Ainda sou eu');
    await P.drainJobs();
    // O contexto mais recente da conversa já não diz que é o Carlos (o histórico antigo fica).
    const sistemas = P.fakes.claude.requests.at(-1).messages.filter((m) => m.role === 'system');
    assert.doesNotMatch(JSON.stringify(sistemas.at(-1)), /conversando com Carlos Col/);
  });

  it('remover a pessoa da equipe derruba as conexões e o vínculo dela', async () => {
    await C.saveIntegration(orgId, 'google', { creds: { access_token: 'g', expires_at: futuro() }, accountLabel: 'c@gmail.com', userId: colId, pessoaId: colId });
    const cod = (await col.post('/api/conexoes/telegram/codigo')).body.codigo;
    assert.ok(cod);
    assert.equal((await dono.del(`/api/team/members/${colId}`)).status, 200);
    assert.equal((await P.db.get('SELECT count(*)::int AS n FROM integrations WHERE user_id = $1', [colId])).n, 0);
    assert.equal((await P.db.get('SELECT count(*)::int AS n FROM telegram_vinculos WHERE user_id = $1', [colId])).n, 0);
    assert.ok(await P.db.get("SELECT 1 FROM integrations WHERE org_id = $1 AND provider = 'google' AND user_id IS NULL", [orgId]), 'a conta da empresa fica');
  });

  it('o ERP é conectado e desconectado só pelo dono', async () => {
    const r = await sup.post('/api/data-sources', { name: 'ERP', port: 'api', erp: 'vhsys', token: 'x', secret: 'y' });
    assert.equal(r.status, 403);
    assert.match(r.body.error, /Só o dono/);
  });
});
