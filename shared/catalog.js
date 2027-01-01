// Catálogo de integrações: fonte única usada pelo servidor (execução) e pelo site (telas).
import { inMvpProvider, MVP_EM_BREVE } from './mvp.js';
// "description" de cada ação é o texto que o modelo lê para decidir quando usá-la.

const ALL_PROVIDERS = [
  {
    id: 'microsoft',
    comingSoon: true, // em andamento: aparece na tela, mas ainda não pode ser conectado
    name: 'Microsoft 365',
    group: 'produtividade',
    auth: 'oauth',
    monogram: 'M',
    summary: 'Outlook, Calendário, Teams, OneDrive e SharePoint da conta Microsoft da empresa.',
    services: ['Outlook', 'Calendário', 'Teams', 'OneDrive', 'SharePoint'],
  },
  {
    id: 'google',
    name: 'Google Workspace',
    group: 'produtividade',
    auth: 'oauth',
    monogram: 'G',
    summary: 'Gmail, Agenda, Drive, Chat, Planilhas, Documentos, Apresentações e Formulários da conta Google da empresa.',
    services: ['Gmail', 'Agenda', 'Drive', 'Google Chat', 'Planilhas', 'Documentos', 'Apresentações', 'Formulários'],
    note: 'Buscar e-mails e arquivos exige escopos restritos do Google, que pedem uma auditoria de segurança anual. Ficam desligados até essa verificação.',
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp Business',
    group: 'comunicacao',
    auth: 'token',
    monogram: 'W',
    channel: true,
    summary: 'Clientes conversam com o agente pelo número de WhatsApp da empresa (API oficial da Meta).',
    fields: [
      { key: 'phoneNumberId', label: 'ID do número de telefone', hint: 'No painel da Meta: WhatsApp > Configuração da API.' },
      { key: 'accessToken', label: 'Token de acesso permanente', secret: true, hint: 'Gere um token de usuário do sistema com a permissão whatsapp_business_messaging.' },
      { key: 'appSecret', label: 'Chave secreta do app', secret: true, optional: true, hint: 'Opcional. Confirma que as mensagens recebidas são legítimas. Meta: chave secreta do app. Datafy: o secret whsec_... da aba Webhooks do número.' },
      {
        key: 'apiBase',
        label: 'Endereço da API',
        optional: true,
        hint: 'Deixe em branco se o token é da Meta (começa com EAA). Se você usa um provedor com token próprio (ex.: sk_live_...), cole aqui o endereço da API dele. Datafy: https://cloud.datafyapi.com.br/v1',
      },
    ],
    steps: [
      'Crie um app do tipo Empresa em developers.facebook.com e adicione o produto WhatsApp.',
      'Copie o ID do número de telefone e gere um token permanente.',
      'Cole os dados aqui. Depois, cadastre o endereço de webhook e o token de verificação que vão aparecer nesta tela.',
    ],
  },
  {
    id: 'telegram',
    comingSoon: true, // em andamento: aparece na tela, mas ainda não pode ser conectado
    name: 'Telegram',
    group: 'comunicacao',
    auth: 'token',
    monogram: 'T',
    channel: true,
    summary: 'Um bot do Telegram responde com o agente em conversas privadas e grupos.',
    fields: [{ key: 'botToken', label: 'Token do bot', secret: true, hint: 'Formato 123456789:ABC-DEF...' }],
    steps: [
      'No Telegram, abra uma conversa com @BotFather e envie /newbot.',
      'Escolha o nome e o usuário do bot. O BotFather responde com o token.',
      'Cole o token aqui. O PENN App configura o recebimento de mensagens automaticamente.',
    ],
  },
  {
    id: 'slack',
    comingSoon: true, // em andamento: aparece na tela, mas ainda não pode ser conectado
    name: 'Slack',
    group: 'comunicacao',
    auth: 'oauth',
    monogram: 'S',
    summary: 'O agente envia mensagens em canais do workspace do Slack da empresa.',
    services: ['Canais', 'Mensagens'],
  },
  {
    id: 'teams',
    name: 'Microsoft Teams',
    group: 'comunicacao',
    via: 'microsoft',
    monogram: 'T',
    summary: 'Usa a conexão do Microsoft 365. O agente publica mensagens em canais das equipes.',
  },
  {
    id: 'gchat',
    name: 'Google Chat',
    group: 'comunicacao',
    via: 'google',
    monogram: 'C',
    summary: 'Usa a conexão do Google Workspace. O agente envia mensagens em espaços do Chat.',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    group: 'comunicacao',
    auth: 'oauth',
    monogram: 'I',
    summary: 'Conta profissional do Instagram da empresa: o Gerente de Marketing prepara os posts e a publicação passa pela aprovação da equipe.',
    services: ['Publicações'],
    note: 'A conta precisa ser profissional (Empresa ou Criador de conteúdo). A autorização é feita na Meta; a senha do Instagram não passa pelo PENN.',
  },
];

