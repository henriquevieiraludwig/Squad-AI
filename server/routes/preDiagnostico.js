// Pré-diagnóstico público do site (método EC11), no formato do formulário da EC11: três telas, até 3 dores confirmadas
// do Banco de Críticas, um achado, o complemento de um bloco só quando a dor diverge da área marcada e o aceite
// (WhatsApp da EC11, quando configurado) ou a escolha entre o PENN, o Consultivo e a conversa. Sem login. O registro fica na empresa da EC11; o lead só volta ao próprio
// resultado pelo token que recebeu (guardado como hash). Cálculo em domain/preDiagnostico.js.
import { createHash, randomBytes } from 'node:crypto';
import { db } from '../db.js';
import { rateLimit } from '../auth.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { soProprietario, criticaView } from './metodo.js';
import {
  INTRO, CONSENTIMENTO, EMPRESA, AREAS, SINTOMAS, PERGUNTAS_AREA, FECHO, PENN_APP_TEXTO, AREAS_PENN, DEGUSTACAO, ACEITE, PreDiagnosticoError,
  lerRespostas, lerComplemento, incorporarComplemento, resolverEmpresa, complementoDescricao, resultado, respostasLegiveis, perfilDoLead, areaDoSetor,
} from '../../domain/preDiagnostico.js';
import { relatorioCliente, consultorParaApi, linhaAprendizado, historicoPorRamo, RESULTADOS_7_DIAS } from '../../domain/relatorioPreDiagnostico.js';
import { criticaAplicavel } from '../../domain/bancoCriticas.js';

// Críticas do ramo, na área que trava, que poderiam ter sido confirmadas ("críticas_nao_confirmadas" do aprendizado).
const candidatasDe = (criticas, respostas, area) =>
  criticas.filter((c) => c.ativa !== false && criticaAplicavel(c, respostas.ramo) && areaDoSetor(c.setor) === area).map((c) => c.codigo);

// Linha de aprendizado: uma por pré-diagnóstico, refeita a cada nova versão. O que a EC11 preenche depois (ação
// executada, resultado dos 7 dias) não é sobrescrito; o "o que o diagnóstico errou" e a objeção só quando vazios.
async function gravarAprendizado(orgId, pdId, respostas, r, criticas, coletaEm) {
  const l = linhaAprendizado(respostas, r, { candidatas: candidatasDe(criticas, respostas, r.area), coletaEm });
  await db.run(
    `INSERT INTO pre_diagnostico_aprendizado (org_id, pre_diagnostico_id, ramo, faturamento_faixa, area_declarada, dor_declarada_padrao,
        criticas_confirmadas, criticas_nao_confirmadas, objecao_recorrente, o_que_o_diagnostico_errou, data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::date)
     ON CONFLICT (pre_diagnostico_id) DO UPDATE SET ramo = EXCLUDED.ramo, faturamento_faixa = EXCLUDED.faturamento_faixa,
        area_declarada = EXCLUDED.area_declarada, dor_declarada_padrao = EXCLUDED.dor_declarada_padrao,
        criticas_confirmadas = EXCLUDED.criticas_confirmadas, criticas_nao_confirmadas = EXCLUDED.criticas_nao_confirmadas,
        objecao_recorrente = CASE WHEN pre_diagnostico_aprendizado.objecao_recorrente = '' THEN EXCLUDED.objecao_recorrente ELSE pre_diagnostico_aprendizado.objecao_recorrente END,
        o_que_o_diagnostico_errou = CASE WHEN pre_diagnostico_aprendizado.o_que_o_diagnostico_errou = '' THEN EXCLUDED.o_que_o_diagnostico_errou ELSE pre_diagnostico_aprendizado.o_que_o_diagnostico_errou END,
        atualizado_em = now()`,
    [orgId, pdId, l.ramo, l.faturamentoFaixa, l.areaDeclarada, l.dorDeclaradaPadrao, l.criticasConfirmadas, l.criticasNaoConfirmadas, l.objecaoRecorrente, l.oQueODiagnosticoErrou, new Date(coletaEm || Date.now()).toISOString().slice(0, 10)],
  );
}
const aprendizadoView = (x) => ({
  id: x.id,
  idInsight: `PD-${String(x.id).padStart(4, '0')}`,
  preDiagnosticoId: x.pre_diagnostico_id,
  ramo: x.ramo,
  faturamentoFaixa: x.faturamento_faixa,
  areaDeclarada: x.area_declarada,
  dorDeclaradaPadrao: x.dor_declarada_padrao,
  criticasConfirmadas: x.criticas_confirmadas,
  criticasNaoConfirmadas: x.criticas_nao_confirmadas,
  objecaoRecorrente: x.objecao_recorrente,
  acaoExecutada: x.acao_executada,
  resultado7Dias: x.resultado_7_dias,
  oQueODiagnosticoErrou: x.o_que_o_diagnostico_errou,
  data: x.data instanceof Date ? x.data.toISOString().slice(0, 10) : String(x.data).slice(0, 10),
});

