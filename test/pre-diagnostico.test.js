// Pré-diagnóstico do site e assinatura com teste grátis (Stripe falso, local). Críticas de teste fictícias.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { startPlatform } from './helpers.js';
import { lerRespostas, pontosCegos, recomendar, quantificada, usaErp, respostasLegiveis, PERGUNTAS_AREA, FECHO, PreDiagnosticoError } from '../domain/preDiagnostico.js';
import { limparCritica } from '../domain/bancoCriticas.js';
import { verificarWebhook } from '../server/billing/stripe.js';

const CRITICAS = [
  { codigo: 'FIN-001', setor: 'Financeiro', assunto: 'Margem', critica: 'Margem de lucro desconhecida por produto', sintomas: 'Preço definido no olho', palavrasChave: 'margem, lucro', estrutural: true },
  { codigo: 'COM-001', setor: 'Comercial', assunto: 'Metas', critica: 'Equipe de vendas sem meta acompanhada', sintomas: 'Vendedor não bate meta', palavrasChave: 'meta, vendedor' },
  { codigo: 'MKT-001', setor: 'Marketing', assunto: 'Redes', critica: 'Instagram sem estratégia de conteúdo', sintomas: 'Posts soltos', palavrasChave: 'instagram' },
  { codigo: 'LOG-001', setor: 'Logística', assunto: 'Frota', critica: 'Frota sem manutenção preventiva', sintomas: 'Caminhão quebrado', palavrasChave: 'caminhao, frota' },
].map((c) => limparCritica(c));

// Respostas no formato do formulário da EC11: tela 1 (empresa e área), tela 2 (5 perguntas da área) e o fecho.
const RESP = {
  descricao: 'Restaurante de comida caseira no centro: almoço executivo e marmitas',
  ramo: 'Restaurante / Food service',
  faturamento: 'R$ 80 a 200 mil',
  tempoFuncionarios: '6 anos e 14 funcionários',
  area: 'Financeiro',
  a1: 'Planilha no Excel, eu mesmo lanço uma vez por semana',
  a2: 'Só o saldo do banco',
  a3: 'Não fecho DRE',
  a4: 'Não sei',
  a5: 'Preço pelo concorrente, CMV estimado',
  f1: 'Não sei a margem de lucro dos pratos e o vendedor não bate a meta',
  f2: 'Perdemos uns R$ 12 mil com desperdício',
  f3: '10 horas por semana; já tentei contratar um contador',
  f4: 'Uso o ChatGPT para textos',
  f5: 'Vou ter que pegar empréstimo',
  dor: 4,
};
const ler = (x = {}) => lerRespostas({ ...RESP, ...x });

