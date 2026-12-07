# PENN App: arquitetura dos três andares

Plano técnico para reorganizar navegação, áreas, permissões, conselhos e habilidades.
Data: 07/12/2026. Situação: **proposta, aguardando validação**. Nenhuma tela foi alterada.

---

## 0. Suposições e o que precisa de validação

O que eu assumi a partir do briefing e do código. Os itens marcados **[validar]** mudam o que vai ser construído.

| # | Suposição | Por quê | Status |
|---|---|---|---|
| S1 | "Dono" é o perfil `owner` (Administrador principal) do cliente; o consultor da EC11 entra na Sala do Dono só quando o dono convida. | É o único perfil acima de todos hoje. | assumida |
| S2 | O briefing usa perfis por **posição** (Colaborador, Responsável de área, Superior, Dono). Hoje os perfis são de **permissão** (Administrador, Aprovador, Membro + matriz da EC11). Proposta: manter os perfis de permissão e somar a **posição**, que sai do mapa de responsáveis que já existe (`users.area`, `users.superior_id`) e de uma marca nova "responsável pela área". | Evita duas matrizes concorrentes e reaproveita o mapa de responsáveis (Trava 2). | **[validar]** |
| S3 | O recorte do MVP de 05/12/2026 deixou Comercial, Marketing e Conselho Consultivo para a Fase 1. O briefing pede as áreas na lista e o Conselho Consultivo no menu. Proposta: eles **aparecem bloqueados**, com o que entregariam, sem funcionar. | O CLAUDE.md manda parar quando a especificação diverge. Bloqueado não contradiz nenhum dos dois documentos. | **[validar]** |
| S4 | A "inteligência nexialista" é o **PENN** (orquestrador) que já existe, com uma instrução nova: costurar as áreas e mostrar a contradição em vez de fazer média. Não é um agente novo. | O PENN já lê todas as áreas e não executa. | **[validar]** |
| S5 | O **Chat** sai do menu raiz. Na Sala do Dono fica o chat com o PENN. O chat com os gestores de cada área fica na aba **Pessoas e Agentes** da área. O Colaborador conversa pelo Início. | Regra contra o inchaço do menu. | **[validar]** |
| S6 | **Habilidade = processo.** A tabela `processes` (vários agentes e etapas) vira a base da Habilidade, ganhando prova, indicador, versão e ciclo de curadoria. As instruções por agente (`agent_skills`) passam a se chamar "instruções do agente", ficam só com a EC11 e não aparecem para o cliente. | É a regra anti-explosão do briefing: habilidade não é capacidade isolada de um agente. | **[validar]** |
| S7 | Área contratada = módulo do plano (`organizations.limits.modules`, `shared/planos.js`). Operações, Pessoas, Estoque, Fiscal e Jurídico entram no catálogo como áreas **sem módulo ainda** (sempre bloqueadas, com a proposta de valor). | Não existe outro cadastro de contratação. | assumida |
| S8 | O **piso de indicadores** do BI de cada área é definido pela EC11 (catálogo em `shared/areas.js`). Ninguém remove; o cliente só soma a camada livre. Financeiro usa os KPIs que já existem (`domain/financeiro.js`). As outras áreas ficam com o piso em "Aguardando fonte" até haver porta de dados para elas. | Zero número sem fonte. | assumida |
| S9 | Prazo e ordem: Ciclo 1 = navegação, template de área (com Financeiro completo), permissões por indicador e Conselho Fiscal dentro de Conselhos. Habilidades com curadoria e Conselho Consultivo funcionando ficam para o Ciclo 2. | Limita o risco: o Ciclo 1 não muda nenhuma regra de negócio. | **[validar]** |

---

## 1. Mapa de mudanças e impacto

### 1.1 Menu lateral: antes e depois

| Hoje | Depois |
|---|---|
| Início | **Início** (abas: Hoje · Aprovações · Meu ToDo) |
| Chat | sai do menu: chat do PENN vai para a Sala do Dono; chat dos gestores vai para a aba Pessoas e Agentes de cada área |
| Aprovações | vai para Início → Aprovações |
| Meu ToDo | vai para Início → Meu ToDo |
| Financeiro (Números do mês, Conselho Fiscal) | **Áreas → Financeiro**, a primeira da lista (5 abas). O Conselho Fiscal vai para Conselhos |
| Plano de ação (Plano, Processos) | **some como item solto**: o plano de cada área vai para a aba Planos da área; o plano da empresa fica na Sala do Dono; Processos vira Habilidades (Ciclo 2) |
| Empresa (Equipe, PENN, Fundação, Contexto) | **Empresa**, item transversal (sem mudança) |
| Clientes (só EC11) | **Clientes**, item transversal (sem mudança) |
| Configurações (Gestores, Integrações, Agendadas, Auditoria) | **Configurações** globais (sem mudança) |
| — | **Sala do Dono** (novo: visão consolidada, chat com o PENN, atalho para Conselhos) |
| — | **Conselhos** (novo item: Conselho Fiscal · Conselho Consultivo) |

