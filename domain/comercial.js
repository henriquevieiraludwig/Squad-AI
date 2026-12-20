// Gestor Comercial IA: regras de canal aplicadas pelo código (não pelo prompt). Funções puras, testadas.

export const JANELA_WHATSAPP_MS = 24 * 3600 * 1000;
// Folga de 5 minutos: perto do fim, a mensagem pode chegar à Meta depois que a janela fechou.
const FOLGA_MS = 5 * 60 * 1000;

// A janela de 24 horas abre com a última mensagem que o contato mandou.
export function janelaWhatsApp(ultimaEntrada, agora = new Date()) {
  if (!ultimaEntrada) return { aberta: false, fechaEm: null };
  const fecha = new Date(new Date(ultimaEntrada).getTime() + JANELA_WHATSAPP_MS);
  return { aberta: agora.getTime() < fecha.getTime() - FOLGA_MS, fechaEm: fecha.toISOString() };
}

const tirarAcentos = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Opt-out explícito, conservador: a mensagem inteira é um comando curto, ou contém um pedido claro de não receber.
// Na dúvida não marca: a pessoa da equipe vê e registra (e, na fase 4, o agente também sinaliza).
const COMANDOS = new Set(['parar', 'pare', 'sair', 'stop', 'cancelar', 'descadastrar', 'remover', 'unsubscribe', 'nao quero mais', 'para de mandar', 'pare de mandar']);
const PEDIDOS = [
  /\bnao (quero|desejo) (mais )?receber\b/,
  /\b(pare|parem|para|parar) de (me )?(mandar|enviar|chamar)\b/,
  /\b(me )?(tire|tirem|remova|removam|exclua|excluam) (da|de) (sua |vossa )?(lista|cadastro|contatos)\b/,
  /\bnao (me )?(mande|mandem|envie|enviem) mais\b/,
  /\bdescadastr/,
];
export function pedeOptOut(texto) {
  const t = tirarAcentos(String(texto || '').toLowerCase()).replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  if (COMANDOS.has(t)) return true;
  return PEDIDOS.some((r) => r.test(t));
}

// Texto que vem de fora: sem caracteres de controle nem invisíveis (usados para esconder instruções), limitado.
export function limparTextoEntrada(texto, max = 8000) {
  return String(texto ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

// E-mail em HTML vira texto. Trechos escondidos (display:none, visibility:hidden, fonte zero, cor igual ao fundo
// branco, opacity 0) saem do texto e são sinalizados: são a forma comum de esconder instruções para a IA.
const OCULTO = /(display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])|opacity\s*:\s*0(?![.\d])|color\s*:\s*(#fff(fff)?|white|rgba?\(\s*255\s*,\s*255\s*,\s*255)\b)/i;
export function htmlParaTexto(html, max = 8000) {
  let s = String(html ?? '');
  let oculto = false;
  s = s.replace(/<!--[\s\S]*?-->/g, () => {
    oculto = true;
    return ' ';
  });
  s = s.replace(/<(script|style|head|template|noscript)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  // Elementos com estilo de esconder: remove o elemento inteiro (com aninhamento simples do mesmo tipo).
  for (let i = 0; i < 20; i++) {
    const antes = s;
    s = s.replace(/<([a-z][a-z0-9]*)\b([^>]*)>((?:(?!<\1\b)[\s\S])*?)<\/\1\s*>/gi, (m, tag, attrs) => {
      if (OCULTO.test(attrs) || /\bhidden\b(?!\s*=\s*["']?false)/i.test(attrs.replace(/style\s*=\s*("[^"]*"|'[^']*')/gi, ''))) {
        oculto = true;
        return ' ';
      }
      return m;
    });
    if (s === antes) break;
  }
  s = s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => (Number(n) < 0x110000 ? String.fromCodePoint(Number(n)) : ' '))
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n');
  const limpo = limparTextoEntrada(s, max);
  if (limpo.length < Math.min(max, String(s).replace(/\s+/g, ' ').trim().length) - 50) oculto = true;
  return { texto: limpo, oculto };
}

// Corta a parte citada de respostas de e-mail ("Em ... escreveu:" e linhas com ">").
export function semCitacao(texto) {
  const linhas = String(texto || '').split('\n');
  const fim = linhas.findIndex((l) => /^(em .{3,120} escreveu:|on .{3,120} wrote:|-----\s*original message|de: .+@)/i.test(l.trim()));
  return (fim > 0 ? linhas.slice(0, fim) : linhas).filter((l) => !/^\s*>/.test(l)).join('\n').trim();
}

// Template configurado: nome no padrão da Meta e número exato de parâmetros.
export function conferirTemplate(templates, nome, parametros = []) {
  const t = (templates || []).find((x) => x.nome === nome);
  if (!t) return { ok: false, erro: 'Modelo de mensagem não cadastrado para esta empresa.' };
  if (t.status && t.status !== 'APPROVED') return { ok: false, erro: 'Este modelo ainda não foi aprovado pela Meta.' };
  const n = Number(t.variaveis || 0);
  if (!Array.isArray(parametros) || parametros.length !== n) return { ok: false, erro: `Este modelo pede ${n} variável(is).` };
  if (parametros.some((p) => typeof p !== 'string' || !p.trim() || p.length > 1000)) return { ok: false, erro: 'Preencha cada variável com até 1000 caracteres.' };
  return { ok: true, template: t };
}

// Templates aceitos na configuração.
export function limparTemplates(lista) {
  if (!Array.isArray(lista)) return [];
  return lista
    .filter((t) => t && /^[a-z0-9_]{1,512}$/.test(t.nome || ''))
    .slice(0, 50)
    .map((t) => ({
      nome: t.nome,
      idioma: /^[a-z]{2}(_[A-Z]{2})?$/.test(t.idioma || '') ? t.idioma : 'pt_BR',
      variaveis: Math.max(0, Math.min(10, Math.trunc(Number(t.variaveis) || 0))),
      descricao: String(t.descricao || '').slice(0, 200),
      status: ['APPROVED', 'PENDING', 'REJECTED'].includes(t.status) ? t.status : 'APPROVED',
    }));
}
