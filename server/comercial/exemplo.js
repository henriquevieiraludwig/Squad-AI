// Dados de exemplo do Comercial IA: duas empresas fictícias, com contatos e leads, para desenvolvimento local.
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
      { canal: 'whatsapp', endereco: '5511900000002', nome: 'Lead Fictício 2', etapa: 'em_qualificacao', optIn: 'anúncio com clique para WhatsApp' },
      { canal: 'email', endereco: 'lead3@exemplo-a.test', nome: 'Lead Fictício 3', etapa: 'qualificado', optIn: 'formulário do site' },
    ],
  },
  {
    nome: 'Exemplo B: Clínica de Estética',
    dono: { nome: 'Dono Exemplo B', email: 'dono@exemplo-b.test' },
    contatos: [
      { canal: 'whatsapp', endereco: '5511900000011', nome: 'Lead Fictício 11', etapa: 'reuniao_agendada', optIn: 'Instagram' },
      { canal: 'email', endereco: 'lead12@exemplo-b.test', nome: 'Lead Fictício 12', etapa: 'com_pessoa', optIn: 'formulário do site' },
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
      }
    });
    out.push({ orgId: org.id, nome: e.nome });
  }
  return out;
}
