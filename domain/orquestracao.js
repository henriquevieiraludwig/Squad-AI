// Arquitetura da Especificação Funcional v2: "Um interlocutor, dez agentes, uma memória por empresa".
// O PENN (A0, orquestrador ampliado) é o interlocutor único: consulta os especialistas, consolida a resposta e
// registra as diretrizes do dono (RN-18, RN-19). Os agentes ficam em quatro blocos; todos leem e escrevem sobre
// as mesmas três camadas (fontes de dados, memória da empresa, base compartilhada).
// Sem dependência de server/: o servidor, o front-end e os testes usam o mesmo catálogo.

export const A0 = {
  codigo: 'A0',
  label: 'Orquestrador ampliado',
  nome: 'PENN',
  papel: 'Interlocutor único: consulta os especialistas, consolida a resposta e registra as diretrizes do dono (RN-18, RN-19).',
};

// Item de bloco: agente (gestor do catálogo) ou módulo do sistema (tela que já existe).
export const BLOCOS = [
  {
    id: 'entrada',
    label: 'Entrada do cliente',
    itens: [
      { tipo: 'modulo', id: 'prediagnostico', label: 'Pré-Diagnóstico', papel: 'porta gratuita', link: null, pendente: 'Aguarda a triagem de 17 perguntas da EC11' },
      { tipo: 'modulo', id: 'fundacao', label: 'Fundação', papel: 'PENN informal · 3 portas', link: '/app/fundacao' },
      { tipo: 'agente', codigo: 'A15', gestor: 'ensino', label: 'Ensino', papel: 'onboarding e adoção' },
    ],
  },
  {
    id: 'financeiro',
    label: 'Dado financeiro',
    itens: [
      { tipo: 'agente', codigo: 'A4', gestor: 'notas', label: 'Notas e Despesas', papel: 'o dado entra no dia' },
      { tipo: 'agente', codigo: 'A1', gestor: 'financeiro', label: 'Gerente Financeiro', papel: 'painel, alertas, relatórios' },
      { tipo: 'modulo', id: 'conselho_fiscal', label: 'Conselho Fiscal', papel: 'mensal, com ata', link: '/app/conselho' },
    ],
  },
  {
    id: 'execucao',
    label: 'Execução',
    itens: [
      { tipo: 'agente', codigo: 'A3', gestor: 'projetos', label: 'Gestor de Projetos', papel: 'processos e PDCA de área' },
      { tipo: 'agente', codigo: 'A2', gestor: 'secretaria', label: 'Secretária Executiva', papel: 'ToDo, cadência, régua' },
      { tipo: 'modulo', id: 'tarefas', label: 'Tarefas 5W2H', papel: 'com responsável e prazo', link: '/app/plano' },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing',
    itens: [
      { tipo: 'agente', codigo: 'A20', gestor: 'marketing', label: 'Gerente de Marketing', papel: 'estratégia e calendário' },
      { tipo: 'agente', codigo: 'A5', gestor: 'social', label: 'Social Media', papel: 'conteúdo e redes' },
      { tipo: 'agente', codigo: 'A8', gestor: 'site', label: 'Site', papel: 'site e páginas' },
      { tipo: 'agente', codigo: null, gestor: 'atendimento', label: 'Atendimento', papel: 'interessados → CRM' },
    ],
  },
];

// Especialistas que a empresa já tinha antes da v2: continuam, cada um ligado ao bloco do assunto dele.
export const COMPLEMENTARES = [
  { gestor: 'comercial', label: 'Gestor Comercial', bloco: 'marketing' },
  { gestor: 'especialista_marketing', label: 'Especialista de Marketing', bloco: 'marketing' },
  { gestor: 'fiscal', label: 'Especialista Fiscal', bloco: 'financeiro' },
  { gestor: 'estoque', label: 'Especialista de Estoque', bloco: 'execucao' },
  { gestor: 'pessoas', label: 'Especialista de Pessoas', bloco: 'execucao' },
  { gestor: 'juridico', label: 'Especialista Jurídico', bloco: 'execucao' },
];

// Apoio transversal (configurado pela EC11, fora do dia a dia): processos, compliance e comunicação.
export const APOIO = [
  { gestor: 'processos', label: 'Especialista em Processos' },
  { gestor: 'compliance', label: 'Compliance' },
  { gestor: 'comunicacao', label: 'Comunicação e Integração' },
];

export const REGRAS = [
  { id: 'propoe', label: 'Agente propõe, humano decide', texto: 'aprova antes de lançar, pagar ou publicar' },
  { id: 'fonte', label: 'Anti-alucinação', texto: 'todo número tem fonte rastreável' },
  { id: 'uma_voz', label: 'Contexto único, uma voz', texto: 'mesma memória para todos os agentes' },
  { id: 'tenant', label: 'Isolamento por tenant', texto: 'nenhum dado cruza empresas' },
  { id: 'log', label: 'Log de auditoria imutável', texto: 'quem, o quê, quando, aprovação' },
];

export const CAMADAS = [
  { id: 'fontes', label: 'Fontes de dados', texto: 'ERP embarcado VHSYS/STI3 (padrão) ou planilha de outro ERP · CRM · redes sociais · site', link: '/app/fundacao' },
  { id: 'memoria', label: 'Memória da empresa', texto: 'Isolada por empresa: histórico, conversas, diretrizes, PENN, indicadores. Lida por todos os agentes da empresa.' },
  { id: 'base', label: 'Base compartilhada', texto: 'Constituição, Banco de Críticas e Processos, Biblioteca. Só leitura, com curadoria humana.', link: '/app/base' },
];

export const AGENTES_V2 = BLOCOS.flatMap((b) => b.itens.filter((i) => i.tipo === 'agente').map((i) => ({ ...i, bloco: b.id })));
export const GESTORES_ROTEAVEIS = [...AGENTES_V2.map((a) => a.gestor), ...COMPLEMENTARES.map((c) => c.gestor)];
export const blocoDoGestor = (gestor) => AGENTES_V2.find((a) => a.gestor === gestor)?.bloco || COMPLEMENTARES.find((c) => c.gestor === gestor)?.bloco || null;
export const codigoDoGestor = (gestor) => AGENTES_V2.find((a) => a.gestor === gestor)?.codigo || null;

// ---------- Roteamento ----------
// Sugestão determinística de quem consultar, por palavras do assunto. O PENN pode escolher outros;
// sem escolha dele, a consulta usa esta sugestão (a regra não depende do modelo).
const TEMAS = {
  financeiro: ['caixa', 'faturamento', 'faturei', 'margem', 'dre', 'lucro', 'resultado', 'custo', 'ponto de equilibrio', 'financeiro', 'fluxo de caixa', 'receita', 'inadimplencia', 'contas a pagar', 'contas a receber'],
  notas: ['nota fiscal', 'notas', 'recibo', 'despesa', 'comprovante', 'boleto', 'xml', 'reembolso'],
  projetos: ['projeto', 'pdca', '5w2h', 'causa raiz', 'ishikawa', 'plano de acao', 'cronograma', 'entrega'],
  secretaria: ['lembrete', 'agenda', 'todo', 'reuniao', 'cobrar a equipe', 'relatorio do dia', 'resumo do dia', 'atrasad'],
  ensino: ['treinar', 'treinamento', 'onboarding', 'ensinar', 'novo funcionario', 'adocao', 'aprender a usar'],
  marketing: ['marketing', 'campanha', 'marca', 'posicionamento', 'calendario de conteudo', 'publico-alvo'],
  social: ['instagram', 'post', 'rede social', 'redes sociais', 'stories', 'reels', 'tiktok', 'facebook'],
  site: ['site', 'landing', 'pagina de', 'seo'],
  atendimento: ['interessado', 'lead', 'crm', 'atendimento', 'cliente perguntou', 'orcamento pedido'],
  comercial: ['venda', 'vendas', 'preco', 'mix', 'ticket medio', 'proposta', 'funil', 'conversao'],
  fiscal: ['imposto', 'tributo', 'fiscal', 'guia', 'simples nacional', 'contador', 'obrigacao acessoria'],
  estoque: ['estoque', 'compra', 'ruptura', 'inventario', 'giro', 'fornecedor'],
  pessoas: ['contratacao', 'contratar', 'funcionario', 'folha', 'rh', 'salario', 'demissao', 'ferias'],
  juridico: ['contrato', 'juridico', 'trabalhista', 'clausula', 'processo judicial', 'lgpd'],
};

export const normalizar = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

// disponiveis: ids de gestor que a empresa tem (liberados). Devolve até `max`, do mais para o menos citado.
export function rotear(texto, { disponiveis = GESTORES_ROTEAVEIS, max = 3 } = {}) {
  const t = normalizar(texto);
  const pontos = Object.entries(TEMAS)
    .filter(([g]) => disponiveis.includes(g))
    .map(([g, termos]) => [g, termos.reduce((n, termo) => n + (t.includes(termo) ? 1 : 0), 0)])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || GESTORES_ROTEAVEIS.indexOf(a[0]) - GESTORES_ROTEAVEIS.indexOf(b[0]));
  return pontos.slice(0, max).map(([g]) => g);
}

