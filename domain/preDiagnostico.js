// Pré-diagnóstico do método EC11: 7 perguntas no arco SPIN e 3 pontos cegos tirados do Banco de Críticas.
// O motor é determinístico (código testado, sem modelo): cada ponto cego tem âncora numa resposta do cliente,
// e ponto cego sem âncora não sai. No fim, a pessoa escolhe entre o PENN (guia) e o Diagnóstico Consultivo
// (dor e solução); o motor só recomenda um dos dois, com a frase-âncora "você disse que…".
import { semAcento, raizes, palavrasDaCritica } from './bancoCriticas.js';

export const VERSAO = 'pre-diagnostico-2';
// Áreas do MVP: o motor dá preferência a elas no empate.
export const AREAS_MVP = ['financeiro', 'comercial', 'marketing'];

export const FUNCIONARIOS = ['Só eu', '2 a 9', '10 a 49', '50 a 99', '100 ou mais'];
export const FATURAMENTO = ['Até R$ 360 mil por ano', 'De R$ 360 mil a R$ 4,8 milhões', 'De R$ 4,8 a R$ 30 milhões', 'Acima de R$ 30 milhões', 'Prefiro não dizer'];
export const CONTROLE = ['ERP implantado e usado', 'ERP comprado, mas pouco usado', 'Planilhas', 'Controles manuais (caderno, papel)', 'Só o contador'];
export const GESTAO = ['Só eu', 'Eu com alguém da equipe', 'Ninguém de fato'];

export const PERGUNTAS = [
  { id: 'p1', etapa: 'Situação', titulo: 'Sua empresa', texto: 'Qual é o setor da empresa e o porte dela hoje?', campos: ['setor', 'funcionarios', 'faturamento'] },
  { id: 'p2', etapa: 'Situação', titulo: 'Os números', texto: 'Como você controla hoje os números da empresa: faturamento, custos, margem?', opcoes: CONTROLE },
  { id: 'p3', etapa: 'Problema', titulo: 'As dores', texto: 'Quais são as 2 ou 3 maiores dores da empresa hoje? Nas suas palavras.', livre: true, min: 15 },
  { id: 'p4', etapa: 'Implicação', titulo: 'O custo', texto: 'Quanto essa dor custa por mês, aproximadamente, em dinheiro, tempo ou oportunidades perdidas?', livre: true },
  { id: 'p5', etapa: 'Implicação', titulo: 'Se nada mudar', texto: 'Se nada mudar nos próximos 12 meses, o que acontece?', livre: true },
  { id: 'p6', etapa: 'Necessidade', titulo: 'Se resolver', texto: 'Se essa dor fosse resolvida, o que mudaria para você e para a empresa?', livre: true },
  { id: 'p7', etapa: 'Qualificação', titulo: 'Quem cuida', texto: 'Hoje, quem cuida da gestão no dia a dia?', opcoes: GESTAO },
];

const MAX_TEXTO = 1500;
const limpa = (v, max = MAX_TEXTO) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max);

export class PreDiagnosticoError extends Error {
  constructor(message, fields) {
    super(message);
    this.status = 400;
    this.fields = fields;
  }
}

// Valida e limpa as respostas. Opções fora da lista não passam.
export function lerRespostas(r = {}) {
  const x = {
    setor: limpa(r.setor, 120),
    funcionarios: FUNCIONARIOS.includes(r.funcionarios) ? r.funcionarios : '',
    faturamento: FATURAMENTO.includes(r.faturamento) ? r.faturamento : '',
    p2: CONTROLE.includes(r.p2) ? r.p2 : '',
    p3: limpa(r.p3),
    p4: limpa(r.p4),
    p5: limpa(r.p5),
    p6: limpa(r.p6),
    p7: GESTAO.includes(r.p7) ? r.p7 : '',
  };
  const fields = {};
  if (!x.setor) fields.setor = 'Diga o setor, como "restaurante" ou "loja de roupas".';
  if (!x.funcionarios) fields.funcionarios = 'Escolha quantas pessoas trabalham na empresa.';
  if (!x.p2) fields.p2 = 'Escolha como os números são controlados hoje.';
  if (x.p3.length < 15) fields.p3 = 'Conte as dores com um pouco mais de detalhe.';
  if (!x.p7) fields.p7 = 'Escolha quem cuida da gestão.';
  if (Object.keys(fields).length) throw new PreDiagnosticoError('Faltam respostas.', fields);
  return x;
}

// Dor quantificada: valor, número com unidade ou proporção.
export const quantificada = (t) => /r\$\s*\d|\d+\s*(mil|k\b|reais|%|por cento|hora|horas|h\b|dias?|clientes?|pedidos?|vendas?)|\d{3,}/i.test(String(t || ''));

