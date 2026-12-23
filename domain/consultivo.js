// Diagnóstico Consultivo do método EC11: investiga a operação e apresenta cada dor com a solução.
// 7 etapas: reunião com o dono, coleta de dados, reunião em pé, entrevistas investigativas (SPIN por setor),
// críticas à operação (cruzamento com o Banco de Críticas), soluções (Matriz de Dores revisada item a item)
// e proposta (plano de ação). "Não viemos elogiar": a dor só entra com âncora no que a empresa respondeu.
// Perguntas iniciais genéricas; a EC11 troca pelas dela (Método EC11 > Roteiro do Consultivo). Sem server/.
import { semAcento, raizes, palavrasDaCritica } from './bancoCriticas.js';
import { trecho, primeiraLinha } from './preDiagnostico.js';

export const VERSAO = 'consultivo-2';

export const ETAPAS = [
  { n: 1, id: 'reuniao', titulo: 'Reunião com o dono', texto: 'Entender as dores, mapear o organograma de verdade e definir quais líderes serão entrevistados.' },
  { n: 2, id: 'coleta', titulo: 'Coleta de dados', texto: 'Balancetes, DRE, fluxo de caixa, vendas e mix, e a lista de indicadores de cada área. Indicador que a empresa não mede já é um achado.' },
  { n: 3, id: 'em_pe', titulo: 'Reunião em pé', texto: 'De 5 a 15 minutos, com o dono presente: comunicar a contratação, o método e o contrato de confiança, antes das entrevistas.' },
  { n: 4, id: 'entrevistas', titulo: 'Entrevistas investigativas', texto: 'O roteiro é guia, não formulário: siga o rastro, peça o exemplo da última vez, quantifique na hora e registre a frase literal.' },
  { n: 5, id: 'criticas', titulo: 'Críticas à operação', texto: 'Entrevistas, dados e Banco de Críticas cruzados. A crítica do banco é hipótese: só vira achado com a frase da entrevista ou o dado que a confirma.' },
  { n: 6, id: 'solucoes', titulo: 'Soluções (Matriz de Dores)', texto: 'Para cada crítica confirmada, a solução com o benefício esperado. Dor por dor: o dono concorda ou corrige cada item, e a discordância fica registrada.' },
  { n: 7, id: 'proposta', titulo: 'Proposta e plano de ação', texto: 'Os cinco pilares avaliados, o parecer, o plano de ação por área e a proposta com prazo, investimento e validade.' },
];

export const BLOCOS = [
  { id: 'situacao', titulo: 'Situação' },
  { id: 'desafios', titulo: 'Desafios' },
  { id: 'implicacoes', titulo: 'Implicações' },
  { id: 'visao', titulo: 'Visão de solução' },
];

