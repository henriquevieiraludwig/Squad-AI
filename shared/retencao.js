// Tabela de retenção (auditoria de 19/12/2026, item 19). O job diário (server/retencao.js) apaga o que venceu.
// "validar: true" = prazo proposto pela engenharia, ainda sem validação jurídica (docs/conformidade/retencao.md).
// Dados de empresa cliente (tarefas, conversas, lançamentos) ficam enquanto o contrato durar e saem com a
// exclusão da empresa; a trilha de auditoria fica (obrigação legal e defesa), o que também é ponto de validação.
export const RETENCAO = [
  { tabela: 'sessions', dados: 'Sessões de acesso', regra: 'apagada ao vencer', dias: 0, validar: false },
  { tabela: 'tokens', dados: 'Links de convite, senha e verificação', regra: 'apagado 30 dias depois de usado ou vencido', dias: 30, validar: false },
  { tabela: 'oauth_states', dados: 'Estados temporários de conexão OAuth', regra: 'apagado após 1 dia', dias: 1, validar: false },
  { tabela: 'jobs', dados: 'Fila de tarefas internas (pode conter e-mail de destino)', regra: 'concluídas ou com falha, apagadas após 30 dias', dias: 30, validar: false },
  { tabela: 'delivery_failures', dados: 'Falhas de entrega de mensagens (contêm o destinatário)', regra: 'apagadas após 90 dias', dias: 90, validar: true },
  { tabela: 'leads', dados: 'Contatos do formulário do site', regra: 'apagados após 12 meses', dias: 365, validar: true },
  { tabela: 'privacy_requests', dados: 'Pedidos de titulares pelo site', regra: 'concluídos, apagados após 5 anos', dias: 1825, validar: true },
  { tabela: 'consent_records', dados: 'Registros de consentimento de cookies', regra: 'apagados após 5 anos', dias: 1825, validar: true },
];