const HOUR = 3_600_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
export const hashToken = (t) => createHash('sha256').update(String(t || '')).digest('hex');
export const OPCOES = {
  penn: {
    id: 'penn',
    nome: 'PENN',
    resumo: 'Um guia: organiza a empresa do início e vai conduzindo, passo a passo, até a gestão ficar estruturada.',
    itens: [
      'Os 9 capítulos do método PENN, um de cada vez, com perguntas simples e confirmação sua antes de avançar',
      'Gerente Financeiro, Gerente Comercial e Gerente de Marketing de IA, cada um no chat da sua área',
      'Indicadores com fonte e período, a régua de cobrança e o ToDo semanal da equipe',
      'Ligação com o seu ERP para trazer vendas, caixa e estoque sem digitar de novo',
    ],
  },
  consultivo: {
    id: 'consultivo',
    nome: 'Diagnóstico Consultivo',
    resumo: 'Investiga a operação, apresenta cada dor com a solução e a ordem de atacar.',
    itens: [
      'Entrevistas por área, no método SPIN, para achar a causa e o custo de cada dor',
      'Matriz de Dores: dor, área, impacto financeiro, urgência e solução, revisada item a item com você',
      'Plano de ação com responsáveis e prazos',
    ],
  },
  conversa: {
    id: 'conversa',
    nome: 'Conversa de 30 minutos',
    resumo: 'Apresentação ou café, presencial ou virtual: a EC11 mostra o método completo e escuta melhor a dor. Nada se vende nessa conversa.',
    itens: ['Sem preço e sem pressão', 'A EC11 chama você no WhatsApp que deixou para combinar o dia', 'Suas dores confirmadas ficam guardadas: você não responde de novo'],
  },
};
// Uma oferta por mês (doc 07, regra 7): quem já recebeu oferta nos últimos 30 dias vê os pontos cegos e, como próximo
// passo, só a conversa. Nunca a repetição da oferta.
const DIAS_ENTRE_OFERTAS = 30;
// Aceite por WhatsApp (handover): o número de aceite da EC11, (51) 98242-2707, escolhido pela EC11. A variável
// PRE_DIAGNOSTICO_WHATSAPP do Render troca o número; "0" desliga o botão. Nos testes começa desligado.
const ACEITE_PADRAO = process.env.NODE_ENV === 'test' ? '' : '5551982422707';
const whatsappAceite = () => String(process.env.PRE_DIAGNOSTICO_WHATSAPP ?? ACEITE_PADRAO).replace(/\D/g, '').replace(/^0$/, '');
const linkAceite = () => (whatsappAceite() ? `https://wa.me/${whatsappAceite()}?text=${encodeURIComponent(ACEITE.mensagem)}` : '');
// O que o lead vê do resultado: sem códigos de crítica nem notas internas (isso fica no console da EC11).
// documento: o relatório do cliente (6 páginas), montado das respostas e do resultado.
const paraOLead = (r, respostas, ctx) => ({
  // Sem lista de benefícios nem promessa (handover): a crítica e a fala do cliente.
  pontos: r.pontos.map(({ setor, critica, gravidade, ancora, achado }) => ({ setor, critica, gravidade, ancora: { sobre: ancora.sobre, trecho: ancora.trecho }, achado: Boolean(achado) })),
  recomendado: r.recomendado,
  motivo: r.motivo,
  fecho: r.fecho || '',
  area: r.area,
  areaDeclarada: r.areaDeclarada,
  divergencia: Boolean(r.divergencia),
  relatorio: r.relatorio || 1,
  complementos: r.complementos || [],
  faltaUmPasso: r.faltaUmPasso || null,
  oQueMuda: r.oQueMuda || '',
  degustacao: r.degustacao || '',
  documento: respostas ? relatorioCliente(respostas, r, { ...ctx, whatsapp: linkAceite() }) : undefined,
});