// Setores das entrevistas. Os do MVP (Executivo, Financeiro, Comercial e Marketing) vêm primeiro e são os
// exigidos para concluir a etapa 4; os demais são opcionais.
export const SETORES = [
  {
    id: 'executivo',
    titulo: 'Executivo',
    mvp: true,
    chave: /exec|estrat|diretor|gest(ao|or) geral|admin/,
    blocos: {
      situacao: [
        'Quais são os três objetivos estratégicos da empresa para este ano?',
        'Os departamentos estão alinhados a esses objetivos? Onde não estão?',
        'Quem se reporta direto a você e o que cada um cuida de fato?',
        'Quando foi a última reunião de acompanhamento? Com que frequência acontece e onde fica o registro?',
      ],
      desafios: ['Quais são os dois ou três maiores desafios da empresa hoje?', 'Que indicadores você acompanha de verdade, toda semana ou todo mês?', 'Quais conflitos internos você lembra de ter acontecido?'],
      implicacoes: ['Como esses desafios afetam o resultado? Quanto custam por mês, mesmo que por estimativa?', 'Se nada for feito em um ano, o que acontece com a empresa?'],
      visao: ['Qual mudança teria o maior impacto na empresa?', 'Como seria a empresa funcionando do jeito que você quer?'],
    },
  },
  {
    id: 'financeiro',
    titulo: 'Financeiro',
    mvp: true,
    chave: /financ|caixa|contab|custo/,
    blocos: {
      situacao: ['Como são controlados faturamento, custos, contas a pagar e a receber?', 'Com que frequência os números são fechados e quem confere?'],
      desafios: ['Você sabe a margem de cada produto ou serviço? Como é calculado o preço?', 'O caixa aperta em algum período do mês ou do ano?'],
      implicacoes: ['Quanto já custou decidir sem o número certo (desconto errado, compra a mais, juros)?'],
      visao: ['Que relatório ou número, se você tivesse toda semana, mudaria suas decisões?'],
    },
  },
  {
    id: 'comercial',
    titulo: 'Comercial',
    mvp: true,
    chave: /comerc|venda|vendedor/,
    blocos: {
      situacao: ['Como funciona a venda hoje, do primeiro contato até o fechamento?', 'Existe meta de vendas? Como é acompanhada?'],
      desafios: ['Onde os clientes desistem da compra?', 'Como vocês recuperam cliente que parou de comprar?'],
      implicacoes: ['Quanto a empresa deixa de vender por mês com orçamentos não fechados ou clientes perdidos?'],
      visao: ['Como seria a rotina comercial ideal da equipe?'],
    },
  },
  {
    id: 'marketing',
    titulo: 'Marketing',
    mvp: true,
    chave: /market|divulg|marca|redes|instagram/,
    blocos: {
      situacao: ['Como a empresa se divulga hoje e em quais canais?', 'Quem cuida do marketing e quanto se investe por mês?'],
      desafios: ['Você sabe de onde vêm os clientes novos? Qual canal traz mais?', 'A mensagem da marca é a mesma em todos os canais?'],
      implicacoes: ['O que acontece com as vendas quando o marketing para?'],
      visao: ['Que resultado o marketing precisa entregar para valer o investimento?'],
    },
  },
  {
    id: 'producao',
    titulo: 'Produção e operação',
    chave: /produc|operac|fabric|varejo|restaur|cozinha|loja/,
    blocos: { situacao: ['Como a produção ou a operação é planejada?'], desafios: ['Onde há mais desperdício, retrabalho ou atraso?'], implicacoes: ['Quanto custam esses desperdícios por mês?'], visao: ['O que precisa mudar primeiro na operação?'] },
  },
  {
    id: 'logistica',
    titulo: 'Logística',
    chave: /logist|entrega|frota|transport/,
    blocos: { situacao: ['Como funcionam as entregas e o transporte?'], desafios: ['Onde estão os atrasos e as reclamações?'], implicacoes: ['O que os atrasos custam em clientes e dinheiro?'], visao: ['Como seria a logística sem esses problemas?'] },
  },
  {
    id: 'estoque_compras',
    titulo: 'Estoque e compras',
    chave: /estoq|compra|fornec|suprim/,
    blocos: { situacao: ['Como o estoque é controlado e como se decide o que comprar?'], desafios: ['Falta ou sobra produto com frequência?'], implicacoes: ['Quanto dinheiro está parado em estoque ou perdido por falta?'], visao: ['Que controle de estoque você gostaria de ter?'] },
  },
  {
    id: 'rh',
    titulo: 'Pessoas (RH)',
    chave: /\brh\b|pessoa|recursos humanos|equipe|contrat|trein/,
    blocos: { situacao: ['Como a equipe está organizada e quem responde por cada área?'], desafios: ['Onde estão as maiores dificuldades com a equipe (contratar, treinar, reter)?'], implicacoes: ['O que custa uma saída ou uma contratação errada?'], visao: ['Como seria a equipe ideal para o próximo ano?'] },
  },
  {
    id: 'ti',
    titulo: 'Tecnologia',
    chave: /\bti\b|tecnolog|sistema|erp|software/,
    blocos: { situacao: ['Quais sistemas e ferramentas a empresa usa?'], desafios: ['Onde há digitação repetida ou informação que não conversa entre sistemas?'], implicacoes: ['Quanto tempo a equipe perde com isso por semana?'], visao: ['Que informação você queria ter na mão e hoje não tem?'] },
  },
  {
    id: 'qualidade_inovacao',
    titulo: 'Qualidade e inovação',
    chave: /qualid|inov|melhoria|process/,
    blocos: { situacao: ['Como vocês medem a qualidade do que entregam?'], desafios: ['Quais reclamações se repetem?'], implicacoes: ['O que essas reclamações custam em clientes perdidos?'], visao: ['Que melhoria daria mais resultado no próximo ano?'] },
  },
];
export const SETOR_IDS = SETORES.map((s) => s.id);
export const SETORES_MVP = SETORES.filter((s) => s.mvp).map((s) => s.id);
// Gerente de IA que pode tocar a solução (MVP); o resto fica com o dono.
export const GERENTE_DO_SETOR = { financeiro: 'financeiro', comercial: 'comercial', marketing: 'marketing' };
export const GERENTES = ['financeiro', 'comercial', 'marketing', 'dono'];