// ---------- Consolidação (RN-19) ----------
// Lê os números citados por tema em cada resposta e separa o que concorda do que diverge.
// Divergência não é resolvida aqui: o PENN mostra as posições e o dono decide.
const TEMAS_NUMERO = ['faturamento', 'receita', 'margem', 'caixa', 'resultado', 'lucro', 'custo fixo', 'custo', 'despesa', 'ticket medio', 'estoque', 'vendas', 'inadimplencia', 'cmv', 'ponto de equilibrio'];
const NUMERO = /(r\$\s*)?-?\d{1,3}(?:\.\d{3})*(?:,\d+)?(\s*%|\s*mil|\s*mi)?|(r\$\s*)?-?\d+(?:,\d+)?(\s*%|\s*mil|\s*mi)?/;

function valorCanonico(bruto) {
  const s = normalizar(bruto).replace(/\s+/g, '');
  const pct = s.endsWith('%');
  let n = Number(s.replace(/r\$|%|mil|mi/g, '').replace(/\./g, '').replace(',', '.'));
  if (s.endsWith('mil')) n *= 1e3;
  if (s.endsWith('mi')) n *= 1e6;
  return Number.isFinite(n) ? `${pct ? 'pct' : 'num'}:${Math.round(n * 100) / 100}` : null;
}

