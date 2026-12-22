// Processos da empresa (Agente de Processos EC11): nove campos, nasce falado e só roda confirmado pelo
// responsável, cadência gera uma rodada por período com tarefa por passo, passo C nunca com gerente de IA,
// gerente executa e uma pessoa valida, editar volta para falado, isolamento entre empresas.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { limparProcesso, limparPasso, rodadaDeHoje, tarefasDaRodada, passosDoCaso, rascunhoDoModelo, CATALOGO, estadoDoMetodo, ProcessoError } from '../../domain/processos.js';

// 12h em Brasília.
const em = (isoDia) => new Date(`${isoDia}T15:00:00Z`);

describe('Processos: domínio', () => {
  it('passo de autonomia C nunca fica com um gerente de IA', () => {
    assert.throws(() => limparPasso({ titulo: 'Aprovar pagamento', autonomia: 'C', executor: { tipo: 'gerente', gerente: 'financeiro' } }), /nunca fica com um gerente/);
    assert.equal(limparPasso({ titulo: 'Levantar saldo', autonomia: 'A', executor: { tipo: 'gerente', gerente: 'financeiro' } }).executor.tipo, 'gerente');
    assert.throws(() => limparPasso({ titulo: 'Ligar', executor: { tipo: 'pessoa', id: 99 } }, [1, 2]), ProcessoError);
  });
  it('processo sem objetivo, responsável, passos ou cadência não existe', () => {
    const base = { titulo: 'Caixa', area: 'financeiro', objetivo: 'Saber o caixa', responsavelId: 1, passos: [{ titulo: 'Levantar saldo', executor: { tipo: 'pessoa', id: 1 } }], cadencia: { tipo: 'semanal', diaSemana: 1 } };
    assert.equal(limparProcesso(base, { equipeIds: [1] }).passos[0].prova, 'declaração com anexo simples', 'prova padrão do nível');
    assert.throws(() => limparProcesso({ ...base, passos: [] }), /pelo menos um passo/);
    assert.throws(() => limparProcesso({ ...base, cadencia: {} }), /frequência/);
    assert.throws(() => limparProcesso({ ...base, responsavelId: null }), /responsável/);
  });
  it('a cadência diz se hoje roda e o código do período é único', () => {
    // 22/12/2026 é terça.
    assert.equal(rodadaDeHoje({ tipo: 'semanal', diaSemana: 2, prazoDias: 0 }, em('2026-12-22')).codigo, '2026-S52');
    assert.equal(rodadaDeHoje({ tipo: 'semanal', diaSemana: 1 }, em('2026-12-22')), null);
    assert.equal(rodadaDeHoje({ tipo: 'diaria' }, em('2026-12-26')), null, 'sábado não roda');
    const m = rodadaDeHoje({ tipo: 'mensal', diaMes: 5, prazoDias: 2 }, em('2026-12-07'));
    assert.equal(m.codigo, '2026-12', 'dia 5 caiu no sábado: roda na segunda');
    assert.equal(m.prazo, '2026-12-09');
    // Quinzenal: a primeira quinzena é a da semana em que foi gravada; depois, semana sim, semana não.
    const q = limparProcesso({ titulo: 'Quinzena', area: 'financeiro', objetivo: 'Conferir a quinzena', responsavelId: 1, passos: [{ titulo: 'Conferir extratos', executor: { tipo: 'pessoa', id: 1 } }], cadencia: { tipo: 'quinzenal', diaSemana: 2 } }, { equipeIds: [1], agora: em('2026-12-22') }).cadencia;
    assert.equal(q.tipo, 'quinzenal');
    assert.ok(rodadaDeHoje(q, em('2026-12-22')), 'roda na terça da semana em que foi gravada');
    assert.equal(rodadaDeHoje(q, em('2026-12-29')), null, 'semana seguinte não roda');
    assert.ok(rodadaDeHoje(q, em('2027-01-05')), 'duas semanas depois roda');
    assert.notEqual(rodadaDeHoje(q, em('2026-12-22')).codigo, rodadaDeHoje(q, em('2027-01-05')).codigo);
    const tarde = limparProcesso({ titulo: 'Quinzena', area: 'financeiro', objetivo: 'Conferir a quinzena', responsavelId: 1, passos: [{ titulo: 'Conferir extratos', executor: { tipo: 'pessoa', id: 1 } }], cadencia: { tipo: 'quinzenal', diaSemana: 1 } }, { equipeIds: [1], agora: em('2026-12-22') }).cadencia;
    assert.ok(rodadaDeHoje(tarde, em('2026-12-28')), 'segunda já passou nesta semana: começa na próxima');
  });
  it('passo do gerente fica com o responsável do processo para conferir; caso real vira passos', () => {
    const proc = { titulo: 'Caixa', objetivo: 'x', responsavelId: 7, passos: [{ titulo: 'Levantar', executor: { tipo: 'gerente', gerente: 'financeiro' }, nivel: 'rotina', autonomia: 'A', prova: 'p' }, { titulo: 'Decidir', executor: { tipo: 'pessoa', id: 3 }, nivel: 'critico', autonomia: 'C', prova: 'p' }] };
    const t = tarefasDaRodada(proc, { rotulo: 'S1', prazo: '2026-12-22' });
    assert.deepEqual(t.map((x) => [x.responsibleId, x.gerente]), [[7, 'financeiro'], [3, null]]);
    assert.ok(passosDoCaso('Recebo o pedido no WhatsApp.\nDepois faço o orçamento na planilha.\nMando para o cliente').length >= 3);
    for (const m of CATALOGO) assert.ok(rascunhoDoModelo(m).passos.every((p) => !(p.executor.tipo === 'gerente' && p.autonomia === 'C')), m.id);
    assert.equal(estadoDoMetodo('falado', 3).id, 'falado');
    assert.equal(estadoDoMetodo('confirmado', 1).id, 'medido');
  });
});

