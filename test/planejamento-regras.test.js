// Regras transversais do Planejamento, dos Planos em cascata e dos Conselhos (revisão geral):
// - RN-01: texto da IA (diagnóstico, plano geral), mesmo aprovado, não é fonte de número.
// - Quem vê números: uma regra só (podeVerNumeros: o dono, sempre; os demais, quem vê o financeiro).
// - Recorte por área nos planos e na fila de rascunhos, como em /api/tasks.
// - Para quem não vê números, valores nos títulos de objetivos, metas e ações viram "•••" e o alvo não sai.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { PERGUNTAS } from '../domain/diagnostico.js';
import { mascararNumeros, objetivoSemNumeros, temNumeroFinanceiro, conteudoFinanceiro, metaFinanceira, NUMERO_OCULTO } from '../domain/numeros.js';
import { AREAS_PENN } from '../shared/catalogoAreas.js';
import { abrirConselhosDevidos } from '../server/conselhos-auto.js';

const ANO = new Date().getUTCFullYear() + 1;
const resposta = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }], stop_reason: 'end_turn' });
const respostas = (extra = {}) => ({ ...Object.fromEntries(PERGUNTAS.filter((p) => p.obrigatoria).map((p) => [p.id, `Resposta para ${p.id}`])), ...extra });
const acao = (extra = {}) => ({ what: 'Fechar o caixa toda sexta', why: 'Controle frágil', where: 'Escritório', dueDate: `${ANO}-03-15`, responsibleId: 1, how: 'Conferir extrato', howMuch: 'a definir com o dono', level: 'importante', ...extra });
const DIAG = { resumo: 'Empresa com caixa apertado.', forcas: ['Cardápio'], fraquezas: ['Controle'], oportunidades: ['Bairro'], riscos: ['Custo fixo'], prioridades: ['Caixa'] };
// Datas e horas (createdAt etc.) não contam: tiradas antes de procurar valores.
const semDatas = (v) => JSON.stringify(v).replace(/\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?/g, '');
const NUMEROS = /R\$|12\.000|12000|8\.000|5\.000|3\.000|900|\b45\b|199|7%|7\.?800/;