const str = (description) => ({ type: 'string', description });
const bool = (description) => ({ type: 'boolean', description });
const obj = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });

const ALL_ACTIONS = [
  // ---------- Microsoft 365 ----------
  {
    id: 'outlook_send_email',
    provider: 'microsoft',
    service: 'Outlook',
    label: 'Enviar e-mail',
    risk: 'write',
    description: 'Envia um e-mail pela caixa do Outlook da empresa. Use só quando o pedido for claro sobre destinatário e conteúdo.',
    input_schema: obj(
      { to: str('E-mail do destinatário. Para vários, separe por vírgula.'), subject: str('Assunto'), body: str('Corpo do e-mail em texto simples') },
      ['to', 'subject', 'body'],
    ),
  },
  {
    id: 'outlook_search_email',
    provider: 'microsoft',
    service: 'Outlook',
    label: 'Buscar e-mails',
    risk: 'read',
    description: 'Busca e-mails na caixa do Outlook por palavras-chave, remetente ou assunto. Retorna até 10 resultados, cada um com o id usado para responder.',
    input_schema: obj({ query: str('Termos de busca') }, ['query']),
  },
  {
    id: 'outlook_create_event',
    provider: 'microsoft',
    service: 'Calendário',
    label: 'Criar evento no calendário',
    risk: 'write',
    description: 'Cria um evento no calendário do Outlook e convida os participantes. Quando há convidados, cria automaticamente a reunião online no Microsoft Teams e devolve o link em link_teams; informe esse link na resposta. Use teams=false só se a reunião for presencial ou a pessoa pedir sem videochamada. Datas no formato ISO 8601 sem fuso (ex.: 2026-11-25T14:00:00); o fuso é America/Sao_Paulo salvo indicação.',
    input_schema: obj(
      {
        subject: str('Título do evento'),
        start: str('Início, ISO 8601'),
        end: str('Fim, ISO 8601'),
        attendees: str('E-mails dos participantes, separados por vírgula. Vazio se não houver.'),
        description: str('Descrição ou pauta. Vazio se não houver.'),
        teams: bool('Opcional. false para não criar a reunião do Teams. Sem esse campo, ela é criada quando há convidados.'),
      },
      ['subject', 'start', 'end', 'attendees', 'description'],
    ),
  },
  {
    id: 'outlook_list_events',
    provider: 'microsoft',
    service: 'Calendário',
    label: 'Consultar calendário',
    risk: 'read',
    description: 'Lista os eventos do calendário do Outlook entre duas datas (ISO 8601), com o id de cada um (usado para remarcar ou cancelar).',
    input_schema: obj({ start: str('Início do intervalo, ISO 8601'), end: str('Fim do intervalo, ISO 8601') }, ['start', 'end']),
  },
  {
    id: 'outlook_update_event',
    provider: 'microsoft',
    service: 'Calendário',
    label: 'Remarcar ou alterar evento',
    risk: 'write',
    description: 'Remarca ou altera um evento do calendário do Outlook (só os campos informados) e avisa os participantes. Obtenha o eventId com outlook_list_events. Datas ISO 8601 sem fuso.',
    input_schema: obj(
      {
        eventId: str('ID do evento (de outlook_list_events)'),
        subject: str('Novo título. Vazio para manter.'),
        start: str('Novo início, ISO 8601. Vazio para manter.'),
        end: str('Novo fim, ISO 8601. Vazio para manter.'),
        attendees: str('Nova lista de participantes, separados por vírgula. Vazio para manter.'),
        description: str('Nova descrição. Vazio para manter.'),
      },
      ['eventId'],
    ),
  },
  {
    id: 'outlook_delete_event',
    provider: 'microsoft',
    service: 'Calendário',
    label: 'Cancelar evento',
    risk: 'write',
    description: 'Cancela um evento do calendário do Outlook e avisa os participantes. Obtenha o eventId com outlook_list_events. Confirme com a pessoa antes de cancelar mais de um evento.',
    input_schema: obj({ eventId: str('ID do evento (de outlook_list_events)'), comment: str('Mensagem para os participantes. Vazio se não houver.') }, ['eventId']),
  },
  {
    id: 'teams_list_channels',
    provider: 'microsoft',
    service: 'Teams',
    label: 'Listar equipes e canais do Teams',
    risk: 'read',
    description: 'Lista as equipes do Teams e seus canais, com os IDs necessários para publicar mensagens.',
    input_schema: obj({}, []),
  },
  {
    id: 'teams_send_message',
    provider: 'microsoft',
    service: 'Teams',
    label: 'Publicar mensagem no Teams',
    risk: 'write',
    description: 'Publica uma mensagem em um canal do Microsoft Teams. Obtenha teamId e channelId com teams_list_channels.',
    input_schema: obj({ teamId: str('ID da equipe'), channelId: str('ID do canal'), text: str('Texto da mensagem') }, ['teamId', 'channelId', 'text']),
  },
  {
    id: 'onedrive_search_files',
    provider: 'microsoft',
    service: 'OneDrive',
    label: 'Buscar arquivos no OneDrive',
    risk: 'read',
    description: 'Busca arquivos no OneDrive pelo nome ou conteúdo. Retorna nome, link e data de alteração.',
    input_schema: obj({ query: str('Termos de busca') }, ['query']),
  },

  {
    id: 'outlook_reply_email',
    provider: 'microsoft',
    service: 'Outlook',
    label: 'Responder e-mail',
    risk: 'write',
    description: 'Responde a um e-mail do Outlook mantendo a conversa. Obtenha o messageId com outlook_search_email.',
    input_schema: obj({ messageId: str('ID do e-mail (de outlook_search_email)'), body: str('Texto da resposta') }, ['messageId', 'body']),
  },
  {
    id: 'teams_send_chat_message',
    provider: 'microsoft',
    service: 'Teams',
    label: 'Mensagem direta no Teams',
    risk: 'write',
    description: 'Envia uma mensagem direta (chat 1:1) no Microsoft Teams para uma pessoa da organização, pelo e-mail dela.',
    input_schema: obj({ to: str('E-mail da pessoa na organização'), text: str('Texto da mensagem') }, ['to', 'text']),
  },
  {
    id: 'sharepoint_search_files',
    provider: 'microsoft',
    service: 'SharePoint',
    label: 'Buscar arquivos no SharePoint',
    risk: 'read',
    description: 'Busca documentos em todos os sites do SharePoint e no OneDrive a que a conta tem acesso, pelo nome ou conteúdo. Retorna nome, link e um trecho.',
    input_schema: obj({ query: str('Termos de busca') }, ['query']),
  },
  {
    id: 'onedrive_upload_file',
    provider: 'microsoft',
    service: 'OneDrive',
    label: 'Salvar arquivo no OneDrive',
    risk: 'write',
    description: 'Cria ou substitui um arquivo de texto na pasta "PENN App" do OneDrive (até 4 MB). Use para salvar relatórios, atas e resumos.',
    input_schema: obj({ fileName: str('Nome do arquivo com extensão, ex.: ata-reuniao.txt ou relatorio.md'), content: str('Conteúdo do arquivo em texto') }, ['fileName', 'content']),
  },

  // ---------- Google Workspace ----------
  {
    id: 'gmail_send_email',
    provider: 'google',
    service: 'Gmail',
    label: 'Enviar e-mail',
    risk: 'write',
    description: 'Envia um e-mail pelo Gmail da empresa. Use só quando o pedido for claro sobre destinatário e conteúdo.',
    input_schema: obj(
      { to: str('E-mail do destinatário. Para vários, separe por vírgula.'), subject: str('Assunto'), body: str('Corpo do e-mail em texto simples') },
      ['to', 'subject', 'body'],
    ),
  },
  {
    id: 'gmail_search',
    provider: 'google',
    service: 'Gmail',
    label: 'Buscar e-mails',
    risk: 'read',
    requires: 'google_restricted',
    description: 'Busca e-mails no Gmail usando a sintaxe de busca do Gmail (ex.: from:cliente@x.com pedido). Retorna até 10 resultados.',
    input_schema: obj({ query: str('Consulta no formato de busca do Gmail') }, ['query']),
  },
  {
    id: 'gcal_create_event',
    provider: 'google',
    service: 'Agenda',
    label: 'Criar evento na agenda',
    risk: 'write',
    description: 'Cria um evento no Google Agenda e convida os participantes. Quando há convidados, gera automaticamente um link do Google Meet e devolve em link_meet; informe esse link na resposta. Use meet=false só se a reunião for presencial ou a pessoa pedir sem videochamada. Datas no formato ISO 8601 sem fuso (ex.: 2026-11-25T14:00:00); o fuso é America/Sao_Paulo salvo indicação.',
    input_schema: obj(
      {
        summary: str('Título do evento'),
        start: str('Início, ISO 8601'),
        end: str('Fim, ISO 8601'),
        attendees: str('E-mails dos participantes, separados por vírgula. Vazio se não houver.'),
        description: str('Descrição ou pauta. Vazio se não houver.'),
        meet: bool('Opcional. false para não criar o link do Meet. Sem esse campo, o link é criado quando há convidados.'),
      },
      ['summary', 'start', 'end', 'attendees', 'description'],
    ),
  },
  {
    id: 'gcal_list_events',
    provider: 'google',
    service: 'Agenda',
    label: 'Consultar agenda',
    risk: 'read',
    description: 'Lista os eventos do Google Agenda entre duas datas (ISO 8601), com o id de cada um (usado para remarcar ou cancelar).',
    input_schema: obj({ start: str('Início do intervalo, ISO 8601'), end: str('Fim do intervalo, ISO 8601') }, ['start', 'end']),
  },
  {
    id: 'gcal_update_event',
    provider: 'google',
    service: 'Agenda',
    label: 'Remarcar ou alterar evento',
    risk: 'write',
    description: 'Remarca ou altera um evento do Google Agenda (só os campos informados) e avisa os convidados. Obtenha o eventId com gcal_list_events. Datas ISO 8601 sem fuso.',
    input_schema: obj(
      {
        eventId: str('ID do evento (de gcal_list_events)'),
        summary: str('Novo título. Vazio para manter.'),
        start: str('Novo início, ISO 8601. Vazio para manter.'),
        end: str('Novo fim, ISO 8601. Vazio para manter.'),
        attendees: str('Nova lista de convidados, separados por vírgula. Vazio para manter.'),
        description: str('Nova descrição. Vazio para manter.'),
      },
      ['eventId'],
    ),
  },
  {
    id: 'gcal_delete_event',
    provider: 'google',
    service: 'Agenda',
    label: 'Cancelar evento',
    risk: 'write',
    description: 'Cancela um evento do Google Agenda e avisa os convidados. Obtenha o eventId com gcal_list_events. Confirme com a pessoa antes de cancelar mais de um evento.',
    input_schema: obj({ eventId: str('ID do evento (de gcal_list_events)') }, ['eventId']),
  },
  {
    id: 'gdrive_search_files',
    provider: 'google',
    service: 'Drive',
    label: 'Buscar arquivos no Drive',
    risk: 'read',
    requires: 'google_restricted',
    description: 'Busca arquivos no Google Drive pelo conteúdo ou nome. Retorna nome, tipo e link.',
    input_schema: obj({ query: str('Termos de busca') }, ['query']),
  },
  {
    id: 'gmail_reply',
    provider: 'google',
    service: 'Gmail',
    label: 'Responder e-mail',
    risk: 'write',
    requires: 'google_restricted',
    description: 'Responde a um e-mail do Gmail na mesma conversa. Obtenha o messageId com gmail_search.',
    input_schema: obj({ messageId: str('ID do e-mail (de gmail_search)'), body: str('Texto da resposta') }, ['messageId', 'body']),
  },
  {
    id: 'gdrive_create_doc',
    provider: 'google',
    service: 'Drive',
    label: 'Criar documento no Drive',
    risk: 'write',
    description: 'Cria um Google Docs no Drive com o texto informado e devolve o link. Use para salvar relatórios, atas e resumos.',
    input_schema: obj({ name: str('Nome do documento'), content: str('Conteúdo do documento em texto') }, ['name', 'content']),
  },
  // ---------- Google Planilhas, Documentos, Apresentações e Formulários ----------
  {
    id: 'sheets_create',
    provider: 'google',
    service: 'Planilhas',
    label: 'Criar planilha',
    risk: 'write',
    description: 'Cria uma planilha no Google Planilhas, com a linha de cabeçalho opcional, e devolve o link.',
    input_schema: obj({ title: str('Nome da planilha'), columns: str('Cabeçalho, com as colunas separadas por " | ". Vazio se não houver.') }, ['title', 'columns']),
  },
  {
    id: 'sheets_read',
    provider: 'google',
    service: 'Planilhas',
    label: 'Ler planilha',
    risk: 'read',
    description: 'Lê os valores de uma planilha do Google (até 200 linhas). Sem intervalo, lê a primeira aba.',
    input_schema: obj({ spreadsheet: str('Link ou ID do arquivo do Google (planilha)'), range: str('Intervalo, ex.: Vendas!A1:F50. Vazio para a primeira aba.') }, ['spreadsheet', 'range']),
  },
  {
    id: 'sheets_append_rows',
    provider: 'google',
    service: 'Planilhas',
    label: 'Adicionar linhas na planilha',
    risk: 'write',
    description: 'Adiciona linhas no fim de uma planilha do Google. Uma linha por quebra de linha; células separadas por " | ".',
    input_schema: obj(
      { spreadsheet: str('Link ou ID do arquivo do Google (planilha)'), rows: str('Linhas a adicionar. Ex.: "Ana | ana@x.com | 25/11"'), sheet: str('Nome da aba. Vazio para a primeira.') },
      ['spreadsheet', 'rows', 'sheet'],
    ),
  },
  {
    id: 'sheets_update_cells',
    provider: 'google',
    service: 'Planilhas',
    label: 'Atualizar células da planilha',
    risk: 'write',
    description: 'Substitui os valores de um intervalo de uma planilha do Google. Uma linha por quebra de linha; células separadas por " | ".',
    input_schema: obj({ spreadsheet: str('Link ou ID do arquivo do Google (planilha)'), range: str('Intervalo, ex.: Página1!B2:C3'), rows: str('Novos valores') }, ['spreadsheet', 'range', 'rows']),
  },
  {
    id: 'docs_read',
    provider: 'google',
    service: 'Documentos',
    label: 'Ler documento',
    risk: 'read',
    description: 'Lê o texto de um Google Docs.',
    input_schema: obj({ document: str('Link ou ID do arquivo do Google (documento)') }, ['document']),
  },
  {
    id: 'docs_append_text',
    provider: 'google',
    service: 'Documentos',
    label: 'Acrescentar texto ao documento',
    risk: 'write',
    description: 'Acrescenta texto no fim de um Google Docs existente. Para um documento novo, use gdrive_create_doc.',
    input_schema: obj({ document: str('Link ou ID do arquivo do Google (documento)'), text: str('Texto a acrescentar') }, ['document', 'text']),
  },
  {
    id: 'slides_create',
    provider: 'google',
    service: 'Apresentações',
    label: 'Criar apresentação',
    risk: 'write',
    description:
      'Cria uma apresentação no Google Apresentações. Escreva cada slide como um bloco: a primeira linha é o título e as linhas seguintes são os tópicos; separe os slides com uma linha em branco.',
    input_schema: obj({ title: str('Nome da apresentação'), slides: str('Conteúdo dos slides, no formato descrito') }, ['title', 'slides']),
  },
  {
    id: 'slides_read',
    provider: 'google',
    service: 'Apresentações',
    label: 'Ler apresentação',
    risk: 'read',
    description: 'Lê o texto de cada slide de uma apresentação do Google.',
    input_schema: obj({ presentation: str('Link ou ID do arquivo do Google (apresentação)') }, ['presentation']),
  },
  {
    id: 'forms_create',
    provider: 'google',
    service: 'Formulários',
    label: 'Criar formulário',
    risk: 'write',
    description:
      'Cria um Google Forms. Uma pergunta por linha. Para múltipla escolha, escreva "Pergunta: opção 1 | opção 2 | opção 3". Termine a linha com * para tornar a pergunta obrigatória. Devolve o link para responder e o link para editar.',
    input_schema: obj({ title: str('Título do formulário'), description: str('Descrição. Vazio se não houver.'), questions: str('Perguntas, no formato descrito') }, ['title', 'description', 'questions']),
  },
  {
    id: 'forms_get_responses',
    provider: 'google',
    service: 'Formulários',
    label: 'Ver respostas do formulário',
    risk: 'read',
    description: 'Lê as respostas de um Google Forms (até 50), com a pergunta e a resposta de cada pessoa.',
    input_schema: obj({ form: str('Link ou ID do arquivo do Google (formulário)') }, ['form']),
  },

  {
    id: 'gchat_list_spaces',
    provider: 'google',
    service: 'Google Chat',
    label: 'Listar espaços do Google Chat',
    risk: 'read',
    description: 'Lista os espaços do Google Chat com os nomes necessários para enviar mensagens.',
    input_schema: obj({}, []),
  },
  {
    id: 'gchat_send_message',
    provider: 'google',
    service: 'Google Chat',
    label: 'Enviar mensagem no Google Chat',
    risk: 'write',
    description: 'Envia uma mensagem em um espaço do Google Chat. Obtenha o nome do espaço (spaces/XXXX) com gchat_list_spaces.',
    input_schema: obj({ space: str('Nome do espaço, ex.: spaces/AAAA1234'), text: str('Texto da mensagem') }, ['space', 'text']),
  },

  // ---------- Comunicação ----------
  {
    id: 'slack_list_channels',
    provider: 'slack',
    service: 'Canais',
    label: 'Listar canais do Slack',
    risk: 'read',
    description: 'Lista os canais públicos do Slack com seus IDs.',
    input_schema: obj({}, []),
  },
  {
    id: 'slack_send_message',
    provider: 'slack',
    service: 'Mensagens',
    label: 'Enviar mensagem no Slack',
    risk: 'write',
    description: 'Envia uma mensagem em um canal do Slack. O bot precisa ter sido adicionado ao canal.',
    input_schema: obj({ channel: str('ID do canal, ex.: C0123ABC'), text: str('Texto da mensagem') }, ['channel', 'text']),
  },
  {
    id: 'whatsapp_send_message',
    provider: 'whatsapp',
    service: 'Mensagens',
    label: 'Enviar mensagem no WhatsApp',
    risk: 'write',
    description: 'Envia uma mensagem pelo WhatsApp da empresa. Se a pessoa escreveu nas últimas 24 horas, vai como texto; se não, a plataforma envia automaticamente pelo modelo de abertura aprovado (regra da Meta). Se der erro, conte ao usuário o motivo exatamente como veio, sem dizer que enviou.',
    input_schema: obj({ to: str('Número com DDI e DDD, só dígitos. Ex.: 5511999998888'), text: str('Texto da mensagem') }, ['to', 'text']),
  },
  {
    id: 'whatsapp_send_template',
    provider: 'whatsapp',
    service: 'Mensagens',
    label: 'Enviar modelo aprovado no WhatsApp',
    risk: 'write',
    description: 'Envia um modelo de mensagem aprovado pela Meta. Use para falar com contatos fora da janela de 24 horas, como lembretes e avisos.',
    input_schema: obj(
      {
        to: str('Número com DDI e DDD, só dígitos. Ex.: 5511999998888'),
        template: str('Nome do modelo aprovado no WhatsApp Manager, ex.: lembrete_reembolso'),
        language: str('Código do idioma do modelo, ex.: pt_BR'),
        params: str('Valores das variáveis do modelo, em ordem, separados por | (barra vertical). Vazio se não houver.'),
      },
      ['to', 'template', 'language', 'params'],
    ),
  },
  {
    id: 'telegram_send_message',
    provider: 'telegram',
    service: 'Mensagens',
    label: 'Enviar mensagem no Telegram',
    risk: 'write',
    description: 'Envia uma mensagem pelo bot do Telegram para uma conversa que já falou com o bot.',
    input_schema: obj({ chatId: str('ID da conversa no Telegram'), text: str('Texto da mensagem') }, ['chatId', 'text']),
  },
  {
    id: 'instagram_listar_contas',
    provider: 'instagram',
    service: 'Publicações',
    label: 'Ver as contas do Instagram da empresa',
    risk: 'read',
    description: 'Lista as contas do Instagram ligadas à empresa, com o @usuário e se cada uma pode publicar ou precisa ser reconectada. Use antes de publicar quando não souber qual conta usar.',
    input_schema: obj({}, []),
  },
  {
    id: 'instagram_publicar',
    provider: 'instagram',
    service: 'Publicações',
    label: 'Publicar no Instagram',
    risk: 'write',
    description: 'Publica ou agenda um post no Instagram da empresa. Exige pelo menos uma imagem ou vídeo em endereço público https. Depois de enviar, o sistema relê o post na Zernio e devolve o status conferido: só diga que foi publicado se o status vier "publicado"; "agendado" ou "publicando" ainda não é publicado. Se der erro, conte o motivo como veio.',
    input_schema: obj(
      {
        conta: str('@usuário da conta da empresa. Vazio quando a empresa tem uma só conta.'),
        legenda: str('Texto do post (até 2.200 caracteres), com hashtags se fizer sentido.'),
        midias: str('Endereços https das imagens ou vídeos, separados por espaço, na ordem do carrossel (até 10).'),
        agendarPara: str('Data e hora para publicar, com fuso, ex.: 2027-01-10T09:00:00-03:00. Vazio publica agora.'),
      },
      ['legenda', 'midias'],
    ),
  },
  {
    id: 'instagram_conferir_post',
    provider: 'instagram',
    service: 'Publicações',
    label: 'Conferir um post do Instagram',
    risk: 'read',
    description: 'Relê na Zernio um post enviado pela empresa e devolve o status atual (agendado, publicando, publicado, falhou) e o link quando publicado.',
    input_schema: obj({ postId: str('Número do post devolvido por instagram_publicar.') }, ['postId']),
  },
];

