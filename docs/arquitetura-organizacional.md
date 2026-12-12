# Arquitetura organizacional: departamentos, estratégia e agentes transversais (08/12/2026)

Evolução da arquitetura dos três andares (`docs/arquitetura-tres-andares.md`). Nada do que já existe é
removido: as peças novas se apoiam no catálogo de áreas, no escopo de acesso e no plano de ação.

## O que já existia e foi preservado

| Pedido | Já existe | Onde |
|---|---|---|
| Departamentos com ambiente próprio | Áreas com 5 abas (BI, Ações, Planos, Pessoas e Agentes, Configurações) | `shared/catalogoAreas.js`, `src/pages/platform/penn/Areas.jsx` |
| Acesso por perfil e área | Dono, Superior, Responsável de área, Colaborador; indicador × registro | `domain/acesso.js`, `server/routes/areas.js` |
| Indicadores específicos por área | Piso de indicadores por área + indicadores próprios com fonte | `shared/catalogoAreas.js` |
| Novo departamento sem reconstruir | Uma entrada no catálogo | `shared/catalogoAreas.js` |
| Secretária executiva | Gestor pronto, régua de cobrança e escalonamento | `server/agent/gestoresProntos.js` |
| Conselho Fiscal | Ata, números com fonte, decisões viram tarefa | `server/routes/conselho.js` |
| Integrações centralizadas | Uma conexão por empresa, usada por todos os gestores, ação externa com aprovação | `server/routes/integrations.js`, `server/agent/runtime.js` |
| Diretrizes do dono (valores) | Diretrizes permanentes que entram no contexto dos gestores | `server/routes/penn.js` |

## O que entra agora

1. **Planejamento estratégico** (`domain/estrategia.js`, tabelas `objectives` e `goals`): objetivos da empresa
   (só o dono, na Sala do Dono) e objetivos da área derivados deles (superior nas áreas abaixo dele e responsável
   na própria área), cada um com metas. A meta mede
   pelo indicador com fonte (piso da área) ou pelas tarefas ligadas a ela (validadas ÷ total). Sem fonte:
   "Aguardando fonte". Ritmo pela cor de desempenho: verde no ritmo, âmbar até 10 pontos atrás, vermelho além.
2. **Painel do dono** (Sala do Dono): diagnóstico por área, objetivos e metas, pontos de atenção (tarefas
   atrasadas, propostas dos gestores, ações esperando aprovação, pendências de carga, metas em risco, área sem
   responsável ou sem fonte) e situação dos processos e atividades. Tudo vem de dado do sistema, com link.
3. **Departamentos configuráveis** (`area_settings.active`, `responsavel_id`): o dono ativa ou desativa áreas
   e nomeia o responsável. Área desativada some para os outros. O responsável nomeado age na área.
4. **Quem executa, quem decide, quem aprova** (processos da área): cada processo tem área, executores,
   decisor e se depende de aprovação do dono. Tarefa ligada a processo que exige o dono só é agendada e
   validada pelo dono. Uma área não altera processo de outra.
5. **Agentes transversais** (`shared/gestores.js` TRANSVERSAIS): Secretária executiva, Especialista em
   processos, Compliance e Comunicação e integração. Configurados no estúdio da EC11, não aparecem como área
   e ficam fora da lista de conversa do dia a dia; o PENN e os gestores os acionam com `passar_tarefa`.
6. **"O que eu preciso fazer hoje?"** no Início: minhas tarefas (atrasadas, de hoje), decisões esperando,
   pontos de atenção do meu escopo, metas das minhas áreas e próximas ações (regras sobre dado real).
7. **Conselho Consultivo** e o ciclo de governança: os dois conselhos usam a mesma ata; uma decisão pode virar
   objetivo estratégico, realimentando o planejamento.

## Regras mantidas
Número com fonte; cálculo em `domain/`; aprovação humana para ação externa; quem executa não valida;
auditoria imutável; `org_id` em toda tabela nova.

## Entregue (08/12/2026)

- **Sala do Dono**: Visão geral (`/api/dono/painel`: diagnóstico com fonte, pontos de atenção, objetivos e metas,
  tabela das áreas com situação, responsável, tarefas, metas em risco e processos), Estratégia, Departamentos, Conversa com o PENN.
  Área sem meta medida nem tarefa aparece como "Sem medição" (nunca verde por omissão).
- **Planejamento estratégico** (`domain/estrategia.js`, `/api/estrategia`): objetivo da empresa (só o dono: é da Sala do Dono)
  e da área (desdobrado de um da empresa, pelo superior das áreas abaixo dele ou pelo responsável da área); meta por indicador com fonte ou pelas tarefas validadas; régua verde/âmbar/vermelho.
- **Departamentos** (`/api/departamentos`, só o dono): ativar/desativar e nomear o responsável. Responsável nomeado age na área
  e vê indicadores das que a afetam; área desativada some para quem não é dono.
- **Processos da área** (aba Processos; `/api/areas/:id/processos`): quem executa, quem decide, se depende do dono.
  O sistema obriga (`domain/raci.js`): tarefa ligada ao processo só tem executor da lista; só o decisor (ou o dono) aprova e
  valida; com aprovação do dono, a tarefa criada por outra pessoa entra como proposta e só o dono aprova e valida.
  Uma área não altera processo de outra.
- **Pessoas**: campo Responsabilidades no mapa de responsáveis.
- **Agentes transversais** (`TRANSVERSAIS` em `shared/gestores.js`): Secretária executiva, Especialista em Processos,
  Compliance (teto 1) e Comunicação e Integração. Ficam fora das áreas e da lista de conversa dos clientes; o PENN e os gestores
  os acionam. O estúdio da EC11 configura todos centralmente (área "Transversal").
- **Hoje**: bloco "O que você precisa fazer hoje" no Início (`/api/hoje`): próximas ações por regra, minhas tarefas atrasadas
  e do dia, pontos de atenção, trabalho em andamento nas minhas áreas. Aba BI de cada área mostra os pontos de atenção dela.
- **Conselho Consultivo**: mesmo fluxo de ata do Fiscal, com SWOT e PESTEL escritos pelas pessoas; decisão marcada vira
  objetivo da empresa (origem "conselho") no fechamento.
- Testes: `test/mvp/organizacao.test.js` (domínio, permissões, RACI, isolamento entre empresas).
