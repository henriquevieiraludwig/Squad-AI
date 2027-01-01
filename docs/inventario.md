# Inventário: lacunas Squad AI → PENN App

Estado do código em 06/12/2026, linha a linha da tabela de lacunas da Documentação Técnica.
**Existe** = pronto e testado. **Parcial** = existe em parte. **Falta** = não foi construído.

| Capacidade | Onda | Estado | Onde está / o que falta |
|---|---|---|---|
| Empresa isolada, equipe e convites | 1 | Existe | `organizations`, `users`, convites; isolamento testado em `test/penn.test.js` (RN-10) e testes antigos |
| Mapa de responsáveis e superior imediato | 1 | Existe | `users.job_title/area/superior_id`, `/api/people`, tela Equipe |
| Perfis e permissões | 1 | Existe | EC11: proprietário (administra clientes e console) e os perfis Superior, Responsável de área e Colaborador (treinam os gestores, sem console). Cliente: Dono, Superior, Responsável de área e Colaborador; a EC11 define por empresa a matriz perfil × função (`shared/permissoes.js`, `organizations.permissions`, `test/mvp/permissoes.test.js`). Falta a comunicação por pessoa |
| Marca própria e parceiros | 1 | Existe | white label do Squad AI, agora com tokens do PENN |
| Tokens do PENN no front-end (T-104) | 1 | Existe | `src/styles/global.css`, dashboards claros, logo e ícones |
| Auditoria imutável | 1 | Existe | `audit_log` com gatilho que nega UPDATE/DELETE; `server/audit.js`; tela Auditoria |
| 2FA para dono e administradores (RNF-04) | 1 | Existe | TOTP sem dependência externa (`server/totp.js`), tela Minha conta com QR; login pede o código; com `EXIGIR_2FA=1`, dono e admin só configuram/aprovam depois de ativar (`test/seguranca.test.js`) |
| LGPD: exportar e excluir | 1 | Existe | `/api/lgpd/me` (titular), `/api/lgpd/export` (empresa, sem segredos), anonimização de pessoa, pedido de exclusão com prazo de 15 dias executado pela EC11 (`lgpd_requests`). Falta: nomear o DPO e o acordo de tratamento (jurídico) |
| Cofre de credenciais | 1 | Parcial | credenciais criptografadas por empresa; falta credencial própria por agente |
| Chat, anexos, voz, assumir conversa | 1 | Existe | Chat com o PENN (`/app/chat`), conversas |
| Orquestração (interlocutor único) | 1 | Existe | Arquitetura v2 (`domain/orquestracao.js`, `docs/arquitetura-v2.md`): PENN = A0, `consultar_especialistas` com roteamento por tema e consolidação com divergência estruturada (RN-19), `registrar_diretriz` só do dono (RN-18), `test/mvp/arquitetura.test.js` |
| Diretrizes do dono | 1 | Existe | `directives`, entram no contexto na mensagem seguinte (teste) |
| Memória única da empresa (3 camadas) | 1 | Existe | memória da empresa única (`company_memories`, lida e escrita por todos os agentes), memória por agente, contexto e PENN informal; base compartilhada da EC11 (`shared_base`: Constituição, Banco de Críticas, Biblioteca) com curadoria humana, só leitura para clientes |
| PENN informal (9 capítulos) | 1 | Parcial | fragmentos e completude; falta captura automática pelas conversas e os nomes dos capítulos |
| Fila de aprovações | 1 | Existe | lote, motivo obrigatório na recusa (volta ao agente), níveis de autonomia com limite |
| Notificações e celular instalável | 1 | Parcial | manifesto e ícones; falta notificação push e resumo por e-mail |
| Custo por empresa | 1 | Parcial | tokens por empresa e agente; faltam mensagens por canal, OCR, áudio e armazenamento |
| Testes de comportamento e versionamento | 1 | Falta | regras testadas em código; faltam testes de comportamento dos agentes e versão de prompt por resposta |
| Fundação, travas e três portas | 2 | Parcial | trava de fonte real, planilha padronizada com auditoria da carga, de-para, pendências (RN-08) e comparação entre cargas (`domain/cargas.js`, `test/cargas.test.js`). Porta API (dado nativo) ligada ao VHSYS; PDF/OCR (T-003) recusada até a decisão; falta a triagem de 17 perguntas (conteúdo EC11) |
| Pré-Diagnóstico e Banco de Críticas | 2 | Fora do MVP | tirado por ora (Fase 1); contato do site em `/contato` |
| VHSYS e STI3 | 2 | Parcial | VHSYS (API v2): tokens por empresa criptografados, leitura de contas a receber/pagar, regime competência ou caixa, leitura automática (`server/erp-sync.js`: 12 meses na conexão e depois todo dia, sem aprovação; mês aberto atualiza direto, mês fechado que muda vira pendência; conta nova entra no de-para marcada "automática"), caixa pelo saldo bancário e inadimplência pelos títulos vencidos (`erp_snapshots`), painel do Início em `/api/finance/painel` (`domain/erp.js`, `domain/financeiro.js`, `test/mvp/erp-automatico.test.js`, `test/mvp/painel-inicio.test.js`). Omie preparado (ListarMovimentos, rateio por categoria e departamento, token renovado sozinho; `server/connectors/omie.js`, `test/mvp/omie.test.js`), desligado até o teste real: liga com `PENN_ERPS_LIBERADOS=omie` no Render. STI3 aguarda a documentação; SAP S/4HANA, Oracle NetSuite e TOTVS Protheus aparecem como "em breve" |
| Cálculo financeiro, painel, DRE, tesouraria | 3 | Parcial | leitura do mês a partir das cargas aprovadas (`domain/financeiro.js`): faturamento, CMV, custo fixo, margem de contribuição, ponto de equilíbrio, resultado e DRE, cada número com fórmula e origem; ferramenta `ler_financeiro` e barreira RN-01 no gestor (`domain/numeros.js`). Falta a lista GF-01..26 da EC11 e tesouraria |
| Notas e despesas por OCR, XML, PDF, áudio | 3 | Falta | anexos no chat existem |
| PDCA de 9 campos, GUT, 5W2H, Ishikawa | 4 | Parcial | GUT em `domain/formulas.js`; 5W2H na tarefa; processos existem sem os 9 campos |
| ToDo de 6 estados e régua | 4 | Existe | `domain/tasks.js`, `tasks`, Plano de ação, Meu ToDo, `criar_tarefa` |
| Onboarding e adoção | 4 | Falta | |
| Conselhos e atas (Fiscal, Consultivo Menor, Consultivo Maior) | 4 | Existe | `councils`, `/api/councils`, `domain/conselho.js`. Fiscal: mês fechado (fuso de Brasília), números com origem e consolidação em código (comparação com o mês anterior, desvios contra as metas de indicador do Financeiro, alertas), oculta para quem não vê o financeiro. Consultivo Menor (mensal): ata só fecha com a SWOT completa. Consultivo Maior (trimestral, guarda o 1º mês do trimestre): ata só fecha com a PESTAL completa; decisões marcadas viram objetivos da empresa. Migração: o `consultivo` antigo virou `consultivo_maior` (o nome antigo continua aceito). Abertura automática (`server/conselhos-auto.js`, a cada 6 h, idempotente, só empresas clientes, auditada como sistema). Recomendações da IA (`server/agent/completar.js`) nascem rascunho; barreira RN-01 só com os valores dos dados e o texto das pessoas; só o dono aceita (vira decisão na ata) ou recusa com motivo. "Levar para o plano" (`POST /api/councils/:id/recommendations/:rid/levar-ao-plano`, dono com `planejamento`): a recomendação em rascunho vira rascunho `acao` na fila do Planejamento com o 5W2H completado pelo dono; destino único (ata ou plano, não os dois); a tarefa só nasce quando o dono aprova. No Fiscal, cada alerta com chave (resultado negativo, abaixo do equilíbrio, variação, meta) também pode ser levado (`POST /api/councils/:id/apontamentos/levar-ao-plano`), relido dos números guardados; o rascunho leva a marca `financeiro` e fica oculto na fila para quem não vê o financeiro. O estado do item levado (aguarda, aprovado com nº da tarefa, recusado com motivo) é lido do último rascunho do grupo, não gravado; recusado na fila, o item volta a poder ser levado ou decidido. A ata lista os itens levados. Gerar de novo preserva as recomendações levadas (`test/levar-ao-plano.test.js`). Decisões viram tarefas agendadas (RN-06), ata fechada não muda (`test/conselho.test.js`, `test/conselhos-tres.test.js`) |
| Horário comercial e cadência (T-407) | 4 | Existe | horário por empresa (fuso de Brasília), diretriz "nada no domingo" fecha o dia; tarefa agendada fora do horário espera a próxima abertura; gestor recebe o horário no contexto (`domain/cadencia.js`, `test/cadencia.test.js`) |
| Gestores prontos e estúdio EC11 | 1 | Existe | Comercial e Marketing, Financeiro, Gerente de Projetos e Secretária Executiva (`server/agent/gestoresProntos.js`) nascem na empresa da EC11 (o estúdio), que treina: instruções, contexto, processos e skills com versão (`agent_skills`, ferramenta `usar_skill`). O cliente só recebe os gestores liberados no console (`agents.template_id`), usa sempre a versão mais nova e não vê nem edita o treino (`server/estudio.js`, `test/mvp/estudio.test.js`) |
| Marketing, publicação, CRM, site | 5 | Parcial | agentes A20, A5, A8 e Atendimento voltaram com a arquitetura v2 (rascunho para aprovação); telas de CRM/interessados e publicação automática continuam desligadas em `shared/mvp.js` |

