# Monitoramento de ameaças (item 33)

## Sinais que o sistema já emite
Linhas JSON `{"evento":"seguranca","tipo":...}` no log do servidor, com IP e conta só como hash curto:

| Tipo | Quando |
|---|---|
| `login_falhou` | senha errada ou conta inexistente |
| `2fa_falhou` | código do autenticador errado ou reutilizado |
| `troca_senha_falhou` | senha atual errada na troca |
| `csrf_bloqueado` | escrita vinda de outro site |
| `limite_api` | passou do limite geral da API |
| `empresa_excluida` | exclusão de empresa executada pela EC11 |

Mais: erros no Sentry (se `SENTRY_DSN`), trilha `audit_log` por empresa, `/api/health`.

## A configurar (infra)
- Enviar o log do Render para um destino com busca e alerta (Render Log Streams → Datadog, Better Stack ou similar).
- Alertas sugeridos: mais de 20 `login_falhou` da mesma origem em 5 minutos; qualquer `csrf_bloqueado` em série; pico de `limite_api`;
  `empresa_excluida` (aviso informativo); taxa de erro 5xx no Sentry.
- Monitor externo de disponibilidade em `/api/health`.
- 2FA ligado nas contas de Render, Supabase, GitHub, Anthropic, Resend e Sentry da EC11 (item 38, contas de provedor).
