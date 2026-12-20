// Gestor Comercial IA, fase 5.3: painel de métricas, custo por conversa e exportação. Números com fonte, período,
// filtro e origem; custo e exportação só para quem configura; CSV sem fórmula vinda do contato; cada empresa só vê o
// que é dela.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { assinar, payload, prepararEmpresa } from './comercial-helpers.js';
import { funil, percentual, mediana, periodoDoPainel, celulaCsv, csv } from '../domain/metricasComercial.js';

describe('Comercial IA: cálculos do painel (puro)', () => {
  it('funil pela etapa atual, com taxa sobre quem entrou', () => {
    const f = funil({ novo: 4, em_qualificacao: 3, qualificado: 2, reuniao_agendada: 1, com_pessoa: 1, descartado: 1 });
    assert.equal(f.total, 12);
    assert.deepEqual(f.degraus.map((d) => [d.id, d.valor, d.taxa]), [
      ['entraram', 12, 100],
      ['em_qualificacao', 6, 50],
      ['qualificado', 3, 25],
      ['reuniao_agendada', 1, 8.3],
    ]);
    assert.equal(f.saidas.find((s) => s.id === 'descartado').valor, 1);
    assert.equal(funil({}).degraus[0].taxa, null, 'sem base, sem taxa');
  });

  it('percentual, mediana e período', () => {
    assert.equal(percentual(1, 3), 33.3);
    assert.equal(percentual(1, 0), null);
    assert.equal(mediana([5, 1, 3]), 3);
    assert.equal(mediana([4, 1, 3, 2]), 2.5);
    assert.equal(mediana([]), null);
    assert.deepEqual(periodoDoPainel({}, new Date('2026-12-20T12:00:00Z')), { de: '2026-11-21', ate: '2026-12-20', dias: 30 });
    assert.match(periodoDoPainel({ de: '2026-12-10', ate: '2026-12-01' }).erro, /antes do fim/);
    assert.match(periodoDoPainel({ de: '2024-01-01', ate: '2026-01-01' }).erro, /366/);
  });

  it('CSV: ponto e vírgula, aspas e célula com cara de fórmula neutralizada', () => {
    assert.equal(celulaCsv('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
    assert.equal(celulaCsv('+5511'), "'+5511");
    assert.equal(celulaCsv('@soma'), "'@soma");
    assert.equal(celulaCsv(-3), '-3', 'número negativo continua número');
    assert.equal(celulaCsv(0.25), '0,25');
    assert.equal(celulaCsv('a;b'), '"a;b"');
    assert.equal(csv(['a', 'b'], [[1, 'x']]), '\uFEFFa;b\r\n1;x\r\n');
  });
});

describe('Comercial IA: painel de métricas e exportação', () => {
  let P;
  let A;
  let B;
  let leitor;
  let n = 0;
  const entrar = async (E, from, texto, nome = 'Marina Souza') => {
    const body = payload(`wamid.ME${++n}`, from, texto, { nome });
    assert.equal(await P.raw('POST', `/api/webhooks/whatsapp/${E.key}`, body, assinar(body)), 200);
    await P.drainJobs();
    return P.db.get('SELECT c.id, c.contato_id FROM com_conversas c JOIN com_contatos k ON k.id = c.contato_id WHERE k.endereco = $1 AND c.org_id = $2', [from, E.orgId]);
  };
  const execucao = (E, conversaId, custo, decisao = 'resposta') =>
    P.db.run('INSERT INTO com_agente_execucoes (org_id, conversa_id, decisao, custo_usd) VALUES ($1, $2, $3, $4)', [E.orgId, conversaId, decisao, custo]);

  before(async () => {
    P = await startPlatform();
    A = await prepararEmpresa(P, { email: 'dona@metricas.test', empresa: 'Metricas A' });
    B = await prepararEmpresa(P, { email: 'dona@metricas-b.test', empresa: 'Metricas B' });
    await P.db.run('UPDATE organizations SET permissions = $2 WHERE id = $1', [A.orgId, JSON.stringify({ colaborador: ['conversar', 'leads_ver'] })]);
    await A.c.post('/api/team/invites', { email: 'leitor@metricas.test', role: 'colaborador' });
    await P.drainJobs();
    leitor = P.client();
    await leitor.post(`/api/invites/${P.lastLink('leitor@metricas.test', '/convite')}/accept`, { name: 'Lia Leitora', password: 'senhaforte1' });
    await P.db.run("UPDATE users SET area = 'Comercial' WHERE email = 'leitor@metricas.test'");

    // Empresa A: três leads. Um qualificado com reunião, um descartado, um novo; uma resposta da equipe e custo do agente.
    const c1 = await entrar(A, '5511966660001', 'Quero conhecer');
    const c2 = await entrar(A, '5511966660002', 'Oi', '=HYPERLINK("http://mal.example")');
    await entrar(A, '5511966660003', 'Bom dia');
    await P.db.run("UPDATE com_leads SET etapa = 'reuniao_agendada', qualificacao = $3 WHERE org_id = $1 AND contato_id = $2", [A.orgId, c1.contato_id, JSON.stringify({ tamanho_equipe: '12' })]);
    await P.db.run("UPDATE com_leads SET etapa = 'descartado' WHERE org_id = $1 AND contato_id = $2", [A.orgId, c2.contato_id]);
    await P.db.run("INSERT INTO com_reunioes (org_id, conversa_id, contato_id, mensagem_id, inicio, fim, provedor, status) VALUES ($1, $2, $3, 1, now() + interval '2 days', now() + interval '2 days 30 minutes', 'microsoft', 'criada')", [A.orgId, c1.id, c1.contato_id]);
    await P.db.run("INSERT INTO com_mensagens (org_id, conversa_id, direcao, autor, provedor, tipo, texto, status, meta) VALUES ($1, $2, 'saida', 'agente', 'whatsapp', 'texto', 'Olá!', 'enviada', $3)", [A.orgId, c1.id, JSON.stringify({ aprovadoPor: 1, editado: false })]);
    await P.db.run("INSERT INTO com_mensagens (org_id, conversa_id, direcao, autor, provedor, tipo, texto, status, meta) VALUES ($1, $2, 'saida', 'agente', 'whatsapp', 'texto', 'Rascunho ruim', 'descartada', '{}')", [A.orgId, c2.id]);
    await P.db.run("UPDATE com_conversas SET estado = 'com_pessoa', handoff = $2 WHERE id = $1", [c2.id, JSON.stringify({ motivo: 'Pediu preço', origem: 'agente', em: new Date().toISOString() })]);
    await P.db.run("INSERT INTO com_consentimentos (org_id, contato_id, tipo, origem) VALUES ($1, $2, 'opt_out', 'teste')", [A.orgId, c2.contato_id]);
    await execucao(A, c1.id, 0.012);
    await execucao(A, c1.id, 0.008);
    await execucao(A, c2.id, 0.005, 'handoff');
    // Empresa B: um lead e custo alto, que não pode aparecer em A.
    const b1 = await entrar(B, '5511966660009', 'Oi B');
    await execucao(B, b1.id, 0.9);
  });
  after(() => P.stop());

  it('painel: funil, conversas, agente e custo, cada bloco com fonte; período, filtro e origem', async () => {
    const r = await A.c.get('/api/comercial/metricas');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const m = r.body;
    assert.equal(m.origem, 'nativo');
    assert.equal(m.filtro.canal, 'todos');
    assert.equal(m.periodo.dias, 30);
    assert.equal(m.funil.total, 3);
    assert.equal(m.funil.degraus.find((d) => d.id === 'reuniao_agendada').valor, 1);
    assert.equal(m.funil.reunioesCriadas, 1);
    assert.equal(m.funil.conversaoReuniao, 33.3);
    assert.equal(m.conversas.novas, 3);
    assert.equal(m.mensagens.recebidas, 3);
    assert.equal(m.mensagens.agente_aprovado, 1);
    assert.equal(m.mensagens.rascunhos_descartados, 1);
    assert.equal(m.mensagens.aprovacaoSemEdicao, 50);
    assert.equal(m.handoffs.total, 1);
    assert.equal(m.optOuts.total, 1);
    assert.equal(m.primeiraResposta.conversas, 1);
    for (const k of ['funil', 'conversas', 'mensagens', 'handoffs', 'optOuts', 'primeiraResposta', 'custo']) assert.ok(m[k].fonte, `fonte de ${k}`);
    assert.equal(m.custo.modeloUsd, 0.025, 'só o custo da empresa A');
    assert.equal(m.custo.conversas, 2);
    assert.equal(m.custo.porConversaUsd, 0.0125);
    assert.equal(m.custo.maisCaras[0].custoUsd, 0.02);
    assert.equal(m.podeExportar, true);
  });

  it('filtro por canal e período vazio', async () => {
    const e = (await A.c.get('/api/comercial/metricas?canal=email')).body;
    assert.equal(e.filtro.canal, 'email');
    assert.equal(e.funil.total, 0);
    assert.equal(e.funil.conversaoReuniao, null);
    const antigo = (await A.c.get('/api/comercial/metricas?de=2025-01-01&ate=2025-01-31')).body;
    assert.equal(antigo.funil.total, 0);
    assert.equal((await A.c.get('/api/comercial/metricas?de=2026-12-10&ate=2026-12-01')).status, 400);
  });

  it('quem só lê vê o painel sem custo e não exporta', async () => {
    const r = await leitor.get('/api/comercial/metricas');
    assert.equal(r.status, 200);
    assert.equal(r.body.custo, undefined);
    assert.equal(r.body.podeExportar, false);
    assert.equal((await leitor.get('/api/comercial/exportar?tipo=leads')).status, 403);
  });

  it('exportação de leads e conversas em CSV, com auditoria e sem fórmula do contato', async () => {
    const r = await A.c.get('/api/comercial/exportar?tipo=leads');
    assert.equal(r.status, 200);
    assert.match(r.headers['content-type'], /text\/csv/);
    assert.match(r.headers['content-disposition'], /attachment; filename="leads-/);
    const linhas = r.text.replace(/^\uFEFF/, '').trim().split('\r\n');
    assert.equal(linhas.length, 4, 'cabeçalho e três leads');
    assert.match(linhas[0], /^id;criado_em;etapa;nome;canal;contato;origem;responsavel;opt_out/);
    assert.ok(linhas.some((l) => l.includes(`"'=HYPERLINK(""http://mal.example"")"`)), 'fórmula neutralizada');
    assert.ok(!r.text.includes('5511966660009'), 'nada da empresa B');
    const reu = linhas.find((l) => l.includes('reuniao_agendada'));
    assert.match(reu, /;12;/, 'resposta de qualificação na coluna do campo');
    const c = await A.c.get('/api/comercial/exportar?tipo=conversas');
    assert.equal(c.status, 200);
    assert.match(c.text, /Pediu preço/);
    assert.equal((await A.c.get('/api/comercial/exportar?tipo=tudo')).status, 400);
    const aud = await P.db.all("SELECT after FROM audit_log WHERE org_id = $1 AND action = 'comercial.exportacao' ORDER BY id", [A.orgId]);
    assert.deepEqual(aud.map((a) => a.after.tipo), ['leads', 'conversas']);
    assert.equal(aud[0].after.linhas, 3);
  });

  it('empresa B só vê o que é dela', async () => {
    const m = (await B.c.get('/api/comercial/metricas')).body;
    assert.equal(m.funil.total, 1);
    assert.equal(m.custo.modeloUsd, 0.9);
    const r = await B.c.get('/api/comercial/exportar?tipo=leads');
    assert.ok(!r.text.includes('5511966660001'));
  });
});
