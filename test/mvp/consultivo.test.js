// Diagnóstico Consultivo: 7 etapas, entrevistas SPIN por setor (Executivo, Financeiro, Comercial e Marketing
// exigidos), críticas à operação com âncora na resposta, Matriz de Dores revisada pelo dono item a item,
// dor revisada não é substituída (RN-08), proposta com sigilo e LGPD, só o plano Consultivo entra, consultor da
// EC11 conduz depois que o dono libera, isolamento.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { estado, criticasDaOperacao, roteiro, perguntasDo, setorEntrevistado, limparDor, proposta, tarefaDaDor, DECLARACAO, ConsultivoError, SETORES_MVP } from '../../domain/consultivo.js';

const CRITICAS = [
  { codigo: 'FIN-01', setor: 'Financeiro', assunto: 'Precificação', critica: 'Preço definido sem conhecer a margem de contribuição', implicacoes: 'Vende muito e não sobra caixa.', solucoes: 'Planilha de formação de preço por produto.', palavras_chave: ['margem', 'preço'], estrutural: true, ativa: true },
  { codigo: 'COM-01', setor: 'Comercial', assunto: 'Follow-up', critica: 'Orçamentos enviados sem acompanhamento', implicacoes: 'Perde vendas já quase fechadas.', solucoes: 'Cadência de follow-up em 2, 5 e 10 dias.', palavras_chave: ['orçamento', 'follow-up'], estrutural: false, ativa: true },
  { codigo: 'MKT-01', setor: 'Marketing', assunto: 'Canais', critica: 'Não sabe de onde vêm os clientes novos', implicacoes: 'Investe no canal errado.', solucoes: 'Perguntar a origem em toda venda.', palavras_chave: ['origem', 'canal'], estrutural: false, ativa: true },
  { codigo: 'LOG-01', setor: 'Logística', assunto: 'Frota', critica: 'Frota sem manutenção preventiva', palavras_chave: ['frota', 'caminhão'], ativa: true },
];

const rot = roteiro();
const responder = (id, texto) => Object.fromEntries(perguntasDo(rot.find((s) => s.id === id)).map((p) => [p.chave, texto]));

describe('Diagnóstico Consultivo: domínio', () => {
  it('etapa 5 só abre com a reunião e as 4 entrevistas do MVP', () => {
    assert.deepEqual(SETORES_MVP, ['executivo', 'financeiro', 'comercial', 'marketing']);
    const reuniao = { objetivo: 'Crescer', dores: 'Caixa' };
    const parcial = estado({ reuniao, setores: { executivo: responder('executivo', 'x') } });
    assert.equal(parcial.etapas[4].aberta, false);
    const setores = Object.fromEntries(SETORES_MVP.map((id) => [id, responder(id, 'resposta')]));
    assert.equal(estado({ reuniao, setores }).etapas[4].aberta, true);
    assert.equal(setorEntrevistado(rot[1], { 'situacao.0': 'a', 'situacao.1': 'b', 'visao.0': 'c' }), false, 'sem desafios ou implicações não conta');
  });

  it('crítica entra só com âncora no que a empresa respondeu, com a frase de origem', () => {
    const setores = {
      financeiro: { 'desafios.0': 'Não sei a margem de nada, o preço é o do concorrente.' },
      comercial: { 'desafios.1': 'Mandamos orçamento e esquecemos, não tem follow-up.' },
      marketing: { 'situacao.0': 'Instagram, sem saber qual canal funciona.' },
    };
    const d = criticasDaOperacao({ reuniao: { dores: 'Falta dinheiro no fim do mês.' }, setores }, CRITICAS);
    const cods = d.map((x) => x.codigo);
    assert.ok(cods.includes('FIN-01') && cods.includes('COM-01'));
    assert.ok(!cods.includes('LOG-01'), 'sem resposta sobre frota, sem dor de frota');
    const fin = d.find((x) => x.codigo === 'FIN-01');
    assert.match(fin.ancora.trecho, /margem/);
    assert.match(fin.ancora.sobre, /^Financeiro/);
    assert.equal(fin.gerente, 'financeiro');
    assert.equal(fin.urgencia, 4, 'estrutural sobe a urgência');
  });

  it('dor e proposta: validação e só confirmadas, com sigilo', () => {
    assert.throws(() => limparDor({ dor: '' }), ConsultivoError);
    assert.equal(limparDor({ dor: 'Caixa negativo', urgencia: 9, gerente: 'x', prazo: 'amanhã' }).urgencia, 3);
    const md = proposta({ empresa: 'X', reuniao: { objetivo: 'Crescer 20%' }, dores: [{ dor: 'Caixa | negativo', setor: 'financeiro', urgencia: 5, status: 'confirmada', gerente: 'financeiro', responsavel: 'Ana', prazo: '2027-01-31' }, { dor: 'Descartada', status: 'descartada' }], geradoEm: 'hoje' });
    assert.ok(md.includes(DECLARACAO));
    assert.ok(md.includes('Caixa / negativo'), 'barra vertical não quebra a tabela');
    assert.ok(!md.includes('Descartada'));
  });
});