## Decisões que travam o avanço (da Documentação Técnica)
P1 ambiente e custo por cliente · P2 o que VHSYS e STI3 permitem · P3 onde fica a memória · propriedade do código ·
lista final de agentes do MVP · canal padrão · codificação dos agentes · metas não funcionais (D9).

## Recorte do MVP (Financeiro executado)
O que é Fase 1 fica desligado por `shared/mvp.js` (gestores de marketing, social, site e atendimento; módulos
comercial e marketing; telas de metas, dashboards, interessados; canais além do Telegram). Os testes antigos rodam
com `PENN_FASE1=1`; os do recorte ficam em `test/mvp/`.

## Estúdio EC11
Estúdio = empresa em que trabalha um administrador do parceiro principal (a EC11). Lá ficam os modelos dos gestores
e o material de treino. No console (Clientes → Gestores) a EC11 marca o que cada cliente recebe; desmarcar deixa o
gestor "retirado" (não responde, histórico guardado). Console → Pessoas move alguém entre empresas (sócios).
Sem cadastro aberto: o site só tem login; a empresa nasce em Clientes → Novo cliente, com convite ao administrador.
Clientes → Acessos: gestores liberados + matriz de permissões. No log do cliente a EC11 aparece só como "EC11";
consumo de tokens e o console ficam só com a EC11.

