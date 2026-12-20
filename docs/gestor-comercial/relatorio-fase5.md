# Gestor Comercial IA: relatório da Fase 5 (autonomia e relatórios)

Data: 20/12/2026. Commits na `main`: 58eab9c (F5.1), 840361c (F5.2), d172e04 (F5.3), 8a461c0 (F5.4).
Suíte: 399 + 204 testes passando, build e demonstração gerados.

## Entregas e critério de aceite

| Etapa | O que ficou pronto | Teste |
|---|---|---|
| F5.1 Modo por etapa | Sombra, com aprovação e automático. O automático só liga com etapas escolhidas, limite diário por conversa e a avaliação real aprovada do prompt e do modelo atuais. Reunião, revisão e confiança abaixo de alta esperam aprovação. | `comercial-automatico` |
| F5.2 Follow-up | Até 3 lembretes escritos pela empresa, com prazo em horas. Param com resposta do lead, opt-out, handoff, pausa ou etapa fora da lista. Saem só no horário de atendimento. Fora da janela de 24h, só sai modelo aprovado pela Meta. Cada passo é reservado uma vez (não duplica). | `comercial-followup` |
| F5.3 Métricas | Funil, conversas, primeira resposta, handoffs, opt-outs, trabalho do agente e custo por conversa, com fonte, período, filtro e origem. Exportação CSV de leads e de conversas, auditada e protegida contra fórmula. | `comercial-metricas` |
| F5.4 Plano e privacidade | Cotas mensais de respostas e de mensagens do agente, aplicadas no código. Consumo do mês em Configurar. Exportação JSON e exclusão (anonimização) por contato. Retenção por inatividade escolhida pela empresa. | `comercial-privacidade` |

Em todas as etapas:
- O isolamento entre empresas está testado: tudo passa por `comOrg` (RLS), e o tenant vem da sessão.
- O código aplica opt-out, janela, limites e aprovações, no `envio.js` e no orquestrador.
- Tudo o que sai ou é excluído fica na auditoria.

## Decisões tomadas sem consulta (revisar)

1. **Follow-up é texto da empresa, não do modelo.** Isso evita improviso e custo. Para o modelo escrever o lembrete, seria preciso avaliar o novo caso antes.
2. **Exclusão por contato é anonimização, não apagar linhas.** Somem o dado pessoal e o conteúdo; ficam as contagens para métricas e cobrança. A auditoria, que é imutável, não guarda o conteúdo.
3. **Limites padrão provisórios:** 2000 respostas e 3000 mensagens do agente por mês. O parceiro ajusta por cliente. Faltam os valores da tabela comercial da EC11.
4. **Opções de retenção:** 90, 180, 365, 730 ou 1825 dias, ou nenhuma. O padrão é nenhuma, ou seja, os dados ficam enquanto o contrato durar.
5. **Cota de mensagens só bloqueia o agente.** A equipe continua respondendo, e a confirmação de opt-out sempre sai.
6. **O funil usa a etapa atual dos leads do período.** O histórico de etapas não é gravado.

## Pendente de validação humana

- **Avaliação real do agente.** Rodar `npm run avaliar:agente` com a chave da Anthropic e commitar o resultado. Sem isso, o modo automático fica travado.
- **Contas reais.** Testar ponta a ponta com WhatsApp Cloud API (modelos aprovados na Meta), Microsoft 365 e Google Agenda.
- **Jurídico.**
  - Prazos de retenção.
  - Texto da exclusão por contato.
  - Exportação de notas internas no pedido do titular.
  - Guarda da auditoria.
  - O PENN não afirma conformidade.
- **Custo da Meta por conversa.** A API de envio não informa esse custo, então o painel mostra só quantidades.
- **Feriados.** A agenda e o follow-up não consideram feriados.
- **Data de retenção por contato.** A coluna `retencao_ate` é respeitada pelo job, mas ainda não há tela para definir a data.
