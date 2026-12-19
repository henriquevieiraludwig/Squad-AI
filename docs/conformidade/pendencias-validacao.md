# O que depende de validação humana

Resumo final da auditoria de 19/12/2026. O código está pronto e testado; os itens abaixo **não podem ser resolvidos pela engenharia**.
Nenhum texto do sistema promete conformidade: as páginas legais saem como rascunho até a revisão (`shared/legal.js`, `revisado`).

## 1. Jurídico (advogado ou DPO)
1. **Textos legais:** Política de privacidade, Termos de uso, Política de cookies, Transparência no uso de IA, Cancelamento e
   reembolso (`src/pages/site/Legal.jsx`). Depois de aprovados, marque `revisado: true` e mude a `versao` em `shared/legal.js`.
   Isso pede novo aceite de quem já tem conta.
2. **Papéis:** a empresa cliente como controladora e a EC11 como operadora dos dados que a empresa registra
   (`docs/conformidade/bases-legais.md`).
3. **Bases legais e finalidades** de cada operação (`docs/conformidade/bases-legais.md`).
4. **Prazos de retenção** marcados "a validar" (`shared/retencao.js`), o prazo da trilha de auditoria e a menção a backups na política.
5. **Transferência internacional** (Render nos EUA, Anthropic, Google Fonts…): garantia do art. 33 da LGPD.
6. **Contrato com as empresas clientes** (DPA da EC11 como operadora): aviso de incidente, troca de suboperador, fim do contrato.
7. **Incidentes:** prazo e conteúdo da comunicação à ANPD e aos titulares (`docs/conformidade/notificacao-incidente.md`).
8. **CDC entre empresas:** aplicação do art. 49 (arrependimento) e da política de reembolso; limite de responsabilidade e foro nos Termos.
9. **Nome da pessoa na trilha de auditoria** depois da anonimização (a trilha é imutável).

## 2. Dados da empresa (EC11)
Preencher no Render (variáveis `LEGAL_*`, já listadas no `render.yaml`): razão social, nome fantasia, CNPJ, endereço, e-mail, telefone
e o nome e e-mail do encarregado de dados (DPO). Enquanto estiverem vazias, as páginas mostram "a informar". **Nada foi inventado.**
Também falta o contato de segurança do `SECURITY.md`.

## 3. Comercial (EC11)
- Preço, forma de cobrança, reajuste e reembolso (itens 22, 23 e 25): o sistema não tem cobrança. Definir onde ficam públicos.
- Prazos de correção de vulnerabilidade e eventuais compromissos de disponibilidade (`docs/conformidade/gestao-vulnerabilidades.md`).
- RPO e RTO de backup.

## 4. Infraestrutura e provedores
1. Ligar `EXIGIR_2FA=1` no Render, depois que dono, superiores e equipe do console ativarem a verificação em duas etapas.
2. 2FA nas contas da EC11 em Render, Supabase, GitHub, Anthropic, Resend e Sentry.
3. Supabase: confirmar backups, PITR e região; agendar a cópia independente (`scripts/backup.sh`) e fazer o teste trimestral.
4. Logs: retenção de 6 meses dos registros de acesso (Marco Civil, art. 15), envio para ferramenta com alerta
   (`docs/conformidade/monitoramento.md`).
5. GitHub: proteção do `main` (PR obrigatório, CI e CodeQL verdes).
6. Políticas de RLS no Supabase (hoje o RLS está ligado sem políticas: nada é acessível pela API do Supabase, e o servidor acessa como dono).
7. DPAs e regiões de cada suboperador (`docs/conformidade/suboperadores.md`).
8. Limite de requisições na borda (Cloudflare ou similar); o limite do servidor vale por processo.
9. Opcional: hospedar a fonte Montserrat no próprio servidor, para não enviar o IP ao Google Fonts.

## 5. Revisão de conteúdo
- Licença dos retratos dos gestores em `public/gestores/`.
- Pentest externo antes de escalar a base de clientes.
