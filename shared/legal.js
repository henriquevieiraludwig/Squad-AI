// Documentos legais e de transparência (auditoria de 19/12/2026, itens 11, 16, 21, 24, 25, 26, 30).
// A versão muda sempre que o texto muda: quem aceitou uma versão antiga é chamado a aceitar a nova.
// "revisado: false" = rascunho técnico ainda sem validação jurídica; a página mostra o aviso.
export const DOCUMENTOS = {
  termos: { titulo: 'Termos de uso', rota: '/termos', versao: '2026-12-19', revisado: false },
  privacidade: { titulo: 'Política de privacidade', rota: '/privacidade', versao: '2026-12-19', revisado: false },
  cookies: { titulo: 'Política de cookies', rota: '/cookies', versao: '2026-12-19', revisado: false },
  ia: { titulo: 'Transparência no uso de IA', rota: '/transparencia-ia', versao: '2026-12-19', revisado: false },
  suboperadores: { titulo: 'Suboperadores e serviços de terceiros', rota: '/suboperadores', versao: '2026-12-19', revisado: false },
  cancelamento: { titulo: 'Cancelamento e reembolso', rota: '/cancelamento', versao: '2026-12-19', revisado: false },
};

// Documentos que a pessoa aceita ao criar a conta ou entrar por convite.
export const ACEITE_OBRIGATORIO = ['termos', 'privacidade'];

// Cookies e armazenamento no navegador. Só existe o necessário: não há medição nem publicidade hoje.
// Se um dia entrar uma ferramenta opcional, ela só roda com consentimento (categoria "medicao").
export const COOKIES = {
  versao: '2026-12-19',
  categorias: [
    {
      id: 'necessarios',
      nome: 'Necessários',
      obrigatoria: true,
      descricao: 'Mantêm você conectado com segurança e guardam suas escolhas (tema e esta preferência). Sem eles o sistema não funciona.',
      itens: [
        { nome: 'penn_session', tipo: 'cookie', finalidade: 'Sessão de acesso (httpOnly, só por https em produção).', duracao: 'Até 30 dias, ou até fechar o navegador' },
        { nome: 'penn.tema', tipo: 'armazenamento local', finalidade: 'Tema claro ou escuro.', duracao: 'Até você limpar' },
        { nome: 'penn.consentimento', tipo: 'armazenamento local', finalidade: 'Sua escolha sobre cookies.', duracao: 'Até você mudar ou limpar' },
        { nome: 'penn.* (outras)', tipo: 'armazenamento local', finalidade: 'Preferências de tela, como o modo de exibição de um mapa ou avisos já vistos.', duracao: 'Até você limpar' },
        { nome: 'parceiro', tipo: 'armazenamento da sessão', finalidade: 'Endereço do parceiro pelo qual você entrou.', duracao: 'Até fechar a aba' },
      ],
    },
    {
      id: 'medicao',
      nome: 'Medição',
      obrigatoria: false,
      descricao: 'Estatísticas de uso para melhorar o produto. Hoje não usamos nenhuma ferramenta de medição; se passarmos a usar, ela só roda com o seu sim.',
      itens: [],
    },
  ],
};

// Tipos de pedido do titular (LGPD, art. 18).
export const PEDIDOS_TITULAR = {
  confirmacao_acesso: 'Confirmar se tratamos meus dados e ter acesso a eles',
  correcao: 'Corrigir dados incompletos, inexatos ou desatualizados',
  anonimizacao_bloqueio: 'Anonimizar, bloquear ou eliminar dados desnecessários ou excessivos',
  portabilidade: 'Portabilidade dos dados',
  eliminacao: 'Eliminar dados tratados com meu consentimento',
  compartilhamento: 'Saber com quem meus dados são compartilhados',
  revogacao: 'Revogar consentimento',
  oposicao: 'Me opor a um tratamento',
  revisao_automatizada: 'Revisão de decisão tomada só por meio automatizado',
};
export const PRAZO_TITULAR_DIAS = 15;
