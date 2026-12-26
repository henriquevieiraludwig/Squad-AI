// Pré-diagnóstico público do site (método EC11), no formato do formulário da EC11: três telas, até 3 dores confirmadas
// do Banco de Críticas e a escolha entre o PENN (teste de 7 dias na área que trava), o Consultivo e a conversa. Sem login. O registro fica na empresa da EC11; o lead só volta ao próprio
// resultado pelo token que recebeu (guardado como hash). Cálculo em domain/preDiagnostico.js.
import { createHash, randomBytes } from 'node:crypto';
import { db } from '../db.js';
import { rateLimit } from '../auth.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { soProprietario, criticaView } from './metodo.js';
import { INTRO, CONSENTIMENTO, EMPRESA, AREAS, SINTOMAS, PERGUNTAS_AREA, FECHO, PreDiagnosticoError, lerRespostas, resultado, respostasLegiveis, perfilDoLead } from '../../domain/preDiagnostico.js';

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

async function estudioDoParceiro(partnerId) {
  return (await db.get('SELECT id FROM organizations WHERE partner_id = $1 AND is_studio ORDER BY id LIMIT 1', [partnerId]))?.id || null;
}

export function registerPreDiagnosticoRoutes(app) {
  app.get('/api/pre-diagnostico/perguntas', (_req, res) => {
    res.json({ intro: INTRO, consentimento: CONSENTIMENTO, empresa: EMPRESA, areas: AREAS, sintomas: SINTOMAS, perguntasArea: PERGUNTAS_AREA, fecho: FECHO, opcoes: Object.values(OPCOES) });
  });

  app.post('/api/pre-diagnostico', h(async (req, res) => {
    if (!rateLimit({ key: `prediag:${req.ip}`, max: 8, windowMs: HOUR })) return res.status(429).json({ error: 'Muitos pré-diagnósticos seguidos. Tente mais tarde.' });
    const orgId = await estudioDoParceiro(req.partner.id);
    if (!orgId) return res.status(503).json({ error: 'O pré-diagnóstico está indisponível agora. Fale com a gente pelo contato.' });
    // Como no formulário: nome, empresa e WhatsApp (com DDD) obrigatórios; o e-mail é opcional.
    const nome = clean(req.body?.nome, 120);
    const email = clean(req.body?.email, 160).toLowerCase();
    const empresa = clean(req.body?.empresa, 120);
    // WhatsApp guardado só com os dígitos (DDD + número): é a chave da "uma oferta por mês".
    const digitos = clean(req.body?.telefone, 30).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    const fields = {};
    if (!nome) fields.nome = 'Informe seu nome.';
    if (!empresa) fields.empresa = 'Informe o nome da empresa.';
    if (digitos.length < 10 || digitos.length > 11) fields.telefone = 'Informe o WhatsApp com DDD.';
    if (email && !EMAIL_RE.test(email)) fields.email = 'Use um e-mail válido ou deixe em branco.';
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
    await audit({ orgId, actorType: 'sistema', actorLabel: 'Pré-diagnóstico do site', action: 'recebeu um pré-diagnóstico do site', entity: 'pre_diagnostico', entityId: row.id, after: { recomendado: r.recomendado, rota: r.rota, pontos: r.pontos.map((p) => p.codigo) } });
    // Para o lead: o ponto cego com âncora e gravidade; a pergunta seguinte do roteiro fica com a EC11.
    res.status(201).json({
      token,
      resultado: { pontos: r.pontos.map(({ codigo, setor, critica, gravidade, ancora, beneficio }) => ({ codigo, setor, critica, gravidade, ancora: { sobre: ancora.sobre, trecho: ancora.trecho }, beneficio })), recomendado: r.recomendado, motivo: r.motivo, area: r.area },
      opcoes,
    });
  }));

  // A escolha: PENN ou Diagnóstico Consultivo. Segue para criar a conta com o plano escolhido.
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

  // Console da EC11: os pré-diagnósticos recebidos e as métricas do funil.
  app.get('/api/metodo/pre-diagnosticos', requireOrg(), soProprietario, h(async (req, res) => {
    const rows = await db.all(
      `SELECT p.id, p.nome, p.email, p.empresa, p.telefone, p.respostas, p.resultado, p.recomendado, p.escolha, p.escolha_em, p.convertido_em, p.criado_em, o.name AS cliente
         FROM pre_diagnosticos p LEFT JOIN organizations o ON o.id = p.cliente_org_id
        WHERE p.org_id = $1 ORDER BY p.criado_em DESC LIMIT 500`,
      [req.user.orgId],
    );
    const n = rows.length;
    const conta = (f) => rows.filter(f).length;
    res.json({
      metricas: { total: n, escolheuPenn: conta((r) => r.escolha === 'penn'), escolheuConsultivo: conta((r) => r.escolha === 'consultivo'), escolheuConversa: conta((r) => r.escolha === 'conversa'), semEscolha: conta((r) => !r.escolha), contas: conta((r) => r.convertido_em) },
      lista: rows.map((r) => ({ id: r.id, nome: r.nome, email: r.email, empresa: r.empresa, telefone: r.telefone, respostas: r.respostas, legiveis: respostasLegiveis(r.respostas), perfil: perfilDoLead(r.respostas), resultado: r.resultado, recomendado: r.recomendado, escolha: r.escolha, escolhaEm: r.escolha_em, convertidoEm: r.convertido_em, cliente: r.cliente, criadoEm: r.criado_em })),
    });
  }));
}

// Chamado no cadastro: liga o pré-diagnóstico à conta criada (uma vez só).
export async function vincularPreDiagnostico(t, token, orgId) {
  if (!token) return null;
  return t.get('UPDATE pre_diagnosticos SET cliente_org_id = $2, convertido_em = now() WHERE token_hash = $1 AND cliente_org_id IS NULL RETURNING id, escolha', [hashToken(token), orgId]);
}