export function numerosPorTema(texto) {
  const t = normalizar(texto);
  const out = {};
  for (const tema of TEMAS_NUMERO) {
    const i = t.indexOf(tema);
    if (i < 0 || Object.keys(out).some((k) => k.includes(tema) || tema.includes(k))) continue;
    const trecho = t.slice(i + tema.length, i + tema.length + 60);
    const m = NUMERO.exec(trecho);
    if (!m || !/\d/.test(m[0])) continue;
    const canon = valorCanonico(m[0]);
    if (canon) out[tema] = { bruto: m[0].trim(), canon };
  }
  return out;
}

// respostas: [{ nome, texto }]
export function consolidar(respostas) {
  const porTema = {};
  for (const r of respostas) {
    for (const [tema, v] of Object.entries(numerosPorTema(r.texto))) (porTema[tema] ||= []).push({ nome: r.nome, valor: v.bruto, canon: v.canon });
  }
  const concordam = [];
  const divergem = [];
  for (const [tema, posicoes] of Object.entries(porTema)) {
    if (posicoes.length < 2) continue;
    const distintos = new Set(posicoes.map((p) => p.canon));
    const limpo = posicoes.map(({ nome, valor }) => ({ nome, valor }));
    if (distintos.size > 1) divergem.push({ tema, posicoes: limpo });
    else concordam.push({ tema, valor: limpo[0].valor, quem: limpo.map((p) => p.nome) });
  }
  return { concordam, divergem };
}

export function textoConsolidacao({ concordam, divergem }) {
  const linhas = [];
  if (divergem.length) {
    linhas.push('DIVERGÊNCIAS (RN-19): mostre ao dono as posições abaixo, cada uma com a fonte que o especialista citou, e pergunte como ele quer seguir. Não escolha um lado nem faça média.');
    for (const d of divergem) linhas.push(`- ${d.tema}: ${d.posicoes.map((p) => `${p.nome} diz ${p.valor}`).join('; ')}`);
  }
  if (concordam.length) {
    linhas.push('Concordam:');
    for (const c of concordam) linhas.push(`- ${c.tema}: ${c.valor} (${c.quem.join(', ')})`);
  }
  if (!linhas.length) linhas.push('Nenhum número em comum entre as respostas para comparar.');
  return linhas.join('\n');
}

// Texto da arquitetura para a instrução do PENN.
export function arquiteturaParaPrompt(disponiveis = null) {
  const tem = (g) => !disponiveis || disponiveis.includes(g);
  const blocos = BLOCOS.map((b) => {
    const itens = b.itens
      .map((i) => (i.tipo === 'agente' ? `${i.codigo ? `${i.codigo} ` : ''}${i.label} (${i.papel})${tem(i.gestor) ? '' : ' [não liberado nesta empresa]'}` : `${i.label} (${i.papel}, módulo do sistema)`))
      .join('; ');
    const comp = COMPLEMENTARES.filter((c) => c.bloco === b.id && tem(c.gestor)).map((c) => c.label);
    return `- ${b.label}: ${itens}${comp.length ? `; também: ${comp.join(', ')}` : ''}`;
  });
  return blocos.join('\n');
}