describe('pré-diagnóstico: motor', () => {
  it('segue o formulário: opções da lista, área escolhida ou pelo sintoma, 5 perguntas da área e o fecho', () => {
    assert.throws(() => ler({ ramo: 'Outra coisa' }), PreDiagnosticoError);
    assert.throws(() => ler({ f1: 'curto' }), PreDiagnosticoError);
    assert.throws(() => ler({ dor: 7 }), PreDiagnosticoError);
    assert.throws(() => ler({ a3: '' }), PreDiagnosticoError, 'as 5 perguntas da área são obrigatórias');
    const r = ler();
    assert.equal(r.areaId, 'financeiro');
    assert.equal(r.dor, 4);
    // "Não sei": o sintoma leva à área, que pede as próprias 5 respostas.
    assert.throws(() => ler({ area: 'Não sei', sintoma: 'Vendo, mas o cliente não volta e não sei por quê', a1: '' }), (err) => Boolean(err.fields?.a1));
    const c = ler({ area: 'Não sei', sintoma: 'Vendo, mas o cliente não volta e não sei por quê', a1: 'WhatsApp e memória' });
    assert.equal(c.areaId, 'comercial');
    assert.throws(() => ler({ area: 'Não sei', sintoma: '' }), PreDiagnosticoError, 'sem sintoma não há área');
    assert.equal(PERGUNTAS_AREA.financeiro.length, 5);
    assert.equal(FECHO.length, 5);
  });

  it('dor só com âncora: o que não foi dito não sai', () => {
    const pontos = pontosCegos(ler(), CRITICAS);
    const codigos = pontos.map((p) => p.codigo);
    assert.ok(codigos.includes('FIN-001'));
    assert.ok(codigos.includes('COM-001'));
    assert.ok(!codigos.includes('LOG-001'), 'frota não aparece nas respostas');
    assert.ok(!codigos.includes('MKT-001'), 'instagram não aparece nas respostas');
    for (const p of pontos) assert.ok(p.ancora.trecho.length > 0);
    assert.equal(pontos[0].ancora.sobre, 'a maior dor');
  });

  it('gravidade: alta com dor que pesa (custo em número ou escala 4-5) e crítica estrutural; média sem estrutural', () => {
    const pontos = pontosCegos(ler(), CRITICAS);
    assert.equal(pontos.find((p) => p.codigo === 'FIN-001').gravidade, 'alta');
    assert.equal(pontos.find((p) => p.codigo === 'COM-001').gravidade, 'media');
    const leve = pontosCegos(ler({ f2: 'não sei', dor: 3 }), CRITICAS);
    assert.equal(leve.find((p) => p.codigo === 'FIN-001').gravidade, 'media');
    assert.ok(quantificada('uns R$ 12 mil'));
    assert.ok(!quantificada('bastante'));
  });

  it('a área que trava vem primeiro no empate', () => {
    const r = ler({ area: 'Marketing', a1: 'Só o Instagram, eu mesmo posto', f1: 'Ninguém conhece a loja e o Instagram não traz cliente', f2: 'não sei', dor: 5 });
    assert.equal(pontosCegos(r, CRITICAS)[0].codigo, 'MKT-001');
  });

  it('roteia a oferta como o doc 07: ERP primeiro, assinatura, conversa sem urgência, consultivo sem clareza, gerente da área', () => {
    const r = ler();
    const rec = recomendar(r, pontosCegos(r, CRITICAS));
    assert.equal(rec.rota, 'erp_primeiro', 'dor de financeiro controlada em planilha: o ERP é o trilho');
    assert.equal(rec.recomendado, 'conversa');
    assert.match(rec.motivo, /^Você disse que "/);
    const comErp = ler({ a1: 'Usamos o VHSYS, a financeira lança todo dia' });
    const a = recomendar(comErp, pontosCegos(comErp, CRITICAS));
    assert.equal(a.recomendado, 'penn');
    assert.equal(a.rota, 'assinatura');
    assert.equal(a.area, 'financeiro');
    assert.match(a.motivo, /7 dias/);
    assert.equal(usaErp(ler({ a1: 'Não tenho sistema, só planilha' })), false);
    assert.equal(usaErp(ler({ a1: 'Sem ERP ainda' })), false);
    const calma = ler({ f2: 'não sei', dor: 2, f5: 'Nada, continua igual' });
    const c = recomendar(calma, pontosCegos(calma, CRITICAS));
    assert.equal(c.urgente, false);
    assert.equal(c.rota, 'sem_urgencia');
    assert.equal(c.recomendado, 'conversa');
    assert.equal(recomendar(r, []).recomendado, 'consultivo');
    assert.equal(recomendar(r, []).rota, 'sem_clareza');
    const mkt = ler({ area: 'Marketing', a1: 'Só o Instagram, eu mesmo posto', f1: 'Ninguém conhece a loja e o Instagram não traz cliente', f2: 'não sei', dor: 5 });
    const m = recomendar(mkt, pontosCegos(mkt, CRITICAS));
    assert.equal(m.rota, 'agente_area');
    assert.match(m.motivo, /gerente de Marketing/);
  });

  it('crítica desativada não entra', () => {
    const pontos = pontosCegos(ler(), CRITICAS.map((c) => ({ ...c, ativa: c.codigo !== 'FIN-001' })));
    assert.ok(!pontos.some((p) => p.codigo === 'FIN-001'));
  });

  it('console lê o formulário atual e o antigo de 7 perguntas', () => {
    const l = respostasLegiveis(ler());
    assert.ok(l.some((x) => x.rotulo === 'Ramo' && x.texto === 'Restaurante / Food service'));
    assert.ok(l.some((x) => x.texto.includes('(dor 4 de 5)')));
    assert.deepEqual(respostasLegiveis({ setor: 'Restaurante', p3: 'Margem' }), [{ rotulo: 'Setor', texto: 'Restaurante' }, { rotulo: 'Dores', texto: 'Margem' }]);
  });
});

describe('pré-diagnóstico no site, escolha, cadastro e assinatura', () => {
  let P;
  let dono;
  let stripe;
  let stripeUrl;
  const chamadas = [];
  const ENV = { STRIPE_SECRET_KEY: 'sk_test_fake', STRIPE_WEBHOOK_SECRET: 'whsec_test_fake', STRIPE_PRICE_PENN: 'price_penn_fake', STRIPE_PRICE_CONSULTIVO: 'price_cons_fake' };

  const assinar = (corpo, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac('sha256', ENV.STRIPE_WEBHOOK_SECRET).update(`${t}.${corpo}`).digest('hex')}`;
  async function webhook(ev, assinatura) {
    return P.raw('POST', '/api/webhooks/stripe', ev, { 'Stripe-Signature': assinatura ?? assinar(JSON.stringify(ev)) });
  }

  before(async () => {
    stripe = http.createServer((req, res) => {
      let b = '';
      req.on('data', (c) => (b += c));
      req.on('end', () => {
        chamadas.push({ path: req.url, auth: req.headers.authorization, body: new URLSearchParams(b) });
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/v1/checkout/sessions') return res.end(JSON.stringify({ id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' }));
        if (req.url === '/v1/billing_portal/sessions') return res.end(JSON.stringify({ url: 'https://billing.stripe.test/p_1' }));
        res.statusCode = 404;
        res.end('{}');
      });
    });
    await new Promise((r) => stripe.listen(0, '127.0.0.1', r));
    stripeUrl = `http://127.0.0.1:${stripe.address().port}`;
    Object.assign(process.env, ENV, { STRIPE_API_BASE: stripeUrl });

    P = await startPlatform();
    const { createToken } = await import('../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'socio@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    dono = P.client();
    await dono.post(`/api/invites/${raw}/accept`, { name: 'Sócio', password: 'senhaforte1' });
    await dono.post('/api/platform/my-company', { name: 'EC11' });
    for (const c of CRITICAS) assert.equal((await dono.post('/api/metodo/criticas', c)).status, 201);
  });
  after(async () => {
    for (const k of [...Object.keys(ENV), 'STRIPE_API_BASE']) delete process.env[k];
    await P.stop();
    stripe.close();
  });

  let token;
  let lead;
  let orgLead;

  it('responde sem login, recebe os pontos cegos e a escolha entre PENN, Consultivo e conversa', async () => {
    const anon = P.client();
    const perguntas = await anon.get('/api/pre-diagnostico/perguntas');
    assert.equal(perguntas.body.fecho.length, 5);
    assert.equal(perguntas.body.perguntasArea.comercial.length, 5);
    assert.equal(perguntas.body.sintomas.length, 4);
    assert.equal((await anon.post('/api/pre-diagnostico', { nome: 'Lia', telefone: '(11) 98888-7777', empresa: 'Restaurante da Lia', respostas: RESP })).status, 400, 'sem aceite');
    const semZap = await anon.post('/api/pre-diagnostico', { nome: 'Lia', empresa: 'Restaurante da Lia', aceite: true, respostas: RESP });
    assert.equal(semZap.status, 400);
    assert.ok(semZap.body.fields.telefone, 'o WhatsApp com DDD é obrigatório, como no formulário');
    const r = await anon.post('/api/pre-diagnostico', { nome: 'Lia', telefone: '(11) 98888-7777', empresa: 'Restaurante da Lia', aceite: true, respostas: { ...RESP, a1: 'Usamos o VHSYS, a financeira lança todo dia' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    token = r.body.token;
    assert.ok(r.body.resultado.pontos.some((p) => p.codigo === 'FIN-001'));
    assert.equal(r.body.resultado.recomendado, 'penn');
    assert.equal(r.body.resultado.area, 'financeiro');
    assert.deepEqual(r.body.opcoes.map((o) => o.id), ['penn', 'consultivo', 'conversa']);
    assert.equal(r.body.resultado.pontos[0].proximaPergunta, undefined, 'o roteiro do consultor não vai para o lead');
    assert.equal((await anon.post(`/api/pre-diagnostico/${token}/escolha`, { opcao: 'outra' })).status, 400);
    assert.equal((await anon.post('/api/pre-diagnostico/token-falso/escolha', { opcao: 'penn' })).status, 404);
    const e = await anon.post(`/api/pre-diagnostico/${token}/escolha`, { opcao: 'penn' });
    assert.equal(e.status, 200);
    assert.equal(e.body.cadastro.nome, 'Lia');
    assert.equal(e.body.cadastro.email, '', 'o formulário não pede e-mail: ele vem no cadastro');
  });

  it('uma oferta por mês: quem volta no mês vê os pontos cegos e só a conversa; a conversa não cria conta', async () => {
    const anon = P.client();
    // O mesmo WhatsApp, escrito de outro jeito.
    const r = await anon.post('/api/pre-diagnostico', { nome: 'Lia', telefone: '+55 11 988887777', empresa: 'Restaurante da Lia', aceite: true, respostas: RESP });
    assert.equal(r.status, 201);
    assert.equal(r.body.resultado.recomendado, 'conversa');
    assert.deepEqual(r.body.opcoes.map((o) => o.id), ['conversa']);
    assert.ok(r.body.resultado.pontos.length > 0);
    assert.equal((await anon.post(`/api/pre-diagnostico/${r.body.token}/escolha`, { opcao: 'penn' })).status, 409);
    const c = await anon.post(`/api/pre-diagnostico/${r.body.token}/escolha`, { opcao: 'conversa' });
    assert.equal(c.status, 200);
    assert.equal(c.body.conversa, true);
    assert.equal(c.body.cadastro, undefined);
    const m = (await dono.get('/api/metodo/pre-diagnosticos')).body.metricas;
    assert.equal(m.escolheuConversa, 1);
  });

  it('cria a conta com o plano: sem cartão, só a tela de assinatura', async () => {
    lead = P.client();
    const s = await lead.post('/api/auth/signup', { name: 'Lia', company: 'Restaurante da Lia', email: 'lia@rest.com', password: 'senhaforte1', acceptTerms: true, preDiagnostico: token, plano: 'penn' });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    const me = (await lead.get('/api/auth/me')).body.user;
    orgLead = me.orgId;
    assert.equal(me.assinatura.bloqueada, true);
    const bloq = await lead.get('/api/agents');
    assert.equal(bloq.status, 402);
    assert.equal(bloq.body.code, 'assinatura');
    const a = await lead.get('/api/assinatura');
    assert.equal(a.status, 200);
    assert.equal(a.body.plano, 'penn');
    assert.equal(a.body.opcoes.find((o) => o.id === 'penn').diasDeTeste, 7);
  });

  it('o pagamento abre no Stripe com cartão obrigatório e 7 dias de teste; a chave não vai ao cliente', async () => {
    const c = await lead.post('/api/assinatura/checkout', { plano: 'penn' });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.url, 'https://checkout.stripe.test/cs_1');
    assert.ok(!JSON.stringify(c.body).includes('sk_test'));
    const ch = chamadas.find((x) => x.path === '/v1/checkout/sessions');
    assert.equal(ch.auth, 'Bearer sk_test_fake');
    assert.equal(ch.body.get('payment_method_collection'), 'always');
    assert.equal(ch.body.get('subscription_data[trial_period_days]'), '7');
    assert.equal(ch.body.get('line_items[0][price]'), 'price_penn_fake');
    assert.equal(ch.body.get('client_reference_id'), String(orgLead));
  });

  it('webhook: assinatura falsa é recusada; o válido libera; repetido não duplica; atraso bloqueia de novo', async () => {
    const ev = { id: 'evt_1', type: 'checkout.session.completed', data: { object: { object: 'checkout.session', client_reference_id: String(orgLead), customer: 'cus_1', subscription: 'sub_1', metadata: { org_id: String(orgLead), plano: 'penn' } } } };
    assert.equal(await webhook(ev, 't=1,v1=abc'), 400);
    assert.equal(await webhook(ev, assinar(JSON.stringify(ev), Math.floor(Date.now() / 1000) - 3600)), 400, 'assinatura velha');
    assert.equal(await webhook(ev), 200);
    assert.equal((await lead.get('/api/auth/me')).body.user.assinatura.status, 'trialing');
    assert.equal((await lead.get('/api/agents')).status, 200);
    assert.equal(await webhook(ev), 200);
    assert.equal((await P.db.get("SELECT count(*)::int AS n FROM stripe_eventos WHERE id = 'evt_1'")).n, 1);

    const atraso = { id: 'evt_2', type: 'customer.subscription.updated', data: { object: { object: 'subscription', id: 'sub_1', customer: 'cus_1', status: 'past_due', metadata: {} } } };
    assert.equal(await webhook(atraso), 200);
    assert.equal((await lead.get('/api/agents')).status, 402);
    const volta = { id: 'evt_3', type: 'customer.subscription.updated', data: { object: { object: 'subscription', id: 'sub_1', customer: 'cus_1', status: 'active', trial_end: null, metadata: {} } } };
    assert.equal(await webhook(volta), 200);
    assert.equal((await lead.get('/api/agents')).status, 200);
    const p = await lead.post('/api/assinatura/portal');
    assert.equal(p.body.url, 'https://billing.stripe.test/p_1');
    const acoes = (await P.db.all("SELECT action FROM audit_log WHERE org_id = $1 AND entity = 'assinatura'", [orgLead])).map((x) => x.action);
    assert.ok(acoes.includes('assinatura mudou de estado'));
  });

  it('empresa antiga sem plano não é bloqueada; outra empresa não mexe na assinatura alheia', async () => {
    const outro = P.client();
    await outro.post('/api/auth/signup', { name: 'Rui', company: 'Loja do Rui', email: 'rui@loja.com', password: 'senhaforte1', acceptTerms: true });
    assert.equal((await outro.get('/api/agents')).status, 200);
    const a = await outro.get('/api/assinatura');
    assert.equal(a.body.plano, null);
    assert.equal(a.body.temPortal, false);
    assert.equal((await outro.post('/api/assinatura/portal')).status, 400);
  });

  it('console da EC11: lista e métricas só para o proprietário; a conta criada aparece ligada', async () => {
    const l = await dono.get('/api/metodo/pre-diagnosticos');
    assert.equal(l.status, 200);
    assert.equal(l.body.metricas.total, 2, "o primeiro e o que voltou no mês");
    assert.equal(l.body.metricas.escolheuPenn, 1);
    assert.equal(l.body.metricas.contas, 1);
    assert.equal(l.body.lista.find((x) => x.convertidoEm).cliente, 'Restaurante da Lia');
    assert.equal(l.body.lista[0].telefone, '11988887777');
    assert.match(l.body.lista[0].perfil, /Restaurante \/ Food service/);
    assert.ok(l.body.lista[0].legiveis.length > 10);
    assert.ok(l.body.lista.find((x) => x.convertidoEm).resultado.pontos[0].proximaPergunta !== undefined, 'o roteiro fica com a EC11');
    assert.equal((await lead.get('/api/metodo/pre-diagnosticos')).status, 403);
    // O token já foi usado para criar a conta: não serve de novo.
    assert.equal((await P.client().post(`/api/pre-diagnostico/${token}/escolha`, { opcao: 'consultivo' })).status, 404);
  });

  it('console da EC11 mostra o que está ligado no Stripe, sem nenhum valor de chave', async () => {
    const r = await dono.get('/api/platform/stripe');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.modo, 'teste');
    assert.deepEqual(r.body.ligado, { penn: true, consultivo: true });
    assert.deepEqual(r.body.diasDeTeste, { penn: 7, consultivo: 0 });
    assert.match(r.body.webhookUrl, /\/api\/webhooks\/stripe$/);
    assert.ok(r.body.eventos > 0, 'os webhooks do teste foram contados');
    const corpo = JSON.stringify(r.body);
    for (const v of Object.values(ENV)) assert.ok(!corpo.includes(v), 'nenhum segredo nem id de preço na resposta');
    const cliente = P.client();
    await cliente.post('/api/auth/signup', { name: 'Zé', company: 'Cliente Curioso', email: 'ze@curioso.com', password: 'senhaforte1', acceptTerms: true });
    assert.equal((await cliente.get('/api/platform/stripe')).status, 403);
  });

  it('verificarWebhook: sem segredo, nada passa', () => {
    const s = process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    assert.equal(verificarWebhook('{}', 't=1,v1=x'), false);
    process.env.STRIPE_WEBHOOK_SECRET = s;
  });
});
