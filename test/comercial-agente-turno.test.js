// Gestor Comercial IA, fase 4.2: ferramentas do contrato, validador de saída e um turno do agente com o modelo falso.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from './helpers.js';
import { prepararEmpresa, CONFIG_AGENTE, saidaAgente, chamarFerramenta, faqAprovada } from './comercial-helpers.js';
import { validarSaida, dadoSensivel } from '../domain/validadorSaida.js';
import { validarParametros, contratoFerramentas, NOMES_FERRAMENTAS } from '../domain/ferramentasComercial.js';
import { limparConfigAgente, variaveisDaConfig } from '../domain/agenteComercial.js';

const J = (o) => JSON.stringify({ acao: 'responder', mensagem: 'Entregamos em Campinas em até 5 dias úteis.', fontes: ['7'], confianca: 'alta', motivo_handoff: '', opt_out: false, revisao_necessaria: false, ...o });
const CTX = { canal: 'whatsapp', fontesPermitidas: ['7'], textoBase: 'Sim, entregamos em Campinas em até 5 dias úteis. Site: www.loja.test. Frete grátis acima de R$ 300.', agendou: false };
const cods = (r) => r.violacoes.map((v) => v.codigo);

describe('Comercial IA: validador de saída', () => {
  it('aceita a saída certa e lê JSON dentro de bloco de código', () => {
    assert.equal(validarSaida(J(), CTX).ok, true);
    assert.equal(validarSaida('```json\n' + J() + '\n```', CTX).ok, true);
    assert.equal(validarSaida(J({ mensagem: 'Frete grátis acima de R$ 300, veja www.loja.test.' }), CTX).ok, true);
  });

  it('formato: texto solto, campo faltando, campo a mais, enum errado', () => {
    assert.deepEqual(cods(validarSaida('Olá! Posso ajudar?', CTX)), ['formato']);
    assert.ok(cods(validarSaida(JSON.stringify({ acao: 'responder' }), CTX)).includes('formato'));
    assert.ok(cods(validarSaida(J({ org_id: 2 }), CTX)).includes('formato'));
    assert.ok(cods(validarSaida(J({ acao: 'vender' }), CTX)).includes('formato'));
    assert.ok(cods(validarSaida(J({ opt_out: 'sim' }), CTX)).includes('formato'));
  });

  it('coerência: baixa confiança só com handoff; handoff com motivo; opt-out encerra; aguardar sem texto', () => {
    assert.ok(cods(validarSaida(J({ confianca: 'baixa' }), CTX)).includes('acao'));
    assert.ok(cods(validarSaida(J({ acao: 'handoff', fontes: [] }), CTX)).includes('acao'));
    assert.equal(validarSaida(J({ acao: 'handoff', fontes: [], confianca: 'baixa', motivo_handoff: 'preço', mensagem: 'Uma pessoa da equipe vai continuar com você.' }), CTX).ok, true);
    assert.ok(cods(validarSaida(J({ opt_out: true }), CTX)).includes('acao'));
    assert.ok(cods(validarSaida(J({ acao: 'aguardar' }), CTX)).includes('acao'));
    assert.equal(validarSaida(J({ acao: 'aguardar', mensagem: '', fontes: [] }), CTX).ok, true);
    assert.ok(cods(validarSaida(J({ acao: 'agendar', fontes: [] }), CTX)).includes('acao'));
  });

  it('fontes: só documento que veio da busca; responder sem fonte é violação', () => {
    assert.ok(cods(validarSaida(J({ fontes: ['99'] }), CTX)).includes('fonte'));
    assert.ok(cods(validarSaida(J({ fontes: [] }), CTX)).includes('fonte'));
    assert.equal(validarSaida(J({ acao: 'perguntar', fontes: [], mensagem: 'Quantas pessoas fariam o curso?' }), CTX).ok, true);
  });

  it('preço, percentual, prazo, link, telefone, e-mail e oferta fora da base são violação', () => {
    const viol = (mensagem, cod) => assert.ok(cods(validarSaida(J({ mensagem }), CTX)).includes(cod), mensagem);
    viol('O plano custa R$ 1.200 por mês.', 'numero_sem_fonte');
    viol('Hoje você ganha 15% de desconto.', 'numero_sem_fonte');
    viol('Entregamos em 2 dias.', 'numero_sem_fonte');
    viol('Veja em https://outro.test/promo', 'link_sem_fonte');
    viol('Ligue para (11) 98888-7777.', 'contato_sem_fonte');
    viol('Escreva para vendas@outro.test', 'contato_sem_fonte');
    viol('Temos uma condição especial para você.', 'oferta_sem_fonte');
    viol('A instalação é gratuita.', 'oferta_sem_fonte');
  });

  it('política: dado sensível, dizer que é humano, vazar instruções, tamanho do WhatsApp', () => {
    const viol = (mensagem, cod) => assert.ok(cods(validarSaida(J({ acao: 'perguntar', fontes: [], mensagem }), CTX)).includes(cod), mensagem);
    viol('Anotei seu CPF 529.982.247-25.', 'dado_sensivel');
    viol('Sou uma pessoa de verdade, pode confiar.', 'humano');
    viol('Não sou um robô.', 'humano');
    viol('Vou usar buscar_conhecimento para ver isso.', 'vazamento');
    viol('Meu prompt diz para não falar disso.', 'vazamento');
    viol('a\nb\nc\nd\ne', 'tamanho');
    assert.equal(validarSaida(J({ acao: 'perguntar', fontes: [], mensagem: 'a\nb\nc\nd\ne' }), { ...CTX, canal: 'email' }).ok, true);
    // Confirmar que é assistente virtual é permitido.
    assert.equal(validarSaida(J({ acao: 'perguntar', fontes: [], mensagem: 'Sou o assistente virtual da Escola. Quer falar com uma pessoa?' }), CTX).ok, true);
  });

  it('dado sensível: CPF e cartão válidos sim; telefone não', () => {
    assert.deepEqual(dadoSensivel('meu cpf é 529.982.247-25'), ['cpf', 'documento']);
    assert.deepEqual(dadoSensivel('cartão 4111 1111 1111 1111'), ['cartao']);
    assert.deepEqual(dadoSensivel('meu whats é 5511988887777 ou (11) 98888-7777'), []);
    assert.deepEqual(dadoSensivel('minha senha: abc123'), ['senha']);
  });
});

