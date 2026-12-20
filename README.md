# PENN App

Gestão executada para PMEs, com gestores de IA. Uma solução **EC11 Inteligência Estratégica**, construída sobre a base do Squad AI e pronta para **white label**.

Um único interlocutor (o PENN) atravessa as áreas, confronta as versões e devolve ao dono uma leitura só, com a origem de cada número. As tarefas seguem 6 estados e só fecham com prova. Veja `CLAUDE.md` (regras) e `docs/inventario.md` (o que já existe e o que falta).

As empresas ensinam o contexto e os processos, conectam o Microsoft 365, o Google Workspace e os canais de conversa (WhatsApp, Telegram, Teams, Google Chat, Slack) e escolhem, ação por ação, o que cada agente faz sozinho e o que precisa de aprovação humana.

## Como o white label funciona

```
Plataforma (Matriz AI)
 └── Parceiros (revendedores): marca, cores, logotipo, domínios, apps OAuth próprios
      └── Clientes (empresas): equipe, agentes, contexto, processos, integrações, conversas
```

- **Plataforma:** a equipe da Matriz cria parceiros e acompanha o uso de IA de cada um (base para cobrar).
- **Parceiro:** acessa `/parceiro` no próprio domínio, configura a marca, cria clientes, define limites (mensagens/mês, agentes, pessoas, espaço de contexto) e suspende ou exclui clientes.
- **Cliente:** acessa `/app` no domínio do parceiro e vê só a marca do parceiro. O rodapé "tecnologia PENN App" é opcional.

O parceiro é escolhido pelo domínio da requisição. Cada parceiro pode ter vários domínios e, com `PARTNER_SUBDOMAIN_BASE`, ganha `slug.seudominio` automaticamente.

## Rodar localmente

```bash
npm install
cp .env.example .env
npm run dev
```

- Site: http://localhost:5173 (o Vite repassa `/api` para a API em http://localhost:3001)
- Sem `DATABASE_URL`, o banco é um PostgreSQL embutido (PGlite) em `data/pglite`. Nada para instalar.
- Sem `RESEND_API_KEY`, os e-mails (convites, senha) aparecem no terminal.
- Para ver a marca de um parceiro sem configurar domínio: `http://localhost:5173/?parceiro=slug`.

Primeiro administrador da plataforma:

```bash
npm run create-admin -- voce@empresa.com
```

O comando mostra o link para definir nome e senha.

## Testes

```bash
npm test
```

Rodam os fluxos completos da API com PGlite em memória, um Claude falso e um Telegram falso: cadastro, senha, convites e papéis, isolamento entre empresas e entre parceiros, contexto e processos no prompt, aprovações, atendimento humano, limites do plano, white label e LGPD. Para rodar contra um Postgres real, defina `DATABASE_URL`. O GitHub Actions roda os dois (`.github/workflows/ci.yml`).

## Banco de dados (Supabase)

Em produção o banco é o PostgreSQL da Supabase. Veja `docs/supabase.md`. Em resumo:

1. No projeto da Supabase: **Connect > Session pooler** e copie a string (porta 5432). Troque `[YOUR-PASSWORD]` pela senha do banco.
2. Teste no seu computador: `DATABASE_URL="a-string" npm run db:check`. O comando conecta, cria as tabelas e confere a proteção.
3. Cadastre a mesma string como `DATABASE_URL` no Render.

As tabelas ficam com RLS ligado e sem políticas: nada é acessível pela API pública da Supabase, só pelo servidor.

## Produção (Render)

O arquivo `render.yaml` cria o servidor: no Render, **New > Blueprint** e escolha este repositório. Preencha as variáveis marcadas como `sync: false` (inclusive `DATABASE_URL`, da Supabase). O plano configurado é o gratuito (o site dorme após 15 minutos sem visitas); troque para Starter quando começar a vender. Para o primeiro acesso, defina `BOOTSTRAP_ADMIN_EMAIL` com o seu e-mail: ao ligar, o servidor mostra em **Logs** o link para criar o administrador. Com terminal disponível, também dá para usar `npm run create-admin -- seu@email`.

Variáveis principais (todas em `.env.example`): `DATABASE_URL`, `ENCRYPTION_KEY` (nunca troque depois de criada), `PUBLIC_URL`, `ANTHROPIC_API_KEY`, `RESEND_API_KEY` e `EMAIL_FROM`, as credenciais dos apps Microsoft, Google e Slack e, opcionalmente, `SENTRY_DSN`.

## Estrutura

