// Gestor Comercial IA, fase 4.4: agendamento sem conflito. Cálculo dos horários livres (puro) e o fluxo completo:
// o agente oferece horários da agenda da empresa, o lead escolhe, o rascunho guarda a escolha e, na aprovação, a
// agenda é conferida de novo e o evento criado; horário ocupado bloqueia a aprovação e nada sai para o lead.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { assinar, payload, prepararEmpresa, CONFIG_AGENTE, saidaAgente, chamarFerramenta } from './comercial-helpers.js';
import { horariosLivres, instanteLocal, textoHorario, conflita, horarioAindaValido, dataLocal } from '../domain/agendaComercial.js';

const SP = 'America/Sao_Paulo';
const HORARIO = { dias: [1, 2, 3, 4, 5], inicio: '09:00', fim: '18:00', fuso: SP };

describe('Comercial IA: horários livres (puro)', () => {
  it('converte hora local do fuso para UTC e escreve o horário para o lead', () => {
    assert.equal(new Date(instanteLocal('2026-12-22', '14:00', SP)).toISOString(), '2026-12-22T17:00:00.000Z');
    assert.equal(new Date(instanteLocal('2026-12-22', '14:00', 'America/Noronha')).toISOString(), '2026-12-22T16:00:00.000Z');
    assert.equal(textoHorario('2026-12-22T17:00:00Z', SP), 'terça-feira, 22/12, às 14h');
    assert.equal(textoHorario('2026-12-22T17:30:00Z', SP), 'terça-feira, 22/12, às 14h30');
    assert.equal(dataLocal('2026-12-23T02:00:00Z', SP), '2026-12-22');
  });

  it('respeita antecedência, horário de atendimento e eventos ocupados; uma opção por dia', () => {
    const agora = Date.parse('2026-12-21T12:00:00Z'); // segunda, 9h em Brasília
    const livres = horariosLivres({ horario: HORARIO, agora, duracaoMin: 30, antecedenciaHoras: 2 });
    assert.deepEqual(livres.map((h) => h.texto), ['segunda-feira, 21/12, às 11h', 'terça-feira, 22/12, às 9h', 'quarta-feira, 23/12, às 9h']);
    const ocupados = [{ inicio: '2026-12-21T14:00:00Z', fim: '2026-12-21T15:00:00Z' }, { inicio: '2026-12-22T11:00:00Z', fim: '2026-12-22T21:00:00Z' }];
    const l2 = horariosLivres({ horario: HORARIO, ocupados, agora, duracaoMin: 30, antecedenciaHoras: 2 });
    assert.deepEqual(l2.map((h) => h.texto), ['segunda-feira, 21/12, às 12h', 'quarta-feira, 23/12, às 9h', 'quinta-feira, 24/12, às 9h']);
    for (const h of l2) assert.equal(conflita(Date.parse(h.inicio), Date.parse(h.fim), ocupados), false);
  });

  it('pula fim de semana, não passa do fim do expediente e aceita reunião encostada em outra', () => {
    const sexta = Date.parse('2026-12-25T20:00:00Z'); // sexta, 17h: com 2h de antecedência, só segunda
    assert.deepEqual(horariosLivres({ horario: HORARIO, agora: sexta, duracaoMin: 60, antecedenciaHoras: 2 }).map((h) => h.texto)[0], 'segunda-feira, 28/12, às 9h');
    const umDia = horariosLivres({ horario: HORARIO, agora: Date.parse('2026-12-21T12:00:00Z'), duracaoMin: 30, antecedenciaHoras: 1, periodo: '2026-12-23' });
    assert.deepEqual(umDia.map((h) => h.texto), ['quarta-feira, 23/12, às 9h', 'quarta-feira, 23/12, às 13h', 'quarta-feira, 23/12, às 17h30']);
    assert.equal(conflita(Date.parse('2026-12-23T13:00:00Z'), Date.parse('2026-12-23T13:30:00Z'), [{ inicio: '2026-12-23T12:30:00Z', fim: '2026-12-23T13:00:00Z' }]), false);
  });

  it('data no passado, longe demais ou sem expediente não tem horário', () => {
    const agora = Date.parse('2026-12-21T12:00:00Z');
    assert.deepEqual(horariosLivres({ horario: HORARIO, agora, periodo: '2026-12-18' }), []);
    assert.deepEqual(horariosLivres({ horario: HORARIO, agora, periodo: '2027-03-30' }), []);
    assert.deepEqual(horariosLivres({ horario: HORARIO, agora, periodo: '2026-12-26' }), []); // sábado
    assert.deepEqual(horariosLivres({ horario: { dias: [], inicio: '', fim: '' }, agora }), []);
  });

  it('o horário escolhido ainda vale na aprovação?', () => {
    const agora = Date.parse('2026-12-21T12:00:00Z');
    assert.equal(horarioAindaValido({ horario: HORARIO, inicio: '2026-12-22T12:00:00Z', agora, duracaoMin: 30, antecedenciaHoras: 2 }), true);
    assert.equal(horarioAindaValido({ horario: HORARIO, inicio: '2026-12-21T13:00:00Z', agora, duracaoMin: 30, antecedenciaHoras: 2 }), false, 'antecedência');
    assert.equal(horarioAindaValido({ horario: HORARIO, inicio: '2026-12-22T20:45:00Z', agora, duracaoMin: 30, antecedenciaHoras: 2 }), false, 'passa das 18h');
    assert.equal(horarioAindaValido({ horario: HORARIO, inicio: '2026-12-26T13:00:00Z', agora, duracaoMin: 30, antecedenciaHoras: 2 }), false, 'sábado');
  });
});

