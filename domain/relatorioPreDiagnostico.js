// Relatório do cliente do pré-diagnóstico (6 páginas), no modelo do PDF da EC11 (handover de 26/12/2026):
// 1 capa com 8 indicadores · 2 leitura executiva · 3 diagnóstico (Frente | O que você declarou | Custa hoje e Teria de
// mudar) · 4 o achado e "O que muda o resultado" · 5 as quatro áreas do Penn App · 6 bônus de 7 dias e aceite.
// Determinístico (código testado, sem modelo): cada citação é a resposta do cliente, sem paráfrase; o texto em volta
// é fixo por área. Linha do diagnóstico só entra quando a resposta mostra a lacuna: o que funciona não vira problema.
import { semAcento } from './bancoCriticas.js';
import { AREAS, PERGUNTAS_AREA, AREAS_PENN, PENN_APP_TEXTO, DEGUSTACAO, ACEITE, areaPorId, quantificada } from './preDiagnostico.js';

export const RODAPE = {
  lgpd: 'Documento Confidencial — Uso Restrito. Informações protegidas pela Lei nº 13.709/2018 (LGPD).',
  contato: 'ec11@ec11consultoria.com.br · (51) 99242-2707 · www.ec11consultoria.com.br',
  site: 'ec11consultoria.com.br',
};

// O que falta, por área (frase da capa quando não há achado e da leitura executiva).
const FALTA = {
  financeiro: 'Falta o número de quanto custa operar e quanto sobra.',
  comercial: 'Falta saber quantos orçamentos viram venda e quem retoma o que parou.',
  marketing: 'Falta saber o que se publica, com que frequência e o que isso traz.',
  estrategia: 'Falta a direção escrita: mercado, concorrentes com preço e meta de 12 meses.',
};
// Por que pesa (segundo parágrafo do achado).
const EXPLICA = {
  financeiro: 'O contador fecha o mês que passou. Ele não diz quanto você precisa faturar para não ter prejuízo. Sem esse número, não se sabe quanto dinheiro falta.',
  comercial: 'Venda que depende de memória perde o cliente que não volta sozinho. Sem saber quantos orçamentos viram venda, não se vê onde o cliente para.',
  marketing: 'Quem não aparece com rotina é esquecido na região. Sem medir o que cada canal traz, não se sabe onde vale investir.',
  estrategia: 'Sem o tamanho do mercado e o preço dos concorrentes, a direção fica no chute. Sem meta de 12 meses, não se sabe se o ano foi bom.',
};
// "O que muda o resultado": o que muda, sem prometer número, ganho ou prazo.
const MUDA = {
  financeiro: 'É saber quanto custa operar e quanto vai entrar nos próximos 90 dias.',
  comercial: 'É cada contato com próximo passo e a retomada do orçamento parado.',
  marketing: 'É aparecer com rotina e saber o que cada canal traz.',
  estrategia: 'É a direção escrita, com mercado, concorrentes e meta de 12 meses.',
};
// Bônus: pelo ganho da área, nunca pela ferramenta.
const BONUS = {
  financeiro: ['organizar o controle do dinheiro', 'o mês fechado, o caixa à vista e quanto vender para não ter prejuízo'],
  comercial: ['organizar a entrada de cliente', 'cada contato com próximo passo, a retomada e quantos orçamentos viram venda'],
  marketing: ['organizar a presença', 'o que se publica, com que frequência, o que o concorrente faz e o que isso traz'],
  estrategia: ['organizar a direção', 'mercado com fonte, concorrentes com preço, meta de 12 meses e o que justifica o seu preço'],
};
const MOMENTOS = {
  financeiro: [
    'Acesso liberado. Todo lançamento e todo compromisso entram com data e valor.',
    'Uso livre: a projeção dos próximos 90 dias montada e revisada uma vez no meio da semana.',
    'Conversa de leitura: o primeiro mês com as despesas separadas por tipo e o ponto de equilíbrio calculado. A decisão de continuar é sua.',
  ],
  comercial: [
    'Acesso liberado. Cada contato aberto entra no quadro com nome e próximo passo.',
    'Uso livre: as propostas paradas retomadas e a meta de contato da semana acompanhada.',
    'Conversa de leitura: quantos orçamentos viraram venda e onde o contato parou. A decisão de continuar é sua.',
  ],
  marketing: [
    'Acesso liberado. O que existe hoje (site, Instagram, Google) entra no painel.',
    'Uso livre: a pauta da semana montada e o concorrente direto acompanhado.',
    'Conversa de leitura: o que foi publicado, com que frequência e o que trouxe. A decisão de continuar é sua.',
  ],
  estrategia: [
    'Acesso liberado. Os concorrentes diretos entram com preço e fonte.',
    'Uso livre: o tamanho do mercado com fonte e a meta de 12 meses escrita.',
    'Conversa de leitura: a direção no papel e o que justifica o seu preço. A decisão de continuar é sua.',
  ],
};

