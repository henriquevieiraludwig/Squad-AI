# Auditoria de segurança e conformidade: diagnóstico (Fase 1)

Data: 19/12/2026. Base: commit `e586adf` (main). Escopo: este repositório (PENN App). O que depende de provedor
(Render, Supabase, Resend, Anthropic etc.) aparece como **Externo**: o repositório só pode documentar e configurar.

> Este documento é técnico. Não é parecer jurídico e não afirma conformidade legal. Itens marcados
> **[validação jurídica]** precisam de revisão de um advogado ou do encarregado (DPO) antes de publicar.

## Mapa do sistema

| Camada | O que é | Onde |
|---|---|---|
| Front | React 18 + Vite, SPA servida pelo próprio Express (`dist/`) | `src/`, `index.html` |
| API | Node 22 + Express 4, sessões por cookie httpOnly | `server/index.js`, `server/routes/*` |
| Banco | PostgreSQL (Supabase, produção) ou PGlite (dev/teste); migrações em `server/schema.js` | `server/db.js` |
| Autenticação | e-mail + senha (scrypt), sessão de 30 dias (hash SHA-256 do token no banco), TOTP opcional, convites e redefinição por token de uso único | `server/auth.js`, `server/routes/auth.js`, `server/routes/seguranca.js`, `server/totp.js` |
| Autorização | matriz de permissões por perfil definida pela EC11 (`shared/permissoes.js`), `requireOrg('<função>')`, escopo por área (`server/escopo.js`), isolamento por `org_id` | idem |
| Segredos | variáveis do Render; credenciais de integração com AES-256-GCM (`ENCRYPTION_KEY`) | `server/crypto.js`, `render.yaml` |
| IA | Anthropic (Claude) pelo SDK oficial; barreira de números (RN-01); gateway de ações com aprovação | `server/agent/*` |
| Integrações | VHSYS, Omie (ERP); Google, Microsoft, Slack (OAuth); WhatsApp (Meta), Telegram (webhooks); Resend (e-mail); Sentry | `server/connectors/*`, `server/routes/integrations.js` |
| Cobrança | **não existe no sistema** (sem preços, checkout, assinatura ou gateway de pagamento) | — |
| Deploy | Render (`render.yaml`), auto-deploy da `main`; CI no GitHub Actions (testes PGlite + Postgres, build) | `render.yaml`, `.github/workflows/ci.yml` |

Variáveis de ambiente relevantes: `DATABASE_URL`, `ENCRYPTION_KEY`, `ANTHROPIC_API_KEY`, `ANTHROPIC_WORKSPACE_ID`,
`RESEND_API_KEY`, `EMAIL_FROM`, `SENTRY_DSN`, `GOOGLE_*`, `MICROSOFT_*`, `SLACK_*`, `PUBLIC_URL`, `APP_URL`,
`BOOTSTRAP_ADMIN_EMAIL`, `EXIGIR_2FA`, `PARTNER_SUBDOMAIN_BASE`. Nenhuma vai para o cliente (o Vite só expõe `VITE_*`,
e o único usado é `VITE_DEMO`).

## Matriz (antes das mudanças)

Status: **OK** · **Parcial** · **Ausente** · **Externo** (depende de provedor ou de decisão fora do código).
Risco: Alto · Médio · Baixo.

