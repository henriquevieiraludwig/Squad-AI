// Dados de exemplo do Comercial IA: duas empresas fictícias, com contatos, leads e conversas (inclusive rascunhos do
// agente aguardando aprovação e um handoff), para desenvolvimento local e para conferir as telas.
// Idempotente (pelo nome da empresa). Tudo fictício: telefones 55119000000xx e e-mails .test.
import { db } from '../db.js';
import { hashPassword } from '../auth.js';
import { comOrg } from './banco.js';

export const EMPRESAS_EXEMPLO = [
  {
    nome: 'Exemplo A: Móveis Planejados',
    dono: { nome: 'Dono Exemplo A', email: 'dono@exemplo-a.test' },
    contatos: [
      { canal: 'whatsapp', endereco: '5511900000001', nome: 'Lead Fictício 1', etapa: 'novo', optIn: 'formulário do site' },
      {
        canal: 'whatsapp',
        endereco: '5511900000002',
        nome: 'Lead Fictício 2',
        etapa: 'em_qualificacao',
        optIn: 'anúncio com clique para WhatsApp',
        conversa: {
          mensagens: [{ entrada: 'Oi! Vocês fazem cozinha planejada para apartamento?' }],
          rascunho: { texto: 'Olá! Sou o assistente virtual da Exemplo A. Fazemos, sim, cozinhas planejadas para apartamentos. Quantos ambientes você quer planejar?', acao: 'perguntar' },
        },
      },
      {
        canal: 'email',
        endereco: 'lead3@exemplo-a.test',
        nome: 'Lead Fictício 3',
        etapa: 'qualificado',
        optIn: 'formulário do site',
        conversa: {
          assunto: 'Projeto de home office',
          mensagens: [{ entrada: 'Podemos conversar sobre o projeto do home office? Tenho disponibilidade nesta semana.' }],
          rascunho: { texto: 'Combinado! Deixei a conversa marcada para o horário escolhido, com 30 minutos de duração. Você recebe o convite por e-mail.', acao: 'agendar', agendamento: true },
        },
      },
    ],
  },
  {
    nome: 'Exemplo B: Clínica de Estética',
    dono: { nome: 'Dono Exemplo B', email: 'dono@exemplo-b.test' },
    contatos: [
      { canal: 'whatsapp', endereco: '5511900000011', nome: 'Lead Fictício 11', etapa: 'reuniao_agendada', optIn: 'Instagram' },
      {
        canal: 'email',
        endereco: 'lead12@exemplo-b.test',
        nome: 'Lead Fictício 12',
        etapa: 'com_pessoa',
        optIn: 'formulário do site',
        conversa: {
          assunto: 'Valores do pacote',
          mensagens: [{ entrada: 'Qual o valor do pacote de 10 sessões?' }],
          handoff: { motivo: 'pergunta de preço', resumo: 'Lead pediu o valor do pacote de 10 sessões.\nAinda não informou a data de interesse.' },
        },
      },
    ],
  },
];

// senha: só cria login para os donos se vier (variável EXEMPLO_SENHA no script); sem ela, cria só os dados.
export async function semearExemplo({ senha = null } = {}) {
  const partner = await db.get('SELECT id FROM partners WHERE is_default ORDER BY id LIMIT 1') || (await db.get('SELECT id FROM partners ORDER BY id LIMIT 1'));
  if (!partner) throw new Error('Nenhum parceiro cadastrado. Suba o servidor uma vez antes de semear.');
  const out = [];
  for (const e of EMPRESAS_EXEMPLO) {
    let org = await db.get('SELECT id FROM organizations WHERE name = $1 AND partner_id = $2', [e.nome, partner.id]);
    if (!org) org = await db.get('INSERT INTO organizations (partner_id, name) VALUES ($1, $2) RETURNING id', [partner.id, e.nome]);
    if (senha && !(await db.get('SELECT 1 FROM users WHERE partner_id = $1 AND email = $2', [partner.id, e.dono.email]))) {
      await db.run(
        "INSERT INTO users (partner_id, org_id, name, email, password_hash, role, email_verified_at) VALUES ($1, $2, $3, $4, $5, 'owner', now())",
        [partner.id, org.id, e.dono.nome, e.dono.email, await hashPassword(senha)],
      );
    }
    await comOrg(org.id, async (t) => {
      for (const c of e.contatos) {
        if (await t.get('SELECT 1 FROM com_contatos WHERE canal = $1 AND endereco = $2', [c.canal, c.endereco])) continue;
        const novo = await t.get('INSERT INTO com_contatos (org_id, canal, endereco, nome, opt_in_em) VALUES ($1, $2, $3, $4, now()) RETURNING id', [org.id, c.canal, c.endereco, c.nome]);
        await t.run("INSERT INTO com_leads (org_id, contato_id, etapa, origem) VALUES ($1, $2, $3, 'exemplo')", [org.id, novo.id, c.etapa]);
        await t.run("INSERT INTO com_consentimentos (org_id, contato_id, tipo, origem) VALUES ($1, $2, 'opt_in', $3)", [org.id, novo.id, c.optIn]);
        if (c.conversa) await semearConversa(t, org.id, novo.id, c);
      }
    });
    out.push({ orgId: org.id, nome: e.nome });
  }
  return out;
}