describe('Ocultar números em textos (domínio)', () => {
  it('regra invertida: todo número sai, menos ano, data, hora e contagem ou percentual claramente não monetários', () => {
    const VAZAMENTOS = ['Cobrar 45 de entrega', 'Mensalidade de 199', 'Aluguel de 3,5', 'Comprar insumos por 700', 'Economizar 200 por mês', 'Receber 850 dos clientes atrasados', 'Cliente paga 35 no rodízio', 'Capital de giro: 600', 'Bonificação de 150', 'Estoque parado de 400 em mercadoria', 'Inadimplência de 7%', 'Taxa de 4,99% no cartão', 'Desconto de 15% no combo'];
    const MOEDA = ['Faturar 900 por dia', 'Custo de 800 no frete', 'Ticket médio de 45,90', 'Investir 450', 'Lucro de 12.5 por prato', 'Margem de 0,35', 'Gastar US$ 500', '500 dólares', '30 euros', 'Faturar 12.000 por mês', 'Faturar 1,2 mi', 'Vender 900 por dia', 'Crescer 37% ao ano'];
    for (const t of [...VAZAMENTOS, ...MOEDA]) {
      assert.doesNotMatch(mascararNumeros(t), /\d/, t);
      assert.ok(temNumeroFinanceiro(t), t);
    }
    for (const t of ['Vender 10 pizzas', 'Atender 30 mesas', 'Aumentar conversão em 10%', 'Entregas no prazo em 95%', 'Temos 37 clientes fiéis', 'Fechar o mês até o dia 5', 'Abrimos há 8 anos', 'Prazo 15/03/2027 às 18:30', 'Meta para 2027']) {
      assert.equal(mascararNumeros(t), t, t);
    }
    for (const t of ['Contratar 2 garçons', 'Abrir 3 novos pontos', 'Responder em até 2h', 'Reduzir faltas em 20%', 'Treinar 5 cozinheiros', 'Fazer 4 reuniões', 'Meta de 120 pedidos por dia']) {
      assert.equal(mascararNumeros(t), t, t);
    }
    assert.equal(mascararNumeros('Vender nove mil reais'), `Vender ${NUMERO_OCULTO} reais`, 'por extenso em texto sobre dinheiro');
    assert.equal(mascararNumeros('Contratar dois garçons'), 'Contratar dois garçons');
    // Contagem permitida some quando o texto ou o contexto fala de dinheiro.
    assert.equal(mascararNumeros('Atender 30 mesas', { contexto: 'Melhorar o caixa' }), `Atender ${NUMERO_OCULTO} mesas`);
    assert.ok(conteudoFinanceiro({ acoes: [{ what: 'Ligar 900 vezes', why: 'para subir o faturamento' }] }), 'contexto de outro campo do item');
    assert.ok(conteudoFinanceiro({ title: 'Melhorar o caixa', acoes: [{ what: 'Atender 30 mesas' }] }), 'contexto do objetivo');
    assert.ok(!conteudoFinanceiro({ acoes: [{ what: 'Aumentar a conversão em 10%', why: 'Clientela', dueDate: '2027-03-15', responsibleId: 3 }] }));
  });

  it('catálogo: indicador em dinheiro de qualquer área conta como financeiro', () => {
    const fin = AREAS_PENN.flatMap((a) => a.piso.filter((p) => metaFinanceira({ kpiArea: a.id, kpiId: p.id })).map((p) => `${a.id}.${p.id}`));
    assert.deepEqual(fin.sort(), ['comercial.ticketMedio', 'comercial.vendas', 'financeiro.custoFixo', 'financeiro.faturamento', 'financeiro.margemContribuicao', 'financeiro.pontoEquilibrio', 'financeiro.resultado', 'fiscal.cargaTributaria', 'marketing.custoPorLead', 'pessoas.gastoPessoal'].sort());
    assert.ok(AREAS_PENN.every((a) => a.piso.every((p) => ['brl', 'pct', 'qtd', 'vezes'].includes(p.unidade))), 'todo indicador tem unidade');
    assert.ok(conteudoFinanceiro({ objetivos: [{ title: 'Vender melhor', metas: [{ title: 'Ticket', kind: 'indicador', kpiArea: 'comercial', kpiId: 'ticketMedio', target: 45 }] }] }));
  });

  it('objetivo sem números: contexto do objetivo vale para metas e ações; alvo de indicador de outra área fica', () => {
    const caixa = objetivoSemNumeros({ title: 'Melhorar o caixa', why: 'Sobram 300 no mês', metas: [{ title: 'Reduzir 300', kind: 'tarefas' }, { title: 'Custo fixo até 500', kind: 'indicador', kpiArea: 'financeiro', target: 500, baseline: 100 }], acoes: [{ what: 'Renegociar 300', why: 'x', how: 'y', howMuch: '300' }] });
    assert.deepEqual([caixa.why, caixa.metas[0].title, caixa.acoes[0].what, caixa.acoes[0].howMuch], [`Sobram ${NUMERO_OCULTO} no mês`, `Reduzir ${NUMERO_OCULTO}`, `Renegociar ${NUMERO_OCULTO}`, NUMERO_OCULTO]);
    assert.deepEqual([caixa.metas[1].title, caixa.metas[1].target, caixa.metas[1].baseline, caixa.metas[1].alvoOculto], [`Custo fixo até ${NUMERO_OCULTO}`, null, null, true]);
    const vendas = objetivoSemNumeros({ title: 'Vender melhor', why: 'Clientela', metas: [{ title: 'Aumentar a conversão em 10%', kind: 'indicador', kpiArea: 'comercial', target: 10 }], acoes: [{ what: 'Ligar para 20 clientes', howMuch: 'a definir' }] });
    assert.deepEqual([vendas.metas[0].title, vendas.metas[0].target, vendas.metas[0].alvoOculto], ['Aumentar a conversão em 10%', 10, undefined]);
    assert.equal(vendas.acoes[0].what, 'Ligar para 20 clientes');
  });
});

