// Governança: três conselhos. Fiscal (mês fechado, consolidação), Consultivo Menor (mensal, SWOT obrigatória) e
// Consultivo Maior (trimestral, PESTAL obrigatória). Abertura automática idempotente; recomendações da IA nascem
// rascunho e só o dono aceita ou recusa (com motivo); RN-01 descarta recomendação com número inventado.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import {
  tipoConselho,
  periodoDoConselho,
  rotuloPeriodo,
  conselhosDevidos,
  mesesDoPeriodo,
  checarAnalise,
  limparAnalise,
  consolidarFiscal,
  lerRecomendacoes,
  decidirRecomendacao,
  fontesParaRecomendar,
  mesEmBrasilia,
  diaEmBrasilia,
  mesFechadoEmBrasilia,
  ConselhoError,
} from '../domain/conselho.js';
import { numerosSemOrigem } from '../domain/numeros.js';

const PRAZO = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
const SWOT_OK = { forcas: 'Marca', fraquezas: 'Caixa curto', oportunidades: 'Delivery', ameacas: 'Concorrente novo' };
const PESTEL_OK = { politico: 'Eleição', economico: 'Juros altos', social: 'Bairro cresce', tecnologico: 'Apps', ambiental: 'não se aplica', legal: 'Nova NR' };
const leitura = (kpis) => ({ status: 'ok', kpis: Object.fromEntries(Object.entries(kpis).map(([k, v]) => [k, { valor: v, formula: k }])) });

