# Inventário: lacunas Squad AI → PENN App

Estado do código em 04/12/2026, linha a linha da tabela de lacunas da Documentação Técnica.
**Existe** = pronto e testado. **Parcial** = existe em parte. **Falta** = não foi construído.

| Capacidade | Onda | Estado | Onde está / o que falta |
|---|---|---|---|
| Empresa isolada, equipe e convites | 1 | Existe | `organizations`, `users`, convites; isolamento testado em `test/penn.test.js` (RN-10) e testes antigos |
| Mapa de responsáveis e superior imediato | 1 | Existe | `users.job_title/area/superior_id`, `/api/people`, tela Equipe |
| Perfis e permissões | 1 | Parcial | 4 perfis (owner, admin, approver, member). Faltam os atores próprios do PENN e a comunicação por pessoa |
| Marca própria e parceiros | 1 | Existe | white label do Squad AI, agora com tokens do PENN |
| Tokens do PENN no front-end (T-104) | 1 | Existe | `src/styles/global.css`, dashboards claros, logo e ícones |
| Auditoria imutável | 1 | Existe | `audit_log` com gatilho que nega UPDATE/DELETE; `server/audit.js`; tela Auditoria |
| 2FA para dono e administradores (RNF-04) | 1 | Falta | login hoje é só e-mail e senha |
| LGPD: exportar e excluir | 1 | Parcial | exportação da empresa existe (`/api/org/export`); exclusão pelo console; falta fluxo de DPO e retenção dos arquivos |
| Cofre de credenciais | 1 | Parcial | credenciais criptografadas por empresa; falta credencial própria por agente |
| Chat, anexos, voz, assumir conversa | 1 | Existe | Chat com o PENN (`/app/chat`), conversas |
| Orquestração (interlocutor único) | 1 | Parcial | agente PENN criado por empresa, encaminha com `passar_tarefa`; falta consolidador com divergência estruturada (RN-19) e roteamento automático |
| Diretrizes do dono | 1 | Existe | `directives`, entram no contexto na mensagem seguinte (teste) |
| Memória única da empresa (3 camadas) | 1 | Parcial | memória por agente + contexto da empresa + PENN informal; falta base geral compartilhada curada |
| PENN informal (9 capítulos) | 1 | Parcial | fragmentos e completude; falta captura automática pelas conversas e os nomes dos capítulos |
| Fila de aprovações | 1 | Existe | lote, motivo obrigatório na recusa (volta ao agente), níveis de autonomia com limite |
| Notificações e celular instalável | 1 | Parcial | manifesto e ícones; falta notificação push e resumo por e-mail |
| Custo por empresa | 1 | Parcial | tokens por empresa e agente; faltam mensagens por canal, OCR, áudio e armazenamento |
| Testes de comportamento e versionamento | 1 | Falta | regras testadas em código; faltam testes de comportamento dos agentes e versão de prompt por resposta |
| Fundação, travas e três portas | 2 | Parcial | tela Fundação com as travas; faltam triagem de 17 perguntas, cargas e pendências |
| Pré-Diagnóstico e Banco de Críticas | 2 | Falta | |
| VHSYS e STI3 | 2 | Falta | depende do teste das APIs (P2) |
| Cálculo financeiro, painel, DRE, tesouraria | 3 | Parcial | fórmulas oficiais em `domain/formulas.js` (testadas); painel aguarda fonte de dados |
| Notas e despesas por OCR, XML, PDF, áudio | 3 | Falta | anexos no chat existem |
| PDCA de 9 campos, GUT, 5W2H, Ishikawa | 4 | Parcial | GUT em `domain/formulas.js`; 5W2H na tarefa; processos existem sem os 9 campos |
| ToDo de 6 estados e régua | 4 | Existe | `domain/tasks.js`, `tasks`, Plano de ação, Meu ToDo, `criar_tarefa` |
| Onboarding e adoção | 4 | Falta | |
| Conselho Fiscal e atas | 4 | Falta | tela explicativa |
| Marketing, publicação, CRM, site | 5 | Falta | telas explicativas |

## Decisões que travam o avanço (da Documentação Técnica)
P1 ambiente e custo por cliente · P2 o que VHSYS e STI3 permitem · P3 onde fica a memória · propriedade do código ·
lista final de agentes do MVP · canal padrão · codificação dos agentes · metas não funcionais (D9).
