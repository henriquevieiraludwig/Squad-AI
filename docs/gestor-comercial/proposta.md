# Gestor Comercial IA: diagnóstico e proposta (aguardando aprovação)

Data: 20/12/2026. Nada foi implementado ainda.

## 0. Bloqueio: as especificações não chegaram
Os anexos "Especificação técnica" e "Especificação funcional" não estão nesta sessão nem no repositório.
Sem eles, não sei o modelo de dados, o ciclo por mensagem, os estados da conversa nem a lista de decisões em aberto da
especificação técnica. Esta proposta parte só do prompt e do código. Ela será revisada depois que eu ler os dois documentos.

## 1. O que já existe no repositório (PENN App, cópia do Squad AI)
**Stack atual:** Node 22, Express 4, React 18 + Vite, Postgres (Supabase em produção, PGlite nos testes), fila própria em Postgres
(tabela `jobs`), Claude via `@anthropic-ai/sdk`, hospedagem no Render, CI no GitHub Actions, testes com `node:test`.

**Separação por empresa:** toda tabela de cliente tem `org_id`, e toda consulta filtra por ele. O teste de isolamento está em
`test/penn.test.js`. O RLS está **ligado sem políticas**, e o servidor conecta como dono do banco, que ignora o RLS. Hoje,
portanto, o isolamento é imposto pelo código, **não pelo banco**.

| Peça | Existe | Reaproveita? |
|---|---|---|
| Empresas, usuários, convite, sessão, 2FA | sim | sim |
| Papéis | `owner`, `superior`, `responsavel`, `colaborador` + matriz da EC11 (`shared/permissoes.js`) | ver decisão D2 |
| Cofre de credenciais por empresa | `integrations.credentials_enc` (AES) | sim |
| Auditoria só de inclusão | `audit_log` (o banco nega UPDATE e DELETE) | sim |
| Uso por empresa | `usage_events` (tokens por turno) | sim, com custo e tipo de evento |
| WhatsApp API oficial (Meta Cloud) | webhook com assinatura, templates, opção de enviar | sim; falta deduplicação, gravar antes, janela 24h na regra, opt-in e opt-out |
| E-mail de entrada | **não existe** (só envio via Resend) | ver decisão D4 |
| Conversas, mensagens, caixa, "uma pessoa assumiu" | sim (`conversations`, `messages`, `handled_by`) | sim, mais estados, notas e atribuição |
| Base de conhecimento | `knowledge_docs`, texto inteiro no prompt, sem trechos, sem status e sem busca | refazer: trechos, status, busca híbrida |
| Agenda | conectores Google e Microsoft (eventos e consulta) | sim, para `consultar_horarios` e `agendar_reuniao` |
| Fila de aprovações | `action_runs` + `decideRun` | sim |
| Motor do agente | `runtime.js`: texto livre, envia direto e responde na falha | **novo orquestrador**: saída JSON validada, handoff na falha |
| Gestor "Atendimento" | prompt curto, sem ferramentas de lead | é substituído por este módulo |
| Leads | tabela `leads` do site, **sem `org_id`** | nova tabela `contacts` / `leads` por empresa |

## 2. Stack proposta
Manter a stack atual. Trocar agora custaria semanas e não traz ganho para os critérios de aceite.
- **Banco:** Postgres + RLS **imposto**. O servidor passa a usar um papel sem `BYPASSRLS`, e cada requisição ou job roda numa
  transação com `SET LOCAL app.org_id`. As políticas comparam `org_id = current_setting('app.org_id')::int`.
  O PGlite suporta papéis e RLS, então os testes exercitam o banco de verdade.
- **Busca:** `pgvector` (disponível no Supabase e no PGlite) + `tsvector` em português, combinados por RRF, sempre com
  `org_id` e `status = 'aprovado'` na própria consulta.
- **Fila:** a tabela `jobs` atual, com chave de idempotência (`message_id` do provedor).
- **Modelo:** interface `provedorModelo.gerar({sistema, mensagens, ferramentas, schema, limites})`. Uma implementação para
  Claude e uma falsa, determinística, para os testes.
- **Prompt:** `server/comercial/prompts/agente.v1.md`, com versão gravada em cada resposta.

## 3. Plano em etapas (um commit por etapa, testes junto)
**Fase 1 — Fundação**
1. Papel do banco sem bypass e políticas de RLS nas tabelas de cliente, mais o helper `comOrg(orgId, fn)`.
2. Suíte de isolamento: API, consulta direta e busca como empresa A tentando ler B.
3. Papéis do módulo (ver D2) e permissões das rotas.
4. Tabelas do módulo: `contacts`, `leads`, campos de qualificação, `consent` (opt-in e opt-out), `retention_until`.
5. `usage_events` com tipo e custo, auditoria dos eventos do módulo, dados de exemplo de duas empresas e README.

