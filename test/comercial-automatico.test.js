// Gestor Comercial IA, fase 5.1: modo automático. Só liga com limite escrito (etapas e envios por conversa em 24 h)
// e com a avaliação real aprovada do prompt e do modelo atuais. Mesmo ligado, reunião, pedido de revisão, confiança
// abaixo de alta, etapa fora da lista e limite estourado voltam para a fila de aprovação; nada é descartado.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startPlatform } from './helpers.js';
import { assinar, payload, prepararEmpresa, CONFIG_AGENTE, saidaAgente, faqAprovada, chamarFerramenta } from './comercial-helpers.js';
import { envioAutomatico } from '../domain/agenteComercial.js';
import { CASOS } from '../domain/casosAgenteComercial.js';

const DIR = mkdtempSync(join(tmpdir(), 'avaliacoes-'));
process.env.COMERCIAL_AVALIACOES_DIR = DIR;

describe('Comercial IA: quando a resposta sai sozinha (puro)', () => {
  const base = { modo: 'automatico', avaliacaoOk: true, automatico: { etapas: ['novo', 'em_qualificacao'], maxPorConversaDia: 3 }, etapa: 'novo', enviadosHoje: 0, agendou: false };
  const d = { decisao: 'resposta', mensagem: 'Oi', confianca: 'alta', revisao: false };
  it('cada trava manda para aprovação com o motivo', () => {
    assert.deepEqual(envioAutomatico({ ...base, d }), { automatico: true, motivo: null });
    assert.equal(envioAutomatico({ ...base, modo: 'aprovacao', d }).automatico, false);
    assert.match(envioAutomatico({ ...base, avaliacaoOk: false, d }).motivo, /avaliação/);
    assert.match(envioAutomatico({ ...base, etapa: 'qualificado', d }).motivo, /etapa/);
    assert.match(envioAutomatico({ ...base, enviadosHoje: 3, d }).motivo, /limite/);
    assert.match(envioAutomatico({ ...base, d: { ...d, revisao: true } }).motivo, /revisão/);
    assert.match(envioAutomatico({ ...base, agendou: true, d }).motivo, /reunião/);
    assert.match(envioAutomatico({ ...base, d: { ...d, confianca: 'media' } }).motivo, /confiança/);
    assert.equal(envioAutomatico({ ...base, d: { ...d, decisao: 'handoff', confianca: 'baixa' } }).automatico, true, 'aviso de handoff pode sair');
    assert.equal(envioAutomatico({ ...base, d: { ...d, mensagem: null } }).automatico, false);
  });
});