// Passo 3: o contrato de confiança dito na reunião em pé, antes das entrevistas.
export const CONTRATO_DE_CONFIANCA =
  'Ninguém aqui está em risco. Estamos procurando oportunidades de melhoria e de crescimento para a empresa, e contamos com a participação honesta de todos.';

// As regras do jogo abrem a apresentação, antes de qualquer número: o desconforto é combinado, não surpresa.
export const REGRAS_DO_JOGO = [
  'O foco é nos pontos relevantes e críticos. Elogio pouco contribui: o diagnóstico existe para mostrar o que precisa mudar.',
  'Falamos como sócios do resultado, com a crítica de quem tem parte no negócio.',
  'Não existe solução mágica, e o dia seguinte à implantação também precisa de plano.',
  'Não temos a pretensão de acertar 100% nem de ser donos da verdade: o diagnóstico recombina os dados da própria empresa.',
  'O diagnóstico é uma foto deste momento. Recomendamos não entregar este material a terceiros.',
];

// Lista de indicadores a pedir na coleta (passo 2). É ela que transforma dor em reais na implicação.
export const KPIS = [
  { area: 'financeiro', titulo: 'Financeiro', itens: ['Faturamento bruto mensal e anual', 'Lucratividade líquida', 'Prazo médio de recebimento', 'Prazo médio de pagamento', 'Saldo de caixa médio', 'Nível de endividamento', 'Desvio orçamentário'] },
  { area: 'comercial', titulo: 'Comercial', itens: ['Novos clientes por mês', 'Taxa de conversão de leads', 'Ticket médio', 'Taxa de retenção', 'NPS (se medido)', 'Cumprimento de metas'] },
  { area: 'marketing', titulo: 'Marketing', itens: ['ROI de marketing', 'Custo por lead (se medido)', 'Conversão das campanhas'] },
  { area: 'producao', titulo: 'Produção', itens: ['Capacidade utilizada', 'OEE (se medido)', 'Tempo de ciclo', 'Ordens no prazo', 'Custo de retrabalho', 'Taxa de defeitos'] },
  { area: 'logistica', titulo: 'Logística e estoque', itens: ['Acuracidade do inventário', 'Giro de estoque', 'Ruptura', 'Entregas no prazo'] },
  { area: 'rh', titulo: 'Pessoas (RH)', itens: ['Rotatividade', 'Absenteísmo', 'Engajamento (se medido)', 'Horas de treinamento por pessoa'] },
  { area: 'qualidade_inovacao', titulo: 'Qualidade e inovação', itens: ['Lançamentos do último ano', 'Reclamações de qualidade'] },
].map((g) => ({ ...g, itens: g.itens.map((t, i) => ({ id: `${g.area}.${i}`, titulo: t })) }));
const KPI_IDS = new Set(KPIS.flatMap((g) => g.itens.map((k) => k.id)));
export const KPI_STATUS = { pendente: 'Pedido', recebido: 'Recebido', nao_medido: 'A empresa não mede' };