Menu final (ordem):

```
Início
Sala do Dono            (só Dono e EC11 convidada)
Áreas
  Financeiro
  Comercial             (bloqueada se não contratada)
  Marketing             (bloqueada)
  Operações · Pessoas · Estoque · Fiscal · Jurídico   (bloqueadas)
Conselhos
Empresa
Clientes                (só EC11)
Configurações
```

O grupo "Áreas" é um único item do menu que abre uma lista. Área nova entra no catálogo, não vira um item novo na raiz.

### 1.2 O que fica intocado (invariantes)

| Invariante | Onde está hoje | Como o plano preserva |
|---|---|---|
| Zero número sem fonte | `server/dados.js` (`fonteLiberada`, RN-14), `domain/financeiro.js` (origem em cada KPI) | O BI de área só renderiza um `KpiCard` com `origem`. Sem origem, o card mostra "Aguardando fonte". Um teste novo garante que nenhum indicador sai sem `origem`. |
| "Aguardando fonte" | `Relatorios.jsx` | Vira estado padrão do `KpiCard` compartilhado, usado no BI de todas as áreas e na Sala do Dono. |
| Aprovação humana | `server/agent/runtime.js` (gateway), `action_runs`, cargas e pendências | Nada muda no backend. As aprovações só mudam de lugar na tela (Início → Aprovações; aba Ações da área filtrada). |
| Confirmar ≠ validar | `domain/tasks.js` (RN-05) | Demanda entre áreas vira tarefa pelo mesmo `domain/tasks.js`, com responsável, prazo e evidência. |
| Audit trail | `server/audit.js`, `audit_log` imutável | Ações novas (marcar responsável de área, mudar o rigor da área, sugestão de habilidade) gravam pelo `audit()`. |

---

## 2. Arquitetura de componentes, dados e permissões

### 2.1 Catálogo de áreas: `shared/areas.js` (novo)

```js
export const AREAS = [
  { id: 'financeiro', label: 'Financeiro', modulo: 'financeiro', gestores: ['financeiro', 'notas'],
    piso: ['faturamento', 'margemContribuicao', 'pontoEquilibrio', 'resultado', 'caixa'],
    valor: 'DRE, margem, ponto de equilíbrio e caixa do mês, com a origem de cada número.' },
  { id: 'comercial', label: 'Comercial', modulo: 'comercial', gestores: ['comercial', 'atendimento'],
    piso: ['vendas', 'ticketMedio', 'conversao'], valor: 'Funil, conversão e ticket médio, com os interessados atendidos.' },
  { id: 'marketing', label: 'Marketing', modulo: 'marketing', gestores: ['marketing', 'social', 'site'], piso: [...], valor: '...' },
  { id: 'operacoes', label: 'Operações', modulo: null, ... },
  { id: 'pessoas', label: 'Pessoas', modulo: null, ... },
  { id: 'estoque', label: 'Estoque', modulo: null, ... },
  { id: 'fiscal', label: 'Fiscal', modulo: null, ... },
  { id: 'juridico', label: 'Jurídico', modulo: null, ... },
];
export const areaContratada = (area, modules) => Boolean(area.modulo && modules.includes(area.modulo));
```

### 2.2 Componente único de área

```
src/pages/platform/area/
  AreaPage.jsx        rota /app/area/:areaId/:aba?  · lê o catálogo, decide contratada/bloqueada, monta as abas
  AreaBloqueada.jsx   proposta de valor + "Falar com a EC11" (não some do menu)
  abas/
    AbaBI.jsx         piso (fixo) + camada livre; tudo via <KpiCard origem=...>
    AbaAcoes.jsx      tarefas da área, atrasadas, aprovações da área, "Pedir a outra área" (gera tarefa)
    AbaPlanos.jsx     plano e objetivos da área + histórico de ciclos (reaproveita Plano.jsx filtrado por área)
    AbaPessoas.jsx    quem executa, quem aprova, gestores da área e o que cada um sabe fazer; chat com os gestores
    AbaConfig.jsx     rigor da área: nível de cobrança, evidência exigida, alertas
src/components/KpiCard.jsx   valor + origem; sem origem → "Aguardando fonte"
```

Cada área só muda os dados que entram no template. O Financeiro reaproveita `Financeiro.jsx` (BI) e `Dados.jsx` (fonte), sem tela paralela.

### 2.3 Dados (migrações só acrescentadas no fim de `server/schema.js`)