| # | Item | Status | Risco | Onde está / o que falta |
|---|---|---|---|---|
| 1 | Autenticação segura | Parcial | Médio | Sessão httpOnly, SameSite=Lax, Secure em produção, token só como hash, TOTP. Faltam: tempo constante quando o e-mail não existe (enumeração por tempo), bloqueio de reuso do código TOTP, limite de tamanho da senha, troca de senha logado, limite de tentativas no 2FA/convite/redefinição. |
| 2 | Controle de acesso (RBAC/RLS) | OK/Parcial | Médio | Matriz + `requireOrg` + escopo por área + `org_id` em toda consulta, com teste de isolamento. RLS ligado em todas as tabelas, mas **sem políticas**: protege contra a API REST da Supabase (anon), não contra o próprio servidor, que conecta como dono do banco. |
| 3 | Criptografia (trânsito/repouso) | Parcial / Externo | Médio | AES-256-GCM nas credenciais e no segredo TOTP. Repouso do banco: Supabase (Externo). Trânsito: TLS do Render (Externo). Falta HSTS. |
| 4 | HTTPS/TLS | Externo / Parcial | Médio | Render termina TLS. Falta HSTS e redirecionamento explícito para HTTPS. |
| 5 | Hash de senhas | Parcial | Médio | scrypt N=2^14, r=8, p=1 (abaixo do mínimo OWASP). Sem versão de parâmetros nem re-hash. |
| 6 | SQL injection | OK | Baixo | Consultas parametrizadas (`$1…`). As interpolações encontradas são constantes do código. |
| 7 | XSS / CSRF | Parcial | Médio | React escapa saída; sem `dangerouslySetInnerHTML`. Sem CSP. CSRF: só SameSite=Lax; subdomínios de parceiros são "same-site" entre si. Falta checagem de origem. |
| 8 | Rate limiting | Parcial | Médio | Em memória, só em cadastro, login, contato, esqueci a senha, reenvio, chat e cadastro de pessoa. Falta limite geral da API e nas rotas de 2FA, convite, redefinição e IA. |
| 9 | Proteção de APIs | Parcial | Médio | Sem CORS (mesma origem: correto). Validação manual por rota. Cabeçalhos: nosniff, Referrer-Policy, X-Frame-Options. Faltam CSP, HSTS, Permissions-Policy, COOP, `Cache-Control: no-store` na API. |
| 10 | Auditoria de dependências | Ausente | Alto | `npm audit` (produção): 1 alta (react-router: open redirect / injeção), 21 moderadas (OpenTelemetry via @sentry/node). Sem Dependabot nem checagem no CI. |
| 11 | Política de privacidade | Ausente | Alto | Cadastro cita "Política de privacidade" sem página. |
| 12 | Bases legais | Ausente | Alto | Nenhum mapeamento. |
| 13 | Minimização | Parcial | Médio | Dados de negócio são do cliente. Pontos: Google Fonts (IP do visitante ao Google), `leads` sem prazo, mensagens sem prazo. |
| 14 | Finalidades | Ausente | Médio | Nenhuma documentação. |
| 15 | Consentimento | Ausente | Médio | Sem banner, central nem registro. (Hoje só há cookie essencial de sessão e `localStorage` de tema/demo.) |
| 16 | Política de cookies | Ausente | Médio | — |
| 17 | Direitos dos titulares | Parcial | Médio | Exportar os próprios dados, exportar dados da empresa, anonimizar pessoa, pedir exclusão da empresa (`/api/lgpd/*`). Falta canal para correção, informação, revogação, e para titulares que não têm conta (canal público). |
| 18 | Exclusão de dados | Parcial | Médio | Pedido registrado com prazo de 15 dias; a execução é manual, sem rotina. Auditoria é imutável (retenção). |
| 19 | Retenção | Ausente | Médio | Sessões vencidas, tokens usados, filas, `leads` e estados OAuth não expiram de forma programada. |
| 20 | Operadores (suboperadores) | Ausente | Médio | Sem inventário. |
| 21 | Termos de uso | Ausente | Alto | Cadastro cita "Termos de uso" sem página nem registro de aceite. |
| 22 | Transparência de preços | Externo / N.A. | Baixo | Não há preços no produto nem no site. |
| 23 | Cobranças transparentes | Externo / N.A. | Baixo | Não há cobrança no sistema. |
| 24 | Cancelamento | Ausente | Médio | Sem fluxo de cancelamento de contrato (só pedido de exclusão de dados). |
| 25 | Reembolso | Ausente | Baixo | Sem política. |
| 26 | Identificação do fornecedor | Parcial | Médio | Rodapé: "EC11 Inteligência Estratégica". Sem CNPJ, endereço, razão social nem canal formal. |
| 27 | Publicidade transparente | Parcial | Baixo | Rodapé avisa "telas e exemplos ilustrativos, com dados fictícios"; o exemplo de conversa diz "Exemplo fictício". |
| 28 | Depoimentos autênticos | OK | Baixo | O site não tem depoimentos. Falta a regra escrita para quando houver. |
| 29 | Licenças de uso | Ausente | Baixo | Sem licença do software nem inventário de licenças de terceiros. |
| 30 | Transparência sobre IA | Parcial | Médio | Regras fortes (rascunho da IA, aprovação humana, RN-01, RN-05) e selos. Falta aviso explícito e uma página sobre IA (limites, revisão humana, quem é o operador). |
| 31 | Backups | Externo | Alto | Supabase faz backup diário conforme o plano. Nada no repositório (script, rotina, teste de restauração). |
| 32 | Logs seguros | Parcial | Alto | Sem provedor de e-mail, o servidor imprime o e-mail inteiro no log, **com links de redefinição de senha e convite**. O link do primeiro acesso vai ao log por desenho. Sentry sem filtro explícito de dados. |
| 33 | Monitoramento de ameaças | Parcial | Médio | Sentry para erros. Sem eventos de segurança (falhas de login, bloqueios, 2FA). |
| 34 | Resposta a incidentes | Ausente | Alto | Sem runbook. |
| 35 | Notificação de incidentes | Ausente | Alto | Sem fluxo, modelo ou registro (ANPD e titulares). |
| 36 | Testes de segurança | Parcial | Médio | Testes de isolamento, permissões, 2FA e LGPD. Faltam cabeçalhos, CSRF, limites, hash e logs. |
| 37 | Revisão de código | Parcial | Médio | CI com testes. Sem SAST, sem modelo de PR com checklist de segurança, sem CODEOWNERS. |
| 38 | Privilégios administrativos | Parcial | Médio | 2FA obrigatório só com `EXIGIR_2FA=1` e só nas rotas de empresa; console da plataforma fora disso. Auditoria imutável existe. |
| 39 | Gestão de vulnerabilidades | Ausente | Médio | Sem política, prazos nem canal de reporte (`SECURITY.md`). |
| 40 | Auditoria de conformidade | Ausente | Médio | Sem checklist verificável. |