describe('Processos: fluxo na empresa', () => {
  let P;
  let dono;
  let leo;
  let outro;
  let leoId;
  let donoId;
  let procId;

  before(async () => {
    P = await startPlatform();
    dono = P.client();
    await dono.post('/api/auth/signup', { name: 'Ana', company: 'Empresa Processos', email: 'ana@proc.com', password: 'senhaforte1', acceptTerms: true });
    await dono.post('/api/team/members', { name: 'Leo', email: 'leo@proc.com', role: 'responsavel', password: 'senhaforte1', area: 'Financeiro' });
    leo = P.client();
    await leo.post('/api/auth/login', { email: 'leo@proc.com', password: 'senhaforte1' });
    outro = P.client();
    await outro.post('/api/auth/signup', { name: 'Rui', company: 'Outra Processos', email: 'rui@proc.com', password: 'senhaforte1', acceptTerms: true });
    const org = await P.db.get("SELECT id FROM organizations WHERE name = 'Empresa Processos'");
    leoId = (await P.db.get("SELECT id FROM users WHERE email = 'leo@proc.com'")).id;
    donoId = (await P.db.get("SELECT id FROM users WHERE email = 'ana@proc.com'")).id;
    if (!(await P.db.get("SELECT id FROM agents WHERE org_id = $1 AND gestor = 'financeiro'", [org.id]))) {
      await P.db.run("INSERT INTO agents (org_id, name, area, role_description, gestor, status) VALUES ($1, 'Gerente Financeiro', 'Financeiro', 'Gerente.', 'financeiro', 'publicado')", [org.id]);
    }
  });
  after(async () => {
    await P.stop();
  });

  it('o catálogo vira rascunho; salvo, o processo nasce falado e não roda', async () => {
    const l = await dono.get('/api/processos-empresa');
    assert.equal(l.status, 200, JSON.stringify(l.body));
    assert.ok(l.body.catalogo.some((m) => m.id === 'fin-caixa'));
    assert.equal(l.body.entrevista.length, 7);
    const r = (await dono.post('/api/processos-empresa/rascunho', { modelo: 'fin-caixa' })).body.rascunho;
    assert.equal(r.passos[0].executor.tipo, 'gerente');
    assert.equal((await dono.post('/api/processos-empresa', { ...r, responsavelId: leoId })).status, 400, 'passo de pessoa sem executor');
    r.passos = r.passos.map((p) => (p.executor.tipo === 'pessoa' ? { ...p, executor: { tipo: 'pessoa', id: donoId } } : p));
    r.cadencia = { tipo: 'diaria', prazoDias: 0 };
    const c = await dono.post('/api/processos-empresa', { ...r, responsavelId: leoId });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    procId = c.body.id;
    const d = (await dono.get(`/api/processos-empresa/${procId}`)).body.processo;
    assert.equal(d.status, 'falado');
    assert.equal(d.metodo.id, 'falado');
    assert.equal((await dono.post(`/api/processos-empresa/${procId}/rodar`)).status, 409);
    const { rodarProcessos } = await import('../../server/processos.js');
    assert.equal(await rodarProcessos(em('2026-12-22')), 0, 'falado não roda');
  });

  it('o responsável confirma; a cadência gera uma rodada só por dia, com tarefa por passo', async () => {
    assert.equal((await outro.post(`/api/processos-empresa/${procId}/confirmar`)).status, 404, 'outra empresa');
    assert.equal((await leo.post(`/api/processos-empresa/${procId}/confirmar`)).status, 200, 'o responsável confirma o desenho');
    const { rodarProcessos } = await import('../../server/processos.js');
    assert.equal(await rodarProcessos(em('2026-12-22')), 1);
    assert.equal(await rodarProcessos(em('2026-12-22')), 0, 'mesmo dia não duplica');
    assert.equal(await rodarProcessos(em('2026-12-26')), 0, 'sábado não roda');
    const tasks = await P.db.all('SELECT * FROM tasks WHERE processo_id = $1 ORDER BY passo', [procId]);
    assert.equal(tasks.length, 3);
    assert.deepEqual(tasks.map((t) => t.responsible_id), [leoId, leoId, donoId]);
    assert.ok(tasks.every((t) => t.state === 2 && t.origin === 'processo' && t.due_date));
  });

  it('o gerente de IA executa o passo dele; a tarefa vai para validação e uma pessoa valida', async () => {
    P.fakes.claude.queue.push({ content: [{ type: 'text', text: 'Saldo levantado: não medido, ERP não conectado.' }], stop_reason: 'end_turn' });
    P.fakes.claude.queue.push({ content: [{ type: 'text', text: 'Avisei o responsável do que vence.' }], stop_reason: 'end_turn' });
    await P.drainJobs();
    const tasks = await P.db.all('SELECT * FROM tasks WHERE processo_id = $1 ORDER BY passo', [procId]);
    assert.equal(tasks[0].state, 5, JSON.stringify(tasks[0]));
    assert.match(tasks[0].evidence.note, /Feito pelo Gerente Financeiro/);
    assert.equal(tasks[0].confirmed_by, null, 'o agente não confirma como pessoa');
    assert.equal(tasks[2].state, 2, 'passo C da pessoa não é tocado pelo gerente');
    const pedido = JSON.stringify(P.fakes.claude.requests.at(-2) || {});
    assert.ok(pedido.includes('Autonomia A'));
    assert.ok(pedido.includes('não medido'));
    // Quem confere o que o gerente fez é o responsável pelo processo (ele não executou o passo).
    const lista = (await leo.get('/api/tasks')).body;
    const vista = (lista.tasks || lista).find((t) => t.id === tasks[0].id);
    assert.equal(vista?.canValidate, true, 'o responsável vê o botão de validar');
    const v = await leo.post(`/api/tasks/${tasks[0].id}/validate`, { approved: true });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.equal((await P.db.get('SELECT validated_by FROM tasks WHERE id = $1', [tasks[0].id])).validated_by, leoId);
    const reg = (await dono.get(`/api/processos-empresa/${procId}`)).body;
    assert.equal(reg.rodadas.length, 1);
    assert.equal(reg.rodadas[0].tarefas[0].fechada, true);
    assert.equal(reg.rodadas[0].tarefas[0].agente, 'Gerente Financeiro');
  });

  it('editar volta para falado e para de rodar até nova confirmação; a outra empresa não vê', async () => {
    const d = (await dono.get(`/api/processos-empresa/${procId}`)).body.processo.dados;
    assert.equal((await dono.put(`/api/processos-empresa/${procId}`, { ...d, objetivo: 'Saber o caixa toda manhã', motivo: 'ajuste' })).status, 200);
    const p = (await dono.get(`/api/processos-empresa/${procId}`)).body.processo;
    assert.equal(p.status, 'falado');
    assert.equal(p.versao, 2);
    const { rodarProcessos } = await import('../../server/processos.js');
    assert.equal(await rodarProcessos(em('2026-12-23')), 0);
    assert.equal((await outro.get('/api/processos-empresa')).body.processos.length, 0);
    assert.equal((await outro.get(`/api/processos-empresa/${procId}`)).status, 404);
    assert.equal((await leo.del(`/api/processos-empresa/${procId}`)).status, 403, 'só o dono exclui');
    const acoes = (await P.db.all("SELECT action FROM audit_log WHERE entity IN ('processo','task')")).map((x) => x.action);
    for (const a of ['descreveu um processo', 'confirmou o desenho do processo', 'gerou a rodada do processo', 'executou um passo do processo', 'alterou um processo']) assert.ok(acoes.includes(a), a);
  });

  it('a entrevista de 7 perguntas vira rascunho com o caso real em passos', async () => {
    const r = await dono.post('/api/processos-empresa/rascunho', { entrevista: { titulo: 'Orçamentos', area: 'comercial', objetivo: 'Responder todo orçamento', caso: 'O cliente pede no WhatsApp.\nEu monto o orçamento na planilha.\nMando o PDF e espero.', riscos: 'Esquecer de responder' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.rascunho.passos.length, 3);
    assert.equal(r.body.rascunho.passos[0].autonomia, 'C', 'da entrevista, tudo começa com pessoa');
    assert.match(r.body.rascunho.correcoes, /Esquecer/);
  });
});