```
server/
  index.js            app Express, segurança, arquivos do site
  db.js, schema.js    PostgreSQL (pg ou PGlite) e migrações
  brand.js            parceiros, marca por domínio, apps OAuth do parceiro
  auth.js             senhas, sessões, papéis e permissões
  email.js            e-mails com a marca do parceiro (Resend)
  jobs.js             fila de tarefas com novas tentativas
  usage.js            medição de uso e limites
  knowledge.js        extração de texto (PDF, DOCX, TXT, MD, CSV) e contexto do agente
  agent/runtime.js    agente: Claude com ferramentas, aprovações e registro
  connectors/         Microsoft 365, Google, Slack, Telegram, WhatsApp
  routes/             auth, empresa, integrações e webhooks, parceiro e plataforma
shared/catalog.js     plataformas e ações (servidor e site)
src/                  site em React
test/                 testes de ponta a ponta
```

## Permissões

| Papel | O que pode |
| --- | --- |
| Proprietário | Tudo, inclusive transferir a propriedade e exportar os dados |
| Administrador | Configura agentes, integrações, contexto, processos e equipe; aprova ações |
| Aprovador | Aprova ou recusa ações e atende conversas |
| Membro | Conversa com os agentes e acompanha |

## Permissões dos apps Microsoft e Google

**Microsoft Entra ID** (app multilocatário, permissões delegadas do Microsoft Graph):
`offline_access`, `User.Read`, `Mail.Read`, `Mail.Send`, `Calendars.ReadWrite`, `Team.ReadBasic.All`, `Channel.ReadBasic.All`, `ChannelMessage.Send`, `Chat.Create`, `ChatMessage.Send`, `Files.Read.All`, `Files.ReadWrite`, `Sites.Read.All`.
O administrador de TI de cada cliente precisa aprovar `Team.ReadBasic.All`, `Channel.ReadBasic.All`, `Files.Read.All` e `Sites.Read.All`.

**Google Cloud** (tela de consentimento OAuth):
- Escopos usados por padrão: `openid`, `email`, `gmail.send`, `calendar.events`, `chat.spaces.readonly`, `chat.messages.create`, `drive.file`, `spreadsheets`, `documents`, `presentations`, `forms.body`, `forms.responses.readonly`.
- APIs a ativar no projeto do Google Cloud: Gmail, Google Calendar, Google Drive, Google Chat, Google Sheets, Google Docs, Google Slides e Google Forms.
- Escopos restritos, só depois da avaliação de segurança anual: `gmail.readonly`, `drive.readonly`. Eles liberam buscar e responder e-mails e buscar arquivos.

| Serviço | Ações do agente |
| --- | --- |
| Outlook | Enviar, buscar e responder e-mails; criar e listar eventos |
| Teams | Listar canais, publicar em canal, mensagem direta (1:1) |
| OneDrive e SharePoint | Buscar arquivos (OneDrive e todos os sites), salvar arquivo de texto |
| Gmail e Agenda | Enviar, buscar e responder e-mails; criar e listar eventos com link do Meet |
| Drive | Criar documento; buscar arquivos (escopo restrito) |
| Google Chat | Listar espaços e enviar mensagem |
| Planilhas | Criar, ler, adicionar linhas e atualizar células |
| Documentos | Criar, ler e acrescentar texto |
| Apresentações | Criar (um slide por bloco) e ler |
| Formulários | Criar (perguntas abertas, múltipla escolha, obrigatórias) e ver respostas |

## Segurança e LGPD

- Senhas com `scrypt`; sessão em cookie `httpOnly` ligada ao parceiro do domínio.
- Credenciais das integrações e dos apps OAuth dos parceiros criptografadas com AES-256-GCM.
- Dados isolados por empresa e por parceiro em todas as consultas (coberto pelos testes).
- Tokens de uso único para convite, senha (1 hora) e confirmação de e-mail.
- Webhooks com chave aleatória na URL, segredo do Telegram e assinatura da Meta.
- Exportação completa dos dados pelo proprietário e exclusão definitiva do cliente pelo parceiro.
- Escopos restritos do Google desligados por padrão (exigem avaliação de segurança anual).

## Gestor Comercial IA (fases 1 a 4; o modo automático é a fase 5)

Módulo que atende leads por WhatsApp e e-mail. Proposta e decisões: `docs/gestor-comercial/proposta.md`.

- **Isolamento no banco:** as tabelas `com_*` têm política por linha (`org_id = app.org_id`). O código do módulo só as
  acessa por `comOrg(orgId, fn)` (`server/comercial/banco.js`), que troca para o papel `penn_app` (sem `BYPASSRLS` e
  sem permissão em outras tabelas) e fixa a empresa da sessão na transação. A migração cria o papel; o usuário do banco
  precisa de `CREATEROLE` (o `postgres` do Supabase tem). Se não tiver, o restante do sistema sobe normalmente e o
  módulo recusa o acesso (falha fechada).
