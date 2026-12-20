// Gestor Comercial IA: um turno do agente (uma mensagem do lead). Monta o prompt versionado, chama o modelo com as
// seis ferramentas, executa as chamadas validadas e valida a saída final. Limites do código, não do prompt:
// passos por mensagem e custo acumulado da conversa. Qualquer falha devolve `falha` e o orquestrador faz o handoff
// sem mandar nada ao lead (nunca improvisa uma resposta).
import { chamarModelo, ModeloError } from './modelo.js';
import { promptAgente } from './prompts.js';
import { EXECUTORES } from './ferramentas.js';
import { contratoFerramentas, validarParametros } from '../../domain/ferramentasComercial.js';
import { validarSaida } from '../../domain/validadorSaida.js';
import { renderizarPrompt, limparValorPrompt, camposPermitidos } from '../../domain/agenteComercial.js';

export function novoEstado(horariosOfertados = []) {
  return { fontes: new Set(), textoBase: [], buscas: [], handoff: null, agendamento: null, horariosOfertados, horariosNovos: null, leadAtualizado: {} };
}

// ctx: { orgId, conversaId, contatoId, canal, cfgAgente, variaveis (todas as do prompt), mensagemLead,
//        custoAnteriorUsd, horariosOfertados, executores? (só a avaliação troca as ferramentas por dados do caso) }
export async function executarTurno(ctx) {
  const prompt = promptAgente();
  const sistema = renderizarPrompt(prompt.texto, ctx.variaveis);
  const estado = novoEstado(ctx.horariosOfertados || []);
  const exec = { ...ctx, estado };
  const { passosMax, custoMaxConversaUsd } = ctx.cfgAgente.limites;
  const reg = { prompt: { versao: prompt.versao, sha: prompt.sha }, modelo: null, chamadas: [], passos: 0, uso: { entrada: 0, saida: 0, cacheLeitura: 0, cacheEscrita: 0 }, custoUsd: 0, bruto: null, validacao: null, falha: null, estado };
  const mensagens = [{ papel: 'usuario', conteudo: `<mensagem_lead>\n${limparValorPrompt(ctx.mensagemLead, 8000)}\n</mensagem_lead>` }];
  const permitidos = camposPermitidos(ctx.cfgAgente);

  for (;;) {
    if (reg.passos >= passosMax) {
      reg.falha = { tipo: 'passos', detalhe: `Limite de ${passosMax} passos por mensagem atingido.` };
      return reg;
    }
    if ((ctx.custoAnteriorUsd || 0) + reg.custoUsd >= custoMaxConversaUsd) {
      reg.falha = { tipo: 'custo', detalhe: `Limite de US$ ${custoMaxConversaUsd} por conversa atingido.` };
      return reg;
    }
    let r;
    try {
      r = await chamarModelo({ sistema, mensagens, ferramentas: contratoFerramentas(), maxTokens: 1024 });
    } catch (err) {
      if (!(err instanceof ModeloError)) throw err;
      reg.falha = { tipo: err.tipo === 'tempo' ? 'tempo' : 'modelo', detalhe: err.message };
      return reg;
    }
    reg.passos += 1;
    reg.modelo = r.modelo;
    for (const k of Object.keys(reg.uso)) reg.uso[k] += r.uso[k] || 0;
    reg.custoUsd += r.custoUsd;

    const usos = r.conteudo.filter((b) => b.tipo === 'ferramenta');
    if (r.parada === 'ferramenta' && usos.length) {
      mensagens.push({ papel: 'assistente', conteudo: r.conteudo });
      const resultados = [];
      for (const u of usos) {
        const v = validarParametros(u.nome, u.entrada, { camposPermitidos: permitidos, horariosOfertados: estado.horariosOfertados });
        const chamada = { ferramenta: u.nome, entrada: u.entrada, ok: v.ok };
        if (!v.ok) {
          chamada.erro = v.erro;
          resultados.push({ tipo: 'resultado', id: u.id, conteudo: v.erro, erro: true });
        } else {
          const saida = await (ctx.executores || EXECUTORES)[u.nome](exec, v.valor);
          chamada.resultado = String(saida).slice(0, 2000);
          resultados.push({ tipo: 'resultado', id: u.id, conteudo: saida });
        }
        reg.chamadas.push(chamada);
      }
      mensagens.push({ papel: 'usuario', conteudo: resultados });
      continue;
    }
    if (r.parada === 'limite') {
      reg.falha = { tipo: 'formato', detalhe: 'A resposta do modelo foi cortada.' };
      return reg;
    }
    reg.bruto = r.conteudo
      .filter((b) => b.tipo === 'texto')
      .map((b) => b.texto)
      .join('')
      .slice(0, 8000);
    reg.validacao = validarSaida(reg.bruto, {
      canal: ctx.canal,
      fontesPermitidas: [...estado.fontes],
      textoBase: estado.textoBase.join('\n'),
      agendou: Boolean(estado.agendamento),
    });
    return reg;
  }
}