// Resultado da última ferramenta no pedido ao modelo (a resposta falsa depende dele).
function resultado(pedido) {
  for (let i = pedido.messages.length - 1; i >= 0; i -= 1) {
    const c = pedido.messages[i].content;
    const r = Array.isArray(c) && c.find((b) => b.type === 'tool_result');
    if (r) return JSON.parse(typeof r.content === 'string' ? r.content : r.content.map((x) => x.text).join(''));
  }
  return null;
}

describe('Comercial IA: agendamento sem conflito', () => {
  let P;
  let A;
  let B;
  let n = 0;
  const entrar = async (E, from, texto) => {
    const body = payload(`wamid.AG${++n}`, from, texto);
    assert.equal(await P.raw('POST', `/api/webhooks/whatsapp/${E.key}`, body, assinar(body)), 200);
    await P.drainJobs();
  };
  const conversaDe = (E, from) => P.db.get('SELECT c.* FROM com_conversas c JOIN com_contatos k ON k.id = c.contato_id WHERE c.org_id = $1 AND k.endereco = $2', [E.orgId, from]);
  const rascunho = (convId) => P.db.get("SELECT * FROM com_mensagens WHERE conversa_id = $1 AND status = 'rascunho' ORDER BY id DESC LIMIT 1", [convId]);
  const auditou = (orgId, action) => P.db.get('SELECT * FROM audit_log WHERE org_id = $1 AND action = $2 ORDER BY id DESC LIMIT 1', [orgId, action]);
  const AGENDA = { provedor: 'microsoft', reuniaoMinutos: 30, antecedenciaHoras: 2, titulo: 'Conversa com {{empresa_nome}}' };

  // Turno do agente que oferece os horários que a ferramenta devolveu.
  const ofereceHorarios = (guardar) => [
    chamarFerramenta('consultar_horarios', {}),
    (pedido) => {
      const r = resultado(pedido);
      guardar(r);
      if (!r.disponivel) return saidaAgente({ acao: 'handoff', mensagem: 'Vou pedir para uma pessoa da equipe combinar o horário com você.', motivo_handoff: 'agenda indisponível' });
      return saidaAgente({ acao: 'perguntar', mensagem: `Tenho estes horários para uma conversa de 30 minutos: ${r.horarios.map((h) => h.texto).join('; ')}. Qual fica melhor?` });
    },
  ];

  before(async () => {
    P = await startPlatform();
    A = await prepararEmpresa(P, { email: 'dona@agenda-a.test', empresa: 'Idiomas A' });
    B = await prepararEmpresa(P, { email: 'dona@agenda-b.test', empresa: 'Idiomas B' });
    const { saveIntegration } = await import('../server/connectors/index.js');
    await saveIntegration(A.orgId, 'microsoft', { creds: { access_token: 'tok', refresh_token: 'r', expires_at: Date.now() + 3600_000 }, accountLabel: 'agenda@a.test' });
    await saveIntegration(B.orgId, 'google', { creds: { access_token: 'gtok', refresh_token: 'r', expires_at: Date.now() + 3600_000 }, accountLabel: 'agenda@b.test' });
    assert.equal((await A.c.put('/api/comercial/agente', { ...CONFIG_AGENTE, agenda: AGENDA })).status, 200);
    assert.equal((await B.c.put('/api/comercial/agente', { ...CONFIG_AGENTE, agenda: { ...AGENDA, provedor: 'google' } })).status, 200);
    for (const E of [A, B]) assert.equal((await E.c.put('/api/comercial/config', { modo: 'aprovacao' })).status, 200);
  });
  after(async () => {
    await P.stop();
  });

  let conv;
  let ofertados;
  let escolhido;
  it('o agente oferece horários livres da agenda (evento ocupado fica de fora)', async () => {
    // Um evento ocupado no primeiro horário que seria oferecido.
    const { configAgenteDe } = await import('../domain/agenteComercial.js');
    const cfg = configAgenteDe({ ...CONFIG_AGENTE, agenda: AGENDA });
    const primeiro = horariosLivres({ horario: cfg.horario, agora: Date.now(), duracaoMin: 30, antecedenciaHoras: 2 })[0];
    P.fakes.graph.eventos.push({ start: { dateTime: primeiro.inicio.slice(0, 19) }, end: { dateTime: primeiro.fim.slice(0, 19) }, showAs: 'busy' });
    // Evento marcado como livre não bloqueia nada.
    P.fakes.graph.eventos.push({ start: { dateTime: '2020-01-01T00:00:00' }, end: { dateTime: '2099-01-01T00:00:00' }, showAs: 'free' });

    let r;
    P.fakes.claude.queue.push(...ofereceHorarios((x) => (r = x)));
    await entrar(A, '5511922220001', 'Quero marcar uma conversa');
    assert.equal(r.disponivel, true, JSON.stringify(r));
    assert.equal(r.horarios.length, 3);
    assert.ok(!r.horarios.some((h) => h.inicio === primeiro.inicio), 'o horário ocupado não é oferecido');
    conv = await conversaDe(A, '5511922220001');
    ofertados = conv.horarios_ofertados;
    assert.deepEqual(ofertados, r.horarios.map((h) => h.inicio));
    const d = await rascunho(conv.id);
    assert.ok(d, 'a oferta é um rascunho');
    assert.equal((await A.c.post(`/api/comercial/conversas/${conv.id}/rascunhos/${d.id}/aprovar`, {})).status, 200);
  });

  let draft;
  it('o lead escolhe: o rascunho guarda o agendamento e nada é criado antes da aprovação', async () => {
    escolhido = ofertados[1];
    P.fakes.claude.queue.push(chamarFerramenta('agendar_reuniao', { horario: escolhido }), (pedido) => {
      const r = resultado(pedido);
      return saidaAgente({ acao: 'agendar', mensagem: `Combinado: ${r.texto}, uma conversa de 30 minutos.` });
    });
    await entrar(A, '5511922220001', 'Pode ser a segunda opção');
    draft = await rascunho(conv.id);
    assert.ok(draft, 'rascunho com agendamento');
    assert.equal(draft.meta.agendamento.horario, escolhido);
    assert.equal(P.fakes.graph.criados.length, 0, 'nenhum evento antes da aprovação');
  });

  it('horário que ficou ocupado bloqueia a aprovação: 409, nada enviado, nenhum evento', async () => {
    const sent = P.fakes.whatsapp.sent.length;
    const fim = new Date(Date.parse(escolhido) + 30 * 60_000).toISOString();
    P.fakes.graph.eventos.push({ start: { dateTime: escolhido.slice(0, 19) }, end: { dateTime: fim.slice(0, 19) }, showAs: 'busy', marca: 'conflito' });
    const r = await A.c.post(`/api/comercial/conversas/${conv.id}/rascunhos/${draft.id}/aprovar`, {});
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.body.codigo, 'ocupado');
    assert.equal(P.fakes.whatsapp.sent.length, sent);
    assert.equal(P.fakes.graph.criados.length, 0);
    assert.equal((await rascunho(conv.id)).id, draft.id, 'o rascunho continua para descartar');
    assert.ok(await auditou(A.orgId, 'comercial.reuniao_recusada'));
    P.fakes.graph.eventos = P.fakes.graph.eventos.filter((e) => e.marca !== 'conflito');
  });

  it('agenda livre: aprovar cria o evento, marca a reunião no lead e envia a mensagem', async () => {
    const sent = P.fakes.whatsapp.sent.length;
    const r = await A.c.post(`/api/comercial/conversas/${conv.id}/rascunhos/${draft.id}/aprovar`, {});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(P.fakes.whatsapp.sent.length, sent + 1);
    assert.equal(P.fakes.graph.criados.length, 1);
    const ev = P.fakes.graph.criados[0];
    assert.equal(ev.subject, 'Conversa com Idiomas A');
    assert.equal(`${ev.start.dateTime}.000Z`, escolhido);
    assert.deepEqual(ev.attendees, [], 'lead do WhatsApp: nenhum e-mail coletado só para o convite');
    const reu = await P.db.get('SELECT * FROM com_reunioes WHERE org_id = $1', [A.orgId]);
    assert.equal(reu.status, 'criada');
    assert.equal(reu.evento_id, 'evt1');
    assert.equal(r.body.reuniao.id, reu.id);
    const lead = await P.db.get('SELECT etapa FROM com_leads WHERE contato_id = $1', [conv.contato_id]);
    assert.equal(lead.etapa, 'reuniao_agendada');
    assert.ok(await auditou(A.orgId, 'comercial.reuniao_criada'));
    assert.equal((await A.c.post(`/api/comercial/conversas/${conv.id}/rascunhos/${draft.id}/aprovar`, {})).status, 404, 'aprovar de novo não cria nada');
  });

  it('idempotente por rascunho e sem dois leads no mesmo horário', async () => {
    const { confirmarReuniao, AgendaError } = await import('../server/comercial/agenda.js');
    const { configAgenteDe } = await import('../domain/agenteComercial.js');
    const cfgAgente = configAgenteDe({ ...CONFIG_AGENTE, agenda: AGENDA });
    const de = await confirmarReuniao(A.orgId, { cfgAgente, conversaId: conv.id, mensagemId: draft.id, agendamento: { horario: escolhido }, aprovadoPor: null });
    assert.equal(de.repetida, true);
    assert.equal(P.fakes.graph.criados.length, 1);

    // Outro lead: a agenda externa ainda não mostra o evento, mas a reserva do PENN já ocupa o horário.
    P.fakes.graph.criados.length = 0;
    let r;
    P.fakes.claude.queue.push(...ofereceHorarios((x) => (r = x)));
    await entrar(A, '5511922220002', 'Quero marcar');
    assert.equal(r.disponivel, true);
    assert.ok(!r.horarios.some((h) => h.inicio === escolhido), 'horário reservado não é oferecido');
    const outra = await conversaDe(A, '5511922220002');
    await assert.rejects(
      () => confirmarReuniao(A.orgId, { cfgAgente, conversaId: outra.id, mensagemId: 999999, agendamento: { horario: escolhido }, aprovadoPor: null }),
      (e) => e instanceof AgendaError && e.codigo === 'ocupado',
    );
    assert.equal(P.fakes.graph.criados.length, 0, 'nenhum evento duplicado');
  });

  it('agenda fora do ar: o agente recebe "indisponível" e passa para uma pessoa', async () => {
    P.fakes.graph.falharAgenda = 1;
    let r;
    P.fakes.claude.queue.push(...ofereceHorarios((x) => (r = x)));
    await entrar(A, '5511922220003', 'Quero agendar');
    assert.equal(r.disponivel, false);
    assert.match(r.motivo, /indisponível/);
    const c = await conversaDe(A, '5511922220003');
    assert.equal(c.estado, 'com_pessoa');
  });

  it('Google: evento de dia inteiro bloqueia o dia; cada empresa só vê a própria agenda', async () => {
    const { configAgenteDe } = await import('../domain/agenteComercial.js');
    const cfg = configAgenteDe({ ...CONFIG_AGENTE, agenda: { ...AGENDA, provedor: 'google' } });
    const dia = dataLocal(horariosLivres({ horario: cfg.horario, agora: Date.now(), duracaoMin: 30, antecedenciaHoras: 2 })[0].inicio, SP);
    const prox = new Date(Date.parse(`${dia}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);
    P.fakes.gcal.eventos.push({ start: { date: dia }, end: { date: prox } });
    let r;
    P.fakes.claude.queue.push(...ofereceHorarios((x) => (r = x)));
    await entrar(B, '5511933330001', 'Quero marcar');
    assert.equal(r.disponivel, true, JSON.stringify(r));
    assert.ok(P.fakes.gcal.consultas > 0);
    assert.ok(!r.horarios.some((h) => dataLocal(h.inicio, SP) === dia), 'o dia bloqueado não aparece');
    // A reunião de A não ocupa a agenda de B, e B não vê reuniões nem rascunhos de A.
    assert.equal((await P.db.get('SELECT count(*)::int AS n FROM com_reunioes WHERE org_id = $1', [B.orgId])).n, 0);
    assert.equal((await B.c.post(`/api/comercial/conversas/${conv.id}/rascunhos/${draft.id}/aprovar`, {})).status, 404);
  });

  it('sem agenda configurada o agente é avisado para passar a uma pessoa', async () => {
    const { consultarHorarios } = await import('../server/comercial/agenda.js');
    const { configAgenteDe } = await import('../domain/agenteComercial.js');
    const r = await consultarHorarios({ orgId: A.orgId, cfgAgente: configAgenteDe({ ...CONFIG_AGENTE, agenda: { provedor: null } }), estado: {} });
    assert.equal(r.disponivel, false);
    assert.match(r.motivo, /não tem agenda conectada/);
    const passado = await consultarHorarios({ orgId: A.orgId, cfgAgente: configAgenteDe({ ...CONFIG_AGENTE, agenda: AGENDA }), estado: {} }, '2020-01-01');
    assert.match(passado.motivo, /já passou/);
  });
});