describe('Dor confirmada vira tarefa', () => {
  it('nível pela urgência, prazo da dor, exige confirmação, responsável e prazo', () => {
    const base = { status: 'confirmada', dor: 'Preço sem margem', implicacao: 'Vende e não sobra', solucao: 'Planilha de preço', urgencia: 5, gerente: 'financeiro', setor: 'financeiro', responsavelId: 3, prazo: '2027-02-28' };
    const t = tarefaDaDor(base);
    assert.equal(t.level, 'critico');
    assert.equal(t.dueDate, '2027-02-28');
    assert.equal(t.area, 'financeiro');
    assert.match(t.how, /Gerente Financeiro/);
    assert.equal(tarefaDaDor({ ...base, urgencia: 4 }).level, 'importante');
    assert.equal(tarefaDaDor({ ...base, urgencia: 2, setor: 'executivo' }).area, null);
    assert.ok(tarefaDaDor({ ...base, status: 'pendente' }).falta);
    assert.ok(tarefaDaDor({ ...base, responsavelId: null }).falta);
    assert.ok(tarefaDaDor({ ...base, prazo: null }).falta);
  });
});

describe('Diagnóstico Consultivo: fluxo na empresa', () => {
  let P;
  let ec11;
  let dono;
  let colab;
  let outro;
  let penn;

  before(async () => {
    P = await startPlatform();
    const { createToken } = await import('../../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'socio@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    ec11 = P.client();
    await ec11.post(`/api/invites/${raw}/accept`, { name: 'Sócio', password: 'senhaforte1' });
    await ec11.post('/api/platform/my-company', { name: 'EC11' });
    for (const c of CRITICAS) assert.equal((await ec11.post('/api/metodo/criticas', { ...c, palavrasChave: c.palavras_chave.join(', ') })).status, 201);
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Ana', company: 'Loja Consultiva', email: 'ana@cons.com', password: 'senhaforte1', acceptTerms: true });
    await dono.post('/api/team/members', { name: 'Leo', email: 'leo@cons.com', role: 'colaborador', password: 'senhaforte1' });
    colab = P.client();
    await colab.post('/api/auth/login', { email: 'leo@cons.com', password: 'senhaforte1' });
    outro = P.client();
    await outro.post('/api/auth/signup', { name: 'Rui', company: 'Outra Cons', email: 'rui@cons.com', password: 'senhaforte1', acceptTerms: true });
    penn = P.client();
    await penn.post('/api/auth/signup', { name: 'Bia', company: 'Só PENN', email: 'bia@cons.com', password: 'senhaforte1', acceptTerms: true });
    await P.db.run("UPDATE organizations SET plano = 'penn' WHERE name = 'Só PENN'");
    // A EC11 define a assinatura no console (Clientes).
    for (const nome of ['Loja Consultiva', 'Outra Cons']) {
      const o = await P.db.get('SELECT id FROM organizations WHERE name = $1', [nome]);
      const r = await ec11.put(`/api/platform/orgs/${o.id}/plano`, { plano: 'consultivo' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
  });
  after(async () => {
    await P.stop();
  });

  it('abre nas 7 etapas; plano PENN e colaborador sem a função não entram', async () => {
    const r = await dono.get('/api/consultivo');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.etapas.length, 7);
    assert.equal(r.body.etapas[4].aberta, false);
    assert.equal((await penn.get('/api/consultivo')).status, 403);
    assert.equal((await dono.put('/api/platform/orgs/1/plano', { plano: 'consultivo' })).status, 403, 'cliente não define o próprio plano');
    assert.equal((await colab.get('/api/consultivo')).status, 403);
    assert.equal((await dono.post('/api/consultivo/criticas')).status, 409, 'sem entrevistas, sem críticas');
  });

  it('reunião, coleta, reunião em pé e entrevistas; depois as críticas viram dores com âncora', async () => {
    assert.equal((await dono.put('/api/consultivo/reuniao', { objetivo: 'Organizar o caixa e vender mais', dores: 'Falta dinheiro todo fim de mês' })).status, 200);
    assert.equal((await dono.put('/api/consultivo/coleta', { concluida: true, notas: 'Extratos de 3 meses' })).status, 200);
    assert.equal((await dono.put('/api/consultivo/em-pe', { pulada: true, motivo: 'Equipe pequena' })).status, 200);
    for (const id of ['executivo', 'financeiro', 'comercial', 'marketing']) {
      const resp = responder(id, 'Resposta genérica do setor.');
      if (id === 'financeiro') resp['desafios.0'] = 'Não sei a margem, o preço é o do concorrente.';
      if (id === 'comercial') resp['desafios.1'] = 'Mandamos orçamento e não tem follow-up nenhum.';
      const r = await dono.put(`/api/consultivo/setores/${id}`, { entrevistado: 'Ana', respostas: resp });
      assert.equal(r.body.feito, true, id);
    }
    const d = await dono.get('/api/consultivo');
    assert.deepEqual(d.body.etapas.slice(0, 5).map((e) => e.feita), [true, true, true, true, false]);
    const c = await dono.post('/api/consultivo/criticas');
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const dores = (await dono.get('/api/consultivo')).body.dores;
    const fin = dores.find((x) => x.codigo === 'FIN-01');
    assert.ok(fin && fin.ancora.trecho.includes('margem'));
    assert.equal(fin.status, 'pendente');
    assert.ok(!dores.some((x) => x.codigo === 'LOG-01'));
  });

  it('só o dono revisa; dor revisada não é substituída ao cruzar de novo; proposta exige responsável e prazo', async () => {
    const dores = (await dono.get('/api/consultivo')).body.dores;
    const fin = dores.find((x) => x.codigo === 'FIN-01');
    assert.equal((await colab.post(`/api/consultivo/dores/${fin.id}/revisar`, { status: 'confirmada' })).status, 403);
    assert.equal((await dono.put(`/api/consultivo/dores/${fin.id}`, { implicacao: 'Sem margem conhecida, o desconto come o lucro.', urgencia: 5 })).status, 200);
    assert.equal((await dono.post(`/api/consultivo/dores/${fin.id}/revisar`, { status: 'confirmada' })).status, 200);
    for (const x of dores.filter((y) => y.id !== fin.id)) await dono.post(`/api/consultivo/dores/${x.id}/revisar`, { status: 'descartada' });
    await dono.post('/api/consultivo/criticas');
    const depois = (await dono.get('/api/consultivo')).body.dores;
    const fin2 = depois.find((x) => x.codigo === 'FIN-01');
    assert.equal(fin2.id, fin.id);
    assert.equal(fin2.urgencia, 5, 'edição do dono mantida');
    assert.equal(depois.filter((x) => x.codigo === 'FIN-01').length, 1);
    let p = await dono.get('/api/consultivo/proposta');
    assert.equal(p.body.pronta, false);
    await dono.put(`/api/consultivo/dores/${fin.id}`, { responsavel: 'Ana', prazo: '2027-02-28' });
    p = await dono.get('/api/consultivo/proposta');
    assert.equal(p.body.pronta, true);
    assert.ok(p.body.markdown.includes('13.709'));
    assert.ok(p.body.markdown.includes('Sem margem conhecida'));
    assert.ok(p.body.markdown.includes('margem, o preço'), 'a proposta mostra de onde saiu a dor');
    const acoes = (await P.db.all("SELECT action FROM audit_log WHERE entity IN ('consultivo','consultivo_dor')")).map((x) => x.action);
    assert.ok(acoes.includes('confirmou uma dor da Matriz'));
  });

  it('dores confirmadas vão ao ToDo com responsável da equipe; não duplica; só o dono leva', async () => {
    const fin = (await dono.get('/api/consultivo')).body.dores.find((x) => x.codigo === 'FIN-01');
    let r = await dono.post('/api/consultivo/tarefas');
    assert.equal(r.body.criadas, 0);
    assert.match(r.body.faltam[0].motivo, /equipe/, 'nome solto não basta: precisa de pessoa da equipe');
    const estranho = await P.db.get("SELECT id FROM users WHERE email = 'rui@cons.com'");
    assert.equal((await dono.put(`/api/consultivo/dores/${fin.id}`, { responsavelId: estranho.id })).status, 400, 'pessoa de outra empresa não vale');
    const leo = await P.db.get("SELECT id FROM users WHERE email = 'leo@cons.com'");
    assert.equal((await dono.put(`/api/consultivo/dores/${fin.id}`, { responsavelId: leo.id })).status, 200);
    const v = (await dono.get('/api/consultivo')).body;
    assert.equal(v.dores.find((x) => x.id === fin.id).responsavel, 'Leo');
    assert.ok(v.equipe.some((p) => p.id === leo.id) && !v.equipe.some((p) => p.id === estranho.id));
    assert.equal((await colab.post('/api/consultivo/tarefas')).status, 403);
    r = await dono.post('/api/consultivo/tarefas');
    assert.equal(r.body.criadas, 1, JSON.stringify(r.body));
    const task = await P.db.get("SELECT * FROM tasks WHERE origin = 'consultivo'");
    assert.equal(task.responsible_id, leo.id);
    assert.equal(task.level, 'critico', 'urgência 5');
    assert.equal(task.state, 2);
    assert.equal(String(task.due_date instanceof Date ? task.due_date.toISOString() : task.due_date).slice(0, 10), '2027-02-28');
    assert.match(task.what, /margem/);
    assert.equal((await dono.post('/api/consultivo/tarefas')).body.criadas, 0, 'não duplica');
    assert.equal((await dono.get('/api/consultivo')).body.dores.find((x) => x.id === fin.id).tarefaId, task.id);
    const lista = (await colab.get('/api/tasks')).body;
    assert.ok((lista.tasks || lista).some((t) => t.id === task.id), 'o responsável vê a tarefa no ToDo');
  });

  it('a outra empresa não vê nem mexe nas dores desta', async () => {
    const o = await outro.get('/api/consultivo');
    assert.equal(o.body.dores.length, 0);
    const fin = (await dono.get('/api/consultivo')).body.dores[0];
    assert.equal((await outro.put(`/api/consultivo/dores/${fin.id}`, { dor: 'invasão' })).status, 404);
  });

  it('a EC11 mantém o roteiro das entrevistas; o cliente não edita', async () => {
    assert.equal((await dono.put('/api/metodo/consultivo-roteiro/financeiro', { desafios: 'Pergunta?' })).status, 403);
    assert.equal((await ec11.put('/api/metodo/consultivo-roteiro/financeiro', { desafios: 'Qual conta mais atrasa?\nQuem aprova os pagamentos?' })).status, 200);
    const s = (await dono.get('/api/consultivo')).body.setores.find((x) => x.id === 'financeiro');
    assert.deepEqual(s.perguntas.filter((q) => q.bloco === 'desafios').map((q) => q.texto), ['Qual conta mais atrasa?', 'Quem aprova os pagamentos?']);
    assert.equal((await ec11.del('/api/metodo/consultivo-roteiro/financeiro')).status, 200);
  });

  it('sem plano Consultivo não entra; a EC11 libera e a troca fica no log', async () => {
    const sem = P.client();
    await sem.post('/api/auth/signup', { name: 'Edu', company: 'Sem Plano', email: 'edu@cons.com', password: 'senhaforte1', acceptTerms: true });
    const r = await sem.get('/api/consultivo');
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'plano');
    const o = await P.db.get("SELECT id FROM organizations WHERE name = 'Sem Plano'");
    assert.equal((await ec11.put(`/api/platform/orgs/${o.id}/plano`, { plano: 'outro' })).status, 400);
    await ec11.put(`/api/platform/orgs/${o.id}/plano`, { plano: 'consultivo' });
    assert.equal((await sem.get('/api/consultivo')).status, 200);
    const log = await P.db.get("SELECT after FROM audit_log WHERE org_id = $1 AND action = 'definiu o plano da empresa'", [o.id]);
    assert.equal(log.after.plano, 'consultivo');
    assert.ok((await ec11.get('/api/platform/clientes')).body.clientes.some((c) => c.id === o.id && c.plano === 'consultivo'));
  });

  it('consultor da EC11 conduz só depois que o dono libera; o dono confirma as dores', async () => {
    const o = await P.db.get("SELECT id FROM organizations WHERE name = 'Loja Consultiva'");
    const base = `/api/metodo/consultivos/${o.id}`;
    assert.equal((await ec11.get(base)).status, 404, 'sem liberação, a EC11 não entra');
    assert.equal((await dono.get(base)).status, 403, 'cliente não usa a rota do consultor');
    assert.equal((await colab.post('/api/consultivo/consultor', { liberar: true })).status, 403);
    assert.equal((await dono.post('/api/consultivo/consultor', { liberar: true })).status, 200);
    let lista = (await ec11.get('/api/metodo/consultivos')).body.clientes;
    assert.ok(lista.find((c) => c.id === o.id).liberado);
    assert.ok(!lista.some((c) => c.nome === 'Só PENN'), 'plano PENN fora da lista');
    assert.equal((await dono.get('/api/metodo/consultivos')).status, 403);

    const v = await ec11.get(base);
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.equal(v.body.consultor.conduzindo, true);
    assert.equal(v.body.podeRevisar, false);
    assert.equal((await ec11.put(`${base}/reuniao`, { objetivo: 'Dobrar a margem', dores: 'Caixa' })).status, 200);
    assert.equal((await dono.get('/api/consultivo')).body.reuniao.objetivo, 'Dobrar a margem');
    const nova = await ec11.post(`${base}/dores`, { setor: 'financeiro', dor: 'Sem fluxo de caixa projetado', urgencia: 4 });
    assert.equal(nova.status, 201, JSON.stringify(nova.body));
    assert.equal((await ec11.post(`${base}/dores/${nova.body.id}/revisar`, { status: 'confirmada' })).status, 403, 'quem confirma é o dono');
    const log = await P.db.get("SELECT actor_label FROM audit_log WHERE org_id = $1 AND action LIKE '%dor%' AND actor_label LIKE '%consultor da EC11%' LIMIT 1", [o.id]);
    assert.ok(log, 'ação do consultor fica no log do cliente');

    // A outra empresa não liberou: a EC11 não entra nela, mesmo trocando o número no endereço.
    const outra = await P.db.get("SELECT id FROM organizations WHERE name = 'Outra Cons'");
    assert.equal((await ec11.get(`/api/metodo/consultivos/${outra.id}`)).status, 404);
    // O dono tira o acesso.
    assert.equal((await dono.post('/api/consultivo/consultor', { liberar: false })).status, 200);
    assert.equal((await ec11.get(base)).status, 404);
  });
});