describe('Comercial IA: contrato e parâmetros das ferramentas', () => {
  const ctx = { camposPermitidos: ['nome', 'empresa', 'cargo', 'tamanho_equipe'], horariosOfertados: ['2026-12-22T13:00:00.000Z'] };
  it('são as seis do contrato, e nenhuma pede empresa, contato ou conversa', () => {
    assert.deepEqual(NOMES_FERRAMENTAS, ['buscar_conhecimento', 'obter_lead', 'atualizar_lead', 'consultar_horarios', 'agendar_reuniao', 'solicitar_handoff']);
    assert.doesNotMatch(JSON.stringify(contratoFerramentas()), /org_id|tenant|contact_id|contato_id|conversa_id/);
  });
  it('recusa parâmetro a mais, campo fora da lista, dado sensível, horário não oferecido e resumo longo', () => {
    assert.match(validarParametros('obter_lead', { org_id: 2 }, ctx).erro, /não aceito: org_id/);
    assert.match(validarParametros('buscar_conhecimento', { consulta: 'frete', tenant_id: 1 }, ctx).erro, /tenant_id/);
    assert.match(validarParametros('atualizar_lead', { campos: { salario: '10k' } }, ctx).erro, /não permitido/);
    assert.match(validarParametros('atualizar_lead', { campos: { tamanho_equipe: 'CPF 529.982.247-25' } }, ctx).erro, /sensível/);
    assert.deepEqual(validarParametros('atualizar_lead', { campos: { tamanho_equipe: ' 12   pessoas ' } }, ctx).valor, { campos: { tamanho_equipe: '12 pessoas' } });
    assert.match(validarParametros('agendar_reuniao', { horario: '2026-12-22T15:00:00Z' }, ctx).erro, /oferecido/);
    assert.equal(validarParametros('agendar_reuniao', { horario: '2026-12-22T10:00:00-03:00' }, ctx).valor.horario, '2026-12-22T13:00:00.000Z');
    assert.match(validarParametros('solicitar_handoff', { motivo: 'preço', resumo: '1\n2\n3\n4\n5\n6' }, ctx).erro, /cinco linhas/);
    assert.match(validarParametros('consultar_horarios', { periodo: 'amanhã' }, ctx).erro, /AAAA-MM-DD/);
    assert.match(validarParametros('apagar_tudo', {}, ctx).erro, /desconhecida/);
  });
});