## Planejamento Estratégico (dono + IA)
Página Planejamento (`/app/planejamento`, função `planejamento` da matriz; o dono sempre a tem). Abas: Diagnóstico,
Estratégia, Plano geral, Setores e Rascunhos da IA.

Fila de rascunhos da IA:
- Tabela `ai_drafts`, com regras em `domain/rascunhos.js` e servidor em `server/rascunhos.js`.
- Tudo o que a IA propõe nasce `rascunho`. Só o dono aprova, recusa (com motivo) ou pede ajuste.
- Um ajuste gera uma versão nova no mesmo grupo, e a anterior fica `substituido`.
- Cada tipo registra um aplicador, que roda na transação da aprovação, e, se quiser, um ajustador.

Diagnóstico guiado:
- O questionário fica em `domain/diagnostico.js`. É provisório até a EC11 mandar a triagem oficial.
- As respostas ficam com histórico em `diagnostic_answers`.
- O diagnóstico aprovado passa a ser o vigente. Planejamento aprovado cria objetivos da empresa e metas (origem
  `planejamento`). Missão e visão ficam no rascunho aprovado.

Chamada ao modelo: `server/agent/completar.js`.

Barreira RN-01:
- Fontes aceitas: só humanas e do sistema. São as respostas do dono, os pedidos de ajuste do grupo, os dados do sistema
  com origem e os objetivos e metas oficiais (criados quando o dono aprova).
- Texto da IA nunca é fonte de número, mesmo aprovado: diagnóstico, plano geral, versões anteriores. Ele vai ao modelo
  como contexto. Nunca o prompt nem as instruções.
- Valores em reais, percentuais e a partir de 1.000 são conferidos no texto da proposta. Os alvos das metas são
  conferidos em qualquer tamanho e só contra respostas, pedidos e dados do sistema.
- O ponto de partida (baseline) nunca vem da IA.
- A IA refaz uma vez; se insistir, nada é gravado. Na aprovação, os alvos são conferidos de novo
  (`registrarConferencia`).

Planejamento novo aprovado substitui o vigente:
- Os objetivos da empresa com origem `planejamento` do anterior ficam `cancelado`, com auditoria. Nada é apagado.
- Objetivos de setor (`parent_id`) e tarefas ligadas (`tasks.objective_id`) continuam: cada tarefa tem responsável e
  prazo, e só o dono decide encerrá-la.
- O resultado da aprovação (`setoresLigadosAosEncerrados`, `tarefasLigadasAosEncerrados`) e a auditoria listam esses
  itens para revisão nos planos dos setores.

Quem vê números (`podeVerNumeros`, em `server/escopo.js`): quem a matriz deixa ver o financeiro (`veFinanceiro`), inclusive
o dono, porque a EC11 define a matriz de cada cliente. É a única regra em
planejamento, planos, estratégia, fila de rascunhos e conselhos (números, recomendações, apontamentos, porquê, ata e
lista).

Para os demais, a regra é invertida, para não vazar (`mascararNumeros`, `conteudoFinanceiro` e `objetivoSemNumeros`, em
`domain/numeros.js`):
- Todo número vira "•••", menos ano, data e hora.
- Também ficam as contagens claramente não monetárias: número com unidade da lista de permitidos (pessoas, mesas,
  clientes, pizzas, pedidos, garçons, cozinheiros, pontos, lojas, faltas, reuniões, horas, dias...) ou percentual com termo permitido (conversão, retrabalho, no
  prazo...). Só valem se nem o texto nem o contexto falam de dinheiro. Exemplos que ficam: "Vender 10 pizzas" e
  "Entregas no prazo em 95%".
