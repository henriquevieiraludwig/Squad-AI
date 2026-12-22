// Importação de skills a partir de um documento (texto do .docx): cada skill começa num título numerado
// "N. #Nome", em sequência (1, 2, 3…). O conteúdo é da EC11 e entra pelo estúdio, nunca pelo código.
// A sugestão de gerente é só um ponto de partida: o proprietário confirma cada uma antes de gravar.

export const DESTINOS = ['financeiro', 'comercial', 'marketing', 'todos', 'nao'];
const MAX_NOME = 60;
const MAX_DESC = 300;
const MAX_INSTR = 20000;

const semAcento = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

// Títulos em sequência: "1. #Nome", "2. #Nome"… Um "23. #…" no meio do texto não conta (fora da sequência).
export function separarSkills(texto) {
  const t = String(texto || '').replace(/\r/g, '');
  const re = /^[ \t]*(\d{1,2})\.[ \t]*#[ \t]*(.+)$/gm;
  const titulos = [];
  let esperado = 1;
  let m;
  while ((m = re.exec(t))) {
    if (Number(m[1]) !== esperado) continue;
    titulos.push({ inicio: m.index, fimTitulo: m.index + m[0].length, nome: m[2].trim() });
    esperado += 1;
  }
  return titulos.map((h, i) => {
    const corpo = t.slice(h.fimTitulo, i + 1 < titulos.length ? titulos[i + 1].inicio : t.length).trim();
    const nome = limparNome(h.nome);
    return {
      indice: i,
      nome,
      descricao: descricaoDe(nome, corpo),
      instrucoes: corpo.slice(0, MAX_INSTR),
      cortada: corpo.length > MAX_INSTR,
      tamanho: corpo.length,
      sugestao: sugerirDestino(nome),
    };
  }).filter((k) => k.nome.length >= 3 && k.instrucoes.length >= 20);
}

function limparNome(n) {
  return n
    .replace(/\(.*?\)/g, ' ')
    .replace(/[—–]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NOME)
    .trim();
}

// Descrição (quando o gerente deve usar a skill): o primeiro parágrafo de texto corrido depois dos títulos.
function descricaoDe(nome, corpo) {
  const par = corpo
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .find((p) => p.length >= 40 && !/^#/.test(p) && !/^[|+\-=_ ]+$/.test(p));
  const base = par || `Use quando o pedido for sobre ${nome}.`;
  return base.length > MAX_DESC ? `${base.slice(0, MAX_DESC - 1).replace(/\s+\S*$/, '')}…` : base;
}

// Sugestão pelo nome. O que não é de uma área (método, sistemas, rotina) vai para os três.
export function sugerirDestino(nome) {
  const n = semAcento(nome);
  if (/marketing|conteudo|blog|redes|campanha/.test(n)) return 'marketing';
  if (/financ|controlad|despes|dre|caixa|contab|custo/.test(n)) return 'financeiro';
  if (/crm|venda|comercial|relacionamento|cliente/.test(n)) return 'comercial';
  return 'todos';
}

// Gerentes de um destino.
export const gerentesDe = (destino) => (destino === 'todos' ? ['financeiro', 'comercial', 'marketing'] : DESTINOS.slice(0, 3).includes(destino) ? [destino] : []);
