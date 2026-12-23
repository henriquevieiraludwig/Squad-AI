// Ficha do pré-diagnóstico presencial (doc 07, seções 11 e 12): o consultor da EC11 preenche antes, durante e depois da
// visita. O virtual qualifica; o presencial aprofunda. Aqui só a estrutura e as regras, sem dado de cliente.
// Sem dependência de server/.

export const VERSAO = 'ficha-presencial-1';

export class FichaError extends Error {
  constructor(message, status = 400, faltas) {
    super(message);
    this.status = status;
    this.faltas = faltas;
  }
}

// Os sete momentos da visita, cada um com o que se registra. `max` limita o texto de cada campo.
export const MOMENTOS = [
  {
    id: 'antes',
    titulo: '1. Antes de sair',
    faz: 'Pesquisa ativa: site, redes da empresa e do entorno, avaliações, concorrentes próximos e a origem do lead.',
    campos: [
      { id: 'contato', label: 'Contato e cargo', max: 160 },
      { id: 'empresa', label: 'Empresa', max: 160 },
      { id: 'segmento', label: 'Segmento', max: 160 },
      { id: 'subsegmento', label: 'Subsegmento (o que vende, para quem)', max: 300 },
      { id: 'canais', label: 'Canais (WhatsApp, e-mail, redes)', max: 300 },
      { id: 'local', label: 'Local da visita', max: 300 },
      { id: 'origem', label: 'Origem do lead (quem indicou)', max: 300, dica: 'Importa mais do que parece: quem indica empresta reputação, e o diagnóstico tem de honrá-la.' },
      { id: 'entorno', label: 'Pesquisa do entorno e concorrentes próximos', max: 1500, longo: true },
      { id: 'publico', label: 'Público', max: 600, longo: true },
    ],
  },
  {
    id: 'chegada',
    titulo: '2. Chegada',
    faz: 'Apresentar-se, dizer por que está ali e quanto tempo vai levar. Nunca começar perguntando número.',
    campos: [{ id: 'contrato', label: 'O contrato de confiança, em uma frase (como foi dito)', max: 400 }],
  },
  {
    id: 'observacao',
    titulo: '3. Observação silenciosa',
    faz: 'Antes de perguntar, olhar: como o cliente é atendido, onde está o papel, onde está a fila, quem resolve o problema.',
    campos: [{ id: 'impressoes', label: 'Impressões que vão virar pergunta', max: 2000, longo: true }],
  },
  {
    id: 'spin',
    titulo: '4. SPIN ao vivo',
    faz: 'Situação, problema, implicação e necessidade, na ordem, aprofundando no que aparecer. Poucas linhas, com citação literal.',
    campos: [
      { id: 'situacao', label: 'S · Situação (quem atendeu, onde, contexto)', max: 1500, longo: true },
      { id: 'problema', label: 'P · Problema explícito, nas palavras do cliente (entre aspas)', max: 1500, longo: true },
      { id: 'implicacao', label: 'I · Implicação (o que o problema causa)', max: 1500, longo: true },
      { id: 'necessidade', label: 'N · Necessidade (o que muda quando resolver)', max: 1500, longo: true },
    ],
  },
  {
    id: 'discordancia',
    titulo: '5. A discordância',
    faz: 'Registrar onde o consultor discorda do cliente: é o achado de maior valor. O cliente pede uma solução; o problema pode ser outro.',
    campos: [
      { id: 'clienteAcha', label: 'O cliente acha que…', max: 800, longo: true },
      { id: 'consultorAvalia', label: 'O consultor avalia que…', max: 800, longo: true },
      { id: 'porque', label: 'Por quê (a evidência)', max: 1500, longo: true },
    ],
  },
  {
    id: 'fornecedor',
    titulo: '6. A informação do fornecedor',
    faz: 'Quando houver dúvida técnica, registrar quem informou, o que informou e quando.',
    lista: 'fornecedores',
  },
  {
    id: 'saida',
    titulo: '7. A saída',
    faz: 'Decidir entre proposta, apresentação, café ou recusa, e dizer ao cliente qual é o próximo passo e quando. Decide-se antes de sair.',
    campos: [
      { id: 'proximoPasso', label: 'Próximo passo combinado com o cliente', max: 600 },
      { id: 'quando', label: 'Quando (data)', max: 10, tipo: 'data' },
      { id: 'formato', label: 'Formato do material (documento, apresentação, página)', max: 120 },
    ],
  },
];

export const SAIDAS = { proposta: 'Proposta', apresentacao: 'Apresentação', cafe: 'Café', recusa: 'Recusa' };

// Os caminhos apresentados ao cliente: o consultor não impõe a sua visão nem obedece ao cliente. Mostra cada caminho
// com a vantagem e a desvantagem declaradas, inclusive a desvantagem do que ele mesmo recomenda.
export const MAX_OPCOES = 5;
export const MAX_FORNECEDORES = 10;

const limpa = (v, max) =>
  String(v ?? '')
    .replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ')
    .replace(/\r/g, '')
    .trim()
    .slice(0, max);