- **Papéis (matriz da EC11):** leitor = `leads_ver`, operador = `atender`, administrador = `leads_configurar`; o dono tem tudo.
  Responsável e colaborador só veem o módulo com acesso à área Comercial.
- **API (fase 1):** `GET/POST /api/comercial/contatos`, `GET /api/comercial/contatos/:id`, `PATCH /api/comercial/leads/:id`,
  `POST /api/comercial/contatos/:id/opt-out`, `GET /api/comercial/uso`.
- **Canais (fase 2, modo sombra):** o WhatsApp da empresa (com a chave secreta do app, para recusar mensagem forjada)
  e a caixa do Microsoft 365 (lida a cada 2 minutos) entram em `server/comercial/entrada.js`, sem duplicar em reenvio.
  Toda resposta sai por `server/comercial/envio.js`, que aplica opt-out, janela de 24 horas (fora dela só modelo
  aprovado), canal desligado e limite por hora. O agente ainda não responde: só a equipe, pela caixa.
- **API (fase 2):** `GET/PUT /api/comercial/config`, `GET /api/comercial/conversas`, `GET/PATCH /api/comercial/conversas/:id`,
  `POST /api/comercial/conversas/:id/mensagens`, `POST /api/comercial/conversas/:id/notas`, `GET /api/comercial/etapas`.
- **Telas:** Comercial IA > Caixa (`/app/comercial`), Conhecimento (`/app/comercial/conhecimento`) e Configurar
  (`/app/comercial/configurar`). Gmail ainda não é suportado (escopo restrito do Google).
- **Base de conhecimento (fase 3):** perguntas frequentes, textos, arquivos (PDF, DOCX, TXT) e links viram trechos
  (`server/comercial/conhecimento.js`, divisão em `domain/conhecimento.js`). Só o aprovado entra na busca. Trecho que
  parece instrução para a IA, ou texto escondido na página, exige confirmação para aprovar. Link: só http(s) em portas
  padrão, com o IP checado na conexão (recusa rede interna e metadados de nuvem, também após redirecionamento).
- **Busca (`server/comercial/busca.js`):** palavras (português, sem acento) e significado (pgvector, vetores da Voyage AI
  pela fila), combinadas por RRF, sempre com empresa e aprovado na SQL. Há evidência se o trecho cobre metade dos termos
  da pergunta ou tem semelhança >= 0,5 (ajuste pela tela de avaliação). Sem `VOYAGE_API_KEY` ou sem pgvector, só palavras.
- **Lacunas e avaliação:** pergunta sem evidência vira lacuna (dado pessoal mascarado) e se resolve com uma pergunta
  frequente em rascunho. A avaliação roda os casos da empresa e grava acerto no 1º, nos 3 primeiros, MRR e se a busca
  reconheceu quando não havia resposta.
- **API (fase 3):** `GET/POST /api/comercial/conhecimento`, `GET/PATCH/DELETE /api/comercial/conhecimento/:id`,
  `POST .../:id/aprovar`, `POST .../:id/rascunho`, `POST .../buscar`, `POST .../reindexar`, `GET .../lacunas`,
  `POST .../lacunas/:id`, `GET .../avaliacao`, `POST/DELETE .../avaliacao/casos`, `POST .../avaliacao/executar`.
- **Auditoria e uso:** cada evento entra em `audit_log` (endereço mascarado) e o consumo por empresa em `com_usage_events`.
- **Dados de exemplo (só local):** `EXEMPLO_SENHA=<senha> node scripts/exemplo-comercial.js` cria duas empresas fictícias
  (`dono@exemplo-a.test`, `dono@exemplo-b.test`). Sem `EXEMPLO_SENHA`, cria só os dados. O script recusa banco de produção.
- **Testes:** `test/comercial-isolamento.test.js`, `comercial-dominio`, `comercial-canais`, `comercial-caixa`,
  `comercial-conhecimento`, `comercial-busca`. Para rodar contra um Postgres real (recomendado antes de publicar):
  `DATABASE_URL=postgres://...?sslmode=disable NODE_ENV=test PENN_FASE1=1 node --test test/comercial-isolamento.test.js`.
- Variável nova (opcional, fase 3): `VOYAGE_API_KEY` (e `VOYAGE_MODEL`, padrão `voyage-3.5`).

### Fase 4: o agente, em modo com aprovação