- Moeda sai sempre: R$, US$, reais, dólares, euros, mil, mi, k.
- O contexto do objetivo vale para as metas e ações dele. Exemplo: em "Melhorar o caixa", "Atender 30 mesas" sai.
- Meta financeira (`metaFinanceira`): título sem números, sem alvo nem ponto de partida. Conta todo indicador do
  Financeiro e, em qualquer área, os em reais do catálogo (`unidade: 'brl'` em `shared/catalogoAreas.js`: vendas,
  ticket médio, custo por interessado, gasto com pessoal) e os percentuais financeiros marcados (carga tributária).
  Os demais indicadores (`pct`, `qtd`, `vezes`) mantêm o alvo para quem vê os indicadores da área.
- O "quanto" das ações sai inteiro. Número por extenso em texto sobre dinheiro ("nove mil reais") também sai.
- Rascunhos de todos os tipos, diagnóstico e planejamento incluídos, ficam ocultos pelo conteúdo, não pelo tipo.
  Sem números, aparecem e podem ser aprovados. O marcado `origem.financeiro` (vindo do Fiscal) fica oculto sempre.
- As respostas do questionário são palavras do dono: o dono sempre vê e edita as respostas, mesmo sem o financeiro.
  Para os demais, o bloco Finanças e as respostas com número ficam ocultos.

Recorte por área nos planos e na fila (`areasDosPlanos`, em `server/escopo.js`):
- Setor: aparece para quem vê os indicadores da área.
- Ações: o mesmo recorte de `/api/tasks`.
- Rascunhos `plano_setor` e `acao` com área: só para quem age na área (para os demais, 404).

Proteções:
- Ninguém aprova o que não vê. Para quem não vê (o dono incluído), aprovar rascunho oculto e pedir, decidir ou levar
  ao plano as recomendações e apontamentos do Fiscal dão 403 com a mensagem: "Este rascunho tem números do
  financeiro, e o seu perfil não tem acesso ao financeiro (a EC11 define isso). Peça à EC11 para liberar." A tela
  mostra esse aviso no lugar do botão Aprovar.
- Quem pede proposta sem ver o financeiro não manda dados do financeiro ao modelo (`contextoDaEmpresa`).
- Salvar as respostas nunca apaga as que a pessoa não viu.
- Alvo de meta só vale se vier de respostas, pedidos de ajuste ou valores de indicador com origem. Contagens do
  sistema não servem de alvo.

Planos de ação em cascata (`domain/planos.js`, `server/planos.js`, rotas em `server/routes/planos.js`):
- Plano Geral (`plano_geral`): a IA propõe, para cada objetivo ativo da empresa, ações do dono em 5W2H, com
  prioridades. Aprovado: cada ação vira tarefa agendada (estado 2), com `objective_id`, `goal_id` quando houver, origem
  `planejamento` e a área de quem executa.
- Planos dos Setores (`plano_setor`, um rascunho aberto por área): só depois do plano geral aprovado. Objetivos da área
  com pai obrigatório (objetivo ativo da própria empresa, período dentro do dele), metas e ações. O responsável é da
  área, o responsável nomeado dela ou o dono. Aprovado: cria objetivos, metas e tarefas da área.
- Ação avulsa (`acao`): uma ação 5W2H. Aprovada, vira tarefa; com origem `conselho`, a tarefa leva origem `conselho`. Nasce de "Levar para o plano" nos conselhos; o texto que o dono completa ou edita ali é dele (origem humana, como as respostas do diagnóstico).
- Tudo é revalidado na aprovação contra o banco de agora (objetivo ainda ativo, meta do objetivo, pessoa da empresa).
- RN-01: as mesmas fontes do planejamento. Os alvos das metas do setor são conferidos em qualquer tamanho, na proposta
  e de novo na aprovação.
- A tarefa ganhou `objective_id` para guardar o objetivo a que serve, mesmo sem meta.

## Bloqueado por decisão ou conteúdo externo
- T-002: API do VHSYS e do STI3 (porta "dado nativo"). VHSYS pronto para o teste com token real; STI3 aguarda documentação.
- T-003: provedor de leitura de PDF/OCR (porta "dado extraído").
- Conteúdo EC11: lista GF-01..26, triagem de 17 perguntas, modelos de planilha por família, 9 campos do PDCA, trilhas de onboarding.
- Bot do Telegram: token no cofre do Render.

