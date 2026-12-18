// Diagnóstico guiado (dono + IA). O questionário abaixo é PROVISÓRIO: rascunho de perguntas do PENN até a EC11
// enviar a triagem oficial (17 perguntas). Para trocar, basta substituir QUESTIONARIO (mesmo formato).
// Sem dependência de server/.
import { RascunhoError } from './rascunhos.js';

export const QUESTIONARIO = {
  versao: 'penn-provisorio-1',
  provisorio: true,
  aviso: 'Perguntas provisórias do PENN. A EC11 vai trocar pela triagem oficial.',
  blocos: [
    {
      id: 'negocio',
      titulo: 'Negócio',
      perguntas: [
        { id: 'oQueFaz', texto: 'O que a empresa vende e para quem?', obrigatoria: true },
        { id: 'diferencial', texto: 'Por que o cliente compra de vocês e não do concorrente?', obrigatoria: true },
        { id: 'tempo', texto: 'Há quanto tempo a empresa existe e em que fase está (começando, crescendo, estável, em crise)?', obrigatoria: true },
      ],
    },
    {
      id: 'clientes',
      titulo: 'Clientes',
      perguntas: [
        { id: 'perfil', texto: 'Quem é o cliente que mais traz resultado?', obrigatoria: true },
        { id: 'aquisicao', texto: 'Como os clientes chegam até vocês hoje?', obrigatoria: true },
        { id: 'reclamacoes', texto: 'Do que os clientes mais reclamam ou elogiam?', obrigatoria: false },
      ],
    },
    {
      id: 'financas',
      titulo: 'Finanças',
      perguntas: [
        { id: 'saude', texto: 'Como você descreve a saúde financeira hoje (caixa, margem, dívidas)?', obrigatoria: true },
        { id: 'controle', texto: 'Como as finanças são controladas (ERP, planilha, contador)?', obrigatoria: true },
        { id: 'numerosChave', texto: 'Algum número que você acompanha de perto? Escreva o valor e de onde ele vem.', obrigatoria: false },
      ],
    },
    {
      id: 'equipe',
      titulo: 'Equipe',
      perguntas: [
        { id: 'estrutura', texto: 'Quem responde por cada área e onde faltam pessoas ou responsáveis?', obrigatoria: true },
        { id: 'dependencia', texto: 'O que só funciona se você (dono) estiver presente?', obrigatoria: true },
      ],
    },
    {
      id: 'processos',
      titulo: 'Processos',
      perguntas: [
        { id: 'gargalos', texto: 'Onde as coisas mais travam ou se repetem por erro?', obrigatoria: true },
        { id: 'rotinas', texto: 'Quais rotinas existem por escrito (reuniões, checklists, metas)?', obrigatoria: false },
      ],
    },
    {
      id: 'ambicoes',
      titulo: 'Ambições',
      perguntas: [
        { id: 'umAno', texto: 'Onde você quer que a empresa esteja daqui a 12 meses? Se tiver metas em números, escreva-as.', obrigatoria: true },
        { id: 'tresAnos', texto: 'E daqui a 3 anos?', obrigatoria: false },
        { id: 'naoNegociavel', texto: 'O que não se negocia (valores, limites, o que vocês não fazem)?', obrigatoria: false },
      ],
    },
  ],
};

export const PERGUNTAS = QUESTIONARIO.blocos.flatMap((b) => b.perguntas.map((p) => ({ ...p, bloco: b.id })));
const MAX_RESPOSTA = 2000;

// Só perguntas conhecidas, texto limpo e com limite.
export function limparRespostas(r = {}) {
  const out = {};
  for (const p of PERGUNTAS) {
    const v = String(r?.[p.id] ?? '').trim().slice(0, MAX_RESPOSTA);
    if (v) out[p.id] = v;
  }
  return out;
}

export const faltando = (respostas = {}) => PERGUNTAS.filter((p) => p.obrigatoria && !String(respostas[p.id] || '').trim());

export function checarCompleto(respostas) {
  const f = faltando(respostas);
  if (f.length) throw new RascunhoError(`Responda antes as perguntas obrigatórias: ${f.map((p) => p.texto).join(' · ')}`);
}

// Respostas em texto para o modelo, por bloco.
export function respostasEmTexto(respostas = {}) {
  return QUESTIONARIO.blocos
    .map((b) => [`## ${b.titulo}`, ...b.perguntas.filter((p) => respostas[p.id]).map((p) => `- ${p.texto}\n  ${respostas[p.id]}`)].join('\n'))
    .join('\n\n');
}

const lista = (v, max = 8) => (Array.isArray(v) ? v : []).map((x) => String(x ?? '').trim().slice(0, 400)).filter(Boolean).slice(0, max);

// Diagnóstico proposto pela IA (JSON) -> conteúdo do rascunho.
export function lerDiagnostico(obj) {
  const d = {
    resumo: String(obj?.resumo ?? '').trim().slice(0, 2000),
    forcas: lista(obj?.forcas),
    fraquezas: lista(obj?.fraquezas),
    oportunidades: lista(obj?.oportunidades),
    riscos: lista(obj?.riscos),
    prioridades: lista(obj?.prioridades, 6),
  };
  if (!d.resumo || !d.prioridades.length) throw new RascunhoError('A IA não devolveu um diagnóstico completo (resumo e prioridades). Tente de novo.', 502);
  return d;
}

export const SECOES_DIAGNOSTICO = [
  ['forcas', 'Forças'],
  ['fraquezas', 'Fraquezas'],
  ['oportunidades', 'Oportunidades'],
  ['riscos', 'Riscos'],
  ['prioridades', 'Prioridades'],
];
