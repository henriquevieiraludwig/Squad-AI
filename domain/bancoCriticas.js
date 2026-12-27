// Banco de Críticas do método EC11: problemas típicos de PME, por setor, com as perguntas SPIN de cada um.
// O conteúdo é da EC11 e fica no banco (console da EC11), nunca no código: aqui só a estrutura, a validação, a
// leitura da planilha e as palavras que o motor de pontos cegos usa. Sem dependência de server/.

export class CriticaError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// As 12 colunas da planilha, na ordem, com os nomes aceitos no cabeçalho (comparados sem acento e sem caixa).
export const CAMPOS = [
  { id: 'codigo', label: 'ID da crítica', max: 20, obrigatorio: true, cab: ['id da critica', 'id', 'codigo'] },
  { id: 'setor', label: 'Setor', max: 80, obrigatorio: true, cab: ['setor'] },
  { id: 'assunto', label: 'Assunto', max: 120, cab: ['assunto', 'tema'] },
  { id: 'critica', label: 'Crítica (problema)', max: 600, obrigatorio: true, cab: ['critica (problema)', 'critica', 'problema'] },
  { id: 'sintomas', label: 'Sintomas e indicadores típicos', max: 3000, cab: ['sintomas/indicadores tipicos', 'sintomas'] },
  { id: 'perguntasProblema', label: 'Perguntas de problema', max: 3000, cab: ['perguntas de problema relacionadas (para o consultor)', 'perguntas de problema'] },
  { id: 'implicacoes', label: 'Implicações típicas', max: 3000, cab: ['implicacoes tipicas (gerais)', 'implicacoes'] },
  { id: 'perguntasImplicacao', label: 'Perguntas de implicação', max: 3000, cab: ['perguntas de implicacao sugeridas (para o consultor)', 'perguntas de implicacao'] },
  { id: 'beneficios', label: 'Benefícios da solução (need-payoff)', max: 3000, cab: ['beneficios da solucao / need-payoff tipicos (gerais)', 'beneficios'] },
  { id: 'perguntasNecessidade', label: 'Perguntas de necessidade de solução', max: 3000, cab: ['perguntas de necessidade de solucao sugeridas (para o consultor)', 'perguntas de necessidade'] },
  { id: 'metricas', label: 'Métricas e KPIs associados', max: 2000, cab: ['metricas/kpis associadas', 'metricas'] },
  { id: 'solucoes', label: 'Soluções recomendadas', max: 2000, cab: ['solucoes recomendadas (gerais/categorias)', 'solucoes'] },
  // Prompt do pré-diagnóstico: o ramo é o filtro mestre ("Todos" vale para qualquer ramo) e só entra crítica "Ativa".
  { id: 'ramoAplicavel', label: 'Ramo aplicável (ou Todos)', max: 300, cab: ['ramo_aplicavel', 'ramo aplicavel', 'ramos', 'ramo'] },
  { id: 'statusCorte', label: 'Situação (Ativa ou Cortada)', max: 20, cab: ['status_corte', 'status corte', 'status'] },
];
export const CAMPO_IDS = CAMPOS.map((c) => c.id);
const MAX_PALAVRAS = 600;

export const semAcento = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

// Estrutural: dados, margem ou caixa (a regra de gravidade alta do pré-diagnóstico). Sugestão inicial pelo texto;
// quem mantém o banco pode mudar.
const ESTRUTURAL = /caixa|margem|lucro|rentabil|preco|precifica|custo|endivid|capital de giro|erp|sistema|planilha|dado|informac|indicador|relatorio|conciliac|budget|orcament|projec|estoque/;
export const sugerirEstrutural = (c) => ESTRUTURAL.test(semAcento(`${c.setor} ${c.assunto} ${c.critica}`));

// Setores possíveis de uma organização, com o prefixo do ID da crítica. Na crítica nova o setor sai desta lista
// e o ID é gerado pelo servidor: prefixo do setor mais o próximo número livre (ex.: FIN-017).
export const SETORES_ORGANIZACAO = [
  ['Executivo e diretoria', 'EXE'],
  ['Estratégia e planejamento', 'PLA'],
  ['Gestão e liderança', 'GES'],
  ['Administrativo', 'ADM'],
  ['Financeiro', 'FIN'],
  ['Contabilidade e fiscal', 'CTB'],
  ['Jurídico', 'JUR'],
  ['Comercial', 'COM'],
  ['Marketing', 'MKT'],
  ['Atendimento ao cliente', 'ATD'],
  ['Pós-venda e sucesso do cliente', 'POS'],
  ['Produção', 'PRD'],
  ['Operações', 'OPE'],
  ['Logística', 'LOG'],
  ['Estoque', 'ETQ'],
  ['Compras e suprimentos', 'CPR'],
  ['Qualidade', 'QUA'],
  ['Inovação e P&D', 'PED'],
  ['Engenharia', 'ENG'],
  ['Manutenção', 'MAN'],
  ['Recursos humanos', 'RH'],
  ['Segurança do trabalho', 'SST'],
  ['Tecnologia da informação', 'TI'],
  ['Dados e indicadores', 'DAD'],
  ['Projetos', 'PRJ'],
  ['Expansão e novos negócios', 'EXP'],
  ['Sustentabilidade (ESG)', 'ESG'],
].map(([nome, prefixo]) => ({ nome, prefixo }));

export const setorDaLista = (nome) => SETORES_ORGANIZACAO.find((x) => semAcento(x.nome) === semAcento(nome)) || null;

