// Gestor Comercial IA: camada do provedor de modelo. O orquestrador fala só com chamarModelo, em formato neutro
// (sistema, mensagens, ferramentas), e recebe texto, chamadas de ferramenta, uso e custo. Trocar de provedor é
// acrescentar um adaptador aqui: as regras de negócio não dependem de um modelo específico.
// Falha ou demora do provedor vira ModeloError; o orquestrador manda a conversa para uma pessoa e não improvisa.
import { callModel, MODEL } from '../agent/runtime.js';
import { costUsd } from '../../shared/pricing.js';
import { modeloPermitido, modeloAnalise } from '../../shared/modelos.js';

export class ModeloError extends Error {
  constructor(msg, tipo = 'falha') {
    super(msg);
    this.tipo = tipo; // 'falha' | 'tempo'
  }
}

export const modeloComercial = () => modeloPermitido(process.env.COMERCIAL_MODEL, MODEL);
const tempoLimite = () => Math.max(1000, Number(process.env.COMERCIAL_MODELO_TIMEOUT_MS) || 45000);

// Mensagens neutras: { papel: 'usuario' | 'assistente', conteudo: string | blocos }.
// Blocos: { tipo: 'texto', texto } | { tipo: 'ferramenta', id, nome, entrada } | { tipo: 'resultado', id, conteudo, erro }.
function paraAnthropic(m) {
  const role = m.papel === 'assistente' ? 'assistant' : 'user';
  if (typeof m.conteudo === 'string') return { role, content: m.conteudo };
  return {
    role,
    content: m.conteudo.map((b) =>
      b.tipo === 'texto'
        ? { type: 'text', text: b.texto }
        : b.tipo === 'ferramenta'
          ? { type: 'tool_use', id: b.id, name: b.nome, input: b.entrada }
          : { type: 'tool_result', tool_use_id: b.id, content: b.conteudo, ...(b.erro ? { is_error: true } : {}) },
    ),
  };
}

const anthropic = {
  async chamar({ sistema, mensagens, ferramentas, maxTokens, modelo }) {
    const r = await callModel({
      model: modelo,
      max_tokens: maxTokens,
      // O prompt de sistema é o mesmo em toda a conversa: vai em cache.
      system: [{ type: 'text', text: sistema, cache_control: { type: 'ephemeral' } }],
      messages: mensagens.map(paraAnthropic),
      tools: ferramentas,
    });
    const u = r.usage || {};
    return {
      conteudo: (r.content || []).flatMap((b) => (b.type === 'text' ? [{ tipo: 'texto', texto: b.text }] : b.type === 'tool_use' ? [{ tipo: 'ferramenta', id: b.id, nome: b.name, entrada: b.input }] : [])),
      parada: r.stop_reason === 'tool_use' ? 'ferramenta' : r.stop_reason === 'max_tokens' ? 'limite' : 'fim',
      uso: { entrada: u.input_tokens || 0, saida: u.output_tokens || 0, cacheLeitura: u.cache_read_input_tokens || 0, cacheEscrita: u.cache_creation_input_tokens || 0 },
    };
  },
};

const PROVEDORES = { anthropic };

// analise: true usa o modelo de análise (Sonnet), para o diagnóstico PENN.
export async function chamarModelo({ sistema, mensagens, ferramentas = [], maxTokens = 1024, analise = false }) {
  const provedor = PROVEDORES[process.env.COMERCIAL_PROVEDOR || 'anthropic'];
  if (!provedor) throw new ModeloError('Provedor de modelo não configurado.');
  const modelo = analise ? modeloAnalise() : modeloComercial();
  let timer;
  const prazo = new Promise((_, rej) => {
    timer = setTimeout(() => rej(new ModeloError('O modelo demorou demais para responder.', 'tempo')), tempoLimite());
  });
  try {
    const r = await Promise.race([provedor.chamar({ sistema, mensagens, ferramentas, maxTokens, modelo }), prazo]);
    const custoUsd = costUsd(modelo, { input: r.uso.entrada, output: r.uso.saida, cacheRead: r.uso.cacheLeitura, cacheWrite: r.uso.cacheEscrita });
    return { ...r, modelo, custoUsd };
  } catch (err) {
    if (err instanceof ModeloError) throw err;
    // Sem detalhe técnico do provedor na conversa (pode trazer cabeçalhos ou ids); só a mensagem curta.
    throw new ModeloError(String(err?.message || 'Falha ao chamar o modelo.').slice(0, 300));
  } finally {
    clearTimeout(timer);
  }
}