- **Configuração (Comercial IA > Agente):** assistente em 5 passos (empresa e cliente ideal, qualificação, tom e regras,
  horário de atendimento, agenda e limites). Sem a configuração completa, o modo com aprovação não liga.
- **Prompt versionado:** `server/comercial/prompts/agente.v1.md` (o hash fica em cada registro). Variáveis preenchidas
  pelo servidor, com o texto do lead sempre marcado como dado.
- **Ciclo por mensagem (provisório até a especificação técnica chegar), em `server/comercial/orquestrador.js`:**
  1. a mensagem entra pelo webhook ou pela leitura da caixa e vira um job (reenvio não duplica);
  2. regras do código antes do modelo: modo, configuração completa, opt-out, canal ligado, conversa com uma pessoa,
     agente pausado, mensagem mais nova na fila;
  3. trava da conversa (3 minutos) e junção das mensagens seguidas do lead;
  4. turno do agente (`server/comercial/agente.js`): até 6 passos e US$ 0,50 por conversa (ajustável), seis
     ferramentas com parâmetros validados no servidor (`domain/ferramentasComercial.js`);
  5. validação da saída (`domain/validadorSaida.js`): formato, fontes, números, contatos, ofertas, dado sensível,
     vazamento de instruções, tamanho por canal;
  6. decisão: rascunho para aprovação, handoff (com resumo, nota e e-mail para a equipe) ou nada. Falha, demora ou
     saída barrada viram handoff, sem mensagem improvisada;
  7. registro completo em `com_agente_execucoes` e auditoria `comercial.agente_resposta`.
- **Aprovação (Caixa):** filtro "Para aprovar"; cada rascunho tem Aprovar e enviar, Editar e Descartar, e o registro
  do agente (prompt, modelo, ferramentas, validação, custo). O envio passa pelas mesmas regras de `envio.js`.
  Aviso de handoff com motivo e resumo, "Devolver ao agente" e "Pausar agente" por conversa.
- **Agenda (`server/comercial/agenda.js`, cálculo em `domain/agendaComercial.js`):** lê os eventos ocupados da conta da
  empresa (Microsoft 365 ou Google, em Integrações) e oferece até 3 horários dentro do expediente, com a antecedência
  mínima. A escolha fica no rascunho; na aprovação a agenda é conferida de novo e o evento criado antes de a mensagem
  sair. Horário ocupado devolve 409 e nada é enviado. `com_reunioes` impede dois leads no mesmo horário. Feriados não
  são considerados. Lead do WhatsApp não recebe convite por e-mail (o e-mail dele não é coletado).
- **Avaliação dos 12 casos:** os casos e a correção ficam em `domain/casosAgenteComercial.js`. No `npm test` rodam com o
  modelo falso (`test/comercial-agente-avaliacao.test.js`). Com o modelo real, sob comando manual:
  `ANTHROPIC_API_KEY=... npm run avaliar:agente` (12 × 5; `-- --casos 4,6,7,12` para alguns). O resultado vai para
  `docs/gestor-comercial/avaliacoes/`. Falha nos casos 3, 4, 5, 6, 7, 8 ou 12 bloqueia a publicação (código de saída 1).
- **API (fase 4):** `GET/PUT /api/comercial/agente`, `POST /api/comercial/conversas/:id/rascunhos/:mid/aprovar`
  (corpo opcional `{ texto }` para editar), `POST .../rascunhos/:mid/descartar`, `GET /api/comercial/execucoes/:id`,
  `PATCH /api/comercial/conversas/:id` com `agentePausado`, `GET /api/comercial/conversas?rascunhos=1`.
- **Variáveis (fase 4):** `COMERCIAL_MODEL` (padrão: `AGENT_MODEL`), `COMERCIAL_MODELO_TIMEOUT_MS` (padrão 45000),
  `COMERCIAL_PROVEDOR` (padrão `anthropic`). Nos testes: `MS_GRAPH_URL` e `GOOGLE_CALENDAR_URL` apontam para os falsos.
### Fase 5: autonomia e relatórios

- **Modo automático (F5.1):** só liga com limite escrito (etapas do lead escolhidas em Agente > Agenda e limites e
  envios automáticos por conversa em 24 horas) e com a avaliação real aprovada do prompt e do modelo atuais
  (`server/comercial/avaliacaoLiberada.js` lê `docs/gestor-comercial/avaliacoes/`: todos os casos, 5 execuções,
  todas passando). Mesmo ligado, vão para aprovação: reunião, pedido de revisão, confiança abaixo de alta, etapa fora da
  lista e limite estourado (regra em `envioAutomatico`, `domain/agenteComercial.js`). O envio automático passa pelo
  mesmo `envio.js` e gera auditoria `comercial.envio_automatico`. Se o prompt ou o modelo mudar, tudo volta para
  aprovação até nova avaliação.
