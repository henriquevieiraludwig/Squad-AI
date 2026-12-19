# Suboperadores (item 20)

A lista oficial está em `shared/suboperadores.js` e é publicada em `/suboperadores`. Está no código para que a página e o documento
não divirjam.

## Pendências por fornecedor (infra e jurídico)
Para cada serviço: confirmar a região dos dados, assinar ou aceitar o DPA (acordo de tratamento de dados) e registrar a garantia de
transferência internacional (LGPD, art. 33, por exemplo cláusulas-padrão da ANPD, Resolução CD/ANPD nº 19/2024).

| Serviço | Região a confirmar | DPA | Observação |
|---|---|---|---|
| Render | Oregon (EUA), pelo `render.yaml` | a confirmar | avaliar região mais próxima |
| Supabase | região do projeto | a confirmar | ver PITR em `backups.md` |
| Anthropic | EUA | a confirmar | confirmar política de retenção e de uso para treino via API |
| Resend | a confirmar | a confirmar | |
| Sentry | a confirmar | a confirmar | só se `SENTRY_DSN` estiver definido |
| Google Fonts | EUA | n/a | alternativa: hospedar a fonte no próprio servidor (elimina o envio do IP) |
| Integrações (Telegram, WhatsApp/Meta ou provedor, Google, Microsoft, Slack, VHSYS, Omie) | a confirmar | a confirmar | só quando a empresa conecta; a empresa escolhe |

Quando um suboperador entrar ou sair: atualize `shared/suboperadores.js`, mude a versão de `suboperadores` em `shared/legal.js` e
avalie se é preciso avisar as empresas clientes (cláusula contratual a definir).