// MVP: só os canais do recorte (shared/mvp.js). O restante do catálogo volta na Fase 1.
export const PROVIDERS = ALL_PROVIDERS.filter((p) => inMvpProvider(p.id) || MVP_EM_BREVE.includes(p.id) || MVP_EM_BREVE.includes(p.via)).map((p) =>
  inMvpProvider(p.via || p.id) ? p : { ...p, comingSoon: true, emBreve: true },
);
export const ACTIONS = ALL_ACTIONS.filter((a) => inMvpProvider(a.provider));

export const ACTION_BY_ID = Object.fromEntries(ACTIONS.map((a) => [a.id, a]));
export const PROVIDER_BY_ID = Object.fromEntries(PROVIDERS.map((p) => [p.id, p]));

// Provedor que de fato guarda a conexão (Teams usa a do Microsoft 365, por exemplo).
export const connectionFor = (providerId) => PROVIDER_BY_ID[providerId]?.via || providerId;

// Modo padrão ao ligar uma ação: leitura roda sozinha, escrita pede aprovação.
export const defaultMode = (action) => (action.risk === 'read' ? 'auto' : 'approval');

// Ações disponíveis conforme os recursos liberados (ex.: escopos restritos do Google).
export const availableActions = (features = {}) => ACTIONS.filter((a) => !a.requires || features[a.requires]);

export const MODES = {
  off: 'Desligada',
  approval: 'Pede aprovação',
  auto: 'Automática',
};

// Integrações por pessoa (20/12/2026): quem conecta cada provedor.
// pessoa: cada pessoa conecta a própria conta (as ações dos gestores saem da conta de quem pediu).
// empresa: conta da empresa, ligada por quem administra as integrações (ex.: canal do Comercial IA, bot do Telegram).
// O ERP não está aqui: é uma fonte de dados (data_sources) e só o dono conecta.
export const ESCOPOS = {
  whatsapp: ['empresa', 'pessoa'],
  google: ['empresa', 'pessoa'],
  microsoft: ['empresa', 'pessoa'],
  telegram: ['empresa'], // a pessoa vincula o próprio chat ao bot da empresa
  slack: ['empresa'],
};
export const PESSOAIS = Object.keys(ESCOPOS).filter((p) => ESCOPOS[p].includes('pessoa'));
export const aceitaPessoa = (providerId) => PESSOAIS.includes(connectionFor(providerId));