const DATA = /^\d{4}-\d{2}-\d{2}$/;

const CAMPOS = MOMENTOS.flatMap((m) => m.campos || []);

// Limpa a ficha inteira: só os campos conhecidos, com os limites. Nada fora da estrutura entra.
export function limparFicha(entrada = {}) {
  const f = {};
  for (const c of CAMPOS) {
    const v = limpa(entrada[c.id], c.max);
    f[c.id] = c.tipo === 'data' ? (DATA.test(v) ? v : '') : v;
  }
  f.saida = SAIDAS[entrada.saida] ? entrada.saida : '';
  f.fornecedores = (Array.isArray(entrada.fornecedores) ? entrada.fornecedores : [])
    .map((x) => ({ quem: limpa(x?.quem, 160), oque: limpa(x?.oque, 800), quando: DATA.test(String(x?.quando || '')) ? x.quando : '' }))
    .filter((x) => x.quem || x.oque)
    .slice(0, MAX_FORNECEDORES);
  f.opcoes = (Array.isArray(entrada.opcoes) ? entrada.opcoes : [])
    .map((x) => ({
      nome: limpa(x?.nome, 160),
      como: limpa(x?.como, 800),
      vantagem: limpa(x?.vantagem, 800),
      desvantagem: limpa(x?.desvantagem, 800),
      recomendada: x?.recomendada === true,
    }))
    .filter((x) => x.nome)
    .slice(0, MAX_OPCOES);
  if (f.opcoes.filter((x) => x.recomendada).length > 1) throw new FichaError('Marque no máximo uma opção como a recomendada pelo consultor.');
  return f;
}

// O que falta para fechar a ficha. A saída nunca fica vazia (pendência de saída esfria o diagnóstico) e a discordância é
// obrigatória (no presencial, ela é o produto). Se não houver discordância, o consultor diz isso com o porquê.
export function faltasParaFechar(f) {
  const faltas = [];
  if (!f.empresa) faltas.push('Empresa (1. Antes de sair)');
  if (!f.origem) faltas.push('Origem do lead (1. Antes de sair)');
  if (!f.problema) faltas.push('Problema explícito nas palavras do cliente (4. SPIN)');
  if (!f.implicacao) faltas.push('Implicação (4. SPIN)');
  if (!f.clienteAcha || !f.consultorAvalia || f.porque.length < 10) faltas.push('A discordância: o que o cliente acha, o que o consultor avalia e por quê (5)');
  for (const o of f.fornecedores) if (!o.quem || !o.oque || !o.quando) faltas.push('Cada informação de fornecedor com quem, o quê e quando (6)');
  for (const o of f.opcoes) if (!o.vantagem || !o.desvantagem) faltas.push(`A vantagem e a desvantagem declaradas da opção "${o.nome}"`);
  if (!f.saida) faltas.push('O formato de saída: proposta, apresentação, café ou recusa (7)');
  if (f.saida && f.saida !== 'recusa' && (!f.proximoPasso || !f.quando)) faltas.push('O próximo passo e quando (7)');
  return [...new Set(faltas)];
}

export function exigirFechavel(f) {
  const faltas = faltasParaFechar(f);
  if (faltas.length) throw new FichaError(`Antes de fechar a ficha, falta: ${faltas.join('; ')}.`, 409, faltas);
}

// A ficha em texto (markdown), com a discordância em destaque e a declaração de sigilo.
export function fichaEmTexto(f, { consultor = '', data = '' } = {}) {
  const linha = (l, v) => (v ? `- **${l}:** ${v}` : null);
  const partes = [`# Ficha do pré-diagnóstico presencial · ${f.empresa || 'Empresa'}`, [consultor && `Consultor: ${consultor}`, data && `Data: ${data}`].filter(Boolean).join(' · ')];
  for (const m of MOMENTOS) {
    if (m.lista === 'fornecedores') {
      if (f.fornecedores.length) partes.push(`## ${m.titulo}`, f.fornecedores.map((x) => `- ${x.quando} · ${x.quem}: ${x.oque}`).join('\n'));
      continue;
    }
    const linhas = m.campos.map((c) => linha(c.label, f[c.id])).filter(Boolean);
    if (m.id === 'saida' && f.saida) linhas.unshift(linha('Saída', SAIDAS[f.saida]));
    if (linhas.length) partes.push(`## ${m.titulo}`, linhas.join('\n'));
    if (m.id === 'discordancia' && f.opcoes.length) {
      partes.push(
        '## Os caminhos apresentados ao cliente',
        f.opcoes
          .map((o) => `### ${o.nome}${o.recomendada ? ' (recomendada pelo consultor)' : ''}\n${o.como}\n\n- **Vantagem:** ${o.vantagem}\n- **Desvantagem:** ${o.desvantagem}`)
          .join('\n\n'),
      );
    }
  }
  partes.push(
    '---\nDocumento confidencial, de uso restrito da EC11 e da empresa visitada. Pode conter dados pessoais, tratados conforme a LGPD (Lei 13.709/2018), só para este pré-diagnóstico.',
  );
  return partes.filter(Boolean).join('\n\n');
}
