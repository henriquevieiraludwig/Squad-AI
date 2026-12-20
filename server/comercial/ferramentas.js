// Gestor Comercial IA: execução das ferramentas do agente. Empresa, conversa e contato vêm do servidor (ctx), nunca
// do modelo; os parâmetros chegam já validados (domain/ferramentasComercial.js). O que volta para o modelo é o mínimo
// necessário: nome e respostas de qualificação do lead, nunca telefone ou e-mail.
// Escritas que mudam o rumo da conversa (handoff, reunião) ficam no estado do turno e o orquestrador aplica no fim.
import { comOrg } from './banco.js';
import { buscarConhecimento } from './busca.js';
import { consultarHorarios, reservarHorario } from './agenda.js';
import { textoHorario } from '../../domain/agendaComercial.js';
import { limparValorPrompt, CAMPOS_CONTATO } from '../../domain/agenteComercial.js';
import { limparNome } from '../../shared/comercial.js';

const escAttr = (s) => String(s).replace(/["<>]/g, ' ');

// ctx: { orgId, conversaId, contatoId, cfgAgente, estado: { fontes:Set, textoBase:[], handoff, agendamento, horariosOfertados, leadAtualizado } }
export const EXECUTORES = {
  async buscar_conhecimento(ctx, { consulta }) {
    const r = await buscarConhecimento(ctx.orgId, consulta, { limite: 4, lacuna: { origem: 'conversa', conversaId: ctx.conversaId } });
    ctx.estado.buscas.push({ consulta, evidencia: r.evidencia, trechos: r.resultados.map((x) => x.trechoId), lacunaId: r.lacunaId || null });
    if (!r.evidencia || !r.resultados.length) return '<trechos_base>\nNenhum trecho da base responde a esta consulta.\n</trechos_base>';
    const partes = r.resultados.map((x) => {
      ctx.estado.fontes.add(String(x.documentoId));
      ctx.estado.textoBase.push(x.texto);
      return `<trecho fonte="${x.documentoId}" titulo="${escAttr(x.titulo).slice(0, 120)}">\n${limparValorPrompt(x.texto, 2000)}\n</trecho>`;
    });
    return `<trechos_base>\n${partes.join('\n')}\n</trechos_base>`;
  },

  async obter_lead(ctx) {
    const r = await comOrg(ctx.orgId, async (t) => {
      const k = await t.get('SELECT nome FROM com_contatos WHERE id = $1', [ctx.contatoId]);
      const l = await t.get('SELECT etapa, qualificacao FROM com_leads WHERE contato_id = $1 ORDER BY id DESC LIMIT 1', [ctx.contatoId]);
      return { nome: k?.nome || '', etapa: l?.etapa || 'novo', qualificacao: l?.qualificacao || {} };
    });
    return JSON.stringify(r);
  },

  async atualizar_lead(ctx, { campos }) {
    await comOrg(ctx.orgId, async (t) => {
      const qual = { ...campos };
      if (qual.nome) {
        await t.run('UPDATE com_contatos SET nome = $2, atualizado_em = now() WHERE id = $1', [ctx.contatoId, limparNome(qual.nome)]);
        delete qual.nome;
      }
      if (Object.keys(qual).length || campos.nome) {
        await t.run(
          `UPDATE com_leads SET qualificacao = qualificacao || $2::jsonb, atualizado_em = now(),
                  etapa = CASE WHEN etapa = 'novo' THEN 'em_qualificacao' ELSE etapa END
            WHERE id = (SELECT id FROM com_leads WHERE contato_id = $1 ORDER BY id DESC LIMIT 1)`,
          [ctx.contatoId, JSON.stringify(qual)],
        );
      }
    });
    Object.assign(ctx.estado.leadAtualizado, campos);
    return JSON.stringify({ registrado: Object.keys(campos) });
  },

  async consultar_horarios(ctx, { periodo }) {
    const r = await consultarHorarios(ctx, periodo);
    if (r.disponivel) {
      ctx.estado.horariosNovos = r.horarios.map((h) => h.inicio);
      ctx.estado.textoBase.push(r.horarios.map((h) => h.texto).join(' '), `${ctx.cfgAgente.agenda.reuniaoMinutos} minutos`);
    }
    return JSON.stringify(r);
  },

  async agendar_reuniao(ctx, { horario }) {
    const r = await reservarHorario(ctx, horario);
    // O texto do horário escolhido entra na base desta resposta (o validador confere datas e horas da mensagem).
    const texto = textoHorario(horario, ctx.cfgAgente.horario.fuso);
    ctx.estado.textoBase.push(texto, `${ctx.cfgAgente.agenda.reuniaoMinutos} minutos`);
    return JSON.stringify({ ...r, texto });
  },

  async solicitar_handoff(ctx, { motivo, resumo }) {
    ctx.estado.handoff = { motivo, resumo, origem: 'agente' };
    return 'Handoff registrado. Avise o lead, em uma frase, que uma pessoa da equipe vai continuar a conversa.';
  },
};

export const camposDeContato = CAMPOS_CONTATO;
