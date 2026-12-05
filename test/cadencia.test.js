// T-407: horário comercial por empresa e diretriz "nada no domingo". Fora do horário, a tarefa agendada espera.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { HORARIO_PADRAO, horarioEfetivo, dentroDoHorario, proximaAbertura, validarHorario, diasFechadosPorDiretriz, descreverHorario, CadenciaError } from '../domain/cadencia.js';

// Horários de Brasília escritos em UTC (+3h).
const sab11h = new Date('2026-12-05T14:00:00Z');
const sab13h = new Date('2026-12-05T16:00:00Z');
const dom10h = new Date('2026-12-06T13:00:00Z');
const seg8h = new Date('2026-12-07T11:00:00Z');

describe('Horário comercial (regras)', () => {
  it('sabe se está aberto e quando abre de novo', () => {
    const h = horarioEfetivo(HORARIO_PADRAO);
    assert.equal(dentroDoHorario(sab11h, h), true);
    assert.equal(dentroDoHorario(sab13h, h), false, 'sábado fecha ao meio-dia');
    assert.equal(proximaAbertura(sab11h, h).getTime(), sab11h.getTime(), 'aberto: vale o próprio instante');
    assert.equal(proximaAbertura(sab13h, h).toISOString(), seg8h.toISOString(), 'domingo fechado: segunda às 08:00');
  });

  it('a diretriz "nada no domingo" fecha o dia mesmo com horário cadastrado', () => {
    const todo = validarHorario({ dias: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { abre: '08:00', fecha: '18:00' }])) });
    assert.equal(dentroDoHorario(dom10h, horarioEfetivo(todo)), true);
    const h = horarioEfetivo(todo, ['Nada no domingo']);
    assert.deepEqual(h.fechadosPorDiretriz, [0]);
    assert.equal(dentroDoHorario(dom10h, h), false);
    assert.equal(proximaAbertura(dom10h, h).toISOString(), seg8h.toISOString());
    assert.deepEqual([...diasFechadosPorDiretriz(['Sem cobrança aos sábados', 'Domingo é dia de promoção'])], [6], 'só fecha com negação');
    assert.deepEqual([...diasFechadosPorDiretriz(['Nada no domingo, nem sábado à tarde'])], [0], 'sábado à tarde não fecha o sábado inteiro');
  });

  it('recusa horário inválido e descreve o válido', () => {
    assert.throws(() => validarHorario({ dias: { 1: { abre: '18:00', fecha: '08:00' } } }), CadenciaError);
    assert.throws(() => validarHorario({ dias: { 1: { abre: '8h', fecha: '18:00' } } }), /HH:MM/);
    assert.throws(() => validarHorario({ dias: {} }), /um dia aberto/);
    assert.equal(descreverHorario(horarioEfetivo(HORARIO_PADRAO)), 'segunda a sexta 08:00–18:00; sábado 08:00–12:00; domingo fechado');
  });
});

describe('Horário comercial (API e agenda)', () => {
  let P;
  before(async () => {
    P = await startPlatform();
  });
  after(async () => {
    await P.stop();
  });

  it('cadastra o horário, isola entre empresas e adia a tarefa agendada fora do horário', async () => {
    const a = P.client();
    await a.post('/api/auth/signup', { name: 'Ana', company: 'Empresa A', email: 'ana@a.com', password: 'senhaforte1' });
    const b = P.client();
    await b.post('/api/auth/signup', { name: 'Beto', company: 'Empresa B', email: 'beto@b.com', password: 'senhaforte1' });

    const g = (await a.get('/api/business-hours')).body;
    assert.equal(g.padrao, true);
    assert.equal((await a.put('/api/business-hours', { hours: { dias: { 1: { abre: '19:00', fecha: '07:00' } } } })).status, 400);

    const todos = { dias: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { abre: '07:00', fecha: '22:00' }])) };
    const put = await a.put('/api/business-hours', { hours: todos });
    assert.equal(put.status, 200);
    assert.equal(put.body.padrao, false);
    assert.equal((await b.get('/api/business-hours')).body.padrao, true, 'outra empresa segue no padrão');

    await a.post('/api/directives', { text: 'Nada no domingo', scope: 'Todos' });
    const e = (await a.get('/api/business-hours')).body;
    assert.deepEqual(e.fechadosPorDiretriz, ['domingo']);
    assert.equal(e.efetivo[0], null);

    const audit = (await a.get('/api/audit')).body;
    assert.ok(JSON.stringify(audit).includes('mudou o horário comercial'));

    // Tarefa agendada que vence no domingo fica para segunda às 07:00.
    const { db } = await import('../server/db.js');
    const { enqueueDueSchedules } = await import('../server/schedules.js');
    const org = await db.get("SELECT id FROM organizations WHERE name = 'Empresa A'");
    const agent = await db.get('INSERT INTO agents (org_id, name, area) VALUES ($1, $2, $3) RETURNING id', [org.id, 'Secretária', 'Interlocutor']);
    const s = await db.get(
      `INSERT INTO agent_schedules (org_id, agent_id, title, instruction, frequency, run_time, active, next_run_at)
       VALUES ($1, $2, 'Lembrete', 'Lembrar a equipe', 'diario', '10:00', true, $3) RETURNING id`,
      [org.id, agent.id, dom10h],
    );
    assert.equal(await enqueueDueSchedules(dom10h), 0, 'domingo não executa');
    const row = await db.get('SELECT next_run_at FROM agent_schedules WHERE id = $1', [s.id]);
    assert.equal(new Date(row.next_run_at).toISOString(), '2026-12-07T10:00:00.000Z', 'segunda às 07:00 de Brasília');
  });
});