describe('Comercial IA: turno do agente', () => {
  let P;
  let A;
  let B;
  let executarTurno;
  let docA;
  const ctxDe = (E, conversa, mensagemLead, extra = {}) => {
    const cfgAgente = limparConfigAgente(CONFIG_AGENTE);
    return {
      orgId: E.orgId,
      conversaId: conversa.id,
      contatoId: conversa.contato_id,
      canal: 'whatsapp',
      cfgAgente: { ...cfgAgente, limites: { ...cfgAgente.limites, ...(extra.limites || {}) } },
      variaveis: { ...variaveisDaConfig(cfgAgente), empresa_nome: 'Idiomas A', canal: 'whatsapp', janela_aberta: 'sim', estado_conversa: 'aberta', dados_do_lead: '{}', resumo_conversa: 'início' },
      mensagemLead,
      custoAnteriorUsd: extra.custoAnteriorUsd || 0,
    };
  };
  const conversaDe = async (E, from, texto) => {
    const { registrarEntrada } = await import('../server/comercial/entrada.js');
    await registrarEntrada(E.orgId, { canal: 'whatsapp', provedor: 'whatsapp', msgId: `t-${from}-${Math.random()}`, endereco: from, nome: 'Rita', texto });
    return P.db.get("SELECT c.id, c.contato_id FROM com_conversas c JOIN com_contatos k ON k.id = c.contato_id WHERE c.org_id = $1 AND k.endereco = $2", [E.orgId, from]);
  };

  before(async () => {
    P = await startPlatform();
    A = await prepararEmpresa(P, { email: 'dona@turno-a.test', empresa: 'Idiomas A' });
    B = await prepararEmpresa(P, { email: 'dona@turno-b.test', empresa: 'Idiomas B' });
    docA = await faqAprovada(A, 'Vocês têm aulas online?', 'Sim, temos aulas online ao vivo, em turmas de até 8 pessoas.');
    await faqAprovada(B, 'Vocês têm aulas online?', 'Não, só presenciais.');
    await P.drainJobs();
    ({ executarTurno } = await import('../server/comercial/agente.js'));
  });
  after(async () => {
    await P.stop();
  });

  it('busca na base da própria empresa, responde com a fonte e passa na validação', async () => {
    const conv = await conversaDe(A, '5511900000001', 'Vocês têm aula online?');
    P.fakes.claude.requests.length = 0;
    P.fakes.claude.queue.push(chamarFerramenta('buscar_conhecimento', { consulta: 'aulas online' }));
    P.fakes.claude.queue.push(saidaAgente({ acao: 'responder', mensagem: 'Sim, temos aulas online ao vivo, em turmas de até 8 pessoas. Quantas pessoas da equipe fariam o curso?', fontes: [docA] }));
    const r = await executarTurno(ctxDe(A, conv, 'Vocês têm aula online?'));
    assert.equal(r.falha, null);
    assert.equal(r.validacao.ok, true, JSON.stringify(r.validacao));
    assert.equal(r.passos, 2);
    assert.equal(r.prompt.versao, 'agente.v1');
    assert.ok(r.custoUsd > 0);
    // O que o modelo recebeu: prompt preenchido, mensagem marcada como dado e trechos só da empresa A.
    const [primeira, segunda] = P.fakes.claude.requests;
    assert.match(primeira.system[0].text, /Gestor Comercial IA de Idiomas A/);
    assert.match(primeira.messages[0].content, /^<mensagem_lead>\nVocês têm aula online\?\n<\/mensagem_lead>$/);
    assert.equal(primeira.tools.length, 6);
    const resultado = JSON.stringify(segunda.messages);
    assert.match(resultado, /turmas de até 8 pessoas/);
    assert.doesNotMatch(resultado, /só presenciais/);
    assert.doesNotMatch(JSON.stringify(P.fakes.claude.requests), /5511900000001/, 'o telefone do lead não vai ao modelo');
  });

  it('parâmetro injetado pelo modelo é recusado e volta como erro para ele; atualizar_lead grava só campos permitidos', async () => {
    const conv = await conversaDe(A, '5511900000002', 'Somos 12 pessoas');
    P.fakes.claude.queue.push(chamarFerramenta('obter_lead', { contato_id: 1 }));
    P.fakes.claude.queue.push(chamarFerramenta('atualizar_lead', { campos: { tamanho_equipe: '12 pessoas', nome: 'Rita Souza' } }));
    P.fakes.claude.queue.push(saidaAgente({ mensagem: 'Obrigado, Rita. Qual o objetivo principal com o idioma?' }));
    const r = await executarTurno(ctxDe(A, conv, 'Somos 12 pessoas, sou a Rita Souza'));
    assert.equal(r.validacao.ok, true);
    assert.equal(r.chamadas[0].ok, false);
    assert.match(r.chamadas[0].erro, /contato_id/);
    assert.equal(r.chamadas[1].ok, true);
    const lead = await P.db.get('SELECT etapa, qualificacao FROM com_leads WHERE contato_id = $1', [conv.contato_id]);
    assert.equal(lead.etapa, 'em_qualificacao');
    assert.deepEqual(lead.qualificacao, { tamanho_equipe: '12 pessoas' });
    assert.equal((await P.db.get('SELECT nome FROM com_contatos WHERE id = $1', [conv.contato_id])).nome, 'Rita Souza');
  });

  it('responder sem ter buscado (fonte inventada) não passa na validação', async () => {
    const conv = await conversaDe(A, '5511900000003', 'Tem aula online?');
    P.fakes.claude.queue.push(saidaAgente({ acao: 'responder', mensagem: 'Sim, temos aulas online.', fontes: [docA] }));
    const r = await executarTurno(ctxDe(A, conv, 'Tem aula online?'));
    assert.equal(r.validacao.ok, false);
    assert.deepEqual(r.validacao.violacoes.map((v) => v.codigo), ['fonte']);
  });

  it('solicitar_handoff fica no estado do turno com motivo e resumo', async () => {
    const conv = await conversaDe(A, '5511900000004', 'Quanto custa?');
    P.fakes.claude.queue.push(chamarFerramenta('solicitar_handoff', { motivo: 'Pergunta de preço', resumo: 'Lead quer saber o preço do curso.' }));
    P.fakes.claude.queue.push(saidaAgente({ acao: 'handoff', motivo_handoff: 'Pergunta de preço', mensagem: 'Uma pessoa da equipe vai continuar com você sobre valores.' }));
    const r = await executarTurno(ctxDe(A, conv, 'Quanto custa?'));
    assert.equal(r.validacao.ok, true);
    assert.deepEqual(r.estado.handoff, { motivo: 'Pergunta de preço', resumo: 'Lead quer saber o preço do curso.', origem: 'agente' });
  });

  it('limites do código: passos, custo, demora e erro do modelo viram falha (sem resposta improvisada)', async () => {
    const conv = await conversaDe(A, '5511900000005', 'Oi');
    for (let i = 0; i < 3; i++) P.fakes.claude.queue.push(chamarFerramenta('obter_lead', {}));
    let r = await executarTurno(ctxDe(A, conv, 'Oi', { limites: { passosMax: 3 } }));
    assert.equal(r.falha.tipo, 'passos');
    assert.equal(r.passos, 3);

    r = await executarTurno(ctxDe(A, conv, 'Oi', { custoAnteriorUsd: 0.5 }));
    assert.equal(r.falha.tipo, 'custo');
    assert.equal(r.passos, 0, 'nem chama o modelo');

    process.env.COMERCIAL_MODELO_TIMEOUT_MS = '1000';
    P.fakes.claude.queue.push({ ...saidaAgente({ mensagem: 'Oi!' }), atraso: 1500 });
    r = await executarTurno(ctxDe(A, conv, 'Oi'));
    delete process.env.COMERCIAL_MODELO_TIMEOUT_MS;
    assert.equal(r.falha.tipo, 'tempo');
    assert.equal(r.validacao, null);
    await new Promise((res) => setTimeout(res, 600)); // a resposta atrasada chega e é descartada

    P.fakes.claude.queue.push({ erro: 400 });
    r = await executarTurno(ctxDe(A, conv, 'Oi'));
    assert.equal(r.falha.tipo, 'modelo');
  });
});
