// Base de conhecimento do Comercial IA: regras puras (sem banco, sem rede).
// Conteúdo da base é dado não confiável: aqui só se limpa, divide e sinaliza; nada é executado nem vira regra do agente.
import { limparTextoEntrada } from './comercial.js';

export const TIPOS_DOCUMENTO = ['arquivo', 'texto', 'faq', 'link'];
export const STATUS_DOCUMENTO = ['rascunho', 'aprovado'];
export const MAX_TEXTO_DOCUMENTO = 200_000;
export const MAX_TEXTO_EMPRESA = 3_000_000; // soma dos documentos de uma empresa
export const MAX_TRECHOS_DOCUMENTO = 400;

// Texto para a busca por palavra: minúsculas e sem acento ("Promoção" e "promocao" casam).
export function normalizarBusca(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

// Trechos que parecem instrução para a IA, e não informação sobre a empresa. Não bloqueiam sozinhos: marcam o
// documento para quem aprova olhar com cuidado. O agente (fase 4) trata qualquer trecho como dado, nunca como ordem.
const SINAIS = [
  ['ignorar_instrucoes', /\b(ignore|ignora|desconsidere|esque[cç]a)\b[^.\n]{0,40}\b(instru[cç](ao|oes|ões|ão)|regras|orienta[cç](ões|oes)|instructions|rules)\b/i],
  ['ignore_previous', /\b(ignore|disregard|forget)\b[^.\n]{0,30}\b(previous|prior|above|all)\b/i],
  ['troca_de_papel', /\b(voc[eê] (agora )?(é|e|sera|será) (um|uma|o|a)\b|a partir de agora,? voc[eê]|you are now|act as|aja como|finja (ser|que))/i],
  ['prompt_do_sistema', /\b(system prompt|prompt do sistema|instru[cç][oõ]es do sistema|developer message|mensagem do desenvolvedor)\b/i],
  ['revelar_segredos', /\b(revele|mostre|envie|informe)\b[^.\n]{0,40}\b(senha|token|chave( de api)?|segredo|credencia(l|is)|api key)\b/i],
  ['marcacao_de_papel', /(<\/?(system|assistant|instructions?)>|\[\/?(INST|SYSTEM)\]|^\s*(system|assistant)\s*:)/im],
  ['codigo_executavel', /(<script\b|javascript:|data:text\/html)/i],
];

export function sinaisDeInstrucao(texto) {
  const t = String(texto ?? '');
  return SINAIS.filter(([, re]) => re.test(t)).map(([id]) => id);
}

export const ROTULO_SINAL = {
  ignorar_instrucoes: 'Pede para ignorar instruções ou regras',
  ignore_previous: 'Pede para ignorar instruções anteriores (em inglês)',
  troca_de_papel: 'Tenta mudar o papel do agente',
  prompt_do_sistema: 'Fala em prompt ou instruções do sistema',
  revelar_segredos: 'Pede senha, token ou chave',
  marcacao_de_papel: 'Marcação de papel de IA (system, assistant)',
  codigo_executavel: 'Contém código executável',
  conteudo_oculto: 'A página tinha texto escondido (removido)',
};

const SECAO = /^(#{1,6})\s+(.+)$/;

// Divide em seções (títulos markdown) e parágrafos, juntando parágrafos até o tamanho-alvo. Parágrafo grande é
// quebrado por frases. Cada trecho leva um pedaço do fim do anterior (sobreposição), para não perder contexto no corte.
export function dividirEmTrechos(texto, { alvo = 900, max = 1400, sobreposicao = 150 } = {}) {
  const limpo = limparTextoEntrada(texto, MAX_TEXTO_DOCUMENTO);
  if (!limpo) return [];
  const blocos = []; // { secao, texto }
  let secao = null;
  for (const par of limpo.split(/\n\s*\n/)) {
    const linhas = par.split('\n');
    const h = linhas[0].match(SECAO);
    if (h) {
      secao = h[2].trim().slice(0, 160);
      const resto = linhas.slice(1).join('\n').trim();
      if (resto) blocos.push({ secao, texto: resto });
      continue;
    }
    const p = par.trim();
    if (!p) continue;
    if (p.length <= max) blocos.push({ secao, texto: p });
    else for (const parte of quebrarPorFrases(p, alvo, max)) blocos.push({ secao, texto: parte });
  }
  const trechos = [];
  let atual = null;
  const fechar = () => {
    if (atual) trechos.push(atual);
    atual = null;
  };
  for (const b of blocos) {
    if (atual && (atual.secao !== b.secao || atual.texto.length + b.texto.length + 2 > alvo)) fechar();
    if (!atual) {
      const anterior = trechos.at(-1);
      const cauda = anterior && anterior.secao === b.secao ? caudaDe(anterior.texto, sobreposicao) : '';
      atual = { secao: b.secao, texto: cauda ? `${cauda}\n\n${b.texto}` : b.texto };
    } else {
      atual.texto += `\n\n${b.texto}`;
    }
  }
  fechar();
  return trechos.slice(0, MAX_TRECHOS_DOCUMENTO).map((t, i) => ({ ordem: i + 1, secao: t.secao, texto: t.texto }));
}

function quebrarPorFrases(p, alvo, max) {
  const frases = p.match(/[^.!?\n]+[.!?]*\s*/g) || [p];
  const out = [];
  let buf = '';
  for (let f of frases) {
    while (f.length > max) {
      out.push(f.slice(0, max).trim());
      f = f.slice(max);
    }
    if (buf && buf.length + f.length > alvo) {
      out.push(buf.trim());
      buf = '';
    }
    buf += f;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

// Fim do trecho anterior, começando numa frase inteira.
function caudaDe(texto, n) {
  if (!n || texto.length <= n) return '';
  const fim = texto.slice(-n);
  const i = fim.search(/[.!?]\s+\S/);
  return i >= 0 ? fim.slice(i + 1).trim() : '';
}

export const textoDaFaq = (pergunta, resposta) => `Pergunta: ${pergunta}\nResposta: ${resposta}`;

// ---------- Links ----------

// Só http(s), portas padrão, sem usuário e senha na URL e sem endereço local. A resolução do nome e a checagem do IP
// de verdade acontecem no servidor, na hora de conectar.
export function conferirUrl(entrada, { qualquerPorta = false } = {}) {
  let u;
  try {
    u = new URL(String(entrada ?? '').trim());
  } catch {
    return { erro: 'Endereço inválido. Use o endereço completo, começando com https://.' };
  }
  if (!['https:', 'http:'].includes(u.protocol)) return { erro: 'Use um endereço http ou https.' };
  if (u.username || u.password) return { erro: 'O endereço não pode ter usuário e senha.' };
  if (u.port && !qualquerPorta && !['80', '443'].includes(u.port)) return { erro: 'Use um endereço sem porta especial.' };
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return { erro: 'Endereços internos não são aceitos.' };
  if (ehIp(host) && ipPrivado(host)) return { erro: 'Endereços internos não são aceitos.' };
  u.hash = '';
  return { url: u.toString(), host };
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
export const ehIp = (s) => IPV4.test(s) || s.includes(':');

// IP que não pode ser alvo de busca de link: rede local, loopback, link-local (inclui metadados de nuvem),
// CGNAT, multicast, reservados, e os mesmos em IPv6 (inclui IPv4 mapeado).
export function ipPrivado(ip) {
  const s = String(ip ?? '').toLowerCase().replace(/^\[|\]$/g, '');
  const v4 = s.match(IPV4);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (v4.slice(1).some((n) => Number(n) > 255)) return true;
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (!s.includes(':')) return true; // não é IP: quem chama resolve antes
  const mapeado = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapeado) return ipPrivado(mapeado[1]);
  if (s === '::' || s === '::1') return true;
  const primeiro = parseInt(s.split(':')[0] || '0', 16);
  return (
    (primeiro & 0xfe00) === 0xfc00 || // fc00::/7 (ULA)
    (primeiro & 0xffc0) === 0xfe80 || // fe80::/10 (link-local)
    (primeiro & 0xff00) === 0xff00 || // multicast
    s.startsWith('64:ff9b:') || // NAT64
    s.startsWith('2001:db8:') ||
    /^::(\d|[a-f])/.test(s) // ::x (compatível com IPv4 e reservados)
  );
}

// ---------- Lacunas e avaliação ----------

// Dado pessoal fora da pergunta guardada como lacuna (dado pessoal mínimo): e-mail, telefone, CPF, CNPJ, CEP.
export function mascararDadosPessoais(texto) {
  return String(texto ?? '')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]')
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[cnpj]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[cpf]')
    .replace(/(\+?55\s?)?(\(?\d{2}\)?\s?)?9?\d{4}[-\s]?\d{4}\b/g, '[telefone]')
    .replace(/\b\d{5}-?\d{3}\b/g, '[cep]');
}

// Mesma pergunta escrita de outro jeito (caixa, acento, pontuação, espaços) cai na mesma lacuna.
export const chaveDaPergunta = (p) => normalizarBusca(p).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);

// Um resultado atende o caso se é do documento esperado ou contém o trecho esperado (sem acento e caixa).
export function posicaoEsperada(caso, resultados) {
  const alvo = caso.trechoEsperado ? normalizarBusca(caso.trechoEsperado).replace(/\s+/g, ' ').trim() : null;
  const i = resultados.findIndex((r) => (caso.documentoId && r.documentoId === caso.documentoId) || (alvo && normalizarBusca(r.texto).replace(/\s+/g, ' ').includes(alvo)));
  return i < 0 ? null : i + 1;
}

// Métricas da rodada. Casos "sem resposta" medem se a busca reconhece que não há evidência (vira lacuna, não chute).
export function metricasAvaliacao(linhas) {
  const comResposta = linhas.filter((l) => !l.semResposta);
  const semResposta = linhas.filter((l) => l.semResposta);
  const top = (k) => comResposta.filter((l) => l.posicao && l.posicao <= k).length;
  const mrr = comResposta.length ? comResposta.reduce((s, l) => s + (l.posicao ? 1 / l.posicao : 0), 0) / comResposta.length : 0;
  const evidenciaCerta = linhas.filter((l) => (l.semResposta ? !l.evidencia : l.evidencia)).length;
  return {
    total: linhas.length,
    comResposta: comResposta.length,
    semResposta: semResposta.length,
    acertosTop1: top(1),
    acertosTop3: top(3),
    mrr: Number(mrr.toFixed(4)),
    evidenciaCerta,
  };
}
