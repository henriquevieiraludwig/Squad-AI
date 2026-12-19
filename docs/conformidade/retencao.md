# Retenção e eliminação (itens 18 e 19)

- Regras em `shared/retencao.js`; o job `server/retencao.js` roda uma vez por dia (primeira execução 1 minuto após subir) e registra
  quantas linhas apagou. Teste: `test/privacidade.test.js` ("retenção").
- Prazos marcados `validar: true` são propostas da engenharia e **dependem do jurídico**.

## Exclusão
- **Pessoa que saiu:** anonimização pelo dono (Minha conta › Privacidade): nome e e-mail somem, sessões caem; a trilha fica.
- **Empresa:** o dono pede (prazo de 15 dias, pode cancelar enquanto pendente); a EC11 executa no console (Privacidade). A exclusão
  apaga a empresa e tudo que tem a chave dela (cascata no banco). A trilha de auditoria fica, porque não tem chave para a empresa e o
  banco nega DELETE nela.
- **Exclusão lógica x física:** o pedido é a etapa "lógica" (registrada, reversível pelo dono); a execução é física (DELETE).
  **Backups** guardam os dados apagados até expirarem pela retenção do provedor; isso precisa constar da política (a validar).

## Retenção legal a decidir (jurídico)
- Trilha de auditoria: prazo e base (defesa em processo, obrigação contratual).
- Registros de acesso (Marco Civil, art. 15): 6 meses, guardados pelo provedor de hospedagem; **configurar a retenção de logs no Render**.
- Dados fiscais e contábeis que a empresa importa: a guarda legal é obrigação da empresa (controladora), não do PENN App. Confirmar.