// Próximo ID livre do setor: o maior número já usado com esse prefixo, mais um. Mantém a largura que o banco já
// usa para o prefixo (FIN-07 segue FIN-08); sem nenhum, usa três dígitos (FIN-001).
export function proximoCodigo(prefixo, codigos = []) {
  const re = new RegExp(`^${prefixo}-(\\d+)$`);
  let max = 0;
  let largura = 3;
  for (const c of codigos) {
    const m = re.exec(String(c || '').toUpperCase());
    if (!m) continue;
    const n = Number(m[1]);
    if (n >= max) {
      max = n;
      largura = m[1].length;
    }
  }
  return `${prefixo}-${String(max + 1).padStart(largura, '0')}`;
}

// Limpa e valida uma crítica (criação, edição ou linha importada).
export function limparCritica(entrada = {}) {
  const c = {};
  for (const f of CAMPOS) c[f.id] = String(entrada[f.id] ?? '').replace(/\r/g, '').trim().slice(0, f.max);
  c.codigo = c.codigo.toUpperCase().replace(/\s+/g, '');
  c.ramoAplicavel = c.ramoAplicavel || 'Todos';
  c.statusCorte = /^cortad/.test(semAcento(c.statusCorte)) ? 'Cortada' : 'Ativa';
  const faltam = CAMPOS.filter((f) => f.obrigatorio && !c[f.id]);
  if (faltam.length) throw new CriticaError(`Preencha: ${faltam.map((f) => f.label).join(', ')}.`);
  if (!/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(c.codigo)) throw new CriticaError('O ID da crítica usa letras, números e hífen (ex.: FIN-017).');
  c.estrutural = typeof entrada.estrutural === 'boolean' ? entrada.estrutural : sugerirEstrutural(c);
  c.palavrasChave = String(entrada.palavrasChave ?? '')
    .split(/[,;\n]/)
    .map((p) => p.trim())
    .filter(Boolean)
    .join(', ')
    .slice(0, MAX_PALAVRAS);
  return c;
}

// O ramo é o filtro mestre: a crítica vale se o ramo_aplicavel contém o ramo da empresa ou "Todos". Crítica
// "Cortada" nunca entra. Sem os campos (crítica antiga), vale para todos e está ativa.
const RAIZ_RAMO = (ramo) => semAcento(ramo).split(/[ /]/)[0].slice(0, 6);
export function criticaAplicavel(c = {}, ramo = '') {
  if (/^cortad/.test(semAcento(c.statusCorte || ''))) return false;
  const lista = semAcento(c.ramoAplicavel || 'todos');
  if (!lista || /\btodos\b/.test(lista)) return true;
  const raiz = RAIZ_RAMO(ramo);
  return Boolean(raiz) && lista.split(/[,;|/\n]+/).some((r) => r.trim().startsWith(raiz) || r.includes(raiz));
}

// Planilha -> críticas. Acha a linha de cabeçalho pelos nomes; sem ela, usa a ordem das 12 colunas.
export function lerPlanilha(rows = []) {
  const idxCab = rows.findIndex((r) => r.some((v) => ['id da critica', 'critica (problema)'].includes(semAcento(v))));
  const cab = idxCab >= 0 ? rows[idxCab].map(semAcento) : null;
  const pos = CAMPOS.map((f, i) => {
    if (!cab) return i;
    const k = cab.findIndex((h) => f.cab.includes(h));
    return k >= 0 ? k : -1;
  });
  if (cab && (pos[0] < 0 || pos[3] < 0)) throw new CriticaError('A planilha precisa das colunas "ID da Crítica" e "Crítica (Problema)".');
  const criticas = [];
  const erros = [];
  const vistos = new Set();
  for (let i = idxCab + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r.some((v) => String(v).trim())) continue;
    const entrada = Object.fromEntries(CAMPOS.map((f, k) => [f.id, pos[k] >= 0 ? r[pos[k]] : '']));
    try {
      const c = limparCritica(entrada);
      if (vistos.has(c.codigo)) throw new CriticaError(`ID repetido na planilha (${c.codigo}).`);
      vistos.add(c.codigo);
      criticas.push(c);
    } catch (err) {
      if (!(err instanceof CriticaError)) throw err;
      erros.push({ linha: i + 1, erro: err.message });
    }
  }
  if (!criticas.length && !erros.length) throw new CriticaError('Nenhuma crítica encontrada na planilha.');
  return { criticas, erros };
}

// Palavras de uma crítica para o motor: as que o dono escreveu (palavras-chave) valem mais; as demais saem do
// problema, do assunto e dos sintomas. Raiz de 5 letras, sem acento e sem palavra vazia.
const VAZIAS = new Set(
  'para pela pelo pelos pelas como com sem mais menos entre sobre quando onde qual quais que dos das nos nas uma uns umas por ate apos falta falta de ausencia baixa baixo alto alta muito pouco cada outro outra outros outras ainda apenas tambem empresa empresas equipe exemplo processo processos nivel geral gerais tipico tipicos cliente clientes loja lojas negocio negocios dono donos coisa coisas tudo nada sempre nunca hoje'.split(
    ' ',
  ),
);
export function raizes(texto) {
  return [
    ...new Set(
      semAcento(texto)
        .replace(/[^a-z0-9 ]/g, ' ')
        .split(' ')
        .filter((w) => w.length >= 4 && !VAZIAS.has(w))
        // Plural fora antes da raiz: "metas" e "meta", "vendas" e "venda" batem.
        .map((w) => (w.length >= 5 && w.endsWith('s') ? w.slice(0, -1) : w).slice(0, 5)),
    ),
  ];
}
export function palavrasDaCritica(c) {
  return {
    fortes: raizes(c.palavrasChave),
    fracas: raizes(`${c.assunto} ${c.critica} ${c.sintomas}`),
  };
}