## Método EC11 e assinatura pelo site (22/12/2026)
- Banco de Críticas (`metodo_criticas`, `server/routes/metodo.js`, `domain/bancoCriticas.js`): só proprietários da EC11; importação da planilha .xlsx, edição com versão, desativação. O conteúdo entra pelo console, nunca pelo código (repositório público).
- Pré-diagnóstico do site (`/pre-diagnostico`, `server/routes/preDiagnostico.js`, `domain/preDiagnostico.js`): 7 perguntas SPIN, 3 pontos cegos com âncora obrigatória, gravidade, recomendação entre PENN e Diagnóstico Consultivo. Console: Método EC11 > Pré-diagnósticos.
- Assinatura (`server/routes/assinatura.js`, `server/billing/stripe.js`): Checkout do Stripe com cartão obrigatório e teste grátis (PENN 7 dias), portal do Stripe e webhook assinado em `/api/webhooks/stripe`. Só bloqueia empresas que entraram pelo site com plano e com o Stripe ligado.
- Variáveis (Render): `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PENN`, `STRIPE_PRICE_CONSULTIVO`, opcionais `STRIPE_TRIAL_DIAS_PENN` (7) e `STRIPE_TRIAL_DIAS_CONSULTIVO` (0). Eventos do webhook: checkout.session.completed, customer.subscription.created/updated/deleted.
- Três gerentes no MVP (`shared/mvp.js` GESTORES_MVP): Gerente Financeiro, Gerente Comercial e Gerente de Marketing. Os demais gestores somem da lista e do chat (histórico guardado); `PENN_TODOS_GESTORES=1` traz todos de volta. Cada gerente é de uma área só; o dono vê os três. Empresa nova pelo cadastro já recebe os três liberados.
- Skills por documento: Gestores > "Importar skills (.docx)" (só proprietário da EC11). Cada skill começa em "N. #Nome"; prévia com sugestão de gerente, confirmação, atualização pelo nome. O gerente usa as skills sozinho na conversa (`usar_skill`).
- Diagnóstico PENN (`/app/penn-diagnostico`, `server/routes/pennDiagnostico.js`, `domain/pennDiagnostico.js`): 9 capítulos em sequência com o ciclo de 9 passos; a IA analisa (insights, confronto, lacunas, síntese proposta) e só o dono confirma; número sem origem nas respostas exige conferência; capítulo confirmado vira fragmento do PENN informal; relatório com sigilo e LGPD. Roteiro (perguntas-guia e contexto) editável pela EC11 em Método EC11 > Roteiro do PENN; as perguntas iniciais são genéricas, escritas para o app.
- Diagnóstico Consultivo (`/app/consultivo`, `server/routes/consultivo.js`, `domain/consultivo.js`): 7 etapas (reunião com o dono, coleta, reunião em pé, entrevistas SPIN por setor com Executivo, Financeiro, Comercial e Marketing obrigatórios, críticas à operação, Matriz de Dores, proposta). As respostas cruzam com o Banco de Críticas da EC11: a dor só entra com âncora numa resposta (palavra-chave da EC11 ou duas palavras da crítica na mesma resposta) e mostra a frase de origem. Só o dono confirma ou descarta cada dor; dor revisada não é trocada ao cruzar de novo (RN-08). A proposta (markdown com sigilo e LGPD) exige responsável e prazo em cada dor confirmada. Empresa do plano 'penn' não tem o Consultivo. Roteiro das entrevistas editável em Método EC11 > Roteiro do Consultivo. Ainda não cria tarefas no ToDo a partir do plano de ação.
- Processos da empresa (`/app/processos-empresa`, `server/routes/processosEmpresa.js`, `server/processos.js`, `domain/processos.js`): os nove campos do Agente de Processos EC11. Nasce de um modelo do catálogo (8 modelos iniciais nas áreas do MVP, escritos para o app) ou da entrevista de 7 perguntas (o caso real vira os passos). Nasce "falado" e só roda depois que o responsável (ou o dono) confirma o desenho; editar volta para "falado". A cada 30 minutos, a cadência (todo dia útil, semanal ou mensal) gera uma rodada por período, com uma tarefa por passo no ToDo (ligada a processo, rodada e passo). Passo de gerente de IA (só autonomia A ou B; C nunca) é executado pelo gerente da área pela fila e vai para validação de uma pessoa. Estado no método: falado, confirmado, medido. Ainda falta: catálogo editável pela EC11 no console, curadoria (sugestão com a tríade) e respeitar o horário comercial na execução do gerente.

## Regras validadas pela EC11 (22/12/2026)
- Mantidas: oferta do pré-diagnóstico, até 3 pontos cegos, Consultivo cobrado na hora (sem teste), 4 entrevistas com metade das perguntas, limites da Matriz de Dores, só o dono confirma o Diagnóstico PENN, sequência rígida dos 9 capítulos, confirmação dos processos, PENN visível a todos.
- Consultivo só para a empresa com plano `consultivo` (`daEmpresa` em `server/routes/consultivo.js`; menu `soPlano`). A EC11 define o plano em Clientes (`PUT /api/platform/orgs/:orgId/plano`, com log).
- Consultor da EC11 conduz o Consultivo depois que o dono libera (`POST /api/consultivo/consultor`, colunas `consultivos.consultor_liberado_em/por`). Rotas espelhadas em `/api/metodo/consultivos/:orgId` (`doConsultor`: mesmo parceiro, plano e liberação conferidos no servidor); log no cliente com o nome do consultor. Confirmar ou descartar dor continua só com o dono. Tela: Método EC11 > Consultivos.
- Processos: frequência quinzenal (`paridade` da semana gravada no processo).
- Passo feito por gerente de IA: o responsável pelo processo valida (`conferenteDoGerente` em `server/routes/penn.js`).
- Análises do Diagnóstico PENN contam no limite de mensagens do plano (`usage_events.channel = 'penn_diagnostico'`); os passos dos gerentes já contavam (passam por `runAgent`).


