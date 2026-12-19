# Checklist de conformidade (item 40)

Situação em 19/12/2026, depois dos blocos 1 a 5. Diagnóstico inicial em `docs/conformidade/diagnostico.md`; plano em
`docs/conformidade/plano.md`. O teste `test/conformidade.test.js` confere que cada evidência abaixo existe no repositório.

**Status:** OK = implementado e testado no código · Parcial = feito no código, falta uma parte · Externo = depende de provedor ou
infraestrutura · Jurídico = texto ou decisão pronto para revisão, sem validação.

Este checklist **não é declaração de conformidade**. Ele mostra o que o sistema faz e o que falta.

## Segurança e engenharia

| Nº | Item | Status | Evidência |
|---|---|---|---|
| 1 | Autenticação | OK | `server/auth.js`, `server/routes/auth.js`, `test/seguranca-http.test.js` (tempo constante, troca de senha, sessões) |
| 2 | Autorização (RBAC) e isolamento | Parcial | `shared/permissoes.js`, `domain/acesso.js`, `test/mvp/isolamento-total.test.js`; RLS sem políticas: Externo (Supabase) |
| 3 | Criptografia | OK | `server/crypto.js` (AES-256-GCM), `server/totp.js`; criptografia do disco: Externo (Supabase/Render) |
| 4 | HTTPS e HSTS | Parcial | `server/security.js` (redirecionamento e HSTS em produção); certificado e preload: Externo |
| 5 | Hash de senha | OK | `server/auth.js` (scrypt N=2^14 r=8 p=5, formato versionado, refeito no login), `test/seguranca-http.test.js` |
| 6 | SQL injection | OK | consultas parametrizadas em `server/db.js`; checklist no `.github/pull_request_template.md`; CodeQL |
| 7 | XSS e CSRF | OK | `server/security.js` (CSP com hash, CSRF por origem), `test/seguranca-http.test.js` |
| 8 | Limite de requisições | Parcial | `server/security.js` (geral), `server/routes/auth.js` e `server/routes/seguranca.js` (específicos); memória de um processo; borda: Externo |
| 9 | Proteção da API | OK | `server/security.js` (no-store, CSRF, limite), webhooks com assinatura em `server/connectors/` |
| 10 | Auditoria de dependências | OK | `.github/workflows/ci.yml` (`npm audit --audit-level=high`), `.github/dependabot.yml` |
| 31 | Backups | Parcial | `scripts/backup.sh`, `scripts/restore-test.sh`, `docs/conformidade/backups.md` (teste registrado); agendamento e PITR: Externo |
| 32 | Logs seguros | OK | `server/security.js` (`eventoSeguranca`, `limparEventoSentry`), `server/email.js` (`mascararEmail`) |
| 33 | Monitoramento de ameaças | Parcial | `docs/conformidade/monitoramento.md`, eventos em `server/security.js`; alertas: Externo |
| 34 | Plano de resposta a incidentes | Parcial | `docs/conformidade/runbook-incidentes.md`; papéis a preencher |
| 35 | Notificação de incidentes | Jurídico | `docs/conformidade/notificacao-incidente.md`, `docs/conformidade/registro-incidentes.md` |
| 36 | Testes de segurança | OK | `test/seguranca-http.test.js`, `test/seguranca.test.js`, `test/privacidade.test.js`, `test/isolation.test.js` |
| 37 | Revisão de código e SAST | Parcial | `.github/workflows/codeql.yml`, `.github/pull_request_template.md`; proteção de branch: Externo |
| 38 | Privilégio de administrador com MFA | Parcial | `server/auth.js` (`falta2faAdmin`), `server/routes/partner.js`, `server/routes/privacidade.js`; ligar `EXIGIR_2FA=1` e 2FA nas contas de provedor: Externo |
| 39 | Gestão de vulnerabilidades | Parcial | `docs/conformidade/gestao-vulnerabilidades.md`, `SECURITY.md`; contato de segurança e prazos: a aprovar |

## Privacidade e LGPD

| Nº | Item | Status | Evidência |
|---|---|---|---|
| 11 | Política de privacidade com rota e versão | Jurídico | `src/pages/site/Legal.jsx` (`/privacidade`), `shared/legal.js` (versão) |
| 12 | Bases legais | Jurídico | `docs/conformidade/bases-legais.md` |
| 13 | Minimização | OK | `docs/conformidade/bases-legais.md` (seção Minimização), hashes em `server/legal.js` |
| 14 | Finalidades | Jurídico | `docs/conformidade/bases-legais.md`, `src/pages/site/Legal.jsx` |
| 15 | Consentimento (banner, preferências, registro) | OK | `src/components/Cookies.jsx`, `server/routes/privacidade.js` (`/api/consent`), `test/privacidade.test.js` |
| 16 | Política de cookies | Jurídico | `src/pages/site/Legal.jsx` (`/cookies`), `shared/legal.js` (`COOKIES`) |
| 17 | Direitos do titular | OK | `server/routes/privacidade.js` (`/api/lgpd/titular`, `/api/privacidade/solicitacao`), `src/pages/platform/penn/Conta.jsx`, `test/privacidade.test.js` |
| 18 | Exclusão (lógica e física, retenção legal) | Parcial | `server/routes/seguranca.js` (pedido), `server/routes/privacidade.js` (execução), `docs/conformidade/retencao.md`; prazo da trilha: Jurídico |
| 19 | Retenção (jobs de expiração) | OK | `shared/retencao.js`, `server/retencao.js`, `test/privacidade.test.js`; prazos marcados: Jurídico |
| 20 | Inventário de suboperadores | Parcial | `shared/suboperadores.js`, `docs/conformidade/suboperadores.md`; DPAs e regiões: Externo |

## CDC e comercial

| Nº | Item | Status | Evidência |
|---|---|---|---|
| 21 | Termos de uso | Jurídico | `src/pages/site/Legal.jsx` (`/termos`); aceite em `server/legal.js` |
| 22 | Transparência de preço | Externo | não há preço nem cobrança no sistema; condições na proposta comercial (`src/pages/site/Legal.jsx`, Termos, seção 6) |
| 23 | Cobrança transparente | Externo | idem item 22 |
| 24 | Cancelamento sem padrões enganosos | OK | `server/routes/privacidade.js` (`/api/conta/cancelamento`), `src/pages/platform/penn/Conta.jsx`, `test/privacidade.test.js` |
| 25 | Reembolso | Jurídico | `src/pages/site/Legal.jsx` (`/cancelamento`) |
| 26 | Identificação do fornecedor | Parcial | `server/legal.js` (`fornecedor`), `src/pages/site/SiteChrome.jsx` (rodapé); preencher `LEGAL_*` no Render |
| 27 | Publicidade transparente | OK | site com "Telas e exemplos ilustrativos, com dados fictícios" em `src/pages/site/SiteChrome.jsx` |
| 28 | Depoimentos autênticos | OK | o site não tem depoimentos (`src/pages/site/`) |
| 29 | Licenças | Parcial | dependências com licença no `package-lock.json`; fonte Montserrat (OFL); revisar licença dos retratos em `public/gestores/` |
| 30 | Transparência no uso de IA | OK | `src/pages/site/Legal.jsx` (`/transparencia-ia`), aviso em `src/pages/platform/TestChat.jsx` e `src/pages/platform/Conversations.jsx` |

## Governança

| Nº | Item | Status | Evidência |
|---|---|---|---|
| 40 | Checklist com evidências e relatório | OK | este arquivo, `test/conformidade.test.js`, `docs/conformidade/pendencias-validacao.md` |