const FONTES = [
  ['p3', 'as dores'],
  ['p4', 'o custo da dor'],
  ['p5', 'o que acontece se nada mudar'],
  ['p6', 'o que mudaria'],
  ['p2', 'o controle dos números'],
  ['setor', 'o setor'],
];

// Trecho da resposta em volta da palavra (para a âncora), sem cortar no meio da palavra.
const mesmoTamanho = (t) => String(t).toLowerCase().normalize('NFC').replace(/[áàâãä]/g, 'a').replace(/[éèêë]/g, 'e').replace(/[íìîï]/g, 'i').replace(/[óòôõö]/g, 'o').replace(/[úùûü]/g, 'u').replace(/ç/g, 'c');
export function trecho(texto, raiz) {
  texto = String(texto).normalize('NFC');
  const base = mesmoTamanho(texto);
  const i = base.search(new RegExp(`\\b${raiz}`));
  if (i < 0) return '';
  const ini = Math.max(0, base.lastIndexOf(' ', Math.max(0, i - 50)) + 1);
  let fim = base.indexOf(' ', Math.min(texto.length, i + 70));
  if (fim < 0) fim = texto.length;
  return `${ini > 0 ? '…' : ''}${texto.slice(ini, fim).trim()}${fim < texto.length ? '…' : ''}`;
}

const setorChave = (s) => semAcento(s).split(/[ /]/)[0];
const ehMvp = (c) => AREAS_MVP.some((a) => setorChave(c.setor).startsWith(a.slice(0, 5)));

// Os 3 pontos cegos: pontuação pelas palavras da crítica encontradas nas respostas (fortes x3), com âncora.
export function pontosCegos(respostas, criticas = [], { max = 3 } = {}) {
  const porFonte = FONTES.map(([id, nome]) => ({ id, nome, texto: String(respostas[id] || ''), raizes: new Set(raizes(respostas[id])) }));
  const dorQuant = quantificada(respostas.p4) || quantificada(respostas.p3);
  const candidatos = [];
  for (const c of criticas) {
    if (c.ativa === false) continue;
    const { fortes, fracas } = palavrasDaCritica(c);
    let pontos = 0;
    let ancora = null;
    const distintas = new Set();
    let fortesAchadas = 0;
    for (const f of porFonte) {
      const pesoFonte = f.id === 'p3' ? 2 : 1;
      const achouF = fortes.filter((w) => f.raizes.has(w));
      const achouW = fracas.filter((w) => f.raizes.has(w));
      pontos += (achouF.length * 3 + achouW.length) * pesoFonte;
      fortesAchadas += achouF.length;
      for (const w of [...achouF, ...achouW]) distintas.add(w);
      const raiz = achouF[0] || achouW[0];
      if (raiz && !ancora) ancora = { pergunta: f.id, sobre: f.nome, trecho: trecho(f.texto, raiz) || f.texto.slice(0, 120), palavra: raiz };
    }
    // Âncora obrigatória: uma palavra-chave escrita pela EC11 ou duas palavras diferentes da crítica nas respostas.
    if (!ancora || (fortesAchadas === 0 && distintas.size < 2)) continue;
    if (ehMvp(c)) pontos += 0.5;
    const naDor = ['p3', 'p4', 'p5', 'p6'].includes(ancora.pergunta);
    const gravidade = naDor && dorQuant && c.estrutural ? 'alta' : naDor ? 'media' : 'baixa';
    candidatos.push({ c, pontos, ancora, gravidade });
  }
  const ordem = { alta: 0, media: 1, baixa: 2 };
  candidatos.sort((a, b) => ordem[a.gravidade] - ordem[b.gravidade] || b.pontos - a.pontos || a.c.codigo.localeCompare(b.c.codigo));
  // Primeiro um ponto cego por setor (para ver a empresa por mais de um ângulo); depois completa até 3.
  // Nunca dois do mesmo assunto, para não repetir a mesma dor com outro nome.
  const escolhidos = [];
  const assuntos = new Set();
  for (const umPorSetor of [true, false]) {
    for (const k of candidatos) {
      if (escolhidos.length >= max) break;
      const chave = `${setorChave(k.c.setor)}|${semAcento(k.c.assunto)}`;
      if (escolhidos.includes(k) || assuntos.has(chave)) continue;
      if (umPorSetor && escolhidos.some((e) => setorChave(e.c.setor) === setorChave(k.c.setor))) continue;
      assuntos.add(chave);
      escolhidos.push(k);
    }
  }
  escolhidos.sort((a, b) => ordem[a.gravidade] - ordem[b.gravidade] || b.pontos - a.pontos);
  const saida = [];
  for (const k of escolhidos) {
    saida.push({
      codigo: k.c.codigo,
      setor: k.c.setor,
      assunto: k.c.assunto,
      critica: k.c.critica,
      gravidade: k.gravidade,
      estrutural: Boolean(k.c.estrutural),
      ancora: k.ancora,
      // Para quem conduz: a próxima pergunta (implicação) e o que a solução traz.
      proximaPergunta: primeiraLinha(k.c.perguntasImplicacao),
      beneficio: primeiraLinha(k.c.beneficios),
      metrica: primeiraLinha(k.c.metricas),
    });
  }
  return saida;
}