describe('Planejamento, planos e conselhos: regras transversais (API)', () => {
  let P, dono, sup, resp, outra, donoId, orgId, geralId, setorAberto, setorAprovado, fiscal, objComercial;
  const matriz = (m) => P.db.run('UPDATE organizations SET permissions = $1 WHERE id = $2', [m ? JSON.stringify(m) : null, orgId]);

  before(async () => {
    P = await startPlatform();
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Dona', company: 'Cantina Regras', email: 'dona@regras.com', password: 'senhaforte1' });
    outra = P.client();
    await outra.post('/api/auth/signup', { name: 'Outro', company: 'Outra Regras', email: 'outro@regras.com', password: 'senhaforte1' });
    await dono.post('/api/team/invites', { email: 'sup@regras.com', role: 'superior' });
    await dono.post('/api/team/invites', { email: 'resp@regras.com', role: 'responsavel' });
    await P.drainJobs();
    sup = P.client();
    await sup.post(`/api/invites/${P.lastLink('sup@regras.com', '/convite')}/accept`, { name: 'Sup', password: 'senhaforte1' });
    resp = P.client();
    await resp.post(`/api/invites/${P.lastLink('resp@regras.com', '/convite')}/accept`, { name: 'Resp', password: 'senhaforte1' });
    const pessoas = (await dono.get('/api/people')).body.people;
    donoId = pessoas.find((p) => p.name === 'Dona').id;
    const respId = pessoas.find((p) => p.name === 'Resp').id;
    orgId = (await P.db.get("SELECT org_id FROM users WHERE email = 'dona@regras.com'")).org_id;
    await P.db.run("UPDATE users SET area = 'comercial' WHERE id = $1 AND org_id = $2", [respId, orgId]);

    // Dados do financeiro aprovados (out e nov/2026), para o Conselho Fiscal.
    const CSV = (fat, fixo, mes) => ['data;conta;centro_custo;valor;descricao', `${mes}-03;3.1;Loja;${fat};Vendas`, `${mes}-05;4.1;Loja;4.000,00;Mercadoria`, `${mes}-10;5.1;Adm;${fixo};Aluguel`].join('\n');
    const src = (await dono.post('/api/data-sources', { name: 'Planilha', port: 'planilha' })).body.source;
    await dono.put('/api/account-map', { map: [{ account: '3.1', category: 'faturamento' }, { account: '4.1', category: 'cmv' }, { account: '5.1', category: 'custo_fixo' }] });
    await dono.post(`/api/data-sources/${src.id}/approve`);
    for (const [mes, fat, fixo] of [['2026-10', '10.000,00', '3.000,00'], ['2026-11', '8.000,00', '5.000,00']]) {
      const up = await dono.post(`/api/data-sources/${src.id}/loads`, { period: mes, fileName: `${mes}.csv`, content: CSV(fat, fixo, mes), declaredTotal: '17.000,00' });
      assert.equal((await dono.post(`/api/data-loads/${up.body.load.id}/approve`)).status, 200);
    }

    // Diagnóstico → planejamento (meta com o alvo que o dono escreveu) → plano geral → plano do Financeiro.
    await dono.put('/api/planejamento/diagnostico/respostas', { respostas: respostas({ umAno: 'Faturar 12.000 por mês. Faturar 900 por dia a mais. Gasto com pessoal de 7.800.', oQueFaz: 'Cobrar 45 de entrega, mensalidade de 199 e reduzir a inadimplência de 7%' }) });
    P.fakes.claude.queue.push(resposta(DIAG));
    const d = await dono.post('/api/planejamento/diagnostico/gerar');
    assert.equal((await dono.post(`/api/drafts/${d.body.draft.id}/approve`)).status, 200);
    const PLANO = { missao: 'Alimentar bem', visao: 'Referência no bairro', valores: [], objetivos: [{ title: 'Organizar o caixa', why: 'Controle frágil', start: `${ANO}-01-01`, end: `${ANO}-12-31`, metas: [{ title: 'Faturar 12.000 por mês', kind: 'indicador', kpiArea: 'financeiro', kpiId: 'faturamento', target: 12000, direction: 'subir' }, { title: 'Faturar 900 por dia a mais', kind: 'tarefas' }, { title: 'Fechar o mês até o dia 5', kind: 'tarefas' }] }] };
    P.fakes.claude.queue.push(resposta(PLANO));
    const p = await dono.post('/api/planejamento/estrategia/gerar');
    const pa = await dono.post(`/api/drafts/${p.body.draft.id}/approve`);
    assert.equal(pa.status, 200, JSON.stringify(pa.body));
    const [objEmp] = pa.body.draft.result.objetivos;
    const [, , metaTar] = pa.body.draft.result.metas;
    P.fakes.claude.queue.push(resposta({ resumo: 'Caixa primeiro.', prioridades: ['Caixa'], acoes: [acao({ objetivoId: objEmp, metaId: metaTar, responsibleId: donoId, what: 'Faturar 900 por dia a mais no balcão' })] }));
    const g = await dono.post('/api/planos/geral/gerar');
    geralId = g.body.draft.id;
    assert.equal((await dono.post(`/api/drafts/${geralId}/approve`)).status, 200);
    const setor = () => resposta({ resumo: 'Setor organiza.', objetivos: [{ parentId: objEmp, title: 'Conciliar caixa', why: 'Base', start: `${ANO}-01-01`, end: `${ANO}-06-30`, metas: [{ title: 'Conciliação semanal', kind: 'tarefas' }], acoes: [acao({ metaIndice: 0, responsibleId: donoId, what: 'Conciliar o extrato do Financeiro' })] }] });
    P.fakes.claude.queue.push(setor());
    const s = await dono.post('/api/planos/setores/financeiro/gerar');
    setorAprovado = s.body.draft.id;
    assert.equal((await dono.post(`/api/drafts/${setorAprovado}/approve`)).status, 200);
    P.fakes.claude.queue.push(setor());
    setorAberto = (await dono.post('/api/planos/setores/financeiro/gerar')).body.draft.id;

    // Objetivo do Comercial com meta de conversão (percentual de outra área: visível para quem vê o Comercial).
    const oc = await dono.post('/api/estrategia/objetivos', { area: 'comercial', parentId: objEmp, title: 'Vender melhor', why: 'Clientela', start: `${ANO}-01-01`, end: `${ANO}-06-30` });
    assert.equal(oc.status, 201, JSON.stringify(oc.body));
    objComercial = oc.body.id;
    assert.equal((await dono.post(`/api/estrategia/objetivos/${objComercial}/metas`, { title: 'Aumentar a conversão em 10%', kind: 'indicador', kpiArea: 'comercial', kpiId: 'conversao', target: 10 })).status, 201);
    // Indicadores em dinheiro fora do Financeiro (catálogo: unidade 'brl'): alvo oculto para quem não vê números.
    assert.equal((await dono.post(`/api/estrategia/objetivos/${objComercial}/metas`, { title: 'Subir o ticket médio', kind: 'indicador', kpiArea: 'comercial', kpiId: 'ticketMedio', target: 45 })).status, 201);
    const op = await dono.post('/api/estrategia/objetivos', { area: 'pessoas', parentId: objEmp, title: 'Cuidar da equipe', why: 'Rotatividade', start: `${ANO}-01-01`, end: `${ANO}-06-30` });
    assert.equal((await dono.post(`/api/estrategia/objetivos/${op.body.id}/metas`, { title: 'Gasto com pessoal sob controle', kind: 'indicador', kpiArea: 'pessoas', kpiId: 'gastoPessoal', target: 7800, direction: 'descer' })).status, 201);

    // Conselho Fiscal de nov/2026 com uma recomendação (porquê com números).
    await abrirConselhosDevidos('2026-12-01');
    fiscal = (await dono.get('/api/councils?kind=fiscal')).body.councils[0];
    P.fakes.claude.queue.push(resposta([{ texto: 'Rever o custo fixo', porque: 'Custo fixo subiu de 3.000 para 5.000' }]));
    assert.equal((await dono.post(`/api/councils/${fiscal.id}/recommendations`)).status, 200);
  });
  after(async () => {
    await P.stop();
  });

  it('RN-01: número que só está no diagnóstico da IA (mesmo aprovado) não vale no planejamento', async () => {
    const d3 = P.client();
    await d3.post('/api/auth/signup', { name: 'Dona Três', company: 'Cantina 37', email: 'dona@c37.com', password: 'senhaforte1' });
    await d3.put('/api/planejamento/diagnostico/respostas', { respostas: respostas() });
    P.fakes.claude.queue.push(resposta({ ...DIAG, resumo: 'Temos 37 clientes fiéis.' }));
    const d = await d3.post('/api/planejamento/diagnostico/gerar');
    assert.equal(d.status, 201, 'contagem pequena no diagnóstico passa (não é valor conferido)');
    assert.equal((await d3.post(`/api/drafts/${d.body.draft.id}/approve`)).status, 200);
    const P37 = { missao: 'M', visao: 'V', valores: [], objetivos: [{ title: 'Crescer 37% ao ano', why: 'Margem de R$ 37 por prato', start: `${ANO}-01-01`, end: `${ANO}-12-31`, metas: [{ title: 'Vender mais', kind: 'tarefas' }] }] };
    P.fakes.claude.queue.push(resposta(P37), resposta(P37));
    const p = await d3.post('/api/planejamento/estrategia/gerar');
    assert.equal(p.status, 422, JSON.stringify(p.body));
    assert.match(p.body.error, /37/);
    assert.equal((await P.db.get("SELECT COUNT(*)::int AS n FROM ai_drafts d JOIN organizations o ON o.id = d.org_id WHERE o.name = 'Cantina 37' AND d.kind = 'planejamento'")).n, 0, 'nada gravado');
    // Com o número escrito pelo dono (fonte humana), a mesma proposta passa.
    await d3.put('/api/planejamento/diagnostico/respostas', { respostas: respostas({ umAno: 'Crescer 37% ao ano, com margem de R$ 37 por prato.' }) });
    P.fakes.claude.queue.push(resposta(P37));
    assert.equal((await d3.post('/api/planejamento/estrategia/gerar')).status, 201);
  });

  it('uma regra para números, a da matriz: dono sem "financeiro" não vê nem decide o Fiscal; superior sem "financeiro" não vê número em rota nenhuma', async () => {
    const c0 = (await dono.get(`/api/councils/${fiscal.id}`)).body.council;
    await matriz({ superior: ['conversar', 'aprovar', 'tarefas', 'conselho', 'planejamento'], responsavel: [], colaborador: [] });
    try {
      const me = (await dono.get('/api/auth/me')).body.user;
      assert.ok(!me.permissions.includes('financeiro'));
      const MSG = /seu perfil não tem acesso ao financeiro \(a EC11 define isso\)\. Peça à EC11 para liberar\./;
      const c = (await dono.get(`/api/councils/${fiscal.id}`)).body.council;
      assert.equal(c.numbers.status, 'sem_acesso', 'a matriz vale também para o dono');
      assert.deepEqual(c.recommendations, []);
      const dec = await dono.post(`/api/councils/${fiscal.id}/recommendations/${c0.recommendations[0].id}/decide`, { aceitar: true });
      assert.equal(dec.status, 403);
      assert.match(dec.body.error, MSG);
      const pedir = await dono.post(`/api/councils/${fiscal.id}/recommendations`);
      assert.equal(pedir.status, 403);
      assert.match(pedir.body.error, MSG);
      const levar = await dono.post(`/api/councils/${fiscal.id}/recommendations/${c0.recommendations[0].id}/levar-ao-plano`, { where: 'Loja', how: 'x', dueDate: `${ANO}-02-10`, responsibleId: donoId });
      assert.equal(levar.status, 403);
      assert.match(levar.body.error, MSG);
      // Planejamento com metas de ticket médio (45) e gasto com pessoal (7.800): oculto e sem aprovação.
      const PM = { missao: 'M', visao: 'V', valores: [], objetivos: [{ title: 'Vender melhor', why: 'Clientela', start: `${ANO}-01-01`, end: `${ANO}-12-31`, metas: [{ title: 'Subir o ticket médio', kind: 'indicador', kpiArea: 'comercial', kpiId: 'ticketMedio', target: 45, direction: 'subir' }, { title: 'Gasto com pessoal sob controle', kind: 'indicador', kpiArea: 'pessoas', kpiId: 'gastoPessoal', target: 7800, direction: 'descer' }] }] };
      P.fakes.claude.queue.push(resposta(PM));
      const pm = await dono.post('/api/planejamento/estrategia/gerar');
      assert.equal(pm.status, 201, JSON.stringify(pm.body));
      assert.equal(pm.body.draft.oculto, true);
      assert.equal((await sup.get(`/api/drafts/${pm.body.draft.id}`)).body.draft.content, null);
      assert.equal((await dono.post(`/api/drafts/${pm.body.draft.id}/approve`)).status, 403);
      for (const cli of [dono, sup]) {
        const metas = (await cli.get('/api/estrategia')).body.objetivos.flatMap((o) => o.metas);
        for (const id of ['ticketMedio', 'gastoPessoal']) {
          const m = metas.find((x) => x.kpiId === id);
          if (m) assert.deepEqual([m.target, m.baseline, m.alvoOculto], [null, null, true], id);
        }
      }
      const md = (await dono.get('/api/estrategia')).body.objetivos.flatMap((o) => o.metas);
      assert.ok(md.some((x) => x.kpiId === 'ticketMedio') && md.some((x) => x.kpiId === 'gastoPessoal'), 'o dono alcança as duas áreas');
      // Rascunho com dinheiro: oculto e sem aprovação, com a mensagem da matriz.
      P.fakes.claude.queue.push(resposta({ resumo: 'Caixa.', prioridades: ['Caixa'], acoes: [acao({ objetivoId: (await P.db.get("SELECT id FROM objectives WHERE org_id = $1 AND area IS NULL AND status = 'ativo' ORDER BY id LIMIT 1", [orgId])).id, responsibleId: donoId, what: 'Faturar 900 por dia a mais no balcão' })] }));
      const n = P.fakes.claude.requests.length;
      const g = await dono.post('/api/planos/geral/gerar');
      assert.equal(g.status, 201, JSON.stringify(g.body));
      assert.equal(g.body.draft.oculto, true);
      assert.doesNotMatch(JSON.stringify(P.fakes.claude.requests.slice(n)), /8\.000|8000|"financeiro":\{/, 'quem pede sem ver não manda dados do financeiro ao modelo');
      const ap = await dono.post(`/api/drafts/${g.body.draft.id}/approve`);
      assert.equal(ap.status, 403);
      assert.match(ap.body.error, MSG);
      // O dono é o autor das respostas: vê as próprias. O superior não vê nenhuma com número.
      const pDono = (await dono.get('/api/planejamento')).body;
      assert.equal(pDono.respostas.oQueFaz, 'Cobrar 45 de entrega, mensalidade de 199 e reduzir a inadimplência de 7%');
      assert.doesNotMatch(semDatas({ ...pDono, respostas: null, questionario: null }), NUMEROS);
      const pSup = (await sup.get('/api/planejamento')).body;
      assert.equal(pSup.respostas.oQueFaz, undefined);
      assert.doesNotMatch(semDatas(pSup), NUMEROS);
      for (const cli of [dono, sup]) {
        for (const r of ['/api/drafts', `/api/drafts/${geralId}`, '/api/planos', '/api/estrategia', `/api/councils/${fiscal.id}`, '/api/councils?kind=fiscal', `/api/councils/${fiscal.id}/minutes`]) {
          const res = await cli.get(r);
          assert.equal(res.status, 200, r);
          assert.doesNotMatch(semDatas(res.body), NUMEROS, `sem financeiro viu número em ${r}`);
        }
      }
      assert.equal((await sup.get('/api/planejamento')).body.respostas.umAno, undefined);
      await dono.post(`/api/drafts/${g.body.draft.id}/reject`, { reason: 'Teste' });
      await dono.post(`/api/drafts/${pm.body.draft.id}/reject`, { reason: 'Teste' });
    } finally {
      await matriz(null);
    }
    // Com a matriz padrão, o dono volta a ver e decidir.
    const dec = await dono.post(`/api/councils/${fiscal.id}/recommendations/${c0.recommendations[0].id}/decide`, { aceitar: true });
    assert.equal(dec.status, 200, JSON.stringify(dec.body));
    assert.match(dec.body.council.decisions.find((x) => x.recomendacaoId).why, /3\.000/);
  });

  it('recorte por área: responsável do Comercial não vê ações nem rascunhos do setor Financeiro', async () => {
    await matriz({ superior: ['conversar', 'aprovar', 'tarefas', 'financeiro', 'conselho', 'planejamento'], responsavel: ['conversar', 'tarefas', 'planejamento'], colaborador: [] });
    try {
      assert.deepEqual((await resp.get('/api/tasks')).body.tasks, []);
      const pl = (await resp.get('/api/planos')).body;
      for (const s of pl.setores) {
        if (s.id === 'comercial') continue;
        assert.equal(s.aprovado, null, `rascunho aprovado de ${s.id}`);
        assert.equal(s.aberto, null, `rascunho aberto de ${s.id}`);
        assert.deepEqual(s.objetivos.flatMap((o) => o.acoes), [], `ações de ${s.id}`);
      }
      assert.ok(pl.setores.every((s) => ['comercial', 'financeiro', 'marketing', 'estoque'].includes(s.id)), 'só os setores que a área alcança');
      assert.deepEqual(pl.geral.objetivos.flatMap((o) => o.acoes), [], 'ação do plano geral de outra pessoa e área');
      const ds = (await resp.get('/api/drafts')).body.drafts;
      assert.ok(!ds.some((x) => x.kind === 'plano_setor'), JSON.stringify(ds.map((x) => [x.kind, x.area])));
      assert.equal((await resp.get(`/api/drafts/${setorAberto}`)).status, 404);
      assert.equal((await resp.get(`/api/drafts/${setorAprovado}`)).status, 404);
      assert.equal((await resp.get('/api/planejamento')).body.rascunhosAbertos.plano_setor, undefined);
      // O dono vê tudo.
      const pd = (await dono.get('/api/planos')).body;
      const fin = pd.setores.find((s) => s.id === 'financeiro');
      assert.ok(fin.aberto && fin.aprovado && fin.objetivos.flatMap((o) => o.acoes).length > 0);
      assert.ok((await dono.get('/api/drafts')).body.drafts.some((x) => x.kind === 'plano_setor'));
      assert.equal((await dono.get('/api/planejamento')).body.rascunhosAbertos.plano_setor, 1);
    } finally {
      await matriz(null);
    }
  });

  it('quem não vê números recebe títulos sem valores e metas sem alvo (planos e estratégia)', async () => {
    await matriz({ superior: ['conversar', 'aprovar', 'tarefas', 'financeiro', 'conselho', 'planejamento'], responsavel: ['conversar', 'tarefas', 'planejamento'], colaborador: [] });
    try {
      const metaDe = (objs) => objs.flatMap((o) => o.metas).find((m) => m.kind === 'indicador');
      const plR = await resp.get('/api/planos');
      const mR = metaDe(plR.body.geral.objetivos);
      assert.deepEqual([mR.title, mR.target, mR.alvoOculto], [`Faturar ${NUMERO_OCULTO} por mês`, null, true]);
      assert.doesNotMatch(semDatas(plR.body), NUMEROS);
      const eR = metaDe((await resp.get('/api/estrategia')).body.objetivos);
      assert.deepEqual([eR.title, eR.target, eR.alvoOculto], [`Faturar ${NUMERO_OCULTO} por mês`, null, true]);
      // Ticket médio é dinheiro (catálogo): o responsável do Comercial não vê o alvo, nem em /api/planos nem na Estratégia.
      for (const objs of [plR.body.setores.find((x) => x.id === 'comercial').objetivos, (await resp.get('/api/estrategia')).body.objetivos]) {
        const t = objs.find((o) => o.id === objComercial).metas.find((m) => m.kpiId === 'ticketMedio');
        assert.deepEqual([t.target, t.alvoOculto], [null, true]);
      }
      // Meta de outra área (Comercial): percentual e alvo continuam para quem vê o Comercial.
      const conv = (objs) => objs.find((o) => o.id === objComercial).metas.find((m) => m.kpiId === 'conversao');
      for (const objs of [plR.body.setores.find((x) => x.id === 'comercial').objetivos, (await resp.get('/api/estrategia')).body.objetivos]) {
        const c = conv(objs);
        assert.deepEqual([c.title, c.target, c.alvoOculto], ['Aumentar a conversão em 10%', 10, undefined]);
      }
      // Quem vê números (o dono) recebe tudo.
      const mD = metaDe((await dono.get('/api/planos')).body.geral.objetivos);
      assert.deepEqual([mD.title, mD.target], ['Faturar 12.000 por mês', 12000]);
      const eD = metaDe((await dono.get('/api/estrategia')).body.objetivos);
      assert.deepEqual([eD.title, eD.target], ['Faturar 12.000 por mês', 12000]);
    } finally {
      await matriz(null);
    }
  });

  it('isolamento: a outra empresa não vê planos nem rascunhos', async () => {
    assert.equal((await outra.get(`/api/drafts/${setorAberto}`)).status, 404);
    assert.deepEqual((await outra.get('/api/drafts')).body.drafts, []);
    assert.deepEqual((await outra.get('/api/planos')).body.geral.objetivos, []);
  });
});