```sql
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS area TEXT;                -- área dona da tarefa
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS requested_by_area TEXT;   -- demanda entre áreas
ALTER TABLE users ADD COLUMN IF NOT EXISTS area_lead BOOLEAN NOT NULL DEFAULT false; -- responsável da área (S2)
CREATE TABLE IF NOT EXISTS area_settings (                            -- aba Configurações
  org_id INT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  area TEXT NOT NULL,
  rigor TEXT NOT NULL DEFAULT 'padrao' CHECK (rigor IN ('leve','padrao','rigoroso')),
  evidence TEXT NOT NULL DEFAULT 'conforme_nivel',
  alerts JSONB NOT NULL DEFAULT '{}'::jsonb,
  free_kpis JSONB NOT NULL DEFAULT '[]'::jsonb,                       -- camada livre do BI
  updated_by INT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, area)
);
ALTER TABLE councils ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'fiscal'; -- fiscal | consultivo
-- troca UNIQUE (org_id, month) por UNIQUE (org_id, kind, month)
```

Toda tabela nova tem `org_id`, e as consultas filtram por ele (o teste de isolamento é estendido).

### 2.4 Permissões: indicador × registro

Domínio novo em `domain/acesso.js` (código testado, sem `server/`):

```js
// posicao: 'dono' | 'superior' | 'responsavel' | 'colaborador'
export function escopo({ user, pessoas, areas }) {
  return {
    agirEm:      [...],   // áreas em que pode agir
    indicadores: [...],   // áreas de que vê só o agregado
    consolidado: [...],   // áreas abaixo dele (superior) ou todas (dono)
    registrosDe: [...],   // áreas de que vê o registro bruto
  };
}
```

| Posição | Age | Consulta de outras áreas |
|---|---|---|
| Colaborador | só nas próprias tarefas | nada |
| Responsável de área | na própria área | **só indicadores** das áreas que afetam a sua (mapa `AFETA` no catálogo) |
| Superior | nas áreas abaixo (árvore do `superior_id`) | consolidado das áreas abaixo |
| Dono | tudo | tudo |
| PENN (nexialista) | não executa | lê os indicadores de todas as áreas e aponta divergências |
| Conselhos | não decidem | números conferidos contra a fonte antes da pauta |

Como isso vira regra no servidor:

- `GET /api/areas/:id/bi` devolve só agregados, cada um com `origem`. É a única rota liberada para quem tem a área em `indicadores`.
- `GET /api/areas/:id/tarefas`, `/registros` etc. exigem a área em `registrosDe`. Sem ela, a resposta é 404, para não revelar que o registro existe.
- `requireArea(id, 'indicador' | 'registro' | 'agir')` passa a ser um middleware ao lado do `requireOrg('<função>')`. A matriz da EC11 continua valendo **antes** (a capacidade `financeiro` desligada fecha a área toda).
- Testes: o colaborador não vê nada da outra área; o responsável vê o total de pessoal e não vê salários; o superior vê o consolidado; o dono vê tudo. Também um teste de isolamento entre empresas.

### 2.5 Conselhos

- **Fiscal (Ciclo 1):** é o fluxo atual de `Conselho.jsx` e `server/routes/conselho.js` (ata, decisões que viram tarefas), que só muda de lugar. Trava nova: a pauta só abre com os números do mês na `leituraFinanceira` com status `ok` (conferidos contra a fonte). Sem isso, a tela mostra "Aguardando fonte" e não deixa abrir.
- **Consultivo (Ciclo 2):** mesma tabela (`kind = 'consultivo'`), com roteiro de SWOT e PESTEL e recomendações; a revisão do planejamento vira tarefa. Até lá aparece bloqueado (S3).

### 2.6 Agente, Habilidade e Ferramenta

| Entidade | Base no código | Na tela |
|---|---|---|
| Agente | `agents` (+ `template_id`) | Pessoas e Agentes da área: nome, área, autoridade, limites |
| Habilidade | `processes` (etapas, vários agentes) + campos novos: `prova`, `indicador`, `versao`, `status` | Pessoas e Agentes ("o que sabe fazer") e biblioteca nos bastidores |
| Ferramenta | `integrations` + catálogo de ações | Configurações → Integrações (sem mudança) |

Ciclo de vida (Ciclo 2), em `domain/habilidades.js`:
`no_plano → desenhada → prova_definida → em_execucao → em_curadoria → padrao(vN)`; adaptação do cliente → `sugestao` → aprovação humana → `padrao(vN+1)`. Toda transição grava no `audit_log`. Quem executa não promove a habilidade a padrão (o mesmo princípio da RN-05).

---

## 3. Plano em fases