describe('Conselhos (regras)', () => {
  it('tipos, alias antigo e períodos', () => {
    assert.equal(tipoConselho('consultivo'), 'consultivo_maior');
    assert.equal(tipoConselho('x'), 'fiscal');
    assert.equal(periodoDoConselho('consultivo_maior', '2026-11'), '2026-10');
    assert.equal(periodoDoConselho('consultivo_menor', '2026-11'), '2026-11');
    assert.equal(rotuloPeriodo('consultivo_maior', '2026-10'), '4º trimestre de 2026');
    assert.equal(rotuloPeriodo('fiscal', '2026-10'), '2026-10');
    assert.deepEqual(mesesDoPeriodo('consultivo_maior', '2027-02'), ['2027-01', '2027-02', '2027-03']);
    assert.deepEqual(conselhosDevidos('2027-01-03'), [
      { kind: 'fiscal', month: '2026-12' },
      { kind: 'consultivo_menor', month: '2027-01' },
      { kind: 'consultivo_maior', month: '2027-01' },
    ]);
    assert.equal(conselhosDevidos('2026-05-20')[2].month, '2026-04');
    assert.throws(() => periodoDoConselho('fiscal', '2026-13'), ConselhoError);
  });

  it('fuso de Brasília: dia 1 às 01h UTC ainda é o último dia do mês anterior', () => {
    const virada = new Date('2026-12-01T01:00:00Z');
    assert.equal(diaEmBrasilia(virada), '2026-11-30');
    assert.equal(mesEmBrasilia(virada), '2026-11');
    assert.equal(mesFechadoEmBrasilia(virada), '2026-10');
    assert.equal(mesEmBrasilia(new Date('2026-12-01T03:00:00Z')), '2026-12');
    assert.equal(mesFechadoEmBrasilia(new Date('2027-01-01T02:59:00Z')), '2026-11');
  });

  it('RN-01 das recomendações: a instrução, o mês e o período não viram origem de número', () => {
    const dados = { conselho: 'Conselho Fiscal', mes: '2026-11', resultados: [{ indicador: 'Faturamento', valor: 8000, mesAnterior: '2026-10', valorAnterior: 10000, variacaoPercentual: -20 }], desviosContraMetas: [{ meta: 'Faturar', alvo: 9000, valor: 8000, diferenca: -1000 }], alertas: ['Resultado negativo em 2026-11'], discussao: '' };
    const fontes = fontesParaRecomendar(dados);
    const sistema = 'proponha de 3 a 6 recomendações';
    const texto = JSON.stringify([
      { texto: 'Cortar 6% do CMV', porque: 'Margem apertada' },
      { texto: 'Reduzir 11% o custo fixo', porque: 'Resultado negativo' },
      { texto: 'Rever o preço', porque: 'Faturamento caiu 20%, de R$ 10.000 para R$ 8.000' },
      { texto: 'Guardar R$ 3 por venda', porque: 'Reserva' },
    ]);
    const r = lerRecomendacoes(texto, { fontes, numerosSemOrigem });
    assert.deepEqual(r.recomendacoes.map((x) => x.texto), ['Rever o preço']);
    assert.equal(r.barradas, 3);
    // Com a brecha antiga (instrução e mês como fonte), "6%", "11%" e "R$ 3" passariam.
    assert.equal(lerRecomendacoes(texto, { fontes: [sistema, JSON.stringify(dados)], numerosSemOrigem }).barradas, 0);
    // Consultivos: o texto escrito pelas pessoas vale como fonte; o rótulo do período, não.
    const fc = fontesParaRecomendar({ periodo: '4º trimestre de 2026', swot: { forcas: 'Ticket médio de R$ 45' }, pestal: {}, pauta: '', discussao: 'Juros a 15%' });
    const rc = lerRecomendacoes(JSON.stringify([{ texto: 'Subir o ticket de R$ 45', porque: 'Juros a 15%' }, { texto: 'Crescer 4%', porque: 'Plano' }]), { fontes: fc, numerosSemOrigem });
    assert.deepEqual(rc.recomendacoes.map((x) => x.texto), ['Subir o ticket de R$ 45']);
  });

  it('trava: Menor exige SWOT completa; Maior exige PESTAL completa; Fiscal não exige análise', () => {
    assert.throws(() => checarAnalise('consultivo_menor', { swot: { forcas: 'x' } }), /SWOT completa. Falta: Fraquezas, Oportunidades, Ameaças/);
    assert.doesNotThrow(() => checarAnalise('consultivo_menor', { swot: SWOT_OK }));
    assert.throws(() => checarAnalise('consultivo_maior', { swot: SWOT_OK, pestel: { ...PESTEL_OK, legal: '  ' } }), /PESTAL completa. Falta: Legal/);
    assert.doesNotThrow(() => checarAnalise('consultivo', { pestel: PESTEL_OK }));
    assert.doesNotThrow(() => checarAnalise('fiscal', {}));
    assert.deepEqual(Object.keys(limparAnalise({ swot: SWOT_OK, pestel: PESTEL_OK }, 'consultivo_menor')), ['swot']);
  });

  it('consolidação do Fiscal: comparação com o mês anterior, desvios contra metas e alertas', () => {
    const atual = leitura({ faturamento: 8000, cmv: 4000, custoFixo: 5000, margemContribuicao: 4000, pontoEquilibrio: 10000, resultado: -1000 });
    const anterior = leitura({ faturamento: 10000, cmv: 4000, custoFixo: 3000, margemContribuicao: 6000, pontoEquilibrio: 5000, resultado: 3000 });
    const metas = [
      { id: 1, title: 'Faturar 9 mil', kpiId: 'faturamento', target: 9000, direction: 'subir' },
      { id: 2, title: 'Custo fixo até 5.200', kpiId: 'custoFixo', target: 5200, direction: 'descer' },
      { id: 3, title: 'Faturar 8.500', kpiId: 'faturamento', target: 8500, direction: 'subir' },
    ];
    const c = consolidarFiscal({ mes: '2026-11', atual, anterior, metas });
    const fat = c.resultados.find((r) => r.id === 'faturamento');
    assert.equal(fat.variacao, -20);
    assert.equal(fat.mesAnterior, '2026-10');
    assert.equal(fat.piorou, true);
    assert.deepEqual(c.desvios.map((d) => d.tom), ['danger', 'ok', 'warn']);
    assert.equal(c.desvios[0].diferenca, -1000);
    const textos = c.alertas.map((a) => a.texto).join('\n');
    assert.match(textos, /Resultado negativo em 2026-11/);
    assert.match(textos, /abaixo do ponto de equilíbrio/);
    assert.match(textos, /Faturamento caiu 20% de 2026-10 para 2026-11/);
    assert.match(textos, /Meta "Faturar 9 mil" fora do alvo/);
    assert.doesNotMatch(textos, /Custo fixo até/);

    const sem = consolidarFiscal({ mes: '2026-11', atual, anterior: { status: 'sem_carga' } });
    assert.equal(sem.resultados[0].variacao, null);
    assert.match(sem.alertas.at(-1).texto, /Sem leitura aprovada de 2026-10/);
    assert.equal(consolidarFiscal({ mes: '2026-11', atual: { status: 'sem_fonte' } }).status, 'sem_fonte');
  });

  it('recomendações: lê o JSON do modelo, descarta número sem origem (RN-01) e decisão exige motivo para recusar', () => {
    const texto = '```json\n[{"texto":"Rever o preço","porque":"Faturamento de R$ 8.000 ficou abaixo do ponto de equilíbrio"},{"texto":"Abrir filial","porque":"Pode faturar R$ 50.000"},{"texto":"","porque":"vazio"}]\n```';
    const r = lerRecomendacoes(texto, { fontes: ['{"faturamento":8000}'], numerosSemOrigem });
    assert.equal(r.recomendacoes.length, 1);
    assert.equal(r.recomendacoes[0].texto, 'Rever o preço');
    assert.equal(r.barradas, 1);
    assert.throws(() => lerRecomendacoes('não sei'), ConselhoError);
    const rec = { id: 1, texto: 'x', porque: 'y', status: 'rascunho' };
    assert.throws(() => decidirRecomendacao(rec, { aceitar: false }), /por que/);
    assert.equal(decidirRecomendacao(rec, { aceitar: false, motivo: 'Já fazemos' }).status, 'recusada');
    assert.equal(decidirRecomendacao(rec, { aceitar: true }).status, 'aceita');
    assert.throws(() => decidirRecomendacao({ ...rec, status: 'aceita' }, { aceitar: true }), /já foi decidida/);
  });
});