// Os cinco pilares da excelência em gestão, avaliados de 1 a 5 no fim do diagnóstico.
export const PILARES = [
  { id: 'estrategia', titulo: 'Estratégia', pergunta: 'Há estratégia adequada para alcançar os objetivos?' },
  { id: 'processos', titulo: 'Processos', pergunta: 'Os processos são definidos e padronizados para reduzir erro e ganhar produtividade?' },
  { id: 'gestao', titulo: 'Gestão e liderança', pergunta: 'Há quem verifique o cumprimento das metas e corrija o curso, com ritual e número?' },
  { id: 'gente', titulo: 'Gente', pergunta: 'A equipe é motivada e qualificada, com foco na liderança?' },
  { id: 'informacao', titulo: 'Sistema de informação', pergunta: 'A informação para decidir é rápida e confiável?' },
];

// Sinais de processo sem controle nas respostas: o entrevistador aprofunda antes de seguir o roteiro.
export const SINAIS = [
  { re: /mais ou menos|\bmeio que\b|\bmais ou menos\b/, sinal: 'Resposta vaga', dica: 'Peça o exemplo da última vez que aconteceu.' },
  { re: /nunca deu problema|nunca teve problema|sempre deu certo/, sinal: 'Sem controle aparente', dica: 'Pergunte como saberiam se desse problema.' },
  { re: /quem cuida (e|disso e) (o|a)\b|(o|a) \w+ (e quem )?cuida (disso|de tudo)|so (o|a) \w+ sabe/, sinal: 'Depende de uma pessoa', dica: 'Pergunte o que acontece quando essa pessoa falta.' },
  { re: /sempre foi assim|sempre fizemos assim/, sinal: 'Hábito sem revisão', dica: 'Pergunte quanto custa continuar assim.' },
  { re: /(esta|ta) tudo (certo|bem|ok)|tudo funciona/, sinal: '"Está tudo certo"', dica: 'Não aceite: pergunte o que mais dá trabalho hoje.' },
  { re: /nao sei|nao tenho (esse )?numero|nao medimos|nao temos (esse )?controle|de cabeca|no olho|no achismo/, sinal: 'Sem medição', dica: 'A falta do número já é um achado: registre.' },
  { re: /planilha|caderno|anot(o|amos) (no|na|em)/, sinal: 'Controle manual', dica: 'Pergunte quanto tempo leva e quem confere.' },
];
export function sinaisNoTexto(texto) {
  const t = semAcento(String(texto || '').toLowerCase());
  return SINAIS.filter((x) => x.re.test(t)).map(({ sinal, dica }) => ({ sinal, dica }));
}

export class ConsultivoError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const limpa = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max);

// Roteiro efetivo: o da EC11 por cima do inicial, setor a setor.
export function roteiro(personalizado = []) {
  return SETORES.map((s) => {
    const p = personalizado.find((x) => x.setor === s.id);
    const blocos = {};
    for (const b of BLOCOS) {
      const lista = Array.isArray(p?.blocos?.[b.id]) ? p.blocos[b.id].map((q) => limpa(q, 400)).filter((q) => q.length >= 5) : [];
      blocos[b.id] = lista.length ? lista : s.blocos[b.id];
    }
    return { id: s.id, titulo: s.titulo, mvp: Boolean(s.mvp), blocos, personalizado: Boolean(p) };
  });
}