### Ciclo 1 (MVP da nova navegação)
1. `shared/areas.js` e `KpiCard` com "Aguardando fonte" (+ testes).
2. Menu novo (`Platform.jsx`): Início com abas, Sala do Dono, grupo Áreas, Conselhos. Os endereços antigos redirecionam (`/app/aprovacoes` → `/app?aba=aprovacoes`, `/app/financeiro` → `/app/area/financeiro/bi`).
3. `AreaPage` com as 5 abas; Financeiro completo; demais áreas contratadas com o piso em "Aguardando fonte"; não contratadas bloqueadas.
4. `tasks.area`, `users.area_lead`, `area_settings` + `domain/acesso.js` + `requireArea` + testes da matriz.
5. Conselhos: Fiscal com a trava da fonte; Consultivo bloqueado.
6. Sala do Dono: consolidado (KPIs com origem, atrasos, aprovações pendentes, ontem) e chat com o PENN.

### Ciclo 2
- Habilidades (processos com prova, versão e curadoria) e biblioteca nos bastidores.
- Conselho Consultivo funcionando.
- Camada livre do BI (indicadores adicionados pelo cliente, sempre com fonte).
- Instrução nexialista do PENN e teste de comportamento: diante de dados contraditórios, ele aponta a contradição e não tira média.

### Riscos e dependências
- **Escopo:** as áreas sem porta de dados (Comercial, Operações…) vão mostrar só "Aguardando fonte". É o correto pelo invariante, mas parecerá vazio na demonstração.
- **S2 (posição × perfil):** se a validação preferir trocar os perfis em vez de somar a posição, a matriz da EC11 (`shared/permissoes.js`) precisa ser refeita, e o Ciclo 1 cresce.
- **Endereços antigos:** os links nos e-mails (aprovação, convite) apontam para `/app/aprovacoes`. O redirecionamento precisa existir antes do deploy.
- **Recorte do MVP (S3):** confirmar com o documento de custo antes de liberar Comercial e Marketing.

---

## 4. Implementação

Começa pelo Ciclo 1, item 1, depois da validação de S2 a S6 e S9. A estrutura de arquivos e as migrações estão acima.


## Decisões do dono (07/12/2026) e o que já está no ar (Ciclo 1)

- **Perfis: trocados** (não somados). Dono, Superior, Responsável de área, Colaborador. Ids antigos
  (admin, approver, member) são migrados no banco e ainda aceitos na API (`normalizarPerfil`).
- **Comercial, Marketing e Conselho Consultivo** aparecem bloqueados, com o que entregariam.
- **Chat dividido:** PENN na Sala do Dono (`/app/sala/penn`), gestores da área na aba Pessoas e Agentes,
  colaborador pelo Início (`/app/chat`).
- **Habilidade = Processos** (tabela existente); `agent_skills` ficam como instruções do agente, só na EC11.

Implementado:
- `shared/catalogoAreas.js` (catálogo, piso de indicadores, "afeta", texto livre → id) e `domain/acesso.js`
  (`escopo`, `pode`, `indicador`), com testes em `test/mvp/areas.test.js`. (`shared/areas.js` continua sendo a
  lista de áreas de atuação dos agentes.)
- Migração: `tasks.area`, `tasks.requested_by_area`, tabela `area_settings` (org_id).
- `server/routes/areas.js`: `/api/areas`, `/api/areas/:id/bi|acoes|pessoas|config` (404 sem acesso; config auditada).
- Menu: Início (Hoje, Aprovações, Meu ToDo, Plano de ação), Sala do Dono, Áreas, Conselhos, Empresa, Clientes (EC11),
  Configurações. `/app/financeiro` redireciona para `/app/area/financeiro/bi`.

Próximo ciclo: Habilidades com prova/versão/curadoria, Conselho Consultivo, camada livre do BI com fonte,
instrução nexialista do PENN com teste de comportamento.

## Ciclo 2 (07/12/2026)

- **Habilidades = processos com ciclo de vida** (`domain/habilidades.js`): rascunho → em curadoria → aprovada → aposentada.
  O gestor do estúdio propõe com `propor_habilidade` (nome, etapas e prova); nasce em curadoria e não entra no
  conhecimento. Só pessoa decide; quem enviou não aprova (RN-05). Editar uma aprovada gera nova versão (auditada).
  Processos escritos por uma pessoa da EC11 nascem aprovados por ela. Só habilidade aprovada e ativa vai para o prompt.
  Cópia de cliente não propõe (não há curadoria no cliente).
- **PENN nexialista** (`server/agent/pennNexialista.js`): entra no prompt fixo de todo interlocutor, com o catálogo de
  áreas e as regras (número só com fonte ou "Aguardando fonte", aprovação humana, quem executa não valida).
- **BI, camada livre com fonte:** cada indicador próprio pode apontar uma categoria das cargas aprovadas (Financeiro).
- Testes: `test/mvp/habilidades.test.js`.

Áreas liberadas (pedido do dono, 07/12/2026): todas as áreas abrem para todas as empresas; só o Financeiro segue o plano contratado. Conselho Consultivo segue bloqueado.