async function estudioDoParceiro(partnerId) {
  return (await db.get('SELECT id FROM organizations WHERE partner_id = $1 AND is_studio ORDER BY id LIMIT 1', [partnerId]))?.id || null;
}

export function registerPreDiagnosticoRoutes(app) {
  app.get('/api/pre-diagnostico/perguntas', (_req, res) => {
    res.json({
      intro: INTRO, consentimento: CONSENTIMENTO, empresa: EMPRESA, areas: AREAS, sintomas: SINTOMAS, perguntasArea: PERGUNTAS_AREA, fecho: FECHO, opcoes: Object.values(OPCOES),
      complementos: Object.fromEntries(AREAS.map((a) => [a.id, complementoDescricao(a.id)])),
      penn: { texto: PENN_APP_TEXTO, areas: AREAS_PENN }, degustacao: DEGUSTACAO, aceite: { ...ACEITE, link: linkAceite() },
    });
  });

  app.post('/api/pre-diagnostico', h(async (req, res) => {
    if (!rateLimit({ key: `prediag:${req.ip}`, max: 8, windowMs: HOUR })) return res.status(429).json({ error: 'Muitos pré-diagnósticos seguidos. Tente mais tarde.' });
    const orgId = await estudioDoParceiro(req.partner.id);
    if (!orgId) return res.status(503).json({ error: 'O pré-diagnóstico está indisponível agora. Fale com a gente pelo contato.' });
    // Cadastro do formulário: e-mail, nome, empresa, WhatsApp (com DDD) e o consentimento, todos obrigatórios.
    const nome = clean(req.body?.nome, 120);
    const email = clean(req.body?.email, 160).toLowerCase();
    const empresa = clean(req.body?.empresa, 120);
    // WhatsApp guardado só com os dígitos (DDD + número): é a chave da "uma oferta por mês".
    const digitos = clean(req.body?.telefone, 30).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    const fields = {};
    if (!nome) fields.nome = 'Informe seu nome.';
    if (!empresa) fields.empresa = 'Informe o nome da empresa.';
    if (digitos.length < 10 || digitos.length > 11) fields.telefone = 'Informe o WhatsApp com DDD.';
    if (!EMAIL_RE.test(email)) fields.email = 'Informe um e-mail válido.';
    if (req.body?.aceite !== true) fields.aceite = 'Para receber o pré-diagnóstico, autorize o uso destas respostas.';
    let respostas;
    try {
      respostas = lerRespostas(req.body?.respostas);
    } catch (err) {
      if (!(err instanceof PreDiagnosticoError)) throw err;
      Object.assign(fields, err.fields);
    }
    if (Object.keys(fields).length) return res.status(400).json({ error: 'Revise as respostas destacadas.', fields });
    const criticas = (await db.all('SELECT * FROM metodo_criticas WHERE org_id = $1 AND ativa', [orgId])).map(criticaView);
    const r = resultado(respostas, criticas);
    // Uma oferta por mês por pessoa: o mesmo WhatsApp (ou o mesmo e-mail, quando houver).
    const recente = await db.get(
      `SELECT id FROM pre_diagnosticos WHERE org_id = $1 AND recomendado <> 'conversa' AND criado_em > now() - make_interval(days => $3)
          AND (telefone = $2 OR ($4 <> '' AND email = $4)) LIMIT 1`,
      [orgId, digitos, DIAS_ENTRE_OFERTAS, email],
    );
    if (recente) Object.assign(r, { recomendado: 'conversa', rota: 'oferta_do_mes', motivo: 'Você já recebeu uma proposta da EC11 este mês. As dores confirmadas acima continuam valendo; se quiser aprofundar, a conversa de 30 minutos é o próximo passo.' });
    const opcoes = recente ? [OPCOES.conversa] : Object.values(OPCOES);
    const token = randomBytes(18).toString('base64url');
    const row = await db.get(
      `INSERT INTO pre_diagnosticos (org_id, token_hash, nome, email, empresa, telefone, respostas, resultado, versao, recomendado, aceite_em)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now()) RETURNING id`,
      [orgId, hashToken(token), nome, email, empresa, digitos, JSON.stringify(respostas), JSON.stringify(r), r.versao, r.recomendado],
    );
    await gravarAprendizado(orgId, row.id, respostas, r, criticas, new Date());
    await audit({ orgId, actorType: 'sistema', actorLabel: 'Pré-diagnóstico do site', action: 'recebeu um pré-diagnóstico do site', entity: 'pre_diagnostico', entityId: row.id, after: { recomendado: r.recomendado, rota: r.rota, pontos: r.pontos.map((p) => p.codigo), area: r.area, divergencia: r.divergencia } });
    // Para o lead: o ponto cego com âncora e gravidade; a pergunta seguinte do roteiro fica com a EC11.
    res.status(201).json({
      token,
      resultado: paraOLead(r, respostas, { empresa, nome, coletaEm: new Date() }),
      opcoes,
      // O aceite pelo WhatsApp é o único CTA do relatório: aparece sempre que o número está configurado.
      aceite: linkAceite() || null,
    });
  }));

  // Complemento de um bloco só (as 5 perguntas de uma área). Mesmo endereço para todos, sem id na URL: a empresa é
  // reconhecida pelo nome da empresa. Quem tem o token do próprio resultado recebe a nova versão na hora; os outros
  // só recebem a confirmação (o resultado de uma empresa não sai para quem digitou o nome dela).
  // Linha que não é "OK" fica na Conferência do console da EC11.
  app.post('/api/pre-diagnostico/complemento', h(async (req, res) => {
    if (!rateLimit({ key: `prediag-compl:${req.ip}`, max: 12, windowMs: HOUR })) return res.status(429).json({ error: 'Muitas respostas seguidas. Tente mais tarde.' });
    const orgId = await estudioDoParceiro(req.partner.id);
    if (!orgId) return res.status(503).json({ error: 'O complemento está indisponível agora. Fale com a gente pelo contato.' });
    const area = String(req.body?.area || '');
    const empresa = clean(req.body?.empresa, 120);
    const nome = clean(req.body?.nome, 120);
    const fields = {};
    if (!empresa) fields.empresa = 'Informe o nome da empresa.';
    if (!nome) fields.nome = 'Informe seu nome.';
    let entrada;
    try {
      entrada = lerComplemento(area, req.body?.respostas);
    } catch (err) {
      if (!(err instanceof PreDiagnosticoError)) throw err;
      Object.assign(fields, err.fields);
    }
    if (Object.keys(fields).length) return res.status(400).json({ error: 'Revise as respostas destacadas.', fields });
    const token = String(req.body?.token || '');
    let alvo = null;
    let situacao;
    let nota = '';
    if (token) {
      alvo = await db.get('SELECT id, empresa, nome, criado_em, respostas FROM pre_diagnosticos WHERE org_id = $1 AND token_hash = $2', [orgId, hashToken(token)]);
      situacao = alvo ? 'OK' : 'PENDENTE — conferir';
      if (!alvo) nota = 'resultado não encontrado';
    }
    if (!alvo && !token) {
      const candidatos = await db.all('SELECT id, empresa FROM pre_diagnosticos WHERE org_id = $1 ORDER BY criado_em DESC LIMIT 2000', [orgId]);
      const achou = resolverEmpresa(empresa, candidatos);
      ({ situacao, nota } = achou);
      if (achou.id) alvo = await db.get('SELECT id, empresa, nome, criado_em, respostas FROM pre_diagnosticos WHERE id = $1 AND org_id = $2', [achou.id, orgId]);
    }
    let novo = null;
    let novasRespostas = null;
    if (alvo) {
      const { respostas, repetida } = incorporarComplemento(alvo.respostas, area, entrada, nome);
      if (repetida && situacao === 'OK') situacao = 'REPETIDA — conferir';
      if (repetida) nota = [nota, 'outra pessoa da mesma empresa já respondeu esta área: as duas leituras ficam'].filter(Boolean).join('; ');
      const criticas = (await db.all('SELECT * FROM metodo_criticas WHERE org_id = $1 AND ativa', [orgId])).map(criticaView);
      novo = resultado(respostas, criticas);
      novasRespostas = respostas;
      await db.run('UPDATE pre_diagnosticos SET respostas = $2, resultado = $3, versao = $4 WHERE id = $1', [alvo.id, JSON.stringify(respostas), JSON.stringify(novo), novo.versao]);
      await gravarAprendizado(orgId, alvo.id, respostas, novo, criticas, alvo.criado_em);
    }
    const row = await db.get(
      `INSERT INTO pre_diagnostico_complementos (org_id, pre_diagnostico_id, area, empresa_declarada, respondente, respostas, situacao, nota)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [orgId, alvo?.id || null, area, empresa, nome, JSON.stringify(entrada), situacao, nota],
    );
    await audit({ orgId, actorType: 'sistema', actorLabel: 'Pré-diagnóstico do site', action: `recebeu o complemento de ${area}`, entity: 'pre_diagnostico', entityId: alvo?.id || null, after: { complemento: row.id, situacao } });
    res.status(201).json({ ok: true, resultado: token && novo ? paraOLead(novo, novasRespostas, { empresa: alvo.empresa, nome: alvo.nome, coletaEm: alvo.criado_em }) : undefined });
  }));

  // A escolha: PENN ou Diagnóstico Consultivo. Segue para criar a conta com o plano escolhido.
  // Cadastro vindo do site oficial: o token do pré-diagnóstico preenche nome, e-mail e empresa na criação da conta.
  app.get('/api/pre-diagnostico/:token/cadastro', h(async (req, res) => {
    if (!rateLimit({ key: `prediag-cadastro:${req.ip}`, max: 60, windowMs: HOUR })) return res.status(429).json({ error: 'Muitas tentativas. Tente mais tarde.' });
    const row = await db.get('SELECT nome, email, empresa FROM pre_diagnosticos WHERE token_hash = $1 AND cliente_org_id IS NULL', [hashToken(req.params.token)]);
    if (!row) return res.status(404).json({ error: 'Pré-diagnóstico não encontrado ou já usado para criar uma conta.' });
    res.json({ cadastro: { nome: row.nome, email: row.email || '', empresa: row.empresa } });
  }));
  app.post('/api/pre-diagnostico/:token/escolha', h(async (req, res) => {
    if (!rateLimit({ key: `prediag-escolha:${req.ip}`, max: 30, windowMs: HOUR })) return res.status(429).json({ error: 'Muitas tentativas. Tente mais tarde.' });
    const opcao = req.body?.opcao;
    if (!OPCOES[opcao]) return res.status(400).json({ error: 'Escolha o PENN, o Diagnóstico Consultivo ou a conversa.' });
    const atual = await db.get("SELECT resultado->>'rota' AS rota FROM pre_diagnosticos WHERE token_hash = $1", [hashToken(req.params.token)]);
    if (atual?.rota === 'oferta_do_mes' && opcao !== 'conversa') return res.status(409).json({ error: 'A EC11 faz uma oferta por mês. Desta vez, o próximo passo é a conversa de 30 minutos.' });
    const row = await db.get('UPDATE pre_diagnosticos SET escolha = $2, escolha_em = now() WHERE token_hash = $1 AND cliente_org_id IS NULL RETURNING id, org_id, nome, email, empresa', [hashToken(req.params.token), opcao]);
    if (!row) return res.status(404).json({ error: 'Pré-diagnóstico não encontrado ou já usado para criar uma conta.' });
    await audit({ orgId: row.org_id, actorType: 'sistema', actorLabel: 'Pré-diagnóstico do site', action: `lead escolheu ${OPCOES[opcao].nome}`, entity: 'pre_diagnostico', entityId: row.id });
    // A conversa não cria conta: o lead fica registrado e a EC11 combina o encontro pelo contato deixado.
    if (opcao === 'conversa') return res.json({ ok: true, opcao, conversa: true });
    res.json({ ok: true, opcao, cadastro: { nome: row.nome, email: row.email || '', empresa: row.empresa } });
  }));

  // Console da EC11: o relatório do cliente de um pré-diagnóstico (o mesmo que o cliente viu, na versão atual).
  // ?tipo=consultor: o relatório do consultor (8 páginas, com códigos); sem tipo, o do cliente (o mesmo que ele viu).
  app.get('/api/metodo/pre-diagnosticos/:id/relatorio', requireOrg(), soProprietario, h(async (req, res) => {
    const row = await db.get('SELECT id, empresa, nome, criado_em, respostas, resultado FROM pre_diagnosticos WHERE id = $1 AND org_id = $2', [Number(req.params.id) || 0, req.user.orgId]);
    if (!row) return res.status(404).json({ error: 'Pré-diagnóstico não encontrado.' });
    if (!row.respostas?.ramo || !row.resultado?.pontos) return res.status(409).json({ error: 'Este pré-diagnóstico é do formato antigo e não tem os relatórios.' });
    const ctx = { empresa: row.empresa, nome: row.nome, coletaEm: row.criado_em, whatsapp: linkAceite() };
    if (req.query.tipo !== 'consultor') return res.json({ documento: relatorioCliente(row.respostas, row.resultado, ctx) });
    const criticas = (await db.all('SELECT * FROM metodo_criticas WHERE org_id = $1 AND ativa', [req.user.orgId])).map(criticaView);
    const linha = await db.get('SELECT id FROM pre_diagnostico_aprendizado WHERE pre_diagnostico_id = $1 AND org_id = $2', [row.id, req.user.orgId]);
    res.json({ documento: consultorParaApi(row.respostas, row.resultado, { ...ctx, candidatas: candidatasDe(criticas, row.respostas, row.resultado.area), idInsight: linha ? `PD-${String(linha.id).padStart(4, '0')}` : '' }) });
  }));

  // Linhas de aprendizado ("Insights e Aprendizado") e o uso do histórico por ramo. Só a EC11.
  app.get('/api/metodo/aprendizado', requireOrg(), soProprietario, h(async (req, res) => {
    const linhas = (await db.all('SELECT * FROM pre_diagnostico_aprendizado WHERE org_id = $1 ORDER BY data DESC, id DESC LIMIT 2000', [req.user.orgId])).map(aprendizadoView);
    res.json({ linhas, historico: historicoPorRamo(linhas), resultados: RESULTADOS_7_DIAS });
  }));
  // A EC11 completa depois: ação executada, resultado dos 7 dias, objeção e o que o diagnóstico errou. Texto curto,
  // sem dado pessoal (a tela avisa); valor em reais não é aceito.
  app.patch('/api/metodo/aprendizado/:id', requireOrg(), soProprietario, h(async (req, res) => {
    const atual = await db.get('SELECT * FROM pre_diagnostico_aprendizado WHERE id = $1 AND org_id = $2', [Number(req.params.id) || 0, req.user.orgId]);
    if (!atual) return res.status(404).json({ error: 'Linha de aprendizado não encontrada.' });
    const b = req.body || {};
    const campos = { acaoExecutada: 'acao_executada', resultado7Dias: 'resultado_7_dias', objecaoRecorrente: 'objecao_recorrente', oQueODiagnosticoErrou: 'o_que_o_diagnostico_errou' };
    const sets = {};
    for (const [k, col] of Object.entries(campos)) if (b[k] !== undefined) sets[col] = clean(b[k], 300);
    if (sets.resultado_7_dias !== undefined && !RESULTADOS_7_DIAS.includes(sets.resultado_7_dias)) return res.status(400).json({ error: 'Resultado dos 7 dias: subiu, ficou igual, caiu ou não medido.' });
    if (Object.values(sets).some((v) => /r\$\s*\d|\d+\s*(mil|reais)\b|@|\d{8,}/i.test(v))) return res.status(400).json({ error: 'Sem valor em reais, e-mail ou telefone na linha de aprendizado: use faixa e tipo de custo.' });
    if (!Object.keys(sets).length) return res.status(400).json({ error: 'Nada para salvar.' });
    const cols = Object.keys(sets);
    const r = await db.get(
      `UPDATE pre_diagnostico_aprendizado SET ${cols.map((c, i) => `${c} = $${i + 3}`).join(', ')}, atualizado_em = now() WHERE id = $1 AND org_id = $2 RETURNING *`,
      [atual.id, req.user.orgId, ...cols.map((c) => sets[c])],
    );
    await audit({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name, action: 'atualizou uma linha de aprendizado do pré-diagnóstico', entity: 'pre_diagnostico_aprendizado', entityId: r.id, before: Object.fromEntries(cols.map((c) => [c, atual[c]])), after: sets });
    res.json({ linha: aprendizadoView(r) });
  }));

  // Console da EC11: os pré-diagnósticos recebidos e as métricas do funil.
  app.get('/api/metodo/pre-diagnosticos', requireOrg(), soProprietario, h(async (req, res) => {
    const rows = await db.all(
      `SELECT p.id, p.nome, p.email, p.empresa, p.telefone, p.respostas, p.resultado, p.recomendado, p.escolha, p.escolha_em, p.convertido_em, p.criado_em, o.name AS cliente
         FROM pre_diagnosticos p LEFT JOIN organizations o ON o.id = p.cliente_org_id
        WHERE p.org_id = $1 ORDER BY p.criado_em DESC LIMIT 500`,
      [req.user.orgId],
    );
    const conferencia = await db.all(
      `SELECT c.id, c.area, c.empresa_declarada, c.respondente, c.situacao, c.nota, c.criado_em, p.empresa
         FROM pre_diagnostico_complementos c LEFT JOIN pre_diagnosticos p ON p.id = c.pre_diagnostico_id
        WHERE c.org_id = $1 AND c.situacao <> 'OK' ORDER BY c.criado_em DESC LIMIT 200`,
      [req.user.orgId],
    );
    const n = rows.length;
    const conta = (f) => rows.filter(f).length;
    res.json({
      metricas: { total: n, escolheuPenn: conta((r) => r.escolha === 'penn'), escolheuConsultivo: conta((r) => r.escolha === 'consultivo'), escolheuConversa: conta((r) => r.escolha === 'conversa'), semEscolha: conta((r) => !r.escolha), contas: conta((r) => r.convertido_em) },
      conferencia: conferencia.map((c) => ({ id: c.id, area: c.area, empresaDeclarada: c.empresa_declarada, respondente: c.respondente, situacao: c.situacao, nota: c.nota, empresa: c.empresa, criadoEm: c.criado_em })),
      lista: rows.map((r) => ({ id: r.id, nome: r.nome, email: r.email, empresa: r.empresa, telefone: r.telefone, respostas: r.respostas, legiveis: respostasLegiveis(r.respostas), perfil: perfilDoLead(r.respostas), resultado: r.resultado, recomendado: r.recomendado, escolha: r.escolha, escolhaEm: r.escolha_em, convertidoEm: r.convertido_em, cliente: r.cliente, criadoEm: r.criado_em })),
    });
  }));
}

// Chamado no cadastro: liga o pré-diagnóstico à conta criada (uma vez só).
export async function vincularPreDiagnostico(t, token, orgId) {
  if (!token) return null;
  return t.get('UPDATE pre_diagnosticos SET cliente_org_id = $2, convertido_em = now() WHERE token_hash = $1 AND cliente_org_id IS NULL RETURNING id, escolha', [hashToken(token), orgId]);
}
