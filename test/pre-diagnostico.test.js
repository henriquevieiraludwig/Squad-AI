// Pré-diagnóstico do site e assinatura com teste grátis (Stripe falso, local). Críticas de teste fictícias.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { startPlatform } from './helpers.js';
import { lerRespostas, pontosCegos, recomendar, resultado, quantificada, notaDaDor, usaErp, respostasLegiveis, areaDaDor, resolverEmpresa, incorporarComplemento, lerComplemento, PERGUNTAS_AREA, FECHO, PreDiagnosticoError } from '../domain/preDiagnostico.js';
import { limparCritica } from '../domain/bancoCriticas.js';
import { verificarWebhook } from '../server/billing/stripe.js';
import { relatorioCliente, relatorioConsultor, operacaoEquipe, linhaAprendizado, historicoPorRamo, nomeDeArquivo } from '../domain/relatorioPreDiagnostico.js';
import { lerPreDiagnostico, lerResposta, temasDaDor, frentesDaArea } from '../domain/leituraPreDiagnostico.js';
import { criticaAplicavel } from '../domain/bancoCriticas.js';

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
  it('registro antigo sem a dor escrita ainda abre, sem citação vazia', () => {
    const d = relatorioCliente({ area: 'Marketing' }, { area: 'marketing', pontos: [] }, { empresa: 'Empresa Teste' });
    assert.match(d.capa.manchete, /^Falta saber/);
    assert.doesNotMatch(JSON.stringify(d.capa), /“”/);
  });

  it('segue o formulário: opções da lista, área escolhida ou pelo sintoma, 5 perguntas da área e o fecho', () => {
    assert.throws(() => ler({ ramo: 'Outra coisa' }), PreDiagnosticoError);
    assert.throws(() => ler({ f1: 'curto' }), PreDiagnosticoError);
    // A nota de 1 a 5 vem escrita na última resposta do fecho, como no formulário (não é campo à parte).
    assert.equal(ler({ dor: undefined, f5: 'Vou ter que pegar empréstimo. Dói 5.' }).dor, 5);
    assert.equal(ler({ dor: 7, f5: 'Fecho as portas, nota 4' }).dor, 4);
    assert.equal(notaDaDor('Em 6 meses perco R$ 3 mil; 4 de 5'), 4);
    assert.equal(notaDaDor('3'), 3);
    assert.equal(notaDaDor('Em 6 meses fecho a loja'), null, '6 meses não é nota');
    assert.equal(ler({ dor: undefined, f5: 'Fecho a loja' }).dor, null, 'sem nota escrita, segue sem nota');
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

  it('o achado é um só: a maior soma de Dinheiro, Tempo e Alcance; a área que trava sai dele', () => {
    const pontos = pontosCegos(ler(), CRITICAS);
    assert.equal(pontos.filter((p) => p.achado).length, 1);
    const a = pontos.find((p) => p.achado);
    assert.equal(a.codigo, 'FIN-001', 'custo dito em número, 10 horas por semana e crítica estrutural');
    assert.deepEqual(a.notas, { dinheiro: 3, tempo: 3, alcance: 3, soma: 9 });
    for (const p of pontos) assert.ok(p.notas.soma >= 3 && p.notas.soma <= 9);
  });

  it('divergência: a área marcada não decide, o fecho decide; "Falta um passo" até o complemento chegar', () => {
    const MKT = { area: 'Marketing', a1: 'Só o Instagram, minha filha posta', a2: 'Não tenho agência', a3: 'Não sei o que o concorrente cobra', a4: 'Publico quando dá', a5: 'Não meço nada' };
    const r = ler(MKT);
    assert.equal(r.areaId, 'marketing');
    assert.equal(areaDaDor(r), 'financeiro', 'a maior dor fala de margem e lucro');
    const res = resultado(r, CRITICAS);
    assert.equal(res.divergencia, true);
    assert.equal(res.areaDeclarada, 'marketing');
    assert.equal(res.area, 'financeiro', 'a área que trava sai do achado, não da área marcada');
    assert.match(res.motivo, /^Você disse que "/);
    assert.doesNotMatch(res.motivo + res.fecho, /Você marcou/, 'o texto para o cliente aponta uma área só');
    assert.doesNotMatch(res.fecho, /ERP/, 'o fecho não traz a rota nem jargão');
    assert.deepEqual(res.faltaUmPasso?.area, 'financeiro');
    assert.equal(res.oQueMuda, '', 'sem o complemento, "O que muda o resultado" sai');
    assert.equal(res.relatorio, 1);
    // O complemento chega: adiciona, não substitui; o bloco sai e o relatório vira a 2ª versão.
    const fin = lerComplemento('financeiro', { a1: 'Caderno', a2: 'Só o saldo', a3: 'Não fecho', a4: 'Não sei', a5: 'Pelo concorrente' });
    assert.throws(() => lerComplemento('financeiro', { a1: 'Caderno' }), PreDiagnosticoError);
    const { respostas, repetida } = incorporarComplemento(r, 'financeiro', fin, 'Lia');
    assert.equal(repetida, false);
    assert.equal(respostas.a1, MKT.a1, 'as respostas antigas continuam');
    const v2 = resultado(respostas, CRITICAS);
    assert.equal(v2.faltaUmPasso, null);
    assert.equal(v2.relatorio, 2);
    assert.match(v2.oQueMuda, /o Financeiro do Penn App/);
    assert.doesNotMatch(v2.oQueMuda, /\d+ ?%|garant/i, 'sem prometer número');
    // Mesma pessoa: vale a última. Outra pessoa da mesma empresa: as duas leituras ficam.
    const mesma = incorporarComplemento(respostas, 'financeiro', { ...fin, a1: 'Planilha' }, 'lia');
    assert.equal(mesma.respostas.complementos.financeiro.length, 1);
    assert.equal(mesma.respostas.complementos.financeiro[0].a1, 'Planilha');
    const outra = incorporarComplemento(respostas, 'financeiro', fin, 'Sócio da Lia');
    assert.equal(outra.repetida, true);
    assert.equal(outra.respostas.complementos.financeiro.length, 2);
    assert.ok(respostasLegiveis(outra.respostas).some((l) => l.rotulo.startsWith('Complemento Financeiro (Sócio da Lia)')));
  });

  it('empresa: o id vem só do nome da empresa, sem acento, maiúscula ou pontuação', () => {
    const cad = [
      { id: 9, empresa: 'Sorveteria Amandita' },
      { id: 7, empresa: 'Clube da Criança' },
      { id: 5, empresa: 'clube da crianca' },
      { id: 4, empresa: 'Padaria Sol' },
      { id: 3, empresa: 'Padaria Lua' },
    ];
    assert.deepEqual(resolverEmpresa('CLUBE DA CRIANÇA!', cad), { id: 7, situacao: 'OK', nota: '' }, 'dois sócios caem na mesma empresa; vale o registro mais recente');
    assert.equal(resolverEmpresa('Sorveteria Amandita Ltda', cad).situacao, 'OK — empresa aproximada');
    assert.equal(resolverEmpresa('Sorveteria Amandita Ltda', cad).id, 9);
    assert.equal(resolverEmpresa('Padaria', cad).situacao, 'AMBÍGUO — conferir');
    assert.equal(resolverEmpresa('Oficina do Zé', cad).situacao, 'PENDENTE — conferir');
    assert.equal(resolverEmpresa('', cad).id, null);
  });

  it('crítica desativada não entra', () => {
    const pontos = pontosCegos(ler(), CRITICAS.map((c) => ({ ...c, ativa: c.codigo !== 'FIN-001' })));
    assert.ok(!pontos.some((p) => p.codigo === 'FIN-001'));
  });

  it('console lê o formulário atual e o antigo de 7 perguntas', () => {
    const l = respostasLegiveis(ler());
    assert.ok(l.some((x) => x.rotulo === 'Ramo' && x.texto === 'Restaurante / Food service'));
    assert.ok(l.some((x) => x.rotulo.startsWith('Se nada mudar nos próximos 6 meses')));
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
    assert.equal(perguntas.body.penn.areas.length, 4);
    assert.match(perguntas.body.penn.areas.find((a) => a.id === 'estrategia').abre, /junto com o dono/);
    assert.equal(perguntas.body.aceite.link, '', 'sem o número na variável do Render, o aceite por WhatsApp fica desligado');
    assert.equal((await anon.post('/api/pre-diagnostico', { nome: 'Lia', email: 'lia@rest.com', telefone: '(11) 98888-7777', empresa: 'Restaurante da Lia', respostas: RESP })).status, 400, 'sem aceite');
    const semZap = await anon.post('/api/pre-diagnostico', { nome: 'Lia', empresa: 'Restaurante da Lia', aceite: true, respostas: RESP });
    assert.equal(semZap.status, 400);
    assert.ok(semZap.body.fields.telefone, 'o WhatsApp com DDD é obrigatório, como no formulário');
    assert.ok(semZap.body.fields.email, 'o e-mail é cadastro obrigatório (handover)');
    const r = await anon.post('/api/pre-diagnostico', { nome: 'Lia', email: 'lia@rest.com', telefone: '(11) 98888-7777', empresa: 'Restaurante da Lia', aceite: true, respostas: { ...RESP, a1: 'Usamos o VHSYS, a financeira lança todo dia' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    token = r.body.token;
    const cad = await anon.get(`/api/pre-diagnostico/${token}/cadastro`);
    assert.equal(cad.status, 200);
    assert.equal(cad.body.cadastro.email, 'lia@rest.com', 'o site oficial leva o token e o cadastro vem preenchido');
    assert.equal((await anon.get('/api/pre-diagnostico/token-falso/cadastro')).status, 404);
    assert.ok(r.body.resultado.pontos.some((p) => p.critica === 'Margem de lucro desconhecida por produto' && p.achado));
    assert.ok(r.body.resultado.pontos.every((p) => p.codigo === undefined && p.notas === undefined), 'sem código de crítica na versão do cliente');
    assert.equal(r.body.aceite, null);
    assert.equal(r.body.resultado.recomendado, 'penn');
    assert.equal(r.body.resultado.area, 'financeiro');
    assert.deepEqual(r.body.opcoes.map((o) => o.id), ['penn', 'consultivo', 'conversa']);
    assert.equal(r.body.resultado.pontos[0].proximaPergunta, undefined, 'o roteiro do consultor não vai para o lead');
    const doc = r.body.resultado.documento;
    assert.equal(doc.capa.empresa, 'Restaurante da Lia');
    assert.equal(doc.capa.preparadoPara, 'Lia');
    assert.equal(doc.modelo, 2);
    assert.ok(doc.pontos.length >= 1 && doc.pontos.length <= 3);
    assert.match(doc.arquivo, /^pre-diagnostico_restaurante-da-lia_\d{2}-\d{2}-\d{4}_cliente$/);
    assert.equal((await anon.post(`/api/pre-diagnostico/${token}/escolha`, { opcao: 'outra' })).status, 400);
    assert.equal((await anon.post('/api/pre-diagnostico/token-falso/escolha', { opcao: 'penn' })).status, 404);
    const e = await anon.post(`/api/pre-diagnostico/${token}/escolha`, { opcao: 'penn' });
    assert.equal(e.status, 200);
    assert.equal(e.body.cadastro.nome, 'Lia');
    assert.equal(e.body.cadastro.email, 'lia@rest.com');
  });

  it('uma oferta por mês: quem volta no mês vê os pontos cegos e só a conversa; a conversa não cria conta', async () => {
    const anon = P.client();
    // O mesmo WhatsApp, escrito de outro jeito.
    const r = await anon.post('/api/pre-diagnostico', { nome: 'Lia', email: 'outro@rest.com', telefone: '+55 11 988887777', empresa: 'Restaurante da Lia', aceite: true, respostas: RESP });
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
    const id = l.body.lista.find((x) => x.convertidoEm).id;
    const rel = await dono.get(`/api/metodo/pre-diagnosticos/${id}/relatorio`);
    assert.equal(rel.status, 200, JSON.stringify(rel.body));
    assert.equal(rel.body.documento.capa.empresa, 'Restaurante da Lia');
    assert.equal((await lead.get(`/api/metodo/pre-diagnosticos/${id}/relatorio`)).status, 403);
    const cons = await dono.get(`/api/metodo/pre-diagnosticos/${id}/relatorio?tipo=consultor`);
    assert.equal(cons.status, 200, JSON.stringify(cons.body));
    assert.equal(cons.body.documento.paginas, 8);
    assert.equal(cons.body.documento._base, undefined, 'a base interna não sai na API');
    assert.match(cons.body.documento.arquivo, /_consultor$/);
    const ap = await dono.get('/api/metodo/aprendizado');
    assert.equal(ap.status, 200);
    assert.ok(ap.body.linhas.length >= 1, 'linha de aprendizado gravada a cada pré-diagnóstico');
    const linha = ap.body.linhas[0];
    assert.match(linha.idInsight, /^PD-\d{4}$/);
    assert.equal(linha.resultado7Dias, 'não medido');
    const semPessoal = JSON.stringify(ap.body.linhas.map((x) => ({ ...x, faturamentoFaixa: '' })));
    assert.doesNotMatch(semPessoal, /Lia|Restaurante da Lia|98888|@|R\$/, 'sem nome, empresa, contato ou valor em reais');
    assert.equal((await dono.patch(`/api/metodo/aprendizado/${linha.id}`, { resultado7Dias: 'talvez' })).status, 400);
    assert.equal((await dono.patch(`/api/metodo/aprendizado/${linha.id}`, { acaoExecutada: 'economizou R$ 5 mil' })).status, 400, 'sem valor em reais');
    const ok = await dono.patch(`/api/metodo/aprendizado/${linha.id}`, { resultado7Dias: 'subiu', acaoExecutada: 'degustação de 7 dias no Financeiro' });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.linha.resultado7Dias, 'subiu');
    assert.equal((await lead.get('/api/metodo/aprendizado')).status, 403);
    assert.equal((await dono.get('/api/metodo/pre-diagnosticos/999999/relatorio')).status, 404);
    assert.equal((await lead.get('/api/metodo/pre-diagnosticos')).status, 403);
    // O token já foi usado para criar a conta: não serve de novo.
    assert.equal((await P.client().post(`/api/pre-diagnostico/${token}/escolha`, { opcao: 'consultivo' })).status, 404);
  });

  it('complemento de um bloco só: com o token volta a nova versão; pelo nome da empresa, a EC11 confere', async () => {
    const anon = P.client();
    const MKT = { area: 'Marketing', a1: 'Só o Instagram, minha filha posta', a2: 'Não tenho agência', a3: 'Não sei o que o concorrente cobra', a4: 'Publico quando dá', a5: 'Não meço nada' };
    const r = await anon.post('/api/pre-diagnostico', { nome: 'Rui', email: 'rui@doces.com', telefone: '(21) 97777-0000', empresa: 'Doceria do Rui', aceite: true, respostas: { ...RESP, ...MKT } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.resultado.divergencia, true);
    assert.equal(r.body.resultado.faltaUmPasso.area, 'financeiro');
    const respostas = { a1: 'Caderno', a2: 'Só o saldo', a3: 'Não fecho', a4: 'Não sei', a5: 'Pelo concorrente' };
    assert.equal((await anon.post('/api/pre-diagnostico/complemento', { area: 'financeiro', empresa: 'Doceria do Rui', nome: 'Rui', respostas: { a1: 'x' } })).status, 400);
    const c = await anon.post('/api/pre-diagnostico/complemento', { area: 'financeiro', empresa: 'Doceria do Rui', nome: 'Rui', token: r.body.token, respostas });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.equal(c.body.resultado.faltaUmPasso, null, 'o complemento chegou: o bloco sai');
    assert.equal(c.body.resultado.relatorio, 2);
    // Sem token: pelo nome da empresa. Quem digitou o nome não recebe o resultado da empresa.
    const aprox = await anon.post('/api/pre-diagnostico/complemento', { area: 'comercial', empresa: 'DOCERIA DO RUI LTDA', nome: 'Ana', respostas });
    assert.equal(aprox.status, 201);
    assert.equal(aprox.body.resultado, undefined);
    assert.equal((await anon.post('/api/pre-diagnostico/complemento', { area: 'comercial', empresa: 'Oficina do Zé', nome: 'Zé', respostas })).status, 201);
    const l = (await dono.get('/api/metodo/pre-diagnosticos')).body;
    const rui = l.lista.find((x) => x.empresa === 'Doceria do Rui');
    assert.equal(rui.resultado.relatorio, 3, 'os dois complementos entraram na mesma empresa');
    assert.deepEqual(l.conferencia.map((x) => x.situacao).sort(), ['OK — empresa aproximada', 'PENDENTE — conferir']);
    assert.equal(l.conferencia.find((x) => x.situacao.startsWith('OK')).empresa, 'Doceria do Rui');
    assert.equal((await lead.get('/api/metodo/pre-diagnosticos')).status, 403);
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

describe('pré-diagnóstico: leitura das respostas', () => {
  const estado = (area, i, t) => lerResposta(t, frentesDaArea(area)[i]);
  it('cada resposta tem um estado só, e a que não responde vira pergunta', () => {
    assert.equal(estado('financeiro', 0, 'Usamos o VHSYS, a financeira lança todo dia'), 'tem');
    assert.equal(estado('financeiro', 0, 'Não uso sistema, anoto num caderno'), 'parcial');
    assert.equal(estado('financeiro', 1, 'Só o saldo do banco'), 'falta');
    assert.equal(estado('financeiro', 2, 'Sim, todo dia 30'), 'tem', 'fechar o mês não é um problema');
    assert.equal(estado('financeiro', 3, 'Sim'), 'esclarecer', 'sabe o valor, mas não disse qual é');
    assert.equal(estado('financeiro', 3, 'R$ 85 mil'), 'tem');
    assert.equal(estado('financeiro', 4, 'Trata-se de uma empresa de serviços'), 'esclarecer', 'não responde à pergunta');
    assert.equal(estado('comercial', 3, 'Sim, fica registrado no WhatsApp com prazo de resposta'), 'tem');
    assert.equal(estado('comercial', 3, 'Fica registrado, mas ninguém cobra prazo'), 'parcial');
    assert.equal(estado('comercial', 0, 'Tudo na minha cabeça'), 'falta');
    assert.equal(estado('marketing', 1, 'Não tenho agência'), 'nota', 'não ter agência não é um problema');
    for (const area of ['financeiro', 'comercial', 'marketing', 'estrategia']) for (let i = 0; i < 5; i++) assert.equal(estado(area, i, 'Não sei'), 'falta');
  });

  it('lê todas as dores que o cliente contou, cada uma com o seu trecho', () => {
    const temas = (t) => temasDaDor(t).map((x) => x.tema.id);
    const d = temasDaDor('Não há um caminho definido para o crescimento e há grande dependência dos sócios para tudo');
    assert.deepEqual(d.map((x) => [x.tema.id, x.trecho]), [['cresc', 'Não há um caminho definido para o crescimento'], ['socios', 'há grande dependência dos sócios para tudo']]);
    assert.deepEqual(temas('Não sei a margem de lucro dos pratos e o vendedor não bate a meta'), ['lucro', 'equipe']);
    assert.deepEqual(temas('Se eu viajo a empresa para'), ['socios']);
    assert.deepEqual(temas('Crescemos rápido demais e o caixa não acompanhou'), ['caixa'], 'crescer não é a dor');
    assert.deepEqual(temas('Não tenho problema de caixa, o que falta é cliente'), ['vendas'], 'o que vai bem não vira dor');
    assert.deepEqual(temas('Não consigo cobrar os clientes, muita inadimplência'), ['receber']);
  });
});

describe('pré-diagnóstico: relatório do cliente (4 páginas e o anexo)', () => {
  const r = ler();
  const res = resultado(r, CRITICAS);
  const gera = (x, y = resultado(x, CRITICAS), ctx = {}) => relatorioCliente(x, y, { empresa: 'Restaurante da Lia', nome: 'Lia', coletaEm: '2026-12-24T15:00:00Z', ...ctx });
  const doc = gera(r, res);

  it('capa: a leitura principal sai da dor escrita, em linguagem de dono, com o número real de pontos cegos', () => {
    assert.equal(doc.capa.subtitulo, 'Restaurante / Food service · respostas de 24/12/2026');
    assert.equal(doc.capa.perfil, '6 anos de operação · 14 funcionários · R$ 80 a 200 mil por mês');
    assert.equal(doc.capa.manchete, 'Restaurante da Lia vende sem saber quanto sobra e precisa de uma equipe que entregue o combinado.');
    assert.equal(doc.capa.resumo, `Encontramos ${doc.pontos.length} pontos cegos nas suas respostas. Leitura de 3 minutos.`);
    assert.equal(doc.arquivo, 'pre-diagnostico_restaurante-da-lia_24-12-2026_cliente');
    assert.match(gera(ler({ f1: 'Uma situação bem particular da casa' })).capa.manchete, /^A sua maior dor hoje: “Uma situação bem particular da casa”\.$/, 'dor sem tema é citada, não adivinhada');
  });

  it('pontos cegos: as dores contadas vêm primeiro, com prova, consequência e primeiro passo', () => {
    assert.deepEqual(doc.pontos.map((p) => p.gravidadeNome), ['Alta', 'Alta', 'Alta']);
    assert.deepEqual([doc.pontos[2].titulo, doc.pontos[2].provas[0].texto], ['Gastos sem acompanhamento', '“Perdemos uns R$ 12 mil com desperdício”'], 'a dor contada só na pergunta do custo também entra');
    assert.equal(doc.pontos[0].provas[0].texto, '“Não sei a margem de lucro dos pratos”');
    assert.equal(doc.pontos[1].provas[0].texto, '“o vendedor não bate a meta”');
    assert.ok(doc.pontos.every((p) => p.titulo && p.provas.length && p.provoca && p.passo));
    assert.equal(new Set(doc.pontos.map((p) => p.passo)).size, doc.pontos.length, 'sem passo repetido');
    assert.ok(gera(ler({ f1: 'As vendas caíram, tenho dívida com juros altos. A equipe não cumpre nada. Ninguém conhece a marca.' })).tambem.length, 'dor que não coube nos 3 pontos continua no relatório');
  });

  it('uma resposta não aparece em dois estados, e todas estão no anexo', () => {
    const linhas = doc.anexo.grupos.flatMap((g) => g.linhas);
    for (const p of PERGUNTAS_AREA.financeiro) assert.equal(linhas.filter(([, t]) => t === `“${r[p.id]}”`).length, 1);
    for (const p of FECHO) assert.ok(linhas.some(([, t]) => t === `“${r[p.id]}”`), p.id);
    assert.ok(doc.caminho.provas.every((p) => linhas.some(([, t, e]) => t === p.texto && e === p.estado)));
  });

  it('caminho: uma área só, com a ponte entre a dor e o primeiro passo', () => {
    assert.equal(doc.caminho.titulo, 'Comece pelo Financeiro');
    assert.match(doc.caminho.ponte, /apontam para o mesmo lugar\. Por isso, começamos pelo Financeiro\.$/);
    assert.equal(doc.caminho.areas.find((a) => a.id === 'marketing').cor, 'sem', 'área sem resposta não é julgada');
    const cresc = ler({ f1: 'A empresa não tem um caminho para crescer e depende de mim para tudo', f2: 'não sei' });
    const c = gera(cresc, { ...resultado(cresc, CRITICAS), area: 'financeiro' });
    assert.equal(c.caminho.ponte, 'Você quer crescer. Antes de investir nisso, precisa saber quanto pode investir sem apertar o caixa. Por isso, começamos pelo Financeiro.');
    const d = ler({ area: 'Marketing', a1: 'Ninguém cuida', a2: 'Não', a3: 'Não', a4: 'Quando dá', a5: 'Nada', f1: 'Não sei quanto sobra no fim do mês, o caixa não fecha' });
    const rd = resultado(d, CRITICAS);
    const dd = gera(d, rd);
    assert.equal(dd.caminho.faltaUmPasso.area, rd.faltaUmPasso.area);
    assert.doesNotMatch(JSON.stringify(dd), /Você marcou|trava o seu resultado/, 'não culpa uma segunda área');
  });

  it('próximo passo: a oferta segue a rota e liga cada dor à parte da EC11 / PENN que cuida dela', () => {
    assert.equal(res.recomendado, 'conversa');
    assert.equal(doc.proximo.oferta, 'Conversa de 30 minutos');
    assert.equal(doc.proximo.semana, null, 'sem teste de 7 dias quando a rota é a conversa');
    assert.deepEqual(doc.proximo.liga.flatMap((l) => l.dores).sort(), doc.pontos.map((p) => p.titulo).sort());
    const erp = ler({ a1: 'Usamos o VHSYS, a financeira lança todo dia' });
    const p = gera(erp).proximo;
    assert.equal(p.oferta, 'PENN App');
    assert.deepEqual(p.semana.momentos.map(([q]) => q), ['Dia 1', 'Dias 2 a 6', 'Dia 7'], 'os 7 dias, sem buraco');
    assert.equal(gera(r, { ...res, recomendado: 'consultivo' }).proximo.oferta, 'Diagnóstico Consultivo');
  });

  it('linguagem: sem jargão, sem promessa, sem marca de texto automático', () => {
    for (const d of [doc, gera(ler({ a1: 'Usamos o VHSYS, a financeira lança todo dia' }))]) {
      const tudo = JSON.stringify({ ...d, proximo: { ...d.proximo, aceite: null } }).replace(/“[^”]*”/g, '');
      assert.doesNotMatch(tudo, /\b(KPI|funil|convers[aã]o|ERP|DRE|CMV|SGI|dashboard|lead|ROI|ticket m[eé]dio|n[aã]o informado|FIN-\d)/i);
      assert.doesNotMatch(tudo, /garantimos|vai aumentar|aumento de \d|só então|bônus|contador|«|»|…|undefined|null null/i);
    }
  });

  it('operação e equipe vêm do texto livre; "sozinho" vira "só você"', () => {
    assert.deepEqual([operacaoEquipe('1 mês, só eu').operacao, operacaoEquipe('1 mês, só eu').equipe], ['1 mês', 'só você']);
    assert.equal(operacaoEquipe('12 anos, 3 colaboradores').equipe, '3 funcionários');
  });

  it('a mesma leitura serve ao consultor', () => {
    const l = lerPreDiagnostico(r, { area: 'financeiro' });
    const c = relatorioConsultor(r, res, { empresa: 'X' });
    assert.equal(c.matriz.frentes.length, l.itens.filter((x) => ['falta', 'parcial'].includes(x.estado)).length);
  });
});

describe('pré-diagnóstico: prompt PENN (consultor, ramo, aprendizado)', () => {
  it('o ramo é o filtro mestre e crítica "Cortada" nunca entra', () => {
    const base = { codigo: 'FIN-009', setor: 'Financeiro', critica: 'Margem de lucro desconhecida por produto', palavrasChave: 'margem, lucro' };
    assert.equal(limparCritica(base).ramoAplicavel, 'Todos');
    assert.equal(limparCritica(base).statusCorte, 'Ativa');
    assert.equal(limparCritica({ ...base, statusCorte: 'CORTADA' }).statusCorte, 'Cortada');
    assert.ok(criticaAplicavel({ ramoAplicavel: 'Todos' }, 'Varejo'));
    assert.ok(criticaAplicavel({ ramoAplicavel: 'Restaurante; Varejo' }, 'Restaurante / Food service'));
    assert.ok(!criticaAplicavel({ ramoAplicavel: 'Indústria' }, 'Serviços'));
    assert.ok(!criticaAplicavel({ ramoAplicavel: 'Todos', statusCorte: 'Cortada' }, 'Varejo'));
    const so = [limparCritica({ ...base, ramoAplicavel: 'Indústria' })];
    assert.equal(resultado(ler(), so).pontos.length, 0, 'crítica de outro ramo não confirma');
    assert.equal(resultado(ler(), [limparCritica({ ...base, ramoAplicavel: 'Restaurante' })]).pontos.length, 1);
    assert.equal(resultado(ler(), [limparCritica({ ...base, statusCorte: 'Cortada' })]).pontos.length, 0);
  });

  it('relatório do consultor: 8 páginas, códigos, divergência, números ausentes, um KPI e o encaminhamento', () => {
    const r = ler({ area: 'Marketing', a1: 'Ninguém cuida', a2: 'Não', a3: 'Não sei', a4: 'Quando dá', a5: 'Nada', f1: 'Não sei quanto sobra no fim do mês, o caixa não fecha' });
    const res = resultado(r, CRITICAS);
    const c = relatorioConsultor(r, res, { empresa: 'Doceria do Rui', nome: 'Rui', coletaEm: '2026-12-24T15:00:00Z', candidatas: ['FIN-001', 'FIN-002'] });
    assert.equal(c.paginas, 8);
    assert.equal(c.arquivo, 'pre-diagnostico_doceria-do-rui_24-12-2026_consultor');
    assert.ok(c.capa.tiles.some(([k, v]) => k === 'Divergência' && v === 'SIM'));
    assert.match(c.divergencia.fecho, /^Você marcou a área de Marketing, mas a dor que você declarou é do Financeiro\. A degustação de 7 dias mostra, com números, se é isso mesmo; só então vale a pena investir\.$/);
    assert.ok(c.matriz.linhas.every((l) => /^[A-Z]+-\d+/.test(l[0])), 'códigos na matriz do consultor');
    assert.ok(c.numeros.ausentes >= 1);
    assert.equal(typeof c.degustacao.kpi, 'string');
    assert.ok(!/ e .*KPI/.test(c.degustacao.kpi));
    assert.ok(c.erros.some((e) => /não era a causa/.test(e)), 'o que o instrumento errou registra a área marcada');
    assert.ok(c.aprendizado.campos.map(([k]) => k).join(',') === 'id_insight,ramo,faturamento_faixa,area_declarada,dor_declarada_padrao,criticas_confirmadas,criticas_nao_confirmadas,objecao_recorrente,acao_executada,resultado_7_dias,o_que_o_diagnostico_errou,data');
  });

  it('o cliente sai do consultor: sem código, um achado, citações que existem no consultor e sem promessa', () => {
    const r = ler();
    const res = resultado(r, CRITICAS);
    const ctx = { empresa: 'Restaurante da Lia', nome: 'Lia', coletaEm: '2026-12-24T15:00:00Z' };
    const cli = relatorioCliente(r, res, ctx);
    const cons = JSON.stringify(relatorioConsultor(r, res, ctx));
    assert.equal(cli.paginas, 4);
    const respostas = Object.values(r).join(' | ');
    const citacoes = JSON.stringify(cli).match(/“[^”]*”/g) || [];
    assert.ok(citacoes.length > 3);
    for (const q of citacoes) assert.ok(respostas.includes(q.slice(1, -1)), `citação que o cliente não escreveu: ${q}`);
    assert.ok(cons.includes(`“${r.f1}”`));
    assert.doesNotMatch(JSON.stringify(cli), /\b(FIN|COM|MKT|CAP1|CAP2|LOG)-\d/, 'sem código na versão do cliente');
    assert.doesNotMatch(JSON.stringify(cli), /contrate o diagn|o que você passa a ter|o que você vai sentir|o que você leva|o que vai mudar na sua empresa|mensalidade|preço do plano/i);
  });

  it('linha de aprendizado: dor em linguagem de ramo, só códigos, sem dado pessoal; histórico sugere prioridade', () => {
    const r = ler({ f3: '10 horas por semana; já tentei contratar um contador' });
    const res = resultado(r, CRITICAS);
    const l = linhaAprendizado(r, res, { candidatas: ['FIN-001', 'FIN-077'], coletaEm: '2026-12-24T15:00:00Z' });
    assert.equal(l.dorDeclaradaPadrao.startsWith('Restaurante / Food service: '), true);
    assert.ok(!l.dorDeclaradaPadrao.includes(r.f1), 'nunca a frase literal');
    assert.match(l.criticasConfirmadas, /^[A-Z]+-\d+(; [A-Z]+-\d+)*$/);
    assert.equal(l.criticasNaoConfirmadas, 'FIN-077');
    assert.equal(l.objecaoRecorrente, 'já tentou contratar alguém');
    assert.equal(l.resultado7Dias, 'não medido');
    assert.doesNotMatch(JSON.stringify({ ...l, faturamentoFaixa: '' }), /R\$|\d+ mil|Lia/, 'faturamento só em faixa');
    const linhas = Array.from({ length: 10 }, (_, i) => ({ ramo: 'Varejo', data: `2026-12-${String(10 + i).padStart(2, '0')}`, criticasConfirmadas: i < 9 ? 'FIN-001; COM-001' : 'COM-001', objecaoRecorrente: i < 3 ? 'falta de tempo' : '' }));
    const [h] = historicoPorRamo(linhas);
    assert.deepEqual(h.subirPrioridade.sort(), ['COM-001', 'FIN-001']);
    assert.deepEqual(h.perguntaFixa.sort(), ['COM-001', 'FIN-001']);
    assert.deepEqual(h.objecoes, [{ objecao: 'falta de tempo', vezes: 3 }]);
    assert.equal(historicoPorRamo(linhas.slice(0, 5))[0].perguntaFixa.length, 0, 'com poucas linhas, não propõe');
  });

  it('nome dos arquivos em minúsculas, sem acento nem pontuação', () => {
    assert.equal(nomeDeArquivo('Dinoni Floresta', '2026-12-24T15:00:00Z', 'cliente'), 'pre-diagnostico_dinoni-floresta_24-12-2026_cliente');
    assert.equal(nomeDeArquivo('Sorveteria Amândita!', '2026-12-24T15:00:00Z', 'consultor'), 'pre-diagnostico_sorveteria-amandita_24-12-2026_consultor');
  });
});
