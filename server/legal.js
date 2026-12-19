// Aceite de documentos legais, identificação do fornecedor e consentimento (auditoria de 19/12/2026).
import { db } from './db.js';
import { DOCUMENTOS, ACEITE_OBRIGATORIO } from '../shared/legal.js';
import { hashCurto } from './security.js';
import { sha256 } from './auth.js';

// Identificação do fornecedor (CDC, art. 31; Decreto 7.962/2013, art. 2º). Vem das variáveis LEGAL_* do ambiente:
// nada é inventado aqui. O que faltar aparece como "a informar" nas páginas.
export function fornecedor() {
  const v = (k) => String(process.env[k] || '').trim() || null;
  return {
    razaoSocial: v('LEGAL_RAZAO_SOCIAL'),
    nomeFantasia: v('LEGAL_NOME_FANTASIA') || 'EC11 Inteligência Estratégica',
    cnpj: v('LEGAL_CNPJ'),
    endereco: v('LEGAL_ENDERECO'),
    email: v('LEGAL_EMAIL'),
    telefone: v('LEGAL_TELEFONE'),
    encarregado: v('LEGAL_DPO_NOME'),
    encarregadoEmail: v('LEGAL_DPO_EMAIL'),
  };
}

export const prova = (req) => ({ ipHash: req.ip ? hashCurto(req.ip) : null, userAgent: String(req.get?.('user-agent') || '').slice(0, 300) || null });

// Grava o aceite das versões atuais. t = transação (ou db).
export async function registrarAceite(t, req, { userId, orgId = null, partnerId, email, documentos = ACEITE_OBRIGATORIO, contexto }) {
  const p = prova(req);
  for (const doc of documentos) {
    await t.run(
      `INSERT INTO legal_acceptances (partner_id, org_id, user_id, subject_hash, document, version, context, ip_hash, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [partnerId, orgId, userId, sha256(String(email || '').toLowerCase()), doc, DOCUMENTOS[doc].versao, contexto, p.ipHash, p.userAgent],
    );
  }
}

// Documentos obrigatórios cuja versão atual a pessoa ainda não aceitou (texto mudou desde o último aceite).
export async function aceitesPendentes(userId) {
  const rows = await db.all('SELECT DISTINCT document, version FROM legal_acceptances WHERE user_id = $1', [userId]);
  const tem = new Set(rows.map((r) => `${r.document}@${r.version}`));
  return ACEITE_OBRIGATORIO.filter((d) => !tem.has(`${d}@${DOCUMENTOS[d].versao}`)).map((d) => ({ id: d, titulo: DOCUMENTOS[d].titulo, rota: DOCUMENTOS[d].rota, versao: DOCUMENTOS[d].versao }));
}