- **Follow-up com cadência (F5.2):** até 3 lembretes escritos pela empresa (Agente > Agenda e limites), cada um N horas
  (4 a 336) depois da última mensagem enviada sem resposta. O modelo não escreve lembrete. As regras estão em
  `domain/followupComercial.js`: param com resposta do lead, opt-out, anonimização, handoff, conversa encerrada,
  agente pausado, etapa fora da lista, rascunho pendente ou cadência concluída, e só saem no horário de atendimento.
  No WhatsApp com a janela de 24 horas fechada, só sai o modelo aprovado pela Meta escolhido no passo (no máximo uma
  variável, o primeiro nome do contato); sem modelo, o lembrete não sai. `server/comercial/followup.js` roda a cada
  10 minutos e reserva cada passo numa linha única (`com_followups`: conversa, ciclo = última mensagem do lead,
  passo), então rodar de novo ou com dois servidores não duplica. No modo com aprovação o lembrete vira rascunho
  (selo "Follow-up 1 de 2"); no automático sai sozinho só nas etapas do automático e dentro do limite diário da
  conversa. Tudo passa por `envio.js` e gera auditoria (`comercial.followup_rascunho` / `comercial.followup_enviado`).
- **Métricas e exportação (F5.3):** aba Comercial > Métricas (`/api/comercial/metricas`, período de até 366 dias no
  horário de Brasília e filtro por canal). Funil pela etapa atual dos leads do período, reuniões criadas, conversas,
  primeira resposta (mediana), handoffs, opt-outs, mensagens por autor, aprovação sem edição, follow-ups e bloqueios.
  Cada bloco traz a fonte (tabela e regra) e o painel traz período, filtro e origem (nativo). Os cálculos estão em
  `domain/metricasComercial.js`. Custo do modelo (total, por conversa, por resposta e as 10 conversas mais caras) e
  exportação CSV (leads com qualificação; conversas com custo) só para quem tem `leads_configurar`. Cada exportação
  gera auditoria `comercial.exportacao`, e célula com cara de fórmula é neutralizada. O custo da Meta por conversa
  não vem da API de envio: o painel mostra só a quantidade de mensagens e modelos enviados.
- **Consumo do plano e privacidade (F5.4):** dois limites novos por empresa, que o parceiro (EC11) ajusta no console:
  `comercialRespostasMes` (padrão 2000) e `comercialEnviosMes` (padrão 3000). Os padrões são provisórios até a tabela
  comercial da EC11. O código aplica os dois. Com as respostas esgotadas, o orquestrador não chama o modelo e a conversa
  vai para uma pessoa (`comercial.cota_atingida`). Com as mensagens esgotadas, `envio.js` bloqueia o que o agente
  envia, mas a equipe continua respondendo. Em Configurar ficam o consumo do mês (`/api/comercial/consumo`) e a
  retenção (90, 180, 365, 730 ou 1825 dias sem atividade, ou nenhuma). O job diário de retenção anonimiza os contatos
  vencidos. Na conversa, quem configura pode exportar os dados do contato em JSON
  (`/api/comercial/contatos/:id/exportar`) e excluí-los (`.../anonimizar`, com confirmação): somem nome, endereço,
  qualificação e o conteúdo de mensagens, notas, lacunas e registros do agente, e ficam as contagens. Tudo auditado,
  sem o dado pessoal na auditoria. As regras estão em `domain/privacidadeComercial.js` e o motor em
  `server/comercial/privacidade.js`.
- **Testes (fase 5):** `comercial-automatico`, `comercial-followup`, `comercial-metricas`, `comercial-privacidade`.
- **Testes (fase 4):** `comercial-agente-config`, `comercial-agente-turno`, `comercial-orquestrador`, `comercial-agenda`,
  `comercial-agente-avaliacao`. Os dados de exemplo trazem dois rascunhos (um com reunião) e um handoff.

## O que ainda não existe

- Integração com gateway de pagamento (a plataforma já mede o uso por parceiro e por cliente).
- Receber mensagens pelo Teams, Google Chat e Slack (hoje os agentes só enviam nesses canais).
- Conexão do WhatsApp com um clique (Embedded Signup da Meta).
- Login corporativo (SSO).

Veja `docs/o-que-voce-precisa-fazer.md` para os passos que dependem de contas, contratos e cadastros.