export function limparRoteiroSetor(entrada = {}) {
  const blocos = {};
  for (const b of BLOCOS) {
    const v = entrada[b.id];
    blocos[b.id] = (Array.isArray(v) ? v : String(v ?? '').split('\n'))
      .map((q) => String(q).replace(/^[-•\d.)\s]+/, '').trim().slice(0, 400))
      .filter((q) => q.length >= 5)
      .slice(0, 10);
  }
  if (!Object.values(blocos).some((l) => l.length)) throw new ConsultivoError('Escreva ao menos uma pergunta (uma por linha).');
  return blocos;
}

// Perguntas de um setor em lista única (chave "bloco.indice").
export const perguntasDo = (setorRot) => BLOCOS.flatMap((b) => setorRot.blocos[b.id].map((q, i) => ({ chave: `${b.id}.${i}`, bloco: b.id, texto: q })));

export function limparRespostasSetor(entrada, setorRot) {
  const validas = new Set(perguntasDo(setorRot).map((p) => p.chave));
  const out = {};
  for (const [k, v] of Object.entries(entrada || {})) {
    if (!validas.has(k)) continue;
    const t = limpa(v, 3000);
    if (t) out[k] = t;
  }
  return out;
}

// Setor entrevistado: ao menos metade das perguntas respondida, com pelo menos uma de desafios ou implicações.
export function setorEntrevistado(setorRot, respostas = {}) {
  const ps = perguntasDo(setorRot);
  const feitas = ps.filter((p) => respostas[p.chave]);
  return feitas.length * 2 >= ps.length && feitas.some((p) => p.bloco === 'desafios' || p.bloco === 'implicacoes');
}

export function limparReuniao(r = {}) {
  return { objetivo: limpa(r.objetivo, 2000), dores: limpa(r.dores, 3000), expectativa: limpa(r.expectativa, 2000), participantes: limpa(r.participantes, 500) };
}

// Estado das 7 etapas. 1 a 4 em qualquer ordem; 5 exige a 1 e a 4; 6 exige a 5; 7 exige a 6.
export function estado({ reuniao = {}, coletaConcluida = false, emPe = null, setores = {}, dores = [], roteiroEfetivo = roteiro(), pilares = {} }) {
  const feito = {
    1: Boolean(reuniao.objetivo && reuniao.dores),
    2: Boolean(coletaConcluida),
    3: Boolean(emPe && (emPe.pulada || emPe.notas)),
    4: SETORES_MVP.every((id) => setorEntrevistado(roteiroEfetivo.find((s) => s.id === id), setores[id] || {})),
    5: dores.length > 0,
    6: dores.some((d) => d.status === 'confirmada') && !dores.some((d) => d.status === 'pendente'),
    7: dores.filter((d) => d.status === 'confirmada').every((d) => d.responsavel && d.prazo) && dores.some((d) => d.status === 'confirmada') && pilaresAvaliados(pilares),
  };
  const libera = { 1: true, 2: true, 3: true, 4: true, 5: feito[1] && feito[4], 6: feito[5], 7: feito[6] };
  return {
    etapas: ETAPAS.map((e) => ({ ...e, feita: feito[e.n], aberta: libera[e.n] })),
    concluidas: Object.values(feito).filter(Boolean).length,
  };
}

export function exigirEtapa(est, n) {
  const e = est.etapas.find((x) => x.n === n);
  if (!e?.aberta) {
    const falta = n === 5 ? 'Conclua a reunião com o dono e as entrevistas de Executivo, Financeiro, Comercial e Marketing antes.' : `Conclua a etapa ${n - 1} antes.`;
    throw new ConsultivoError(falta, 409);
  }
}

const setorDaCritica = (c) => SETORES.find((s) => s.chave.test(semAcento(`${c.setor} ${c.assunto}`)))?.id || null;