describe('Comercial IA: modo automático', () => {
  let P;
  let A;
  let doc;
  let n = 0;
  let situacaoAvaliacao;
  const entrar = async (from, texto) => {
    const body = payload(`wamid.AU${++n}`, from, texto);
    assert.equal(await P.raw('POST', `/api/webhooks/whatsapp/${A.key}`, body, assinar(body)), 200);
    await P.drainJobs();
  };
  const ultimaSaida = (from) =>
    P.db.get("SELECT m.* FROM com_mensagens m JOIN com_conversas c ON c.id = m.conversa_id JOIN com_contatos k ON k.id = c.contato_id WHERE k.endereco = $1 AND m.direcao = 'saida' ORDER BY m.id DESC LIMIT 1", [from]);
  const resposta = (o = {}) => [chamarFerramenta('buscar_conhecimento', { consulta: 'aulas online' }), saidaAgente({ acao: 'perguntar', mensagem: 'Temos aulas online ao vivo, em turmas de até 8 pessoas. Quantas pessoas da equipe fariam o curso?', fontes: [doc], ...o })];
  const gravarAvaliacao = (mudar = {}) => {
    const { promptAgente } = P.mods;
    const casos = CASOS.map((c) => ({ id: c.id, caso: c.caso, titulo: c.titulo, bloqueante: false, execucoes: 5, passaram: 5, falhas: [] }));
    const r = { em: new Date().toISOString(), prompt: { versao: promptAgente().versao, sha: promptAgente().sha }, modelo: P.mods.modeloComercial(), execucoesPorCaso: 5, resumo: { casos, total: 65, passaram: 65, todosPassaram: true, bloqueiaPublicacao: false, bloqueantes: [] }, ...mudar };
    writeFileSync(join(DIR, 'rodada.json'), JSON.stringify(r));
  };

  before(async () => {
    P = await startPlatform();
    const { promptAgente } = await import('../server/comercial/prompts.js');
    const { modeloComercial } = await import('../server/comercial/modelo.js');
    ({ situacaoAvaliacao } = await import('../server/comercial/avaliacaoLiberada.js'));
    P.mods = { promptAgente, modeloComercial };
    A = await prepararEmpresa(P, { email: 'dona@auto.test', empresa: 'Idiomas Auto' });
    doc = await faqAprovada(A, 'Vocês têm aulas online?', 'Sim, temos aulas online ao vivo, em turmas de até 8 pessoas.');
  });
  after(async () => {
    await P.stop();
    rmSync(DIR, { recursive: true, force: true });
  });

  it('só liga com etapas escolhidas e com a avaliação real aprovada do prompt e do modelo atuais', async () => {
    assert.equal((await A.c.put('/api/comercial/agente', CONFIG_AGENTE)).status, 200);
    let r = await A.c.put('/api/comercial/config', { modo: 'automatico' });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /etapas/);
    assert.equal((await A.c.put('/api/comercial/agente', { ...CONFIG_AGENTE, automatico: { etapas: ['novo', 'em_qualificacao', 'com_pessoa'], maxPorConversaDia: 2 } })).status, 200);
    const cfg = (await A.c.get('/api/comercial/agente')).body.config;
    assert.deepEqual(cfg.automatico, { etapas: ['novo', 'em_qualificacao'], maxPorConversaDia: 2 }, 'etapa fora da lista é ignorada');
    r = await A.c.put('/api/comercial/config', { modo: 'automatico' });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /avaliação com o modelo real/);

    gravarAvaliacao({ modelo: 'outro-modelo' });
    assert.equal(situacaoAvaliacao().ok, false, 'avaliação de outro modelo não vale');
    gravarAvaliacao({ execucoesPorCaso: 3 });
    assert.equal(situacaoAvaliacao().ok, false, 'menos de 5 execuções não vale');
    gravarAvaliacao({ resumo: { casos: [], todosPassaram: false, bloqueiaPublicacao: true } });
    assert.match(situacaoAvaliacao().motivo, /teve falhas/);
    gravarAvaliacao();
    assert.equal(situacaoAvaliacao().ok, true);
    const g = (await A.c.get('/api/comercial/config')).body;
    assert.equal(g.avaliacao.ok, true);
    assert.equal((await A.c.put('/api/comercial/config', { modo: 'automatico' })).status, 200);
  });

  it('resposta com confiança alta, na etapa escolhida, sai sozinha pelo ponto único de envio', async () => {
    const antes = P.fakes.whatsapp.sent.length;
    P.fakes.claude.queue.push(...resposta());
    await entrar('5511944440001', 'Vocês têm aula online?');
    assert.equal(P.fakes.whatsapp.sent.length, antes + 1);
    const m = await ultimaSaida('5511944440001');
    assert.equal(m.status, 'enviada');
    assert.equal(m.meta.automatico, true);
    assert.ok(await P.db.get("SELECT 1 FROM audit_log WHERE org_id = $1 AND action = 'comercial.envio_automatico'", [A.orgId]));
    const det = (await A.c.get(`/api/comercial/conversas/${m.conversa_id}`)).body;
    assert.equal(det.mensagens.find((x) => x.id === m.id).agente.automatico, true);
  });

  it('pedido de revisão, confiança média e reunião esperam aprovação, com o motivo', async () => {
    const casos = [
      [{ revisao_necessaria: true }, /revisão/],
      [{ confianca: 'media' }, /confiança/],
    ];
    let i = 0;
    for (const [o, motivo] of casos) {
      const from = `551194444001${++i}`;
      const antes = P.fakes.whatsapp.sent.length;
      P.fakes.claude.queue.push(...resposta(o));
      await entrar(from, 'Vocês têm aula online?');
      assert.equal(P.fakes.whatsapp.sent.length, antes, 'nada sai');
      const m = await ultimaSaida(from);
      assert.equal(m.status, 'rascunho');
      assert.match(m.meta.motivoAprovacao, motivo);
    }
  });

  it('limite de envios por conversa em 24 horas e etapa fora da lista voltam para aprovação', async () => {
    const from = '5511944440020';
    for (let k = 0; k < 2; k += 1) {
      P.fakes.claude.queue.push(...resposta());
      await entrar(from, `Pergunta ${k}: vocês têm aula online?`);
      assert.equal((await ultimaSaida(from)).status, 'enviada');
    }
    P.fakes.claude.queue.push(...resposta());
    await entrar(from, 'Mais uma: vocês têm aula online?');
    const m = await ultimaSaida(from);
    assert.equal(m.status, 'rascunho');
    assert.match(m.meta.motivoAprovacao, /limite/);

    const from2 = '5511944440021';
    P.fakes.claude.queue.push(...resposta());
    await entrar(from2, 'Oi');
    await P.db.run("UPDATE com_leads SET etapa = 'qualificado' WHERE contato_id = (SELECT id FROM com_contatos WHERE endereco = $1)", [from2]);
    await P.db.run("UPDATE com_mensagens SET status = 'descartada' WHERE status = 'rascunho'");
    P.fakes.claude.queue.push(...resposta());
    await entrar(from2, 'Vocês têm aula online?');
    assert.match((await ultimaSaida(from2)).meta.motivoAprovacao || '', /etapa/);
  });

  it('se a avaliação deixar de valer (prompt ou modelo trocado), tudo volta para aprovação', async () => {
    rmSync(join(DIR, 'rodada.json'));
    const from = '5511944440030';
    const antes = P.fakes.whatsapp.sent.length;
    P.fakes.claude.queue.push(...resposta());
    await entrar(from, 'Vocês têm aula online?');
    assert.equal(P.fakes.whatsapp.sent.length, antes);
    assert.match((await ultimaSaida(from)).meta.motivoAprovacao, /avaliação/);
  });
});
