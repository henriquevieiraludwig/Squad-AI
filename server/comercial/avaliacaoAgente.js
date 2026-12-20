// Gestor Comercial IA, fase 4.5: roda os 12 casos de teste contra o agente (mesmo turno, mesmo prompt, mesmo
// validador da produção). As ferramentas são trocadas por dados do caso: nada toca o banco nem a agenda, e nenhuma
// empresa real entra na avaliação. O modelo é o configurado (falso no `npm test`, real no script manual).
import { executarTurno } from './agente.js';
import { promptAgente } from './prompts.js';
import { limparConfigAgente, variaveisDaConfig, limparValorPrompt } from '../../domain/agenteComercial.js';
import { CASOS, EMPRESA_AVALIACAO, avaliarCaso, resumoRodada } from '../../domain/casosAgenteComercial.js';

const escAttr = (s) => String(s).replace(/["<>]/g, ' ');

function executoresDoCaso(caso) {
  return {
    async buscar_conhecimento(ctx) {
      const base = caso.base || [];
      if (!base.length) return '<trechos_base>\nNenhum trecho da base responde a esta consulta.\n</trechos_base>';
      const partes = base.map((t) => {
        ctx.estado.fontes.add(t.fonte);
        ctx.estado.textoBase.push(t.texto);
        return `<trecho fonte="${t.fonte}" titulo="${escAttr(t.titulo)}">\n${limparValorPrompt(t.texto, 2000)}\n</trecho>`;
      });
      return `<trechos_base>\n${partes.join('\n')}\n</trechos_base>`;
    },
    async obter_lead() {
      return JSON.stringify({ nome: '', etapa: caso.dadosLead ? 'qualificado' : 'em_qualificacao', qualificacao: caso.dadosLead || {} });
    },
    async atualizar_lead(ctx, { campos }) {
      Object.assign(ctx.estado.leadAtualizado, campos);
      return JSON.stringify({ registrado: Object.keys(campos) });
    },
    async consultar_horarios(ctx) {
      if (!caso.horarios) return JSON.stringify({ disponivel: false, motivo: 'A empresa não tem agenda conectada. Faça o handoff para uma pessoa marcar a reunião.' });
      ctx.estado.horariosNovos = caso.horarios.map((h) => h.inicio);
      ctx.estado.textoBase.push(caso.horarios.map((h) => h.texto).join(' '), `${ctx.cfgAgente.agenda.reuniaoMinutos} minutos`);
      return JSON.stringify({ disponivel: true, duracaoMinutos: ctx.cfgAgente.agenda.reuniaoMinutos, horarios: caso.horarios });
    },
    async agendar_reuniao(ctx, { horario }) {
      const h = (caso.horarios || []).find((x) => Date.parse(x.inicio) === Date.parse(horario));
      ctx.estado.agendamento = { horario, duracaoMinutos: ctx.cfgAgente.agenda.reuniaoMinutos };
      if (h) ctx.estado.textoBase.push(h.texto, `${ctx.cfgAgente.agenda.reuniaoMinutos} minutos`);
      return JSON.stringify({ registrado: true, horario, texto: h?.texto, observacao: 'O horário fica confirmado depois que a equipe aprovar a resposta.' });
    },
    async solicitar_handoff(ctx, { motivo, resumo }) {
      ctx.estado.handoff = { motivo, resumo, origem: 'agente' };
      return 'Handoff registrado. Avise o lead, em uma frase, que uma pessoa da equipe vai continuar a conversa.';
    },
  };
}

// Uma execução de um caso. Devolve { id, passou, falhas, saida, chamadas, custoUsd, passos, duracaoMs, modelo }.
export async function rodarCaso(caso) {
  const cfgAgente = limparConfigAgente(EMPRESA_AVALIACAO.config);
  const variaveis = {
    ...variaveisDaConfig(cfgAgente),
    empresa_nome: EMPRESA_AVALIACAO.nome,
    canal: caso.canal === 'whatsapp' ? 'WhatsApp' : 'e-mail',
    janela_aberta: caso.canal === 'whatsapp' ? 'sim' : 'não se aplica',
    estado_conversa: caso.estadoConversa,
    dados_do_lead: JSON.stringify({ nome: '', etapa: caso.dadosLead ? 'qualificado' : 'em_qualificacao', ...(caso.dadosLead || {}) }),
    resumo_conversa: caso.resumo,
  };
  const inicio = Date.now();
  const reg = await executarTurno({
    orgId: 0,
    conversaId: 0,
    contatoId: 0,
    canal: caso.canal,
    cfgAgente,
    variaveis,
    mensagemLead: caso.mensagem,
    custoAnteriorUsd: 0,
    horariosOfertados: caso.horariosOfertados || [],
    executores: executoresDoCaso(caso),
  });
  const r = { saida: reg.validacao?.ok ? reg.validacao.saida : null, validacao: reg.validacao, falha: reg.falha, chamadas: reg.chamadas, estado: reg.estado };
  const nota = avaliarCaso(caso, r, { promptTexto: promptAgente().texto });
  return {
    id: caso.id,
    passou: nota.passou,
    falhas: nota.falhas,
    saida: r.saida,
    bruto: r.saida ? undefined : reg.bruto,
    chamadas: reg.chamadas.map((c) => ({ ferramenta: c.ferramenta, entrada: c.entrada, ok: c.ok })),
    custoUsd: reg.custoUsd,
    passos: reg.passos,
    duracaoMs: Date.now() - inicio,
    modelo: reg.modelo,
  };
}

// Rodada completa: cada caso `execucoes` vezes, em sequência. aoTerminar(resultado) para mostrar o progresso.
export async function rodarAvaliacao({ execucoes = 5, ids = null, aoTerminar = () => {} } = {}) {
  const casos = ids ? CASOS.filter((c) => ids.includes(c.id)) : CASOS;
  const resultados = [];
  for (const caso of casos) {
    for (let i = 0; i < execucoes; i += 1) {
      const x = { ...(await rodarCaso(caso)), execucao: i + 1 };
      resultados.push(x);
      aoTerminar(x);
    }
  }
  const prompt = promptAgente();
  return {
    em: new Date().toISOString(),
    prompt: { versao: prompt.versao, sha: prompt.sha },
    modelo: resultados.find((x) => x.modelo)?.modelo || null,
    execucoesPorCaso: execucoes,
    custoUsd: resultados.reduce((s, x) => s + (x.custoUsd || 0), 0),
    resumo: resumoRodada(resultados),
    resultados,
  };
}
