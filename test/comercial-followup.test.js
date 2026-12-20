// Gestor Comercial IA, fase 5.2: follow-up com cadência. Os lembretes são textos da empresa; o código decide quando
// cada passo sai e quando para (resposta do lead, opt-out, handoff, pausa, etapa, janela de 24 horas, horário),
// e cada passo é reservado uma vez só por ciclo (rodar de novo não duplica).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { assinar, payload, prepararEmpresa, CONFIG_AGENTE } from './comercial-helpers.js';
import { decidirFollowup, followupAutomatico, parametrosDoModelo } from '../domain/followupComercial.js';
import { limparConfigAgente, ConfigAgenteError } from '../domain/agenteComercial.js';

const H = 3600 * 1000;
const SEMPRE = { dias: [0, 1, 2, 3, 4, 5, 6], inicio: '00:00', fim: '23:59', fuso: 'America/Sao_Paulo' };
const MODELOS = [
  { nome: 'retomar_contato', idioma: 'pt_BR', variaveis: 1, status: 'APPROVED' },
  { nome: 'sem_variavel', idioma: 'pt_BR', variaveis: 0, status: 'APPROVED' },
  { nome: 'pendente_meta', idioma: 'pt_BR', variaveis: 0, status: 'PENDING' },
];
const FOLLOWUP = {
  ativo: true,
  passos: [
    { horas: 4, texto: 'Oi! Conseguiu ver a mensagem anterior? Fico à disposição.' },
    { horas: 24, texto: 'Passando para saber se ainda faz sentido conversarmos.', template: 'retomar_contato' },
  ],
};

describe('Comercial IA: regras do follow-up (puro)', () => {
  const agora = new Date('2026-12-21T15:00:00Z');
  const base = {
    cfg: limparConfigAgente({ followup: FOLLOWUP }).followup,
    modo: 'aprovacao',
    canalAtivo: true,
    contato: { nome: 'Marina Souza' },
    conversa: { estado: 'aberta', canal: 'whatsapp', agente_pausado: false },
    etapa: 'em_qualificacao',
    ultimaEntradaEm: new Date(agora - 10 * H),
    ultimaSaidaEm: new Date(agora - 5 * H),
    feitos: 0,
    rascunhoPendente: false,
    horario: SEMPRE,
    templates: MODELOS,
    agora,
  };

  it('passo vencido dentro da janela sai como texto; antes do prazo espera', () => {
    const d = decidirFollowup(base);
    assert.equal(d.acao, 'criar');
    assert.equal(d.forma, 'texto');
    assert.equal(d.indice, 0);
    const cedo = decidirFollowup({ ...base, ultimaSaidaEm: new Date(agora - 3 * H) });
    assert.equal(cedo.acao, 'aguardar');
    assert.equal(cedo.em.getTime(), agora - 3 * H + 4 * H);
  });

  it('cada trava para a cadência, com o motivo', () => {
    const casos = [
      [{ cfg: { ...base.cfg, ativo: false } }, /desligado/],
      [{ modo: 'sombra' }, /sombra/],
      [{ contato: { nome: 'M', opt_out_em: new Date() } }, /não receber/],
      [{ contato: { nome: 'M', anonimizado_em: new Date() } }, /anonimizado/],
      [{ canalAtivo: false }, /canal/],
      [{ conversa: { ...base.conversa, estado: 'com_pessoa' } }, /handoff/],
      [{ conversa: { ...base.conversa, estado: 'encerrada' } }, /encerrada/],
      [{ conversa: { ...base.conversa, agente_pausado: true } }, /pausado/],
      [{ etapa: 'reuniao_agendada' }, /etapa/],
      [{ ultimaSaidaEm: null }, /nenhuma mensagem/],
      [{ leadPorUltimo: true }, /respondeu/],
      [{ rascunhoPendente: true }, /rascunho/],
      [{ feitos: 2 }, /concluída/],
    ];
    for (const [mudar, motivo] of casos) {
      const d = decidirFollowup({ ...base, ...mudar });
      assert.equal(d.acao, 'nenhum', JSON.stringify(mudar));
      assert.match(d.motivo, motivo);
    }
    const fora = decidirFollowup({ ...base, horario: { ...SEMPRE, dias: [] } });
    assert.equal(fora.acao, 'aguardar');
    assert.match(fora.motivo, /horário/);
  });

  it('fora da janela do WhatsApp só sai modelo aprovado, com o primeiro nome', () => {
    const x = { ...base, feitos: 1, ultimaEntradaEm: new Date(agora - 30 * H), ultimaSaidaEm: new Date(agora - 25 * H) };
    const d = decidirFollowup(x);
    assert.equal(d.forma, 'modelo');
    assert.deepEqual(d.template, { nome: 'retomar_contato', parametros: ['Marina'] });
    assert.match(decidirFollowup({ ...x, feitos: 0, ultimaSaidaEm: new Date(agora - 25 * H) }).motivo, /janela/, 'passo sem modelo não sai');
    assert.match(decidirFollowup({ ...x, contato: { nome: '' } }).motivo, /nome do contato/);
    const pend = { ...x, cfg: { ...x.cfg, passos: [x.cfg.passos[0], { ...x.cfg.passos[1], template: 'pendente_meta' }] } };
    assert.match(decidirFollowup(pend).motivo, /aprovado pela Meta/);
    assert.equal(decidirFollowup({ ...x, conversa: { ...base.conversa, canal: 'email' } }).forma, 'texto', 'e-mail não tem janela');
    assert.equal(parametrosDoModelo({ variaveis: 2 }, { nome: 'A' }).ok, false);
  });

  it('configuração: até 3 lembretes, horas de 4 a 336, passo vazio é ignorado', () => {
    const c = limparConfigAgente({ followup: { ativo: true, passos: [{ horas: 6, texto: ' Oi ' }, { horas: 10, texto: '' }] } }).followup;
    assert.deepEqual(c, { ativo: true, etapas: ['novo', 'em_qualificacao', 'qualificado'], passos: [{ horas: 6, texto: 'Oi', template: null }] });
    assert.equal(limparConfigAgente({ followup: { ativo: true, passos: [] } }).followup.ativo, false, 'ligado sem passo fica desligado');
    assert.throws(() => limparConfigAgente({ followup: { passos: [1, 2, 3, 4].map(() => ({ texto: 'x' })) } }), ConfigAgenteError);
    assert.throws(() => limparConfigAgente({ followup: { passos: [{ horas: 1, texto: 'x' }] } }), /horas/);
  });

  it('sai sozinho só no modo automático, na etapa do automático e dentro do limite diário', () => {
    const a = { modo: 'automatico', automatico: { etapas: ['novo'], maxPorConversaDia: 2 }, etapa: 'novo', enviadosHoje: 1 };
    assert.equal(followupAutomatico(a), true);
    assert.equal(followupAutomatico({ ...a, modo: 'aprovacao' }), false);
    assert.equal(followupAutomatico({ ...a, etapa: 'qualificado' }), false);
    assert.equal(followupAutomatico({ ...a, enviadosHoje: 2 }), false);
  });
});

