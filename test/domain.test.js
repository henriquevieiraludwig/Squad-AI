// Núcleo de domínio do PENN App: fórmulas, tarefas de 6 estados, autonomia e PENN informal.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { margemContribuicao, pontoEquilibrio, cmv, gut, desempenho, coberturaEquilibrio, FormulaError } from '../domain/formulas.js';
import { newTask, schedule, advanceByDate, confirm, validate, escalation, situation, TaskError } from '../domain/tasks.js';
import { normalizePolicy, decide, parseMoney, AutonomyError } from '../domain/autonomy.js';
import { completeness, chapterCompleteness, directivesForPrompt } from '../domain/penn.js';

describe('fórmulas oficiais', () => {
  it('margem de contribuição = faturamento − (CMV + impostos + taxas)', () => {
    // Exemplo das telas: 412.800 − (186.100 + 27.700 + 14.680) = 184.320 (44,65%)
    const r = margemContribuicao({ faturamento: 412800, cmv: 186100, impostos: 27700, taxasCartao: 14680 });
    assert.equal(r.valor, 184320);
    assert.equal(r.percentual, 44.65);
    assert.deepEqual(r.reservas, []);
  });

  it('registra reserva de 6% e 2% quando faltam impostos e taxas', () => {
    const r = margemContribuicao({ faturamento: 100000, cmv: 40000 });
    assert.equal(r.impostos, 6000);
    assert.equal(r.taxasCartao, 2000);
    assert.equal(r.valor, 52000);
    assert.equal(r.reservas.length, 2);
  });

  it('ponto de equilíbrio = custo fixo ÷ (MC% ÷ 100)', () => {
    // Exemplo das telas: 148.900 ÷ 0,4465 = 333.482,64 (a tela arredonda a MC%)
    assert.equal(pontoEquilibrio({ custoFixo: 148900, mcPercentual: 44.65 }).valor, 333482.64);
    assert.throws(() => pontoEquilibrio({ custoFixo: 1000, mcPercentual: 0 }), FormulaError);
    assert.equal(coberturaEquilibrio({ faturamento: 412800, pontoEquilibrio: 333482.64 }).percentual, 123.78);
  });

  it('CMV = estoque inicial + compras − estoque final', () => {
    assert.equal(cmv({ estoqueInicial: 30000, compras: 180000, estoqueFinal: 23900 }).valor, 186100);
    assert.throws(() => cmv({ estoqueInicial: 0, compras: 10, estoqueFinal: 100 }), /negativo/);
    assert.throws(() => cmv({ estoqueInicial: 1, compras: null, estoqueFinal: 1 }), /obrigatórios/);
  });

  it('GUT e cor de desempenho', () => {
    assert.deepEqual(gut({ g: 5, u: 4, t: 4 }), { nota: 80, faixa: 'vermelho' });
    assert.deepEqual(gut({ g: 4, u: 4, t: 3 }), { nota: 48, faixa: 'ambar' });
    assert.deepEqual(gut({ g: 3, u: 2, t: 2 }), { nota: 12, faixa: 'verde' });
    assert.throws(() => gut({ g: 6, u: 1, t: 1 }), FormulaError);
    assert.equal(desempenho({ realizado: 83, esperado: 70 }).faixa, 'verde');
    assert.equal(desempenho({ realizado: 65, esperado: 70 }).faixa, 'ambar');
    assert.equal(desempenho({ realizado: 47, esperado: 70 }).faixa, 'vermelho');
  });
});