// Lacuna na resposta: negação, "só", "no olho", estimativa, dependência. Cada pergunta soma palavras próprias.
const LACUNA = /\b(nao|nunca|nenhum|nenhuma|nada|sem|so|apenas|somente|olho|chute|estimad\w*|achismo|memoria|cabeca|depende|ninguem|as vezes|mais ou menos|acho|talvez|quando da)\b/;
const l = (frente, tile, custa, mudar, extra) => ({ frente, tile, custa, mudar, extra });
const FRENTES = {
  financeiro: [
    l('Controle do dinheiro', 'Controle', 'o número do mês depende de quem lança e de quando lança.', 'todo lançamento entrando com data e valor.', /planilha|caderno|extrato|excel/),
    l('Caixa', 'Caixa', 'só se vê o agora, não os próximos 90 dias.', 'quanto entra e sai nas próximas semanas.', /saldo/),
    l('Fechamento do mês', 'Fechamento', 'o mês só é conhecido depois que ele fecha.', 'o mês na mão durante o mês, com as despesas por tipo.', /contador|dia 30|fim do mes|final do mes/),
    l('Quanto custa operar', 'Ponto de equilíbrio', 'não se sabe quanto faturar para não ter prejuízo.', 'o número do ponto de equilíbrio calculado.'),
    l('Preço e custo', 'Preço e custo', 'a venda pode estar deixando prejuízo e ninguém vê.', 'custo e preço de cada item.', /concorrente|mercado|estima/),
  ],
  comercial: [
    l('Controle dos clientes', 'Controle', 'o histórico de cada cliente fica na cabeça de alguém.', 'cada contato registrado num lugar só.', /whatsapp|caderno|planilha/),
    l('Cliente novo', 'Clientes novos', 'não se sabe de onde vem o cliente nem quantos entram.', 'o número de clientes novos e a origem de cada um.'),
    l('Busca de cliente', 'Meta de contato', 'a entrada de cliente depende da sorte da semana.', 'uma meta semanal de contato com cliente novo.', /indicacao/),
    l('Registro e prazo', 'Registro', 'contato sem próximo passo esfria e se perde.', 'nome, próximo passo e prazo em cada contato.', /perde/),
    l('Orçamento em venda', 'Orçamento em venda', 'proposta parada some sem ninguém retomar.', 'quantos orçamentos viram venda e a retomada dos parados.', /desaparece|some/),
  ],
  marketing: [
    l('Presença', 'Presença', 'a empresa aparece quando alguém lembra de postar.', 'quem cuida de cada canal, com rotina.'),
    l('Quem entrega', 'Agência', 'paga-se pela entrega sem conferir o que voltou.', 'o que foi entregue, conferido todo mês.'),
    l('Concorrente e canais', 'Concorrente', 'não se sabe quanto custa trazer cada cliente.', 'o canal de cada cliente e o que o concorrente faz.'),
    l('Calendário', 'Calendário', 'publicar quando dá deixa semanas sem aparecer.', 'pauta com frequência definida.'),
    l('O que se mede', 'O que mede', 'não se sabe o que traz resultado e o que não traz.', 'o que cada publicação trouxe e a resposta a avaliações.'),
  ],
  estrategia: [
    l('Tamanho do mercado', 'Mercado', 'não se sabe até onde a empresa pode crescer.', 'quantos clientes existem na região, com fonte.'),
    l('Concorrentes', 'Concorrentes', 'o preço é decidido sem saber quanto cobram os outros.', 'os 3 concorrentes diretos com preço.'),
    l('Meta de 12 meses', 'Meta de 12 meses', 'sem meta escrita, não se sabe se o ano foi bom.', 'a meta de 12 meses em número e em %.'),
    l('O que o cliente valoriza', 'Atributos', 'investe-se no que o cliente pode não valorizar.', 'os 3 atributos que o cliente mais valoriza.'),
    l('Preço e diferença', 'Preço', 'a diferença de preço não tem explicação para o cliente.', 'o que justifica o seu preço, por escrito.'),
  ],
};
export const temLacuna = (texto, extra) => {
  const t = semAcento(String(texto || '')).toLowerCase();
  if (!t) return false;
  return LACUNA.test(t) || Boolean(extra && extra.test(t));
};

