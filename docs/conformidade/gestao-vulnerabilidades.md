# Gestão de vulnerabilidades (itens 10, 36, 37 e 39)

## O que roda sozinho
- **CI** (`.github/workflows/ci.yml`): `npm audit --audit-level=high` barra dependência com falha alta ou crítica; testes em PGlite e
  PostgreSQL; build.
- **CodeQL** (`.github/workflows/codeql.yml`): análise estática `security-extended` em push, PR e toda segunda-feira.
- **Dependabot** (`.github/dependabot.yml`): PRs semanais de atualização npm e mensais de Actions.
- **Testes de segurança:** `test/seguranca-http.test.js` (cabeçalhos, CSRF, limite, senhas, troca de senha, logs, 2FA no console),
  `test/seguranca.test.js` (2FA, reuso de código, LGPD), `test/privacidade.test.js`, `test/isolation.test.js` e
  `test/mvp/isolamento-total.test.js` (isolamento entre empresas).

## Prazos de correção (proposta)
| Gravidade | Exemplo | Prazo proposto |
|---|---|---|
| Crítica | acesso a dados de outra empresa, execução remota | 48 horas |
| Alta | contorno de autenticação, XSS armazenado | 7 dias |
| Média | vazamento de informação limitada | 30 dias |
| Baixa | boa prática ausente | próximo ciclo |

Os prazos são internos e não são compromisso público até a EC11 aprovar.

## Revisão de código
Todo PR usa o modelo `.github/pull_request_template.md` (isolamento por `org_id`, permissões, segredos, SQL parametrizado, gateway,
dados pessoais e textos jurídicos). **Infra:** ligar proteção de branch no `main` (PR obrigatório, CI e CodeQL verdes).

## Pentest
Não há teste de intrusão externo. Recomendado antes de escalar a base de clientes (decisão de negócio).
