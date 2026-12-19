## O que muda

## Como foi testado
- [ ] `npm test` passa
- [ ] `npm run build` passa

## Revisão de segurança e privacidade
- [ ] Toda consulta nova a tabela de cliente filtra por `org_id` (e há teste de isolamento)
- [ ] Rota nova de cliente usa `requireOrg('<função da matriz>')`; rota de console usa a guarda do parceiro/plataforma
- [ ] Nenhum segredo, token, senha ou dado pessoal em log, prompt, resposta da API ou no front
- [ ] SQL só com parâmetros (`$1`), nada de texto do usuário concatenado
- [ ] Escrita externa passa pelo gateway (política, aprovação e log)
- [ ] Dado pessoal novo: finalidade, base legal e prazo de retenção registrados em `docs/conformidade/`
- [ ] Texto jurídico ou promessa comercial nova: revisado por pessoa responsável (não publicar rascunho como definitivo)