## Dores do Consultivo viram tarefas (22/12/2026)
- `tarefaDaDor` em `domain/consultivo.js`: o que = a dor, por quê = a implicação, como = a solução (com o gerente de apoio); nível pela urgência (5 crítico, 4 importante, resto rotina); prazo da dor.
- Responsável da dor escolhido na equipe (`consultivo_dores.responsavel_id`, só pessoa da própria empresa); `task_id` liga a dor à tarefa.
- `POST /api/consultivo/tarefas` (só o dono): cria a tarefa (estado Agenda, origem `consultivo`) de cada dor confirmada sem tarefa; devolve o que falta (responsável ou prazo). Não duplica e não mexe na tarefa se a dor for editada depois. Botão na etapa 7.

## Stripe: painel de configuração (22/12/2026)
- `GET /api/platform/stripe` (EC11): chave, modo (teste/produção), webhook, preços, dias de teste, eventos recebidos e o endereço do webhook. Nunca devolve valor de chave ou id de preço (`estadoDaConfiguracao` em `server/billing/stripe.js`).
- Quadro "Assinatura pelo Stripe" em Clientes; variáveis STRIPE_* no `render.yaml`; passo a passo em `docs/stripe.md`.

## 23/12/2026: Consultivo e PENN seguem os documentos 05 e 06; Nova crítica; Áreas do MVP
- Consultivo (doc 06, `domain/consultivo.js` v2, `server/routes/consultivo.js`, `Consultivo.jsx`): indicadores a pedir por área
  ("a empresa não mede" vira achado no relatório); pedido de dado com prazo vira tarefa no ToDo; contrato de confiança na
  reunião em pé; sinais de processo sem controle nas respostas da entrevista; hipótese x achado (só confirma com evidência);
  impacto e esforço; descarte exige o motivo do dono (discordância registrada); cinco pilares e parecer; proposta com regras
  do jogo e honorários (sem valor inventado). Teste: `test/mvp/consultivo.test.js`.
- Diagnóstico PENN (doc 05): capítulo pode parar por falta de informação (o que falta e quem decide), aparece no relatório e
  trava o seguinte até retomar; capítulos 1 a 3 mostram o que obrigam a enfrentar e as ferramentas, que entram no confronto da
  IA; a IA pode apontar a falta em vez de supor. Teste: `test/mvp/penn-diagnostico.test.js`.
- Banco de Críticas: crítica nova escolhe o setor numa lista pesquisável (`SETORES_ORGANIZACAO`); o ID é gerado no servidor
  (prefixo do setor + próximo número livre) e não muda na edição. A planilha importada mantém os próprios IDs.
- Áreas: no MVP só Financeiro, Comercial e Marketing (`shared/mvp.js` `AREAS_MVP`; `PENN_TODAS_AREAS=1` traz todas).
- Menu lateral: com a logo da empresa, o bloco mostra só a logo.
- Pré-diagnóstico segue o doc 07 (`domain/preDiagnostico.js` v2, `server/routes/preDiagnostico.js`): roteamento da oferta
  (sem clareza → Consultivo; dor sem urgência → conversa de 30 minutos; dor de dado sem ERP → ERP primeiro, numa conversa;
  dor de dado com ERP → assinatura; dor ampla → Consultivo; dor de uma área → assinatura com o gerente da área). Urgência
  pelas perguntas 4 e 5. Terceira saída "conversa" (sem venda, não cria conta). Uma oferta por mês por e-mail: quem volta vê os
  pontos cegos e só a conversa (o servidor recusa outra escolha). Console mostra a rota e "Pediram a conversa".
  Teste: `test/pre-diagnostico.test.js`. A ficha do presencial (seção 12 do doc) ainda não foi construída.
- Pré-diagnóstico do site no formato do formulário da EC11 (26/12/2026, `domain/preDiagnostico.js` v3): três telas
  (empresa, WhatsApp e consentimento LGPD, ramo, faturamento mensal, tempo e funcionários, área que mais dói ou o
  sintoma em "Não sei"; as 5 perguntas da área; o fecho com a escala de 1 a 5). Dores confirmadas com âncora, a área que
  trava pesa no empate, ERP lido das respostas, oferta "teste de 7 dias na área que trava". WhatsApp obrigatório e e-mail
  opcional; uma oferta por mês pelo WhatsApp. O console lê o formato novo e o antigo. Teste: `test/pre-diagnostico.test.js`.
