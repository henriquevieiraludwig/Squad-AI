# Política de segurança

## Como relatar uma vulnerabilidade

Não abra issue pública. Envie o relato para o contato de segurança da EC11 Inteligência Estratégica
(**endereço a definir pela EC11**; enquanto não houver, use o recurso "Report a vulnerability" na aba
Security deste repositório, que é privado).

Inclua, se puder: o que encontrou, como reproduzir, o impacto que imagina e como prefere ser creditado.

## O que fazemos com o relato

- Confirmamos o recebimento e avaliamos a gravidade.
- Corrigimos conforme a gravidade, seguindo `docs/conformidade/gestao-vulnerabilidades.md`.
- Se houver risco a dados pessoais, seguimos o plano de resposta a incidentes (`docs/conformidade/runbook-incidentes.md`).

Os prazos de resposta ainda não foram definidos pela EC11 e não devem ser tratados como compromisso.

## Escopo

O aplicativo PENN App (API em `server/`, interface em `src/`) e sua configuração de implantação (`render.yaml`).
Serviços de terceiros (Render, Supabase, Anthropic, Resend, Sentry, provedores de mensagem e ERPs) têm políticas próprias.