**Fase 2 — Canais e conversa**
1. `channel_messages` com `UNIQUE (org_id, provider, provider_message_id)`: grava e só depois enfileira. Reenviar 5 vezes
   cria 1 mensagem.
2. Mensagem normalizada, cálculo da janela de 24h e bloqueio de texto livre fora dela (só template).
3. Opt-in e opt-out por contato, checados no ponto único de envio.
4. Entrada de e-mail (D4).
5. Caixa: filtros, visão do lead, resposta manual, responsável e notas. Modo sombra: recebe e registra, sem agente.

**Fase 3 — Base de conhecimento**
1. Documentos, links e perguntas frequentes; extração de texto; trechos com metadados; status rascunho ou aprovado.
2. Embeddings (D3) e busca híbrida com filtro de empresa e de status.
3. Lacunas (perguntas sem trecho) e avaliação de recuperação com perguntas e respostas esperadas, com o resultado registrado.

**Fase 4 — Agente, agenda e handoff**
1. Assistente de configuração que preenche as variáveis do prompt (configuração por empresa, não código).
2. Orquestrador: estados e regras antes do modelo (opt-out, pausa, janela, limites, handoff ativo).
3. As seis ferramentas, com `org_id` e `contact_id` injetados pelo servidor e parâmetros validados.
4. Validador de saída: JSON, ação, ferramenta, parâmetros e política de conteúdo (preço, link, telefone ou e-mail fora dos
   trechos; dado sensível; tamanho por canal; `confianca` baixa obriga handoff). Falha ou timeout do modelo leva a handoff.
5. Agendamento sem conflito (reconsulta a agenda na hora de criar), handoff com resumo e notificação, aprovações.
6. Limites de passos e de custo por conversa, auditoria de cada resposta e avaliação offline dos 12 casos × 5 execuções.

**Fase 5 — Autonomia e relatórios**
1. Modo por etapa: sombra, com aprovação ou automático.
2. Follow-up com cadência, respeitando janela, opt-out e limites.
3. Funil, exportação, painel de métricas e custo por conversa.
4. Consumo do plano, exportação e exclusão por contato, retenção configurável.

## 4. Riscos
- **RLS imposto** mexe em todas as consultas do servidor (hoje ~todas usam `db.get/all` fora de transação). É a etapa mais
  arriscada. Proposta: ligar primeiro só nas tabelas do módulo e, depois, migrar as demais em etapas, com a suíte inteira verde.
- **Embeddings** exigem um provedor novo (a Anthropic não oferece). Isso traz custo, um suboperador novo e um host a liberar.
- **Avaliação com modelo real** (12 × 5 = 60 chamadas por rodada) tem custo e precisa da chave na CI. Ela não entra no `npm test`.
- **WhatsApp:** os templates dependem de aprovação da Meta. A janela de 24h só é confiável se toda mensagem recebida for gravada.
- **Conflito com o PENN:** o produto tem vários gestores, e o escopo diz "mais de um agente está fora". Proposta: um agente de leads
  por empresa, separado dos gestores internos.

## 5. Decisões que dependem de você
- **D1. Nome das colunas:** a regra do projeto usa `org_id`, e o pedido diz `tenant_id`. Recomendo manter `org_id` (mesmo
  significado, sem migrar tudo).
- **D2. Papéis:** o pedido define proprietário, administrador, operador e leitor; o PENN tem dono, superior, responsável e
  colaborador, definidos pela matriz da EC11. Recomendo mapear os papéis do módulo como funções da matriz (Comercial: operar,
  ler, configurar) em vez de criar um segundo sistema de papéis.
- **D3. Embeddings:** Voyage AI (recomendado pela Anthropic, multilíngue), OpenAI, ou só palavra-chave por enquanto (sem
  provedor novo, sem busca vetorial). Recomendo Voyage, com palavra-chave como reserva enquanto não houver chave.
- **D4. E-mail de entrada:** Resend Inbound (webhook, mesmo fornecedor do envio) ou ler a caixa do cliente via Gmail/Microsoft
  já conectados. Recomendo a caixa do cliente: o lead escreve para o e-mail real da empresa.
- **D5. Avaliação offline:** rodar com o modelo real sob comando manual, antes de publicar, com o resultado gravado no
  repositório? Recomendo que sim, e que uma versão com o modelo falso rode sempre no `npm test`.
- **D6. Ordem do RLS:** só no módulo primeiro, depois no resto (recomendado), ou tudo de uma vez.