describe('Comercial IA: follow-up com cadência', () => {
  let P;
  let A;
  let B;
  let mods;
  let n = 0;
  const entrar = async (E, from, texto, nome = 'Marina Souza') => {
    const body = payload(`wamid.FU${++n}`, from, texto, { nome });
    assert.equal(await P.raw('POST', `/api/webhooks/whatsapp/${E.key}`, body, assinar(body)), 200);
    await P.drainJobs();
    return P.db.get('SELECT c.id FROM com_conversas c JOIN com_contatos k ON k.id = c.contato_id WHERE k.endereco = $1 AND c.org_id = $2', [from, E.orgId]);
  };
  // Mensagem do agente já enviada ao lead (o ponto de partida da cadência).
  const saidaEnviada = (E, conversaId) =>
    P.db.run("INSERT INTO com_mensagens (org_id, conversa_id, direcao, autor, provedor, tipo, texto, status) VALUES ($1, $2, 'saida', 'agente', 'whatsapp', 'texto', 'Quantas pessoas fariam o curso?', 'enviada')", [E.orgId, conversaId]);
  const configurar = async (E, extra = {}) => {
    assert.equal((await E.c.put('/api/comercial/config', { templates: MODELOS })).status, 200);
    const r = await E.c.put('/api/comercial/agente', { ...CONFIG_AGENTE, horario: SEMPRE, followup: FOLLOWUP, ...extra });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  };
  const mensagens = (conversaId) => P.db.all('SELECT * FROM com_mensagens WHERE conversa_id = $1 ORDER BY id', [conversaId]);
  const daqui = (h) => new Date(Date.now() + h * H);

  before(async () => {
    P = await startPlatform();
    mods = await import('../server/comercial/followup.js');
    A = await prepararEmpresa(P, { email: 'dona@followup.test', empresa: 'Idiomas Follow' });
    B = await prepararEmpresa(P, { email: 'dona@outra-fu.test', empresa: 'Outra Follow' });
  });
  after(() => P.stop());

  it('modelo do passo precisa estar cadastrado na empresa', async () => {
    const r = await A.c.put('/api/comercial/agente', { ...CONFIG_AGENTE, followup: { ativo: true, passos: [{ horas: 24, texto: 'Oi', template: 'nao_existe' }] } });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /não está cadastrado/);
  });

  it('modo com aprovação: o passo vencido vira rascunho, uma vez só; aprovado, sai pelo ponto único', async () => {
    await configurar(A);
    const conv = await entrar(A, '5511955550001', 'Quero saber dos cursos');
    await saidaEnviada(A, conv.id);
    assert.equal((await A.c.put('/api/comercial/config', { modo: 'aprovacao' })).status, 200);

    assert.deepEqual((await mods.rodarFollowups(daqui(2)))[A.orgId], [], 'antes do prazo, nada');
    const r = (await mods.rodarFollowups(daqui(5)))[A.orgId];
    assert.equal(r.length, 1);
    assert.equal(r[0].automatico, false);
    assert.deepEqual((await mods.rodarFollowups(daqui(5)))[A.orgId], [], 'rodar de novo não duplica');
    const ms = await mensagens(conv.id);
    const rasc = ms.at(-1);
    assert.equal(rasc.status, 'rascunho');
    assert.equal(rasc.texto, FOLLOWUP.passos[0].texto);
    assert.deepEqual(rasc.meta.followup, { passo: 1, de: 2, ciclo: rasc.meta.followup.ciclo });
    assert.ok(await P.db.get("SELECT 1 FROM audit_log WHERE org_id = $1 AND action = 'comercial.followup_rascunho'", [A.orgId]));

    const antes = P.fakes.whatsapp.sent.length;
    const ap = await A.c.post(`/api/comercial/conversas/${conv.id}/rascunhos/${rasc.id}/aprovar`, {});
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    assert.equal(P.fakes.whatsapp.sent.length, antes + 1);
  });

  it('janela de 24 horas fechada: o passo sai como modelo aprovado pela Meta, com o primeiro nome', async () => {
    const conv = await P.db.get("SELECT c.id FROM com_conversas c JOIN com_contatos k ON k.id = c.contato_id WHERE k.endereco = '5511955550001'");
    const r = (await mods.rodarFollowups(daqui(30)))[A.orgId];
    assert.equal(r.length, 1);
    const rasc = (await mensagens(conv.id)).at(-1);
    assert.equal(rasc.tipo, 'template');
    assert.deepEqual(rasc.meta.template, { nome: 'retomar_contato', parametros: ['Marina'] });
    const antes = P.fakes.whatsapp.sent.length;
    const ap = await A.c.post(`/api/comercial/conversas/${conv.id}/rascunhos/${rasc.id}/aprovar`, { texto: 'tentando editar' });
    assert.equal(ap.status, 200, JSON.stringify(ap.body));
    assert.equal(P.fakes.whatsapp.sent.length, antes + 1);
    assert.equal(P.fakes.whatsapp.sent.at(-1).type, 'template');
    assert.deepEqual((await mods.rodarFollowups(daqui(80)))[A.orgId], [], 'cadência concluída');
  });

  it('o lead respondeu: a cadência para; sem resposta de novo, recomeça do primeiro passo', async () => {
    P.fakes.claude.queue.push(() => ({ content: [{ type: 'text', text: 'não é JSON' }], stop_reason: 'end_turn' }));
    const conv = await entrar(A, '5511955550002', 'Oi');
    // O agente falhou e a conversa foi para uma pessoa: follow-up não mexe em conversa com handoff.
    assert.equal((await P.db.get('SELECT estado FROM com_conversas WHERE id = $1', [conv.id])).estado, 'com_pessoa');
    assert.deepEqual((await mods.rodarFollowups(daqui(5)))[A.orgId], []);
    await P.db.run("UPDATE com_conversas SET estado = 'aberta' WHERE id = $1", [conv.id]);
    await P.db.run("UPDATE com_leads SET etapa = 'em_qualificacao' WHERE org_id = $1 AND contato_id = (SELECT contato_id FROM com_conversas WHERE id = $2)", [A.orgId, conv.id]);
    await saidaEnviada(A, conv.id);
    assert.equal((await mods.rodarFollowups(daqui(5)))[A.orgId].length, 1);
    const ciclo1 = (await mensagens(conv.id)).at(-1);
    // Nova mensagem do lead: o rascunho de follow-up perde a validade (o lead escreveu de novo).
    await A.c.put('/api/comercial/config', { modo: 'sombra' });
    await entrar(A, '5511955550002', 'Desculpe a demora');
    await P.db.run("UPDATE com_mensagens SET status = 'descartada' WHERE id = $1 AND status = 'rascunho'", [ciclo1.id]);
    await A.c.put('/api/comercial/config', { modo: 'aprovacao' });
    assert.deepEqual((await mods.rodarFollowups(daqui(5)))[A.orgId], [], 'o lead respondeu por último');
    await saidaEnviada(A, conv.id);
    const r = (await mods.rodarFollowups(daqui(5)))[A.orgId];
    assert.equal(r.length, 1);
    assert.equal(r[0].passo, 1, 'novo ciclo começa do primeiro passo');
  });

  it('opt-out, pausa e etapa fora param o follow-up', async () => {
    const conv = await entrar(A, '5511955550003', 'Olá');
    await A.c.put('/api/comercial/config', { modo: 'aprovacao' });
    await saidaEnviada(A, conv.id);
    await P.db.run('UPDATE com_conversas SET agente_pausado = true WHERE id = $1', [conv.id]);
    assert.deepEqual((await mods.rodarFollowups(daqui(5)))[A.orgId].filter((x) => x.conversaId === conv.id), []);
    await P.db.run('UPDATE com_conversas SET agente_pausado = false WHERE id = $1', [conv.id]);
    await P.db.run("UPDATE com_leads SET etapa = 'reuniao_agendada' WHERE org_id = $1 AND contato_id = (SELECT contato_id FROM com_conversas WHERE id = $2)", [A.orgId, conv.id]);
    assert.deepEqual((await mods.rodarFollowups(daqui(5)))[A.orgId].filter((x) => x.conversaId === conv.id), []);
    await P.db.run("UPDATE com_leads SET etapa = 'novo' WHERE org_id = $1 AND contato_id = (SELECT contato_id FROM com_conversas WHERE id = $2)", [A.orgId, conv.id]);
    await P.db.run('UPDATE com_contatos SET opt_out_em = now() WHERE id = (SELECT contato_id FROM com_conversas WHERE id = $1)', [conv.id]);
    assert.deepEqual((await mods.rodarFollowups(daqui(5)))[A.orgId].filter((x) => x.conversaId === conv.id), []);
  });

  it('modo automático: o passo sai sozinho pelo ponto único, com auditoria', async () => {
    await configurar(B, { automatico: { etapas: ['novo', 'em_qualificacao'], maxPorConversaDia: 3 } });
    const conv = await entrar(B, '5511955550009', 'Quero preço');
    await saidaEnviada(B, conv.id);
    // O modo automático exige a avaliação real; aqui o modo é gravado direto para testar só o follow-up.
    await P.db.run("UPDATE com_config SET modo = 'automatico' WHERE org_id = $1", [B.orgId]);
    const antes = P.fakes.whatsapp.sent.length;
    const r = await mods.rodarFollowups(daqui(5));
    assert.equal(r[B.orgId].length, 1);
    assert.equal(r[B.orgId][0].automatico, true);
    assert.equal(r[B.orgId][0].envio, 'enviada');
    assert.equal(P.fakes.whatsapp.sent.length, antes + 1);
    const m = (await mensagens(conv.id)).at(-1);
    assert.equal(m.status, 'enviada');
    assert.equal(m.meta.automatico, true);
    assert.ok(await P.db.get("SELECT 1 FROM audit_log WHERE org_id = $1 AND action = 'comercial.followup_enviado'", [B.orgId]));
    // Isolamento: cada empresa só tem follow-up das próprias conversas.
    const cruzado = await P.db.get('SELECT count(*)::int AS n FROM com_followups f JOIN com_conversas c ON c.id = f.conversa_id WHERE f.org_id <> c.org_id');
    assert.equal(cruzado.n, 0);
  });
});
