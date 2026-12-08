# Arquitetura v2: um interlocutor, dez agentes, uma memória por empresa

Fonte: diagrama "PENN App · Arquitetura proposta na Especificação Funcional v2" (EC11), acordado pelos sócios em 08/12/2026.
Catálogo em código: `domain/orquestracao.js` (servidor, front-end e testes usam o mesmo).

## A0: Orquestrador ampliado (PENN)
Interlocutor único. O dono e o time falam com ele (chat do sistema, web e celular; WhatsApp/Telegram opcionais).
- `consultar_especialistas` (`server/agent/orquestrador.js`): consulta até 4 especialistas de uma vez. Sem nomes, o
  roteamento por tema (`rotear`) escolhe entre os agentes liberados na empresa. As respostas voltam consolidadas
  (`consolidar`): números do mesmo tema que concordam e que divergem. Divergência (RN-19) é mostrada ao dono com a
  fonte de cada posição; o PENN não escolhe lado nem faz média. Cada consulta fica no log de auditoria.
- `registrar_diretriz` (RN-18): só quando quem fala é o dono; vale para todos os gestores na mensagem seguinte.
- `passar_tarefa` continua para pedir execução a um especialista.

## Blocos e agentes
| Bloco | Itens |
|---|---|
| Entrada do cliente | Pré-Diagnóstico (porta gratuita; aguarda a triagem de 17 perguntas da EC11) · Fundação (`/app/fundacao`) · A15 Ensino |
| Dado financeiro | A4 Notas e Despesas · A1 Gerente Financeiro · Conselho Fiscal (`/app/conselho`) |
| Execução | A3 Gestor de Projetos · A2 Secretária Executiva · Tarefas 5W2H (`/app/plano`) |
| Marketing | A20 Gerente de Marketing · A5 Social Media · A8 Site · Atendimento |

Especialistas que já existiam continuam, ligados ao bloco do assunto: Comercial e Especialista de Marketing (Marketing),
Fiscal (Dado financeiro), Estoque, Pessoas e Jurídico (Execução). Apoio transversal: Processos, Compliance, Comunicação.
Todos nascem prontos no estúdio da EC11 (`server/agent/gestoresProntos.js`) e chegam ao cliente pela liberação no console.

## Camadas que todos leem e escrevem
- Fontes de dados: Fundação, cargas aprovadas, VHSYS (STI3 aguarda documentação).
- Memória da empresa: `company_memories`, uma por empresa, lida por todos os agentes (`lembrar` com `sobre=empresa`);
  a equipe vê, inclui e apaga em Configurações → Como o PENN trabalha.
- Base compartilhada: `shared_base` da EC11 (Constituição, Banco de Críticas, Biblioteca) + processos aprovados do
  estúdio. Rascunho → aprovada por outra pessoa da EC11 (quem escreve não aprova); editar volta para curadoria.
  A Constituição aprovada entra no prompt de todos os agentes; o resto, pela ferramenta `consultar_base`.

## Regras transversais
Agente propõe, humano decide · Anti-alucinação (barreira RN-01) · Contexto único, uma voz · Isolamento por empresa ·
Log de auditoria imutável.

## Pendente (fora do código)
- Pré-Diagnóstico: conteúdo da triagem (EC11).
- Pré-requisitos Longview: P1 ambiente e custo por cliente, P2 escopo das APIs VHSYS/STI3, P3 onde fica a memória
  (hoje no Postgres da aplicação, isolada por `org_id`).
- CRM/interessados e publicação automática nas redes continuam desligados: Atendimento, Social e Site trabalham com
  rascunho para aprovação.
