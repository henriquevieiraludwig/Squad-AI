# PENN App

Sistema de gestão executada para PMEs, com gestores de IA. Empresa mãe: EC11 Inteligência Estratégica.
Base: Squad AI (este repositório é uma cópia independente). Idioma do produto: português do Brasil.

## Antes de codar
- Documentos de origem (sob sigilo, fora do repositório): "PENN App: Documentação Técnica de Início" e
  "PENN App: Identidade e Telas". Peça ao usuário se precisar deles.
- Se a especificação v2 e o documento de custo divergirem, pare e pergunte.
- Não presuma que algo existe no backend: confira no código. O estado atual está em `docs/inventario.md`.

## Regras que não se quebram
- Toda tabela de cliente tem `org_id` e a consulta filtra por ele (teste de isolamento em `test/penn.test.js`).
- Número exibido tem fonte, período, filtro e porta de origem (nativo, importado, extraído). Nada de número inventado.
- Cálculo é código testado em `domain/`, nunca texto de modelo.
- Escrita externa passa pelo gateway: política da ferramenta, aprovação e log (`server/agent/runtime.js`).
- Quem executa não valida. Nenhum agente valida o próprio resultado (`domain/tasks.js`, RN-05).
- Nível de autonomia 3 ou 4 só com limite escrito e log (`domain/autonomy.js`); ação de escrita em "auto" sem limite vai para a fila.
- Segredo só no cofre (variáveis do Render e `credentials_enc` criptografado): nunca em prompt, log ou repositório.
  Nunca troque a `ENCRYPTION_KEY` de um ambiente que já tem dados.
- Dado divergente vira pendência; não substituir sozinho (RN-08).
- Regras de negócio não dependem de um modelo específico.
- EC11 (empresa mãe) está acima do cliente: só ela cria e treina gestores (`server/estudio.js`) e define a matriz de
  permissões de cada cliente (`shared/permissoes.js`). Rota nova de cliente usa `requireOrg('<função da matriz>')`.
- O log de auditoria (`audit_log`) é imutável: o banco nega UPDATE e DELETE. Grave com `server/audit.js`.

## Organização
- `domain/`      cálculos (GF), estados do ToDo, régua, autonomia, PENN informal. Sem importar nada de `server/`.
- `server/`      API Express + Postgres (PGlite nos testes). Migrações em `server/schema.js` (só acrescente no fim).
- `server/agent/` motor dos gestores (Claude), ferramentas, memória, `criar_tarefa`.
- `server/routes/penn.js` rotas do PENN (pessoas, tarefas, diretrizes, PENN, auditoria, início, aprovação em lote).
- `shared/`      catálogo de ações, gestores (`shared/gestores.js`), formatos.
- `src/`         React + CSS com tokens do tema Papel (`src/styles/global.css`). Telas do PENN em `src/pages/platform/penn/`.
- `src/demoApi.js` demonstração sem servidor (dados fictícios), usando o mesmo `domain/`.

## Design system (tema Papel)
- Montserrat; tinta `#0B0F14` na ação principal; ouro `#C89B2C` só no fio (item ativo, filete). Ouro nunca é texto em fundo claro (use `--accent-text`).
- Cor de desempenho julga o resultado: verde no ritmo, âmbar até 10 pontos atrás, vermelho além.
- Gestores prontos da EC11 têm retrato (`public/gestores/`, `src/components/AgentAvatar.jsx`); o PENN e os demais são ícone e nome (`src/components/GestorIcon.jsx`). Sem mascotes.

## Comandos
- `npm test` (node:test, banco em memória) · `npm run build` · `npm run build:demo` (gera `dist-demo/penn-app-demo.html`).

## Pronto quando
- Teste do critério de aceite (CA) citado na tarefa passa.
- Teste de isolamento entre empresas passa.
- Testes de comportamento dos agentes passam (ainda a criar: ver `docs/inventario.md`).
