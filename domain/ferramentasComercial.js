// Gestor Comercial IA, fase 4: contrato das seis ferramentas do agente e validação dos parâmetros (função pura).
// O modelo só escolhe os parâmetros abaixo; empresa, contato e conversa são injetados pelo servidor e nunca aparecem
// no contrato. Parâmetro a mais (ex.: org_id) é recusado, não ignorado.
import { limparTextoEntrada } from './comercial.js';
import { dadoSensivel } from './validadorSaida.js';

export const FERRAMENTAS = [
  {
    name: 'buscar_conhecimento',
    description: 'Busca trechos aprovados da base de conhecimento da empresa. Use antes de responder qualquer dúvida sobre a empresa, o produto, o serviço ou o processo.',
    input_schema: { type: 'object', properties: { consulta: { type: 'string', description: 'A dúvida do lead, em poucas palavras.' } }, required: ['consulta'], additionalProperties: false },
    escrita: false,
  },
  {
    name: 'obter_lead',
    description: 'Dados do lead desta conversa: nome, etapa e respostas de qualificação já registradas.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
    escrita: false,
  },
  {
    name: 'atualizar_lead',
    description: 'Registra respostas de qualificação e dados de contato do lead (só os campos permitidos). Nunca registre documentos, dados bancários, senhas ou saúde.',
    input_schema: {
      type: 'object',
      properties: { campos: { type: 'object', description: 'Campo e valor, ex.: {"tamanho_equipe": "12 pessoas"}.', additionalProperties: { type: 'string' } } },
      required: ['campos'],
      additionalProperties: false,
    },
    escrita: true,
  },
  {
    name: 'consultar_horarios',
    description: 'Horários livres para reunião na agenda da empresa. Use quando o lead estiver qualificado.',
    input_schema: { type: 'object', properties: { periodo: { type: 'string', description: 'Data (AAAA-MM-DD) ou "proximos_dias".' } }, additionalProperties: false },
    escrita: false,
  },
  {
    name: 'agendar_reuniao',
    description: 'Agenda a reunião num horário oferecido por consultar_horarios. Só depois de o lead escolher um horário de forma clara.',
    input_schema: { type: 'object', properties: { horario: { type: 'string', description: 'O início do horário escolhido, exatamente como veio de consultar_horarios.' } }, required: ['horario'], additionalProperties: false },
    escrita: true,
  },
  {
    name: 'solicitar_handoff',
    description: 'Passa a conversa para uma pessoa da equipe, com o motivo e um resumo de até cinco linhas.',
    input_schema: {
      type: 'object',
      properties: { motivo: { type: 'string' }, resumo: { type: 'string', description: 'Até cinco linhas: quem é o lead, o que quer e o que já foi dito.' } },
      required: ['motivo', 'resumo'],
      additionalProperties: false,
    },
    escrita: true,
  },
];

export const NOMES_FERRAMENTAS = FERRAMENTAS.map((f) => f.name);
// Contrato no formato da API (sem a marca interna de escrita).
export const contratoFerramentas = () => FERRAMENTAS.map(({ name, description, input_schema }) => ({ name, description, input_schema }));

const ok = (valor) => ({ ok: true, valor });
const erro = (e) => ({ ok: false, erro: e });
const objeto = (v) => v && typeof v === 'object' && !Array.isArray(v);

function soChaves(entrada, permitidas) {
  const extras = Object.keys(entrada).filter((k) => !permitidas.includes(k));
  return extras.length ? `Parâmetro não aceito: ${extras.join(', ')}.` : null;
}

// ctx: { camposPermitidos: string[], horariosOfertados: string[] (ISO) }
export function validarParametros(nome, entrada, ctx = {}) {
  if (!NOMES_FERRAMENTAS.includes(nome)) return erro('Ferramenta desconhecida.');
  if (!objeto(entrada)) return erro('Parâmetros inválidos.');
  switch (nome) {
    case 'buscar_conhecimento': {
      const x = soChaves(entrada, ['consulta']);
      if (x) return erro(x);
      const consulta = limparTextoEntrada(entrada.consulta, 300).replace(/\s+/g, ' ');
      if (consulta.length < 2) return erro('Informe a consulta.');
      return ok({ consulta });
    }
    case 'obter_lead': {
      const x = soChaves(entrada, []);
      return x ? erro(x) : ok({});
    }
    case 'atualizar_lead': {
      const x = soChaves(entrada, ['campos']);
      if (x) return erro(x);
      if (!objeto(entrada.campos)) return erro('Informe os campos.');
      const permitidos = ctx.camposPermitidos || [];
      const chaves = Object.keys(entrada.campos);
      if (!chaves.length || chaves.length > 12) return erro('Informe de 1 a 12 campos.');
      const fora = chaves.filter((k) => !permitidos.includes(k));
      if (fora.length) return erro(`Campo não permitido nesta empresa: ${fora.join(', ')}. Permitidos: ${permitidos.join(', ')}.`);
      const campos = {};
      for (const k of chaves) {
        const v = limparTextoEntrada(typeof entrada.campos[k] === 'string' || typeof entrada.campos[k] === 'number' ? String(entrada.campos[k]) : '', 200).replace(/\s+/g, ' ');
        if (!v) return erro(`Valor vazio para ${k}.`);
        if (dadoSensivel(v).length) return erro('Dado sensível não é registrado.');
        campos[k] = v;
      }
      return ok({ campos });
    }
    case 'consultar_horarios': {
      const x = soChaves(entrada, ['periodo']);
      if (x) return erro(x);
      const p = entrada.periodo === undefined || entrada.periodo === null || entrada.periodo === '' ? 'proximos_dias' : String(entrada.periodo).trim();
      if (p !== 'proximos_dias' && !/^\d{4}-\d{2}-\d{2}$/.test(p)) return erro('Período: use AAAA-MM-DD ou "proximos_dias".');
      if (p !== 'proximos_dias' && Number.isNaN(new Date(`${p}T12:00:00Z`).getTime())) return erro('Data inválida.');
      return ok({ periodo: p });
    }
    case 'agendar_reuniao': {
      const x = soChaves(entrada, ['horario']);
      if (x) return erro(x);
      const h = String(entrada.horario ?? '').trim();
      const t = new Date(h).getTime();
      if (!h || Number.isNaN(t)) return erro('Horário inválido.');
      const ofertado = (ctx.horariosOfertados || []).find((o) => new Date(o).getTime() === t);
      if (!ofertado) return erro('Só é possível agendar um horário oferecido por consultar_horarios nesta conversa.');
      return ok({ horario: ofertado });
    }
    case 'solicitar_handoff': {
      const x = soChaves(entrada, ['motivo', 'resumo']);
      if (x) return erro(x);
      const motivo = limparTextoEntrada(entrada.motivo, 200).replace(/\s+/g, ' ');
      const linhas = limparTextoEntrada(entrada.resumo, 800)
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (!motivo) return erro('Informe o motivo.');
      if (!linhas.length) return erro('Informe o resumo.');
      if (linhas.length > 5) return erro('O resumo tem no máximo cinco linhas.');
      const resumo = linhas.join('\n');
      return ok({ motivo, resumo: dadoSensivel(resumo).length ? resumo.replace(/\d[\d.\-/ ]{8,}\d/g, '[removido]') : resumo });
    }
    default:
      return erro('Ferramenta desconhecida.');
  }
}
