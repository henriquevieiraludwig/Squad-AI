// Serviços de terceiros que recebem ou processam dados (auditoria de 19/12/2026, item 20).
// Lista feita a partir do código (hosts chamados pelo servidor e pelo navegador). "sempre": usado por toda empresa;
// "se_ligado": só quando a empresa conecta a integração. País e contrato (DPA) ficam "a confirmar" até a EC11 validar.
export const SUBOPERADORES = [
  { nome: 'Render', finalidade: 'Hospedagem do servidor e da aplicação', dados: 'Todos os dados que passam pelo sistema (em trânsito e no processamento)', uso: 'sempre', pais: 'Estados Unidos (região do serviço configurada: Oregon)', dpa: 'a confirmar' },
  { nome: 'Supabase (PostgreSQL)', finalidade: 'Banco de dados', dados: 'Dados das contas, da empresa e da operação', uso: 'sempre', pais: 'a confirmar (depende da região do projeto)', dpa: 'a confirmar' },
  { nome: 'Anthropic (Claude)', finalidade: 'Modelos de IA que geram as respostas dos gestores', dados: 'Mensagens, documentos e trechos de dados enviados aos gestores', uso: 'sempre', pais: 'Estados Unidos', dpa: 'a confirmar' },
  { nome: 'Resend', finalidade: 'Envio de e-mails do sistema (convites, senha, avisos)', dados: 'Nome, e-mail e conteúdo do e-mail', uso: 'sempre', pais: 'a confirmar', dpa: 'a confirmar' },
  { nome: 'Sentry', finalidade: 'Registro de erros do servidor (sem dados pessoais, por configuração)', dados: 'Mensagem de erro e identificador numérico do usuário', uso: 'se configurado', pais: 'a confirmar', dpa: 'a confirmar' },
  { nome: 'Google Fonts', finalidade: 'Fonte Montserrat da interface', dados: 'Endereço IP e navegador de quem abre as páginas', uso: 'sempre', pais: 'Estados Unidos', dpa: 'a confirmar' },
  { nome: 'Telegram', finalidade: 'Conversa com os gestores pelo Telegram', dados: 'Mensagens trocadas e identificador do contato', uso: 'se_ligado', pais: 'a confirmar', dpa: 'a confirmar' },
  { nome: 'Meta (WhatsApp) ou provedor contratado pela empresa (ex.: Datafy)', finalidade: 'Conversa pelo WhatsApp', dados: 'Mensagens trocadas e telefone do contato', uso: 'se_ligado', pais: 'a confirmar', dpa: 'a confirmar' },
  { nome: 'Google Workspace', finalidade: 'Integrações (Gmail, Agenda, Drive, Docs, Planilhas, Formulários, Chat)', dados: 'O que a empresa autorizar na conexão', uso: 'se_ligado', pais: 'a confirmar', dpa: 'a confirmar' },
  { nome: 'Microsoft 365', finalidade: 'Integrações (Outlook, agenda, arquivos)', dados: 'O que a empresa autorizar na conexão', uso: 'se_ligado', pais: 'a confirmar', dpa: 'a confirmar' },
  { nome: 'Slack', finalidade: 'Integração de mensagens', dados: 'O que a empresa autorizar na conexão', uso: 'se_ligado', pais: 'a confirmar', dpa: 'a confirmar' },
  { nome: 'VHSYS', finalidade: 'Leitura de dados do ERP', dados: 'Dados financeiros e comerciais do ERP da empresa', uso: 'se_ligado', pais: 'Brasil', dpa: 'a confirmar' },
  { nome: 'Omie', finalidade: 'Leitura de dados do ERP', dados: 'Dados financeiros e comerciais do ERP da empresa', uso: 'se_ligado', pais: 'Brasil', dpa: 'a confirmar' },
];
