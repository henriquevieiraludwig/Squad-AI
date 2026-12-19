# Plano de implementação (Fase 2)

Separação pedida: **código/configuração** (faço neste repositório, com teste), **infra/provedor** (documento e deixo
o que der pronto, mas quem liga é a pessoa responsável no painel do provedor) e **validação jurídica humana** (deixo
modelos marcados, sem inventar CNPJ, cláusula definitiva ou promessa de conformidade).

## A. Código e configuração (este repositório)

Bloco 1, segurança da API (itens 1, 4, 5, 7, 8, 9, 32, 33, 36, 38)
- Cabeçalhos: CSP com hash do script inline, HSTS e redirecionamento HTTPS em produção, Permissions-Policy, COOP,
  `Cache-Control: no-store` nas respostas da API.
- CSRF: requisições que mudam estado só com origem da própria plataforma (Origin / Sec-Fetch-Site); webhooks fora.
- Limites: limite geral por IP na API, limites nas rotas de 2FA, convite, redefinição e confirmação.
- Senhas: scrypt com custo equivalente ao mínimo OWASP (N=2^14, r=8, p=5), formato versionado, re-hash no login,
  tamanho máximo, tempo constante quando o e-mail não existe, troca de senha logado (derruba as outras sessões).
- TOTP: código não pode ser reutilizado (guarda o último passo aceito).
- Logs: sem provedor de e-mail, o log mostra só destinatário mascarado e assunto em produção; filtro do Sentry tira
  cookies, cabeçalhos de autorização e corpo; eventos de segurança estruturados (sem e-mail nem IP em claro).
- Privilégios: com `EXIGIR_2FA=1`, o console da plataforma também exige 2FA.
- Testes automatizados de tudo acima.

Bloco 2, dependências e revisão (itens 10, 37, 39)
- Atualizar react-router-dom para a versão corrigida e conferir o build; tratar o @sentry/node.
- CI: `npm audit --omit=dev --audit-level=high`, CodeQL (SAST), Dependabot, modelo de PR com checklist de
  segurança e privacidade, `SECURITY.md` com canal de reporte e prazos.

Bloco 3, privacidade e direitos (itens 11–19, 15–17)
- Versão dos documentos legais em um lugar só (`shared/legal.js`); aceite de termos e privacidade no cadastro e no
  convite, gravado com versão e data (registro auditável).
- Aviso de cookies com central de preferências (hoje só há cookies essenciais; a central já nasce pronta para
  categorias novas) e registro do consentimento no servidor.
- Pedidos de titular: acesso, correção, portabilidade, informação sobre compartilhamento, revogação, exclusão; para
  quem tem conta (tela Minha conta) e canal público (formulário). Prazos e registro.
- Retenção: rotina diária que apaga sessões vencidas, tokens usados/vencidos, estados OAuth, filas concluídas, leads e
  registros técnicos conforme a tabela de retenção (`shared/retencao.js`).
- Execução da exclusão da empresa pela EC11 (anonimiza pessoas, apaga dados de negócio, mantém a auditoria pelo prazo
  legal) com confirmação, auditoria e teste.

Bloco 4, páginas legais e transparência (itens 11, 16, 21, 24–30)
- Páginas: Privacidade, Termos de uso, Cookies, Transparência sobre IA, Suboperadores, Cancelamento e reembolso,
  Identificação do fornecedor (dados lidos de variáveis `LEGAL_*`: o que não estiver definido aparece "a informar").
- Fluxo de cancelamento sem obstáculo (um pedido, uma confirmação, protocolo).
- Aviso de IA nas conversas com gestores e nos rascunhos.
- Rodapé com links legais e identificação do fornecedor.

Bloco 5, governança (itens 12, 14, 20, 31, 34, 35, 40)
- Documentos: bases legais e finalidades por fluxo (registro de operações), suboperadores, retenção, runbook de
  incidentes, modelo de notificação (ANPD e titulares) e registro, backups (script `pg_dump` cifrado, rotina e teste
  de restauração), checklist de conformidade com evidência e um teste que confere os itens automáticos.

## B. Infra e provedor (fora do código)

| Item | O que fazer | Onde |
|---|---|---|
| 3, 4 | Confirmar TLS 1.2+ e certificado no domínio próprio; HSTS preload só depois de validar todos os subdomínios. | Render, DNS |
| 3 | Criptografia em repouso e chave do banco. | Supabase (padrão AES-256) |
| 31 | Plano com backup diário + PITR; teste de restauração trimestral; cópia externa cifrada. | Supabase, `docs/conformidade/backups.md` |
| 33 | Alertas do Sentry; WAF/proteção DDoS se houver domínio próprio (ex.: Cloudflare). | Sentry, DNS/CDN |
| 8 | Limite de requisições na borda (o limite atual é por processo). | CDN/WAF |
| 2 | Políticas de RLS por papel se um dia o banco for exposto por PostgREST; hoje o servidor é o único cliente. | Supabase |
| 38 | 2FA obrigatório nas contas do Render, Supabase, GitHub, Anthropic, Resend, Sentry. | Painéis dos provedores |
| 20 | Assinar/arquivar DPA de cada suboperador. | Contratos |

## C. Validação jurídica humana (não decidido por mim)

- Texto final de Privacidade, Termos, Cookies, Cancelamento/Reembolso e Transparência de IA.
- Bases legais por finalidade e prazos de retenção (a tabela traz sugestões marcadas).
- Papel da EC11 (controladora ou operadora) em cada fluxo e o contrato com o cliente (DPA).
- Dados do fornecedor: razão social, CNPJ, endereço, e-mail e encarregado (DPO).
- Política comercial: preços, forma de cobrança, multa/fidelidade, reembolso, direito de arrependimento.
- Modelo de comunicação de incidente à ANPD e aos titulares.
- Transferência internacional (Anthropic, Render em Oregon, Sentry, Resend): cláusulas e base legal.