describe('Conselhos (API)', () => {
  let P;
  let dono;
  let outra;
  let superior;
  let donoId;
  before(async () => {
    P = await startPlatform();
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Dona', company: 'Cantina Tres', email: 'dona@tres.com', password: 'senhaforte1' });
    outra = P.client();
    await outra.post('/api/auth/signup', { name: 'Outro', company: 'Outra Empresa', email: 'outro@outra.com', password: 'senhaforte1' });
    await dono.post('/api/team/invites', { email: 'sup@tres.com', role: 'superior' });
    await P.drainJobs();
    superior = P.client();
    await superior.post(`/api/invites/${P.lastLink('sup@tres.com', '/convite')}/accept`, { name: 'Sup', password: 'senhaforte1' });
    donoId = (await dono.get('/api/people')).body.people.find((p) => p.name === 'Dona').id;
  });
  after(async () => {
    await P.stop();
  });

  const CSV = (fat, cmv, fixo, mes) => ['data;conta;centro_custo;valor;descricao', `${mes}-03;3.1;Loja;${fat};Vendas`, `${mes}-05;4.1;Loja;${cmv};Mercadoria`, `${mes}-10;5.1;Adm;${fixo};Aluguel`].join('\n');

  it('três tipos separados: Maior guarda o trimestre, alias antigo, um por período, Fiscal só mês fechado', async () => {
    const menor = await dono.post('/api/councils', { month: '2026-11', kind: 'consultivo_menor' });
    assert.equal(menor.status, 201);
    assert.equal(menor.body.council.label, 'Conselho Consultivo Menor');
    const maior = await dono.post('/api/councils', { month: '2026-11', kind: 'consultivo_maior' });
    assert.equal(maior.status, 201);
    assert.equal(maior.body.council.month, '2026-10');
    assert.equal(maior.body.council.periodLabel, '4º trimestre de 2026');
    assert.equal((await dono.post('/api/councils', { month: '2026-12', kind: 'consultivo' })).status, 400, 'mesmo trimestre pelo nome antigo');
    assert.equal((await dono.get('/api/councils?kind=consultivo')).body.councils.length, 1, 'alias lista o Maior');
    assert.equal((await dono.get('/api/councils?kind=consultivo_menor')).body.councils.length, 1);
    assert.equal((await dono.get('/api/councils')).body.councils.length, 0, 'Fiscal à parte');
    const futuro = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 7);
    assert.equal((await dono.post('/api/councils', { month: futuro })).status, 400, 'Fiscal olha mês fechado');
    assert.deepEqual((await outra.get('/api/councils?kind=consultivo_menor')).body.councils, [], 'isolamento');
    assert.equal((await outra.get(`/api/councils/${menor.body.council.id}`)).status, 404);
  });

  it('Menor não fecha sem SWOT; Maior não fecha sem PESTAL; com a análise completa, fecham', async () => {
    const menor = (await dono.get('/api/councils?kind=consultivo_menor')).body.councils[0];
    const dec = [{ what: 'Testar delivery', why: 'Oportunidade', responsibleId: donoId, dueDate: PRAZO }];
    await dono.put(`/api/councils/${menor.id}`, { participants: ['Dona'], decisions: dec, analysis: { swot: { forcas: 'Marca' }, pestel: PESTEL_OK } });
    const r1 = await dono.post(`/api/councils/${menor.id}/close`);
    assert.equal(r1.status, 400);
    assert.match(r1.body.error, /SWOT completa/);
    const guardado = (await dono.get(`/api/councils/${menor.id}`)).body.council;
    assert.equal(guardado.analysis.pestel, undefined, 'Menor guarda só a SWOT');
    await dono.put(`/api/councils/${menor.id}`, { participants: ['Dona'], decisions: dec, analysis: { swot: SWOT_OK } });
    assert.equal((await dono.post(`/api/councils/${menor.id}/close`)).status, 200);

    const maior = (await dono.get('/api/councils?kind=consultivo_maior')).body.councils[0];
    await dono.put(`/api/councils/${maior.id}`, { participants: ['Dona'], decisions: dec, analysis: { swot: SWOT_OK, pestel: { politico: 'x' } } });
    const r2 = await dono.post(`/api/councils/${maior.id}/close`);
    assert.equal(r2.status, 400);
    assert.match(r2.body.error, /PESTAL completa/);
    await dono.put(`/api/councils/${maior.id}`, { participants: ['Dona'], decisions: dec, analysis: { pestel: PESTEL_OK } });
    assert.equal((await dono.post(`/api/councils/${maior.id}/close`)).status, 200);
    const ata = (await dono.get(`/api/councils/${maior.id}/minutes`)).body.text;
    assert.match(ata, /Conselho Consultivo Maior · Cantina Tres · 4º trimestre de 2026/);
    assert.match(ata, /PESTAL:\n- Político: Eleição/);
  });

  it('Fiscal: consolidação com mês anterior, desvio contra a meta e alertas; escondida de quem não vê o financeiro', async () => {
    const src = (await dono.post('/api/data-sources', { name: 'Planilha', port: 'planilha' })).body.source;
    await dono.put('/api/account-map', { map: [{ account: '3.1', category: 'faturamento' }, { account: '4.1', category: 'cmv' }, { account: '5.1', category: 'custo_fixo' }] });
    await dono.post(`/api/data-sources/${src.id}/approve`);
    for (const [mes, fat, fixo, total] of [['2026-10', '10.000,00', '3.000,00', '17.000,00'], ['2026-11', '8.000,00', '5.000,00', '17.000,00']]) {
      const up = await dono.post(`/api/data-sources/${src.id}/loads`, { period: mes, fileName: `${mes}.csv`, content: CSV(fat, '4.000,00', fixo, mes), declaredTotal: total });
      assert.equal(up.body.pending, 0, JSON.stringify(up.body));
      assert.equal((await dono.post(`/api/data-loads/${up.body.load.id}/approve`)).status, 200);
    }
    const obj = (await dono.post('/api/estrategia/objetivos', { title: 'Crescer', why: 'Sustentar a operação', start: '2026-01-01', end: '2026-12-31' })).body;
    const objId = obj.objetivo?.id ?? obj.id ?? obj.objective?.id;
    assert.ok(objId, JSON.stringify(obj));
    assert.equal((await dono.post(`/api/estrategia/objetivos/${objId}/metas`, { title: 'Faturar 9 mil', kind: 'indicador', kpiArea: 'financeiro', kpiId: 'faturamento', target: 9000 })).status, 201);

    const f = (await dono.post('/api/councils', { month: '2026-11' })).body.council;
    const c = (await dono.get(`/api/councils/${f.id}`)).body.council;
    const con = c.numbers.consolidacao;
    assert.equal(con.status, 'ok');
    assert.equal(con.resultados.find((r) => r.id === 'faturamento').variacao, -20);
    assert.equal(con.desvios[0].tom, 'danger');
    assert.match(con.alertas.map((a) => a.texto).join('\n'), /Faturamento caiu 20%/);

    // Superior com 'conselho' e sem 'financeiro': a consolidação vai escondida junto com os números.
    await P.db.run("UPDATE organizations SET permissions = $1 WHERE id = (SELECT org_id FROM users WHERE email = 'sup@tres.com')", [JSON.stringify({ superior: ['conselho'], responsavel: [], colaborador: [] })]);
    const vSup = (await superior.get(`/api/councils/${f.id}`)).body.council;
    assert.equal(vSup.numbers.status, 'sem_acesso');
    assert.equal(vSup.numbers.consolidacao, undefined);
    await P.db.run("UPDATE organizations SET permissions = NULL WHERE id = (SELECT org_id FROM users WHERE email = 'sup@tres.com')");
  });

  it('recomendações: só o dono pede e decide; nascem rascunho; RN-01 barra número inventado; aceitar vira decisão; recusar exige motivo', async () => {
    const f = (await dono.get('/api/councils')).body.councils.find((c) => c.month === '2026-11');
    assert.equal((await superior.post(`/api/councils/${f.id}/recommendations`)).status, 403);
    P.fakes.claude.queue.push({
      content: [{ type: 'text', text: JSON.stringify([
        { texto: 'Rever o preço do prato executivo', porque: 'O faturamento de R$ 8.000 ficou abaixo do ponto de equilíbrio.' },
        { texto: 'Abrir uma filial', porque: 'Pode faturar R$ 50.000 por mês.' },
        { texto: 'Renegociar o aluguel', porque: 'O custo fixo subiu em relação ao mês anterior.' },
      ]) }],
      stop_reason: 'end_turn',
    });
    const g = await dono.post(`/api/councils/${f.id}/recommendations`);
    assert.equal(g.status, 200, JSON.stringify(g.body));
    assert.equal(g.body.barradas, 1);
    assert.deepEqual(g.body.recommendations.map((r) => r.status), ['rascunho', 'rascunho']);
    const pedido = P.fakes.claude.requests.at(-1);
    assert.match(JSON.stringify(pedido.messages), /desviosContraMetas/);
    const [r1, r2] = g.body.recommendations;

    // Rascunho não vale: a ata não ganhou decisão sozinha.
    assert.equal((await dono.get(`/api/councils/${f.id}`)).body.council.decisions.length, 0);
    assert.equal((await superior.post(`/api/councils/${f.id}/recommendations/${r1.id}/decide`, { aceitar: true })).status, 403);
    assert.equal((await outra.post(`/api/councils/${f.id}/recommendations/${r1.id}/decide`, { aceitar: true })).status, 404);
    assert.equal((await dono.post(`/api/councils/${f.id}/recommendations/${r2.id}/decide`, { aceitar: false })).status, 400, 'recusa sem motivo');
    assert.equal((await dono.post(`/api/councils/${f.id}/recommendations/${r2.id}/decide`, { aceitar: false, motivo: 'Contrato novo já assinado' })).status, 200);
    const ac = await dono.post(`/api/councils/${f.id}/recommendations/${r1.id}/decide`, { aceitar: true });
    assert.equal(ac.status, 200);
    assert.equal(ac.body.council.decisions.length, 1);
    assert.equal(ac.body.council.decisions[0].what, 'Rever o preço do prato executivo');
    assert.equal(ac.body.council.decisions[0].recomendacaoId, r1.id);
    assert.equal((await dono.post(`/api/councils/${f.id}/recommendations/${r1.id}/decide`, { aceitar: true })).status, 400, 'já decidida');

    // Quem não vê o financeiro não lê o porquê (escrito sobre os números) da recomendação aceita: tela, lista e ata.
    const orgSql = "UPDATE organizations SET permissions = $1 WHERE id = (SELECT org_id FROM users WHERE email = 'sup@tres.com')";
    await P.db.run(orgSql, [JSON.stringify({ superior: ['conselho'], responsavel: [], colaborador: [] })]);
    const vs = (await superior.get(`/api/councils/${f.id}`)).body.council;
    assert.equal(vs.decisions[0].what, 'Rever o preço do prato executivo');
    assert.doesNotMatch(JSON.stringify(vs), /8\.000|ponto de equilíbrio\./);
    assert.match(vs.decisions[0].why, /visível só para quem vê a área Financeiro/);
    assert.deepEqual(vs.recommendations, []);
    const lsup = (await superior.get('/api/councils')).body.councils.find((x) => x.id === f.id);
    assert.match(lsup.decisions[0].why, /visível só/);
    assert.doesNotMatch((await superior.get(`/api/councils/${f.id}/minutes`)).body.text, /R\$ 8\.000/);
    // Salvar com o porquê oculto não apaga o porquê de verdade.
    await superior.put(`/api/councils/${f.id}`, { participants: ['Dona', 'Sup'], decisions: vs.decisions });
    await P.db.run("UPDATE organizations SET permissions = NULL WHERE id = (SELECT org_id FROM users WHERE email = 'sup@tres.com')");
    assert.match((await dono.get(`/api/councils/${f.id}`)).body.council.decisions[0].why, /R\$ 8\.000 ficou abaixo/);

    const audit = (await dono.get('/api/audit')).body;
    const acoes = JSON.stringify(audit);
    assert.match(acoes, /propôs recomendações ao Conselho Fiscal/);
    assert.match(acoes, /aceitou recomendação da IA/);
    assert.match(acoes, /recusou recomendação da IA/);

    // O dono completa responsável e prazo e fecha: a ata registra as recomendações decididas.
    const dec = ac.body.council.decisions.map((d) => ({ ...d, responsibleId: donoId, dueDate: PRAZO }));
    await dono.put(`/api/councils/${f.id}`, { participants: ['Dona'], decisions: dec });
    assert.equal((await dono.post(`/api/councils/${f.id}/close`)).status, 200);
    const ata = (await dono.get(`/api/councils/${f.id}/minutes`)).body.text;
    assert.match(ata, /recusada: Contrato novo já assinado/);
    assert.match(ata, /Alertas:/);
    assert.equal((await dono.post(`/api/councils/${f.id}/recommendations`)).status, 400, 'ata fechada');
  });

  it('corrida: aceitar a mesma recomendação duas vezes ao mesmo tempo gera uma decisão só; nova geração preserva as decididas', async () => {
    const f = (await dono.post('/api/councils', { month: '2026-10' })).body.council;
    P.fakes.claude.queue.push({ content: [{ type: 'text', text: JSON.stringify([{ texto: 'Cortar 6% do CMV', porque: 'Margem' }, { texto: 'Rever o mix', porque: 'Faturamento de R$ 10.000 no mês' }]) }], stop_reason: 'end_turn' });
    const g = (await dono.post(`/api/councils/${f.id}/recommendations`)).body;
    assert.equal(g.barradas, 1, '6% não está nos dados');
    const rid = g.recommendations[0].id;
    const [x, y] = await Promise.all([dono.post(`/api/councils/${f.id}/recommendations/${rid}/decide`, { aceitar: true }), dono.post(`/api/councils/${f.id}/recommendations/${rid}/decide`, { aceitar: true })]);
    assert.deepEqual([x.status, y.status].sort(), [200, 400]);
    let c = (await dono.get(`/api/councils/${f.id}`)).body.council;
    assert.equal(c.decisions.filter((d) => d.recomendacaoId === rid).length, 1);
    P.fakes.claude.queue.push({ content: [{ type: 'text', text: JSON.stringify([{ texto: 'Revisar a escala', porque: 'Custo fixo' }]) }], stop_reason: 'end_turn' });
    await dono.post(`/api/councils/${f.id}/recommendations`);
    c = (await dono.get(`/api/councils/${f.id}`)).body.council;
    assert.deepEqual(c.recommendations.map((r) => [r.texto, r.status]), [['Rever o mix', 'aceita'], ['Revisar a escala', 'rascunho']]);
    assert.ok(c.recommendations[1].id > rid, 'ids não se repetem');
  });

  it('Consultivo sem análise nem discussão: não pede recomendação', async () => {
    const c = (await dono.post('/api/councils', { month: '2026-09', kind: 'consultivo_menor' })).body.council;
    const r = await dono.post(`/api/councils/${c.id}/recommendations`);
    assert.equal(r.status, 400);
    assert.match(r.body.error, /SWOT/);
  });

  it('abertura automática: idempotente, por empresa cliente, nunca no estúdio, respeita o trimestre já aberto', async () => {
    const { abrirConselhosDevidos } = await import('../server/conselhos-auto.js');
    const estudio = P.client();
    await estudio.post('/api/auth/signup', { name: 'Est', company: 'Estudio Teste', email: 'est@estudio.com', password: 'senhaforte1' });
    const estId = (await P.db.get("SELECT org_id FROM users WHERE email = 'est@estudio.com'")).org_id;
    await P.db.run('UPDATE organizations SET is_studio = true WHERE id = $1', [estId]);
    const outraId = (await P.db.get("SELECT org_id FROM users WHERE email = 'outro@outra.com'")).org_id;
    await P.db.run("INSERT INTO councils (org_id, month, kind) VALUES ($1, '2027-02', 'consultivo_maior')", [outraId]);

    const abertos = await abrirConselhosDevidos('2027-01-02');
    assert.equal(abertos.some((a) => a.orgId === estId), false, 'estúdio fica de fora');
    const daOutra = abertos.filter((a) => a.orgId === outraId).map((a) => `${a.kind}:${a.month}`).sort();
    assert.deepEqual(daOutra, ['consultivo_menor:2027-01', 'fiscal:2026-12'], 'Maior do trimestre já existe');
    const donoOrg = (await P.db.get("SELECT org_id FROM users WHERE email = 'dona@tres.com'")).org_id;
    assert.equal(abertos.filter((a) => a.orgId === donoOrg).length, 3);
    assert.deepEqual(await abrirConselhosDevidos('2027-01-20'), [], 'idempotente');

    const auditoria = await P.db.get("SELECT actor_type, action FROM audit_log WHERE org_id = $1 AND action = 'abriu Conselho Fiscal' AND actor_type = 'sistema'", [donoOrg]);
    assert.ok(auditoria, 'abertura automática auditada');
    const lista = (await outra.get('/api/councils?kind=consultivo_menor')).body.councils;
    assert.equal(lista.length, 1);
    assert.deepEqual(lista[0].participants, []);
  });
});