- Regras do handover do pré-diagnóstico (26/12/2026, `domain/preDiagnostico.js` v4): e-mail volta ao cadastro
  (obrigatório). A área marcada não decide, o fecho decide: área da dor lida no fecho e divergência registrada. O achado
  é um só (nota 1 a 3 em Dinheiro, Tempo e Alcance; empate vai para a maior dor nas palavras do cliente) e a área que
  trava sai dele. "Falta um passo" com o complemento de um bloco só (as 5 perguntas da área), dentro do resultado ou em
  `/pre-diagnostico/complemento/<área>` (sem id na URL; a empresa é reconhecida só pelo nome, sem acento nem
  pontuação). O complemento adiciona e não substitui; mesma pessoa vale a última, outra pessoa ficam as duas. Linha
  que não casa exata vai para a Conferência do console (tabela `pre_diagnostico_complementos`). Relatório no site: o
  achado, as dores, "O que muda o resultado", as quatro áreas do Penn App, o bônus de 7 dias pelo ganho da área e o
  aceite pelo WhatsApp. O aceite abre o WhatsApp (51) 99242-2707 (confirmado pela EC11 em 29/12/2026); a variável `PRE_DIAGNOSTICO_WHATSAPP`
  do Render troca o número e "0" desliga o botão (aí o site mostra a escolha antiga: PENN, Consultivo ou conversa). Ainda não feito: filtro por ramo
  (`ramo_aplicavel` não existe no Banco de Críticas), relatórios em PDF do consultor e do cliente, e CRM de leads.
  Conferência contra o handover (26/12/2026): Tela 1 na ordem do questionário (Email, nome, empresa, WhatsApp,
  consentimento, descrição, ramo, faturamento, tempo e funcionários, área); Tela 1-B própria, só em "Não sei"; as 20
  perguntas das áreas e as 5 do fecho com o texto da seção 4.3; a nota de 1 a 5 é escrita na última resposta do fecho
  (sem campo à parte); o cliente não vê código de crítica nem lista de benefícios; o aceite pelo WhatsApp é o único CTA.
  Os 4 sintomas da Tela 1-B usam o texto do formulário publicado (mais longo que o resumo da seção 4.3 do handover),
  por decisão da EC11 em 27/12/2026.
- Ficha do pré-diagnóstico presencial: retirada do sistema a pedido (23/12/2026). Tabela removida por migração;
  os registros de auditoria das ações feitas nela continuam (o log é imutável).
- Menu lateral: os grupos retráteis foram desfeitos a pedido (23/12/2026); as abas de cada grupo voltaram ao topo da tela.
- Modelos do Claude (`shared/modelos.js`): só Haiku e Sonnet, sem Opus. Haiku 5.5 é o padrão (gestores, Comercial IA,
  planejamento, conselhos); Sonnet 5.6 só na análise do diagnóstico PENN. `AGENT_MODEL`, `COMERCIAL_MODEL` e
  `MODELO_ANALISE` aceitam apenas Haiku ou Sonnet; outro valor volta ao padrão. No Haiku o pedido vai sem a troca automática
  de modelo em recusa (ele não tem). Teste: `test/modelos.test.js`.
- Telas do menu sem a faixa de título e frase (CSS em `src/pages/platform.css`): o título fica só para leitor de tela e os
  botões da tela continuam. Telas de detalhe com "voltar" (ou `PageHead manter`) seguem mostrando o título do item.
  O topo do conteúdo ficou mais enxuto (menos espaço acima das abas) para a tela render mais.

### Relatório do cliente do pré-diagnóstico (modelo de 6 páginas, 27/12/2026)
- Ao terminar, o site mostra o relatório no modelo do PDF da EC11 (exemplo Zadok): capa com 8 indicadores, leitura
  executiva, diagnóstico em tabela, o achado e "O que muda o resultado", as quatro áreas do Penn App, bônus de 7 dias
  com aceite por WhatsApp. Layout escuro, rodapé LGPD e numeração X/6. "Baixar PDF" imprime em A4 retrato com o nome
  `pre-diagnostico_<empresa>_<DD-MM-YYYY>_cliente`.
- Texto montado por código testado em `domain/relatorioPreDiagnostico.js`: citações literais, linha do diagnóstico só
  para resposta com lacuna, sem código de crítica, sem jargão fora das citações, sem promessa de número.