// Etapa 5: críticas à operação. Cada crítica ativa do banco é procurada nas respostas do setor dela (mais a
// reunião com o dono e o Executivo). Entra com uma palavra-chave da EC11 ou duas palavras diferentes, sempre com
// a frase de onde saiu. Até 4 por setor e 15 no total; sugestões de implicação, solução, urgência e gerente.
export function criticasDaOperacao({ reuniao = {}, setores = {}, roteiroEfetivo = roteiro(), notasEmPe = '' }, criticas = [], { max = 15, porSetor = 4 } = {}) {
  const textosDo = (id) => {
    const s = roteiroEfetivo.find((x) => x.id === id);
    if (!s) return [];
    return perguntasDo(s).filter((p) => setores[id]?.[p.chave]).map((p) => ({ sobre: `${s.titulo} · ${p.texto}`, texto: setores[id][p.chave] }));
  };
  const geral = [
    { sobre: 'Reunião com o dono · dores', texto: reuniao.dores || '' },
    { sobre: 'Reunião com o dono · objetivo', texto: reuniao.objetivo || '' },
    { sobre: 'Reunião em pé', texto: notasEmPe || '' },
    ...textosDo('executivo'),
  ].filter((f) => f.texto);
  const candidatos = [];
  for (const c of criticas) {
    if (c.ativa === false) continue;
    const setor = setorDaCritica(c);
    const fontes = [...(setor && setor !== 'executivo' ? textosDo(setor) : SETOR_IDS.filter((x) => x !== 'executivo').flatMap(textosDo)), ...geral];
    const { fortes, fracas } = palavrasDaCritica(c);
    // A âncora é uma resposta só: uma palavra-chave da EC11 nela, ou duas palavras diferentes da crítica na
    // mesma resposta. Palavras soltas em respostas diferentes não somam (evita dor por coincidência).
    let pontos = 0;
    let ancora = null;
    let melhor = 0;
    for (const f of fontes) {
      const rz = new Set(raizes(f.texto));
      const af = fortes.filter((w) => rz.has(w));
      const aw = fracas.filter((w) => rz.has(w) && !af.includes(w));
      if (!af.length && aw.length < 2) continue;
      const p = af.length * 3 + aw.length;
      pontos += p;
      if (p > melhor) {
        melhor = p;
        ancora = { sobre: f.sobre, trecho: trecho(f.texto, af[0] || aw[0]) || f.texto.slice(0, 160) };
      }
    }
    if (!ancora) continue;
    candidatos.push({ c, setor: setor || 'executivo', pontos, ancora });
  }
  candidatos.sort((a, b) => b.pontos - a.pontos || a.c.codigo.localeCompare(b.c.codigo));
  const conta = {};
  const out = [];
  for (const k of candidatos) {
    if (out.length >= max) break;
    conta[k.setor] = (conta[k.setor] || 0) + 1;
    if (conta[k.setor] > porSetor) continue;
    out.push({
      codigo: k.c.codigo,
      setor: k.setor,
      dor: k.c.critica,
      ancora: k.ancora,
      implicacao: primeiraLinha(k.c.implicacoes),
      solucao: primeiraLinha(k.c.solucoes) || primeiraLinha(k.c.beneficios),
      urgencia: k.c.estrutural ? 4 : 3,
      gerente: GERENTE_DO_SETOR[k.setor] || 'dono',
    });
  }
  return out;
}

// Item da Matriz de Dores editado pelo dono.
export const NIVEIS = ['alto', 'medio', 'baixo'];
export const NIVEL_ROTULO = { alto: 'Alto', medio: 'Médio', baixo: 'Baixo' };

// Hipótese x achado: a crítica só vira achado com a frase da entrevista (âncora) ou com a evidência escrita
// (o dado do ERP, o relatório, o documento). Hipótese não pode ser confirmada.
export const ehAchado = (d) => Boolean((d.ancora && d.ancora.trecho) || d.ancoraTrecho || String(d.evidencia || '').trim().length >= 5);

