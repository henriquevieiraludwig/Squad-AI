# Ligar a assinatura pelo Stripe

O código está pronto: o cadastro pelo site leva o lead ao Checkout do Stripe (cartão digitado na página do Stripe,
nunca no PENN), o PENN tem 7 dias de teste e o Diagnóstico Consultivo é cobrado na hora. Falta só configurar.
Faça primeiro em **modo de teste** (nenhum cartão é cobrado) e, depois de conferir, repita em **produção**.

## 1. Produtos e preços (Stripe > Product catalog)
1. **Add product** "PENN": preço **recorrente** (mensal), no valor que a EC11 definir, em BRL.
2. **Add product** "Diagnóstico Consultivo": preço **recorrente** no valor e período que a EC11 definir.
   O sistema cria assinatura; para cobrar uma vez só, avise antes, porque o fluxo muda.
3. Copie o **id do preço** de cada um (começa com `price_`).

## 2. Webhook (Stripe > Developers > Webhooks > Add endpoint)
1. Endpoint URL: `https://<endereço do PENN>/api/webhooks/stripe`. O endereço exato aparece no console da EC11,
   em **Clientes > Assinatura pelo Stripe > Ver o que falta**.
2. Eventos: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`.
3. Depois de criar, copie o **Signing secret** (começa com `whsec_`).

## 3. Portal do cliente (Stripe > Settings > Billing > Customer portal)
Ative e salve. É por ele que o dono troca o cartão ou cancela ("Gerenciar assinatura").

## 4. Chaves no Render (serviço > Environment)
| Variável | Valor |
|---|---|
| `STRIPE_SECRET_KEY` | Developers > API keys > Secret key (`sk_test_...` no teste, `sk_live_...` na produção) |
| `STRIPE_WEBHOOK_SECRET` | o `whsec_...` do passo 2 |
| `STRIPE_PRICE_PENN` | `price_...` do PENN |
| `STRIPE_PRICE_CONSULTIVO` | `price_...` do Consultivo |
| `STRIPE_TRIAL_DIAS_PENN` | `7` (já é o padrão) |
| `STRIPE_TRIAL_DIAS_CONSULTIVO` | `0` (já é o padrão) |

Salve: o Render reinicia o serviço. As chaves nunca vão para o repositório, o chat ou o e-mail.

## 5. Conferir
1. Console da EC11 > Clientes: o quadro "Assinatura pelo Stripe" deve dizer "ligada em modo de teste".
2. Faça um pré-diagnóstico pelo site, escolha o PENN e pague com o cartão de teste `4242 4242 4242 4242`
   (qualquer validade futura e CVC).
3. Volte ao quadro: "Webhook recebendo" deve mostrar eventos, e a empresa deve aparecer em Clientes com a
   assinatura PENN em teste.

## 6. Produção
Repita os passos 1 a 4 com o Stripe em modo **Live** (outros ids de preço, outro webhook, outra chave) e troque as
variáveis no Render. O quadro passa a dizer "cobrando de verdade".