const dataBR = (d) => {
  const x = d ? new Date(d) : new Date();
  return x.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
};
// Citação literal; só tira o ponto final para caber entre aspas.
const cita = (t) => `«${String(t || '').trim().replace(/[.;]+$/, '')}»`;
// Valor curto para o indicador da capa: a primeira frase da resposta.
const curta = (t, max = 32) => {
  const s = String(t || '').trim().split(/(?<=[.;!?])\s|\s—\s|\n/)[0].replace(/[.;]+$/, '');
  return s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, '')}…` : s;
};

// Tempo de operação e equipe a partir de "6 anos e 14 funcionários".
export function operacaoEquipe(texto) {
  const t = semAcento(String(texto || '')).toLowerCase();
  const tempo = t.match(/(\d+[.,]?\d*)\s*(anos?|mes(es)?)\b/);
  const pessoas = t.match(/(\d+)\s*(funcionari\w*|colaborador\w*|pessoas?)/);
  const sozinho = /sozinh|so eu|eu mesmo|\b0\s*funcion|nenhum funcion|sem funcion/.test(t);
  const operacao = tempo ? `${tempo[1]} ${/^mes/.test(tempo[2]) ? (tempo[1] === '1' ? 'mês' : 'meses') : tempo[1] === '1' ? 'ano' : 'anos'}` : '';
  const n = pessoas ? Number(pessoas[1]) : null;
  const equipe = sozinho || n === 0 ? 'você, sozinho' : n ? `${n} ${n === 1 ? 'funcionário' : 'funcionários'}` : '';
  const anos = tempo ? (/^mes/.test(tempo[2]) ? Number(tempo[1].replace(',', '.')) / 12 : Number(tempo[1].replace(',', '.'))) : null;
  return { operacao, equipe, anos, bruto: String(texto || '').trim() };
}

const artigo = (id) => (id === 'estrategia' ? 'o Planejamento Estratégico' : `o ${areaPorId(id).nome}`);
const ordinal = (n) => `${n}ª`;

// respostas: as lidas por lerRespostas (com os complementos); res: o resultado do motor; ctx: { empresa, nome, coletaEm,
// whatsapp } (whatsapp = link de aceite).
export function relatorioCliente(respostas, res, ctx = {}) {
  const trava = res.area || respostas.areaId || 'financeiro';
  const areaTrava = areaPorId(trava);
  const empresa = String(ctx.empresa || 'Sua empresa').trim();
  const oe = operacaoEquipe(respostas.tempoFuncionarios);
  const achado = res.pontos.find((p) => p.achado) || null;
  const dor = respostas.dor || null;

  // As frentes: o bloco respondido e cada complemento; só entra a resposta que mostra lacuna.
  const blocos = [[respostas.areaId, respostas]];
  for (const [id, lista] of Object.entries(respostas.complementos || {})) for (const c of lista || []) blocos.push([id, c, c.respondente]);
  const lacunas = [];
  const funciona = [];
  for (const [areaId, fonte, quem] of blocos) {
    (FRENTES[areaId] || []).forEach((f, i) => {
      const resp = fonte[PERGUNTAS_AREA[areaId][i].id];
      if (!resp) return;
      const item = { area: areaId, frente: f.frente, declarou: cita(resp), custa: f.custa, mudar: f.mudar, quem: quem || null };
      item.forte = LACUNA.test(semAcento(String(resp)).toLowerCase());
      (temLacuna(resp, f.extra) ? lacunas : funciona).push(item);
    });
  }
  // A área que trava vem primeiro no diagnóstico.
  lacunas.sort((a, b) => (b.area === trava) - (a.area === trava));
  // No achado, primeiro as respostas que são negação clara ("Não", "Não sei", "Só o saldo").
  const fortes = [...lacunas].sort((a, b) => (b.area === trava) - (a.area === trava) || b.forte - a.forte);
  for (const x of [...lacunas, ...funciona]) delete x.forte;

  // Capa: 8 indicadores (4 da empresa e 4 do bloco respondido).
  const bloco = FRENTES[respostas.areaId] || [];
  const tiles = [
    ['Operação', oe.operacao || curta(oe.bruto, 24)],
    ['Equipe', oe.equipe || '—'],
    ['Faturamento', respostas.faturamento ? `${respostas.faturamento.replace(/^Até/, 'até').replace(/^Acima/, 'acima')} por mês` : '—'],
    ['Onde trava', areaTrava?.nome || '—'],
    ...bloco.slice(0, 4).map((f, i) => [f.tile, curta(respostas[PERGUNTAS_AREA[respostas.areaId][i].id], 28) || '—']),
  ];
  const complementos = res.complementos || [];
  const ultimo = complementos[complementos.length - 1];
  const versao = res.relatorio || 1;
  const subtitulo = [respostas.ramo, `coleta em ${dataBR(ctx.coletaEm)}`, ultimo ? `complemento ${areaPorId(ultimo.area)?.nome} em ${dataBR(ultimo.em)}` : ''].filter(Boolean).join(' · ');
  const manchete = achado ? achado.critica.replace(/\.?$/, '.') : FALTA[trava];

  // Leitura executiva: primeiro a empresa (sem "mas"), depois o ponto.
  const p1 = [
    `A ${empresa} tem ${oe.operacao || oe.bruto || 'a sua história'}.`,
    oe.equipe === 'você, sozinho' ? 'Você está tocando sozinho.' : oe.equipe ? `São ${oe.equipe} com você.` : '',
    respostas.descricao ? `Nas suas palavras: ${cita(respostas.descricao)}.` : '',
    dor ? `Você mesmo marcou a urgência em ${dor} de 5.` : '',
    funciona.length ? `O que já está de pé: ${funciona.slice(0, 2).map((f) => `${f.frente.toLowerCase()}, ${f.declarou}`).join('; ')}.` : '',
    oe.anos !== null && oe.anos >= 10 ? 'Quem chegou até aqui sabe fazer o negócio andar.' : oe.anos !== null && oe.anos < 1 ? 'Nesse começo, o que existe é vontade e pressa.' : '',
  ].filter(Boolean).join(' ');
  const p2 = [
    `Agora o ponto. Você disse a dor com essas palavras: ${cita(respostas.f1)}.`,
    quantificada(respostas.f2) ? `Nos últimos 12 meses, o custo foi este: ${cita(respostas.f2)}.` : '',
    /\d/.test(respostas.f3 || '') ? `E consome: ${cita(respostas.f3)}.` : '',
    lacunas.length ? `Hoje, ${lacunas.slice(0, 3).map((x) => `${x.frente.toLowerCase()}: ${x.declarou}`).join('; ')}.` : '',
    FALTA[trava],
  ].filter(Boolean).join(' ');

  // Diagnóstico: a maior dor e as frentes com lacuna (de 4 a 6 linhas quando houver).
  const linhaDor = {
    frente: 'A maior dor',
    declarou: cita(respostas.f1),
    custa: quantificada(respostas.f2) ? `${cita(respostas.f2)}, nos últimos 12 meses, nas suas palavras.` : 'o tempo e o dinheiro que isso leva não aparecem em lugar nenhum.',
    mudar: FALTA[trava].replace(/^Falta /, ''),
  };
  const linhas = [linhaDor, ...lacunas].slice(0, 6);

  // O achado: título em frase e dois parágrafos; a fala do cliente entre aspas.
  const a1 = [
    `Você declarou a dor assim: ${cita(respostas.f1)}.`,
    dor ? `E marcou a urgência em ${dor} de 5.` : '',
    achado && achado.ancora.pergunta !== 'f1' ? `Sobre ${achado.ancora.sobre}, você disse: ${cita(achado.ancora.trecho)}.` : '',
    fortes.length ? `Suas respostas foram: ${fortes.slice(0, 3).map((x) => `${x.frente.toLowerCase()} ${x.declarou}`).join(', ')}.` : '',
  ].filter(Boolean).join(' ');
  const a2 = [
    `A ${empresa} tem ${oe.operacao || oe.bruto || 'a sua história'}.`,
    oe.anos !== null && oe.anos < 1 ? 'Nessa fase é normal o controle ser simples.' : '',
    EXPLICA[trava],
  ].filter(Boolean).join(' ');
  const oQueMuda = res.faltaUmPasso ? '' : `O que muda o resultado não é mais esforço. ${MUDA[trava]} É isso que a área ${areaTrava.nome} do Penn App coloca de pé, com um Gerente de IA atuando ${trava === 'estrategia' ? 'junto com o dono' : `junto com o responsável do ${areaTrava.nome}`}. Os sete dias de degustação existem para você ver o seu próprio número antes de decidir.`;

  const [ganho, organiza] = BONUS[trava];
  return {
    arquivo: `pre-diagnostico_${semAcento(empresa).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'empresa'}_${dataBR(ctx.coletaEm).replace(/\//g, '-')}_cliente`,
    capa: { kicker: 'Pré-diagnóstico empresarial', empresa, subtitulo, selo: versao > 1 && ultimo ? `${ordinal(versao)} versão — complemento ${areaPorId(ultimo.area)?.nome} incorporado` : '', manchete, tiles, preparadoPara: ctx.nome || '' },
    leitura: { nota: versao > 1 && ultimo ? `${ordinal(versao)} versão — o primeiro relatório pediu o complemento ${areaPorId(ultimo.area)?.nome}; as respostas chegaram em ${dataBR(ultimo.em)} e estão aqui.` : '', paragrafos: [p1, p2] },
    diagnostico: { colunas: ['Frente', 'O que você declarou', 'O que isso custa hoje e o que teria de mudar'], linhas, nota: 'As citações reproduzem as palavras do respondente, exatamente como foram escritas.' },
    achado: { titulo: manchete, paragrafos: [a1, a2], oQueMuda },
    areas: {
      texto: PENN_APP_TEXTO,
      cards: AREAS_PENN.map((a) => ({ id: a.id, titulo: a.nome, texto: `${a.abre}: ${a.rotina} Ele opera: ${a.opera}`, trava: a.id === trava })),
      fecho: `A que trava o seu resultado hoje é ${artigo(trava)}.`,
      faltaUmPasso: res.faltaUmPasso ? { area: res.faltaUmPasso.area, nome: areaPorId(res.faltaUmPasso.area)?.nome, texto: `Você respondeu o bloco de ${areaPorId(respostas.areaId)?.nome}, mas a dor que você declarou é de ${areaPorId(res.faltaUmPasso.area)?.nome}. Faltam as 5 perguntas de ${areaPorId(res.faltaUmPasso.area)?.nome} — 2 a 3 minutos.` } : null,
    },
    bonus: {
      kicker: DEGUSTACAO.kicker,
      titulo: DEGUSTACAO.titulo,
      texto: `Sete dias para ${ganho} e buscar mais resultado com mais eficiência. O que se organiza: ${organiza}. É uma degustação: você usa e decide depois. Não é projeto de implantação.`,
      momentos: ['Dia 1', 'Dias 2 a 5', 'Dia 7'].map((quando, i) => [quando, MOMENTOS[trava][i]]),
      naoE: 'Não há resultado prometido, número garantido nem garantia de retorno.',
      aceite: { ...ACEITE, link: ctx.whatsapp || '', numero: ctx.whatsapp ? formatarZap(ctx.whatsapp) : '' },
    },
    rodape: RODAPE,
  };
}

function formatarZap(link) {
  const d = (String(link).match(/wa\.me\/(\d+)/) || [])[1] || '';
  const n = d.replace(/^55/, '');
  return n.length >= 10 ? `(${n.slice(0, 2)}) ${n.slice(2, n.length - 4)}-${n.slice(-4)}` : '';
}

export { AREAS };