describe('tarefa de 6 estados', () => {
  const base = { what: 'Renegociar fornecedor de hortifruti', why: 'CMV acima do orçado', responsibleId: 7, dueDate: '2026-12-04', level: 'importante' };

  it('RN-06: tarefa sem responsável não é criada', () => {
    assert.throws(() => newTask({ ...base, responsibleId: null }), /responsável/);
    assert.throws(() => newTask({ ...base, why: '' }), /por quê/);
    assert.equal(newTask(base).state, 1);
  });

  it('segue Entrada → Agenda → Lembrete → Execução → Validação → Fechamento', () => {
    let t = schedule(newTask(base));
    assert.equal(t.state, 2);
    t = advanceByDate(t, new Date('2026-12-03T12:00:00Z'));
    assert.equal(t.state, 3);
    t = advanceByDate(t, new Date('2026-12-04T12:00:00Z'));
    assert.equal(t.state, 4);
    t = confirm(t, { actorId: 7, evidence: { file: 'proposta.pdf' } });
    assert.equal(t.state, 5);
    assert.equal(situation(t).label, 'Confirmada, falta validar');
    t = validate(t, { actorId: 1 });
    assert.equal(t.state, 6);
    assert.equal(situation(t).label, 'Validada');
  });

  it('RN-05: quem confirmou não valida; evidência insuficiente volta ao 4', () => {
    const t = confirm({ ...newTask(base), state: 4 }, { actorId: 7, evidence: { note: 'Feito, proposta enviada' } });
    assert.throws(() => validate(t, { actorId: 7 }), /Confirmar não é validar/);
    const back = validate(t, { actorId: 1, approved: false, note: 'Falta a proposta assinada' });
    assert.equal(back.state, 4);
  });

  it('só o responsável confirma; crítica exige arquivo de evidência', () => {
    const t = { ...newTask({ ...base, level: 'critico' }), state: 4 };
    assert.throws(() => confirm(t, { actorId: 8, evidence: { file: 'x.pdf' } }), /responsável/);
    assert.throws(() => confirm(t, { actorId: 7, evidence: { note: 'feito' } }), /verificável/);
    assert.equal(confirm({ ...newTask({ ...base, level: 'rotina' }), state: 4 }, { actorId: 7 }).state, 5);
  });

  it('régua: crítico D+1 lembra, D+3 vai ao dono, 3 ciclos renegocia; rotina D+3 e D+7', () => {
    const crit = { ...newTask({ ...base, level: 'critico' }), state: 4 };
    assert.equal(escalation(crit, new Date('2026-12-05')).status, 'lembrete');
    assert.deepEqual(
      (({ status, to }) => ({ status, to }))(escalation(crit, new Date('2026-12-07'))),
      { status: 'escalar', to: 'dono' },
    );
    assert.equal(escalation(crit, new Date('2026-12-13')).to, 'renegociação');
    const rot = { ...newTask({ ...base, level: 'rotina' }), state: 4 };
    assert.equal(escalation(rot, new Date('2026-12-06')).status, 'em_dia');
    assert.equal(escalation(rot, new Date('2026-12-07')).status, 'lembrete');
    assert.equal(escalation(rot, new Date('2026-12-11')).to, 'superior');
    assert.equal(situation(crit, new Date('2026-12-07')).label, 'Atrasada D+3');
  });
});

describe('autonomia', () => {
  it('o gateway recusa "auto" sem limite em ação de escrita', () => {
    assert.throws(() => normalizePolicy({ mode: 'auto', risk: 'write' }), AutonomyError);
    assert.throws(() => normalizePolicy({ mode: 'auto', autonomyLevel: 2, limit: 'até R$ 100' }), /nível 3/);
    assert.deepEqual(normalizePolicy({ mode: 'auto', autonomyLevel: 3, limit: 'até R$ 500' }), { mode: 'auto', autonomyLevel: 3, limit: 'até R$ 500' });
    assert.equal(normalizePolicy({ mode: 'auto', risk: 'read' }).mode, 'auto');
  });

  it('decide pela política e pelo teto em reais', () => {
    const p = { mode: 'auto', autonomyLevel: 3, limit: 'até R$ 1.500,00' };
    assert.equal(parseMoney(p.limit), 1500);
    assert.equal(decide(p, { amount: 1200 }), 'executa');
    assert.equal(decide(p, { amount: 1800 }), 'aprovacao');
    assert.equal(decide({ mode: 'auto', autonomyLevel: 3, limit: null }), 'aprovacao');
    assert.equal(decide({ mode: 'approval', autonomyLevel: 2 }), 'aprovacao');
    assert.equal(decide({ mode: 'off' }), 'bloqueada');
  });
});

describe('PENN informal', () => {
  it('completude por capítulo e total como nas telas (38%)', () => {
    const counts = [12, 9, 7, 5, 4, 2, 0, 0, 0];
    const fragments = counts.flatMap((n, i) => Array.from({ length: n }, () => ({ chapter: i + 1, origin: 'Conversas' })));
    const c = completeness(fragments);
    assert.deepEqual(c.chapters.map((x) => x.percent), [100, 80, 60, 40, 40, 20, 0, 0, 0]);
    assert.equal(c.total, 38);
    assert.equal(c.missing, 3);
    assert.equal(chapterCompleteness(0), 0);
  });

  it('diretrizes ativas entram no contexto; revogadas não', () => {
    const txt = directivesForPrompt([
      { text: 'Nunca dar desconto acima de 10% sem falar comigo', scope: 'todos' },
      { text: 'Antiga', revokedAt: '2026-11-01' },
    ]);
    assert.match(txt, /desconto acima de 10%/);
    assert.doesNotMatch(txt, /Antiga/);
    assert.equal(directivesForPrompt([]), '');
  });
});