- O console da EC11 abre o mesmo relatório em `GET /api/metodo/pre-diagnosticos/:id/relatorio`.
- Atualizado no mesmo dia para o prompt "Pré-diagnóstico PENN" (regra geral para toda empresa que preencher):
  - Críticas: `ramo_aplicavel` (filtro mestre; "Todos" vale para qualquer ramo) e `status_corte` (só "Ativa" entra).
    Colunas novas no Banco de Críticas e na planilha de importação.
  - Ordem: relatório do CONSULTOR (8 páginas, com códigos: divergência, matriz de dores, números ausentes, achado
    silencioso, degustação com um KPI, o que o instrumento errou, linha de aprendizado) e o do CLIENTE derivado dele
    (6 páginas: capa, leitura e inventário, diagnóstico, declarado e sem número, achado e quatro áreas em cards de uma
    frase, sete dias). Teste confere que toda citação do cliente existe no consultor.
  - Linha de aprendizado gravada a cada pré-diagnóstico (`pre_diagnostico_aprendizado`), sem dado pessoal nem valor
    em reais; a EC11 completa ação executada e resultado dos 7 dias no console. O histórico por ramo sugere subir a
    prioridade da pergunta (8 de 10), pergunta fixa (>80%) e objeção recorrente.
  - Console: botões "Relatório do consultor" e "Relatório do cliente" em cada pré-diagnóstico, com Baixar PDF.
  - Diferença do PDF da Zadok: o prompt pede o achado junto com as áreas (página 5) e uma página de "declarado e sem
    número" (página 4); segui o prompt, mantendo o visual do PDF.

## Site separado do app (29/12/2026)
- O site institucional saiu deste projeto: `/` leva ao login (`/entrar`). Ficam o login, o cadastro, os documentos
  legais e o app. As páginas Home, Gestores, Como funciona, Segurança, Dúvidas e Contato foram removidas.
- O pré-diagnóstico passa a morar no site oficial (repositório Penn-app-site), que usa a API pública
  `/api/pre-diagnostico/*` deste app. CORS só para essas rotas e só para as origens do site
  (`https://penn-app-site.onrender.com` + `SITE_ORIGINS`). `GET /api/pre-diagnostico/:token/cadastro` preenche o cadastro.
- Com `SITE_URL` definido, `/pre-diagnostico` do app redireciona para o site. Sem ela, a página do app continua
  funcionando (transição).
- Endereço novo do app: serviço `pennapp` no Render (https://pennapp.onrender.com). Com `REDIRECIONAR_PARA`, um
  serviço só redireciona (308) e não abre o banco nem roda tarefas.

## Instagram pela Zernio (01/01/2027)
- API v2 da Zernio (`https://api.zernio.com/v2`); a v1 é legada (correções só até 07/03/2027).
- `server/zernio/client.js`: único ponto que fala com a Zernio. Lê `ZERNIO_API_KEY` do ambiente, repete com segurança
  (GET ou escrita com `Idempotency-Key`) em rede, 429 e 5xx, e registra só método, caminho, status e tempo.
  Também confere a assinatura dos webhooks (Standard Webhooks, `ZERNIO_WEBHOOK_SECRET`).
- `server/zernio/contas.js`: um profile por empresa (`externalId = penn_org_<org_id>`, procurado antes de criar),
  conexão OAuth (`hostedSelection`), retorno conferido na Zernio (nunca pela URL), contas gravadas só se o profile
  for o da empresa, publicação com `Idempotency-Key` e releitura do post (destino tem de ser só a conta da empresa;
  senão o post fica "divergente"). Webhook: um efeito por id de evento; `account.disconnected` pede reconexão.
- Tabelas: `zernio_perfis`, `zernio_conexoes`, `zernio_contas`, `zernio_posts`, `zernio_eventos` (todas com `org_id`).
- Rotas: `POST /api/integrations/instagram/oauth`, `GET /api/instagram/retorno`, `GET /api/instagram/contas`,
  `POST /api/instagram/sincronizar`, `DELETE /api/instagram/contas/:id`, `POST|GET /api/instagram/posts`,
  `GET /api/instagram/posts/:id`, `POST /api/webhooks/zernio`. O navegador só vê o id interno da conta.
- Formas de conectar (diálogo em Integrações): pelo Facebook (`loginMethod: facebook_login`, escolhe qualquer conta
  ligada às Páginas que a pessoa administra), link de uso único para o dono da conta (`POST /api/instagram/convites`,
  7 dias; a conta chega pelo webhook `account.connected`) ou pelo Instagram (conta aberta no navegador).
- Gestores: ferramentas `instagram_listar_contas`, `instagram_publicar` (escrita, passa pelo gateway) e
  `instagram_conferir_post`. Nenhuma recebe o `accountId` da Zernio; a conta é escolhida pelo @ entre as da empresa.
- Webhook: o servidor cadastra `/api/webhooks/zernio` ao subir (`server/zernio/webhook.js`), com segredo gerado e
  guardado criptografado em `zernio_webhook`; acompanha o endereço público e desliga webhook v1 no mesmo endereço.
  A equipe da plataforma refaz em `POST /api/plataforma/zernio/webhook`.
- Releitura das contas a cada 6 horas (`server/zernio/sync.js`). Testes: `test/instagram-zernio.test.js`.
