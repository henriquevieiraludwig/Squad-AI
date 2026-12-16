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
| Conselho Fiscal e atas | 4 | Existe | `councils`, `/api/councils`, tela Conselho Fiscal: números do mês com origem, decisões viram tarefas agendadas (RN-06), ata fechada não muda (`test/conselho.test.js`) |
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

## Bloqueado por decisão ou conteúdo externo
- T-002: API do VHSYS e do STI3 (porta "dado nativo"). VHSYS pronto para o teste com token real; STI3 aguarda documentação.
- T-003: provedor de leitura de PDF/OCR (porta "dado extraído").
- Conteúdo EC11: lista GF-01..26, triagem de 17 perguntas, modelos de planilha por família, 9 campos do PDCA, trilhas de onboarding.
- Bot do Telegram: token no cofre do Render.