export function primeiraLinha(t) {
  const l = String(t || '')
    .split(/\n|(?<=[.?!])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ])/)
    .map((s) => s.replace(/^[-•\d.)\s]+/, '').trim())
    .find(Boolean);
  return l ? l.slice(0, 240) : '';
}

// Urgência (doc 07, perguntas 4 e 5): a dor tem custo dito em número, ou o dono vê consequência se nada mudar.
const SEM_URGENCIA = /^(nada|nao sei|nao muda|continua (igual|assim|do mesmo jeito)|fica (igual|como esta)|segue (igual|assim)|tudo igual|vai indo|nenhum)/;
const CONSEQUENCIA = /fech|quebr|fal[eêi]|perd|pior|demit|divid|emprest|juros|aperta|sufoc|nao (aguent|sobreviv|pag)|sem caixa|vender a empresa|cair|caia|estagn|parar|cansa|esgot|saude|famil/;
export function urgente(respostas) {
  if (quantificada(respostas.p4)) return true;
  const p5 = semAcento(respostas.p5);
  if (!p5 || SEM_URGENCIA.test(p5)) return false;
  return CONSEQUENCIA.test(p5);
}

// Dor de dado ou controle: o ponto cego é estrutural (dados, margem, caixa) ou o dono fala disso nas dores.
const DOR_DE_DADO = /margem|lucro|custo|caixa|numero|controle|planilha|relatorio|sistema|erp|estoque|preco|fluxo/;
const ERP_EM_USO = 'ERP implantado e usado';

// Roteamento da oferta (doc 07, seção 7). No máximo uma oferta, sempre ancorada nas palavras do lead.
//   sem clareza da dor                 -> Diagnóstico Consultivo
//   dor, mas sem urgência              -> conversa de 30 minutos (apresentação ou café): aprofundar, nada se vende
//   dor de dado SEM ERP em uso         -> o ERP primeiro, o trilho (conduzido pela EC11 numa conversa)
//   dor de dado COM ERP em uso         -> assinatura do app (PENN)
//   dor ampla, empresa estabelecida    -> Diagnóstico Consultivo
//   dor específica de uma área         -> assinatura do app, com o gerente da área
export function recomendar(respostas, pontos) {
  const porte = FUNCIONARIOS.indexOf(respostas.funcionarios);
  const setores = new Set(pontos.map((p) => setorChave(p.setor)));
  const dor = pontos[0]?.ancora?.trecho || String(respostas.p3 || '').slice(0, 140);
  const disse = `Você disse que "${dor}".`;
  const urg = urgente(respostas);
  const saida = (recomendado, rota, motivo) => ({ recomendado, rota, urgente: urg, motivo });
  if (pontos.length === 0)
    return saida('consultivo', 'sem_clareza', 'As respostas não apontaram uma dor clara. O Diagnóstico Consultivo é o método investigativo completo: ele vai achar a dor com você antes de propor qualquer solução.');
  if (!urg)
    return saida('conversa', 'sem_urgencia', `${disse} Dá para olhar isso com calma: em 30 minutos, presencial ou num café, a EC11 te mostra o método completo e escuta melhor a dor. Nada se vende nessa conversa.`);
  const dado = pontos.some((p) => p.estrutural) || DOR_DE_DADO.test(semAcento(respostas.p3));
  if (dado && respostas.p2 !== ERP_EM_USO)
    return saida('conversa', 'erp_primeiro', `${disse} Sem dado conectado, nada funciona: o primeiro passo é o ERP, o trilho de onde saem os números. Numa conversa de 30 minutos a EC11 mostra por onde começar.`);
  if (dado) return saida('penn', 'assinatura', `${disse} Seus números já estão no ERP; falta quem cobre. É exatamente o que o PENN faz: lê os números com fonte e cobra a rotina, passo a passo.`);
  if (setores.size >= 3 && porte >= 2)
    return saida('consultivo', 'dor_ampla', `${disse} As dores aparecem em várias áreas de uma empresa já estruturada: o Diagnóstico Consultivo é o método completo que investiga isso a fundo e mostra a ordem de atacar.`);
  const area = pontos[0]?.setor || 'sua área';
  return saida('penn', 'agente_area', `${disse} É exatamente o que o gerente de ${area} do PENN resolve, dentro da assinatura, junto com o guia passo a passo da gestão.`);
}

export function resultado(respostas, criticas) {
  const pontos = pontosCegos(respostas, criticas);
  return { versao: VERSAO, pontos, ...recomendar(respostas, pontos) };
}
