# API do VHSYS (v2): o que ela traz e o que o PENN usa

Levantamento de 20/12/2026, a partir da documentação oficial (developers.vhsys.com.br/api, especificação OpenAPI de cada
endpoint).

**Leitura real ainda não feita.** A chamada de teste em `api.vhsys.com/v2` chegou ao VHSYS, que recusou sem o
access-token: "Aplicativo API não está instalado na sua conta do VHSYS". A sessão só tem o secret-access-token. Os campos
abaixo são os que a documentação promete; o que vem preenchido em cada empresa só a leitura real mostra.

## Como funciona
- Base `https://api.vhsys.com/v2`.
- Autenticação por cabeçalho: `access-token`, `secret-access-token` e `User-Agent`. Os tokens são gerados no app
  "Integração via API" do VHSYS.
- Paginação por `limit` (máximo 250) e `offset`.
- Filtros comuns: `lixeira`, `data_modificacao`, `order` e `sort`. O filtro `data_modificacao` permite ler só o que mudou.
- Erros de negócio voltam com HTTP 200 e `{ code, status: 'error' }` no corpo.
- Webhooks: dá para cadastrar avisos de mudança (`/webhook`).

## O que o PENN lê hoje (`server/connectors/vhsys.js`)
| Recurso | Uso no PENN |
|---|---|
| `/contas-receber` | Receitas do mês (competência ou caixa), inadimplência |
| `/contas-pagar` | Despesas do mês |
| `/saldo-bancos` | Caixa (campo `saldo`; `saldo_atual` só vem com Open Finance) |
| `/contas-bancarias` | Só o teste de conexão |

## O que a API oferece e o PENN ainda não lê

### Financeiro
| Endpoint | O que traz | Para que serviria no PENN |
|---|---|---|
| `/categorias-financeiras` | categoria, tipo, `grupo_financeiro`, `visivel_dre`, `categoria_pai` | Montar a DRE pela árvore do próprio VHSYS (hoje o de-para é manual) |
| `/centros-custo` | nome e situação do centro de custo | Resultado por área ou departamento |
| `/extratos` | movimentos de caixa: data, valor, tipo, conta, categoria, centro de custo, transferência | Fluxo de caixa realizado e conciliação |
| `/contas-bancarias` | cadastro completo das contas | Nome e tipo de cada conta no painel |
| Detalhes não usados de receber e pagar | `vencimento_original`, juros, desconto, taxa, `forma_pagamento`, boleto (`link_boleto`, `brcode`, protesto), `parciais`, fornecedor e cliente | Prazo médio, custo de atraso, taxa de cartão, maiores devedores e fornecedores |

### Vendas
| Endpoint | O que traz |
|---|---|
| `/pedidos` (+ `/pedidos/{id}/produtos`, `/parcelas`, `/status`) | pedido, cliente, vendedor, valores, desconto, frete, condição de pagamento, status, data |
| `/orcamentos` (+ produtos, parcelas, status) | proposta, validade, se virou pedido (`pedido_emitido`) e status |
| `/vendas-balcao` (PDV) | venda de balcão, forma de pagamento, valor recebido, troco, NFC-e emitida |
| `/notas-fiscais` (NF-e) | nota, cliente, valores, impostos (ICMS, ST, IPI), chave, autorização e cancelamento |
| `/notas-consumidor` (NFC-e) e `/notas-servico` (NFS-e) | notas de consumidor e de serviço, com ISS, retenções e tributos |
| Cartas de correção e notas inutilizadas | controle fiscal |

### Serviços e compras
| Endpoint | O que traz |
|---|---|
| `/ordens-servico` (+ produtos, serviços, parcelas, status) | OS, técnico, prazo, peças e serviços, garantia, laudo |
| `/servicos-recorrentes` | contratos recorrentes: valor, dia de vencimento, início e fim (receita recorrente) |
| `/ordens-compra`, `/entradas-mercadoria` | compras, fornecedor, impostos, status |

### Cadastros
| Endpoint | O que traz |
|---|---|
| `/clientes` (+ veículos e categorias) | cadastro completo: CNPJ/CPF, contato, endereço, limite de crédito, vendedor e situação |
| `/produtos` (+ estoque por produto) | preço, custo, estoque mínimo e máximo, NCM, tributos, variações |
| `/vendedores` | cadastro e regra de comissão |
| Categorias, subcategorias, transportadoras, maquininhas do PDV, lista de serviços (CNAE) | cadastros de apoio |

## Indicadores que a API permite calcular (cálculo em `domain/`, nunca pelo modelo)
- **Vendas:**
  - Faturamento por vendedor, cliente e produto.
  - Ticket médio.
  - Conversão de orçamento em pedido.
  - Pedidos por status.
- **Financeiro:**
  - Margem pelo custo do produto.
  - Prazo médio de recebimento e de pagamento.
  - Inadimplência por cliente.
  - Receita recorrente.
  - Fluxo de caixa realizado.
  - DRE pela categoria financeira.
  - Resultado por centro de custo.
- **Estoque:** itens abaixo do mínimo e cobertura.

## O que a API não traz (pela documentação)
- DRE pronta, fluxo de caixa projetado, orçamento financeiro, metas e balanço: o PENN precisa calcular ou receber por carga.
- Histórico de saldo bancário por data: só o saldo atual.
- Folha de pagamento e contabilidade.
- Custo médio histórico do estoque: só o custo do cadastro do produto.

## Próximo passo
Com os dois tokens salvos no ambiente, rodar a leitura de cada recurso (só GET, poucos registros) e registrar o que vem
preenchido de fato. A partir daí, decidir quais recursos entram no PENN, começando por categorias financeiras, centros
de custo e extratos (DRE e caixa) e por pedidos e orçamentos (Comercial).
