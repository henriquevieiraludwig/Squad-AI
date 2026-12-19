# Registro das operações de tratamento: finalidades e bases legais (itens 12, 13 e 14)

> Proposta técnica, **a validar pelo jurídico**. A mesma tabela aparece na Política de privacidade (`src/pages/site/Legal.jsx`).

## Papéis
- **Empresa cliente:** controladora dos dados que registra no sistema (equipe, tarefas, financeiro, mensagens de clientes dela).
- **EC11 / PENN App:** operadora desses dados; controladora dos dados de cadastro, segurança, faturamento e site.
- **Suboperadores:** `docs/conformidade/suboperadores.md`.

## Operações
| Operação | Titulares | Dados | Finalidade | Base legal proposta | Retenção | Onde no código |
|---|---|---|---|---|---|---|
| Conta e acesso | Pessoas das empresas | nome, e-mail, hash da senha, segredo TOTP (cripto.) | autenticar | contrato (art. 7º, V) | enquanto a conta existir | `server/auth.js`, `server/routes/auth.js` |
| Operação da empresa | Equipe e terceiros citados | tarefas, diretrizes, áreas, planos, conselhos | prestar o serviço | contrato (art. 7º, V), em nome da empresa | contrato; sai na exclusão | `server/routes/*.js` |
| Dados financeiros | Empresa (e pessoas em lançamentos) | lançamentos, ERP | indicadores e conselho fiscal | contrato (art. 7º, V) | contrato | `server/dados.js`, `server/erp-sync.js` |
| Gestores de IA | Quem conversa | mensagens, anexos | gerar respostas | contrato (art. 7º, V) | contrato | `server/agent/` |
| Mensageria | Contatos da empresa | telefone/id, mensagens | atendimento | contrato da empresa com o contato (controladora) | contrato | `server/connectors/` |
| Auditoria | Pessoas das empresas | ação, nome, antes/depois | prova e segurança | obrigação legal (art. 7º, II) e legítimo interesse (IX) | **a definir** (imutável) | `server/audit.js` |
| Eventos de segurança | Quem acessa | hash de IP, hash de conta | detectar ataques | legítimo interesse (art. 7º, IX) | log do provedor (**a confirmar**) | `server/security.js` |
| Registros de acesso | Quem acessa | IP e data (log do provedor) | Marco Civil, art. 15 (6 meses) | obrigação legal (art. 7º, II) | **6 meses, a configurar no provedor** | Render |
| Aceite de documentos | Quem cria conta | hash do e-mail, versão, hash do IP | prova do aceite | obrigação legal / exercício de direitos (art. 7º, II e VI) | **a definir** | `server/legal.js` |
| Consentimento de cookies | Visitantes | hash do id, escolhas, hash do IP | prova do consentimento | obrigação legal (art. 8º, § 2º) | 5 anos (a validar) | `server/routes/privacidade.js` |
| Contato do site | Interessados | nome, e-mail, empresa, mensagem | responder | procedimentos preliminares (art. 7º, V) | 12 meses (a validar) | `server/routes/auth.js` (`/api/contact`) |
| Pedidos de titulares | Titulares | nome, e-mail, pedido | atender direitos | obrigação legal (art. 7º, II) | 5 anos (a validar) | `server/routes/privacidade.js` |

## Minimização (item 13)
- Senha só como hash; segredo TOTP e credenciais criptografados; exportações sem segredos.
- IP e identificadores de visitante gravados só como hash; e-mail no aceite como hash.
- Logs sem corpo de e-mail nem tokens em produção; Sentry sem dados pessoais.
- Não há medição, publicidade nem perfilamento de marketing.
- **A revisar:** `audit_log.actor_label` guarda o nome da pessoa (necessário para a trilha; anonimização de pessoa não reescreve a trilha, que é imutável). Decisão jurídica.