export function limparKpis(entrada = {}) {
  const out = {};
  for (const [id, v] of Object.entries(entrada || {})) {
    if (!KPI_IDS.has(id) || !v || !KPI_STATUS[v.status]) continue;
    out[id] = { status: v.status, nota: limpa(v.nota, 300) };
  }
  return out;
}
export const kpisNaoMedidos = (kpis = {}) => KPIS.flatMap((g) => g.itens.filter((k) => kpis[k.id]?.status === 'nao_medido').map((k) => ({ ...k, area: g.titulo })));

export function limparPilares(entrada = {}) {
  const out = {};
  for (const p of PILARES) {
    const v = entrada?.[p.id] || {};
    const nota = Number(v.nota);
    out[p.id] = { nota: Number.isInteger(nota) && nota >= 1 && nota <= 5 ? nota : null, achado: limpa(v.achado, 800) };
  }
  return out;
}
export const pilaresAvaliados = (pilares = {}) => PILARES.every((p) => pilares[p.id]?.nota && String(pilares[p.id]?.achado || '').trim().length >= 5);

export function limparHonorarios(h = {}) {
  const validade = Number(h.validadeDias);
  return {
    prazo: limpa(h.prazo, 120),
    investimento: limpa(h.investimento, 120),
    pagamento: limpa(h.pagamento, 200) || '50% no início e 50% após a apresentação',
    despesas: limpa(h.despesas, 300),
    cargaHoraria: limpa(h.cargaHoraria, 200),
    facilitador: limpa(h.facilitador, 120),
    validadeDias: Number.isInteger(validade) && validade >= 1 && validade <= 180 ? validade : 30,
  };
}

export function limparDor(d = {}) {
  const urgencia = Number(d.urgencia);
  const out = {
    setor: SETOR_IDS.includes(d.setor) ? d.setor : 'executivo',
    dor: limpa(d.dor, 600),
    implicacao: limpa(d.implicacao, 1000),
    urgencia: Number.isInteger(urgencia) && urgencia >= 1 && urgencia <= 5 ? urgencia : 3,
    solucao: limpa(d.solucao, 1000),
    gerente: GERENTES.includes(d.gerente) ? d.gerente : 'dono',
    responsavel: limpa(d.responsavel, 120),
    prazo: /^\d{4}-\d{2}-\d{2}$/.test(String(d.prazo || '')) ? d.prazo : null,
    impacto: NIVEIS.includes(d.impacto) ? d.impacto : 'medio',
    esforco: NIVEIS.includes(d.esforco) ? d.esforco : 'medio',
    evidencia: limpa(d.evidencia, 600),
  };
  if (out.dor.length < 5) throw new ConsultivoError('Descreva a dor.');
  return out;
}

