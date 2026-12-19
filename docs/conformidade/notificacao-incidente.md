# Modelos de comunicação de incidente (item 35)

> Rascunho técnico. Conteúdo, prazos e canal oficial **dependem de validação jurídica** (LGPD, art. 48; Resolução CD/ANPD nº 15/2024).
> A comunicação à ANPD é feita pelo formulário oficial da autoridade; este modelo organiza as informações exigidas.

## 1. Para a ANPD (informações a reunir)
- **Controlador:** razão social, CNPJ, endereço (variáveis `LEGAL_*`). Encarregado: nome e contato.
- **Natureza do incidente:** o que aconteceu (acesso indevido, vazamento, perda, alteração, indisponibilidade).
- **Datas:** quando ocorreu (ou estimativa), quando foi descoberto, quando foi contido.
- **Dados afetados:** categorias (cadastro, financeiro, mensagens…), se há dado sensível ou de criança e adolescente.
- **Titulares afetados:** número (ou estimativa) e categorias (equipe de empresas clientes, contatos, visitantes do site).
- **Medidas técnicas e de segurança** que já existiam (ver `checklist.md`).
- **Riscos** para os titulares e **medidas** tomadas para reverter ou mitigar.
- **Motivo da demora**, se a comunicação passar do prazo.

## 2. Para os titulares (modelo de e-mail)
**Assunto:** Aviso de incidente de segurança com os seus dados no PENN App

Olá, {nome}.

Em {data da descoberta}, identificamos {descrição simples do que aconteceu}. Os dados envolvidos foram: {lista}.

O que já fizemos: {medidas}. O que recomendamos que você faça: {por exemplo, trocar a senha e ativar a verificação em duas etapas}.

Dúvidas: fale com o nosso encarregado de dados, {nome}, pelo e-mail {e-mail}. Você também pode procurar a Autoridade Nacional de
Proteção de Dados (ANPD).

{assinatura}

## 3. Para a empresa cliente (quando ela é a controladora)
Mesmos campos do item 1, restritos aos dados da empresa, com o pedido de que ela avalie a comunicação aos próprios titulares e o
contato técnico da EC11 para apoio.
