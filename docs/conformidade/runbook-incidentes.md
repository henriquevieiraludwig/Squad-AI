# Plano de resposta a incidentes de segurança (item 34)

Vale para qualquer suspeita de acesso indevido, vazamento, perda ou alteração de dados, indisponibilidade causada por ataque ou
segredo exposto. Na dúvida, trate como incidente.

## Papéis (preencher)
| Papel | Quem | Contato |
|---|---|---|
| Coordenador do incidente | a definir | |
| Engenharia | a definir | |
| Encarregado de dados (DPO) | a definir (`LEGAL_DPO_NOME`) | |
| Jurídico | a definir | |
| Comunicação com clientes | a definir | |

## 1. Detectar e registrar (até 1 hora)
- Fontes: eventos `"evento":"seguranca"` no log do Render (`login_falhou`, `2fa_falhou`, `csrf_bloqueado`, `limite_api`,
  `troca_senha_falhou`, `empresa_excluida`), alertas do Sentry, aviso de cliente, aviso de pesquisador (`SECURITY.md`).
- Abra uma linha em `registro-incidentes.md` com data e hora, quem detectou e o que se sabe. Não apague nada.

## 2. Conter
- **Conta comprometida:** troque a senha pelo console ou por `scripts/set-password.js`. Isso derruba as sessões, e as sessões também caem quando a pessoa troca a própria senha.
- **Todas as sessões:** `DELETE FROM sessions;`, que obriga todo mundo a entrar de novo.
- **Empresa:** suspenda pelo console (status `suspensa`).
- **Segredo exposto** (chave de API, token de integração, `RESEND_API_KEY`, `ANTHROPIC_API_KEY`): revogue no provedor, gere outro e troque no Render.
  `ENCRYPTION_KEY` **não** se troca num ambiente com dados sem plano de recriptografia: chame a engenharia.
- **Integração da empresa:** desconecte pela tela da integração (apaga a credencial criptografada).
- **Ataque de volume:** reduza `API_RATE_MAX_IP` e, se preciso, bloqueie na borda (Render ou Cloudflare).

## 3. Avaliar (até 24 horas)
- Quais dados, de quais empresas, de quantas pessoas. Há dado sensível? Dado financeiro? Credenciais?
- A trilha `audit_log` (imutável) e os logs do Render mostram quem fez o quê.
- Avalie se o incidente "pode acarretar risco ou dano relevante aos titulares" (LGPD, art. 48). Essa avaliação é do DPO com o
  jurídico, e precisa ser registrada mesmo quando a conclusão for "não notificar".

## 4. Comunicar
- **ANPD e titulares:** use `notificacao-incidente.md`. O prazo regulamentar (Resolução CD/ANPD nº 15/2024) é de 3 dias úteis a
  contar do conhecimento, **a confirmar pelo jurídico**.
- **Empresas clientes:** quando a empresa cliente é a controladora dos dados afetados, ela precisa ser avisada sem demora para
  cumprir a parte dela. O prazo contratual está a definir.

## 5. Corrigir e aprender
- Corrija a causa, com um teste que reproduz o problema. Registre a correção no incidente.
- Revisão em até 10 dias úteis: linha do tempo, causa, o que funcionou e o que mudar. Atualize este documento se preciso.