// Dor confirmada vira tarefa do ToDo: o que (a dor), por quê (a implicação), como (a solução). A urgência dá o
// nível (5 crítico, 4 importante, o resto rotina) e o prazo é o da dor. Sem responsável da equipe ou sem prazo, não vira.
export function tarefaDaDor(d) {
  if (d.status !== 'confirmada') return { falta: 'A dor ainda não foi confirmada.' };
  if (!d.responsavelId) return { falta: 'Escolha uma pessoa da equipe como responsável.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.prazo || ''))) return { falta: 'Defina o prazo.' };
  const quem = NOME_GERENTE[d.gerente] && d.gerente !== 'dono' ? ` Apoio: ${NOME_GERENTE[d.gerente]}.` : '';
  return {
    what: limpa(`Resolver: ${d.dor}`, 300),
    why: limpa(d.implicacao || 'Dor confirmada no Diagnóstico Consultivo.', 1000),
    how: limpa(`${d.solucao || 'Definir o plano com o responsável.'}${quem}`, 1000),
    level: d.urgencia >= 5 ? 'critico' : d.urgencia === 4 ? 'importante' : 'rotina',
    dueDate: d.prazo,
    responsibleId: d.responsavelId,
    area: ['financeiro', 'comercial', 'marketing'].includes(d.setor) ? d.setor : null,
  };
}

export const DECLARACAO =
  'Documento confidencial, de uso restrito da empresa e da EC11. Contém informações estratégicas e pode conter dados pessoais, tratados conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018), apenas para a finalidade deste diagnóstico.';

const NOME_GERENTE = { financeiro: 'Gerente Financeiro', comercial: 'Gerente Comercial', marketing: 'Gerente de Marketing', dono: 'Dono' };

// Etapa 7: relatório e proposta (markdown). As regras do jogo vêm antes do conteúdo; só dores confirmadas
// (achados), em ordem de urgência; pilares, parecer, indicadores não medidos e honorários quando preenchidos.
export function proposta({ empresa, reuniao = {}, dores = [], geradoEm, pilares = {}, parecer = '', kpis = {}, honorarios = null }) {
  const conf = dores.filter((d) => d.status === 'confirmada').sort((a, b) => b.urgencia - a.urgencia || String(a.prazo || '9').localeCompare(String(b.prazo || '9')));
  const titulo = (id) => SETORES.find((s) => s.id === id)?.titulo || id;
  const naoMedidos = kpisNaoMedidos(kpis);
  const h = honorarios ? limparHonorarios(honorarios) : null;
  const linhas = [
    `# Diagnóstico Consultivo · ${empresa}`,
    `Gerado em ${geradoEm}.`,
    `> ${DECLARACAO}`,
    '## Regras do jogo',
    ...REGRAS_DO_JOGO.map((r, i) => `${i + 1}. ${r}`),
    '## Objetivo do dono',
    reuniao.objetivo || '_Não informado._',
    '## Excelência em gestão (1 a 5)',
    '| Pilar | Nota | O que encontramos |',
    '|---|---|---|',
    ...PILARES.map((p) => `| ${p.titulo} | ${pilares[p.id]?.nota || '—'} | ${esc(pilares[p.id]?.achado) || '—'} |`),
    ...(naoMedidos.length ? ['## Indicadores que a empresa não mede', ...naoMedidos.map((k) => `- ${k.area}: ${k.titulo}`)] : []),
    '## Matriz de Dores',
    '| # | Dor | Setor | Implicação financeira | Urgência | Impacto | Esforço | Solução | Quem toca | Responsável | Prazo |',
    '|---|---|---|---|---|---|---|---|---|---|---|',
    ...conf.map((d, i) => `| ${i + 1} | ${esc(d.dor)} | ${titulo(d.setor)} | ${esc(d.implicacao) || '—'} | ${d.urgencia} | ${NIVEL_ROTULO[d.impacto] || '—'} | ${NIVEL_ROTULO[d.esforco] || '—'} | ${esc(d.solucao) || '—'} | ${NOME_GERENTE[d.gerente]} | ${esc(d.responsavel) || '—'} | ${d.prazo || '—'} |`),
    '## De onde saiu cada dor',
    ...conf.map((d, i) => `${i + 1}. ${d.dor}: ${d.ancoraTrecho ? `"${d.ancoraTrecho}"${d.ancoraSobre ? ` (${d.ancoraSobre})` : ''}` : `evidência: ${d.evidencia || 'não informada'}`}`),
    ...(parecer ? ['## Parecer', parecer] : []),
    ...(h && (h.prazo || h.investimento)
      ? ['## Proposta', `- Prazo: ${h.prazo || 'a definir'}`, `- Investimento: ${h.investimento || 'a definir'}`, `- Pagamento: ${h.pagamento}`, `- Despesas: ${h.despesas || 'não há'}`, `- Carga horária: ${h.cargaHoraria || 'a definir'}`, ...(h.facilitador ? [`- Facilitador na empresa: ${h.facilitador}`] : []), `- Validade da proposta: ${h.validadeDias} dias`]
      : []),
    `---\n${DECLARACAO}`,
  ];
  return linhas.join('\n\n');
}
const esc = (t) => String(t || '').replace(/\|/g, '/').replace(/\n/g, ' ');