// Conversa fictícia: mensagens do lead, rascunho do agente com o registro da execução (sem modelo real) e handoff.
async function semearConversa(t, orgId, contatoId, c) {
  const v = c.conversa;
  const provedor = c.canal === 'email' ? 'microsoft' : 'whatsapp';
  const conv = await t.get(
    "INSERT INTO com_conversas (org_id, contato_id, canal, estado, assunto, ultima_entrada_em, nao_lidas, handoff) VALUES ($1, $2, $3, $4, $5, now(), 1, $6) RETURNING id",
    [orgId, contatoId, c.canal, v.handoff ? 'com_pessoa' : 'aberta', v.assunto || '', v.handoff ? JSON.stringify({ ...v.handoff, origem: 'agente', em: new Date().toISOString() }) : null],
  );
  let ultima = null;
  for (const m of v.mensagens) {
    ultima = await t.get(
      "INSERT INTO com_mensagens (org_id, conversa_id, direcao, autor, provedor, tipo, texto, status, recebida_em) VALUES ($1, $2, 'entrada', 'contato', $3, $4, $5, 'processada', now()) RETURNING id",
      [orgId, conv.id, provedor, c.canal === 'email' ? 'email' : 'texto', m.entrada],
    );
  }
  // Rascunho primeiro (o registro da execução é só de inclusão, então já nasce apontando para ele).
  let rascunhoId = null;
  if (v.rascunho) {
    // Horário de exemplo: próximo dia útil às 14h (Brasília), sem agenda real por trás.
    const d = new Date(Date.now() + 2 * 86400_000);
    while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
    d.setUTCHours(17, 0, 0, 0);
    const meta = { acao: v.rascunho.acao, fontes: [], revisao: false, ...(v.rascunho.agendamento ? { agendamento: { horario: d.toISOString(), duracaoMinutos: 30 } } : {}) };
    rascunhoId = (
      await t.get(
        "INSERT INTO com_mensagens (org_id, conversa_id, direcao, autor, provedor, tipo, texto, meta, status) VALUES ($1, $2, 'saida', 'agente', $3, $4, $5, $6, 'rascunho') RETURNING id",
        [orgId, conv.id, provedor, c.canal === 'email' ? 'email' : 'texto', v.rascunho.texto, JSON.stringify(meta)],
      )
    ).id;
  }
  const exec = await t.get(
    `INSERT INTO com_agente_execucoes (org_id, conversa_id, mensagem_id, prompt_versao, prompt_sha, modelo, chamadas, decisao, motivo, passos, uso, validacao, resposta_id)
     VALUES ($1, $2, $3, 'agente.v1', 'exemplo', 'exemplo (sem modelo)', '[]', $4, $5, 1, '{"entrada":0,"saida":0}', '{"ok":true,"violacoes":[]}', $6) RETURNING id`,
    [orgId, conv.id, ultima?.id || null, v.handoff ? 'handoff' : 'rascunho', v.handoff?.motivo || null, rascunhoId],
  );
  if (rascunhoId) await t.run("UPDATE com_mensagens SET meta = meta || jsonb_build_object('execucaoId', $2::int) WHERE id = $1", [rascunhoId, exec.id]);
  if (v.handoff) {
    await t.run("UPDATE com_conversas SET handoff = handoff || jsonb_build_object('execucaoId', $2::int) WHERE id = $1", [conv.id, exec.id]);
    await t.run('INSERT INTO com_notas (org_id, conversa_id, autor_id, texto) VALUES ($1, $2, NULL, $3)', [orgId, conv.id, `Agente passou a conversa para a equipe. Motivo: ${v.handoff.motivo}\nResumo:\n${v.handoff.resumo}`]);
  }
}
