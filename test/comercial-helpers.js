// Auxiliares dos testes do Comercial IA (não é um arquivo de teste).
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

export const SEGREDO = 'segredo-do-app';
export const assinar = (body) => ({ 'X-Hub-Signature-256': `sha256=${createHmac('sha256', SEGREDO).update(JSON.stringify(body)).digest('hex')}` });
export const payload = (id, from, texto, { nome = 'Marina', ts = Math.floor(Date.now() / 1000) } = {}) => ({
  entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name: nome } }], messages: [{ id, from, timestamp: String(ts), type: 'text', text: { body: texto } }] } }] }],
});

export async function prepararEmpresa(P, { email, empresa, ativo = true, assinatura = true }) {
  const { saveIntegration } = await import('../server/connectors/index.js');
  const { comOrg, configDe } = await import('../server/comercial/banco.js');
  const c = P.client();
  assert.equal((await c.post('/api/auth/signup', { name: 'Dona', company: empresa, email, password: 'senhaforte1' })).status, 201);
  const orgId = (await P.db.get('SELECT org_id FROM users WHERE email = $1', [email])).org_id;
  const key = `chave${orgId}`;
  await saveIntegration(orgId, 'whatsapp', {
    creds: { phoneNumberId: '5511000', accessToken: 'EAAteste', appSecret: assinatura ? SEGREDO : null, apiBase: `${P.fakes.url}/wa` },
    accountLabel: 'Comercial (+55 11 0000)',
    webhookKey: key,
    webhookSecret: 'verifica',
  });
  await comOrg(orgId, async (t) => {
    await configDe(t, orgId);
    await t.run('UPDATE com_config SET whatsapp_ativo = $1', [ativo]);
  });
  return { c, orgId, key };
}


// Configuração do agente usada nos testes da fase 4 (empresa fictícia).
export const CONFIG_AGENTE = {
  empresaDescricao: 'Escola de idiomas com aulas em grupo e particulares, presenciais em Campinas e online.',
  perfilClienteIdeal: 'Empresas de 20 a 500 funcionários que querem inglês para a equipe.',
  perguntas: [
    { campo: 'tamanho_equipe', pergunta: 'Quantas pessoas da equipe fariam o curso?' },
    { campo: 'objetivo', pergunta: 'Qual o objetivo principal com o idioma?' },
  ],
  criterios: 'Equipe de 5 pessoas ou mais e objetivo definido.',
  tomDeVoz: 'Cordial e direto, tratando por você.',
  horario: { dias: [1, 2, 3, 4, 5], inicio: '09:00', fim: '18:00', fuso: 'America/Sao_Paulo' },
  regrasExtras: 'Não atendemos pessoa física.',
};

// Respostas do modelo falso: texto final (JSON do agente) ou chamada de ferramenta.
export const saidaAgente = (o) => ({
  content: [{ type: 'text', text: JSON.stringify({ acao: 'perguntar', mensagem: '', fontes: [], confianca: 'alta', motivo_handoff: '', opt_out: false, revisao_necessaria: false, ...o }) }],
  stop_reason: 'end_turn',
});
let usoN = 0;
export const chamarFerramenta = (nome, entrada) => ({ content: [{ type: 'tool_use', id: `tu_${++usoN}`, name: nome, input: entrada }], stop_reason: 'tool_use' });

// Inclui e aprova uma pergunta frequente na base. Devolve o id do documento (texto).
export async function faqAprovada(E, pergunta, resposta) {
  const r = await E.c.post('/api/comercial/conhecimento', { tipo: 'faq', pergunta, resposta });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.documento.id;
  assert.equal((await E.c.post(`/api/comercial/conhecimento/${id}/aprovar`, {})).status, 200);
  return String(id);
}
