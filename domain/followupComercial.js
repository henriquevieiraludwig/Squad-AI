// Gestor Comercial IA, fase 5.2: follow-up com cadência. Regras puras (sem banco), testadas.
// Os textos de follow-up são escritos pela empresa na configuração (o modelo não escreve lembrete); o código decide
// quando cada passo sai e quando a cadência para:
//   - o lead respondeu (a vez é do agente), pediu para parar (opt-out) ou foi anonimizado;
//   - a conversa está com uma pessoa (handoff), encerrada ou com o agente pausado;
//   - o lead saiu das etapas escolhidas, a cadência acabou ou há rascunho esperando aprovação;
//   - fora do horário de atendimento (espera a próxima abertura);
//   - WhatsApp fora da janela de 24 horas: só com modelo aprovado pela Meta no passo; sem modelo, para.
import { conferirTemplate, janelaWhatsApp } from './comercial.js';
import { dentroDoHorario } from './agenteComercial.js';

export const MAX_PASSOS_FOLLOWUP = 3;
const HORA = 3600 * 1000;

const primeiroNome = (nome) => String(nome || '').trim().split(/\s+/)[0] || '';

// Parâmetros do modelo do passo: nenhum, ou um só (o primeiro nome do contato). Mais que isso não é aceito.
export function parametrosDoModelo(template, contato) {
  const n = Number(template?.variaveis || 0);
  if (n === 0) return { ok: true, parametros: [] };
  if (n === 1) {
    const nome = primeiroNome(contato?.nome);
    return nome ? { ok: true, parametros: [nome] } : { ok: false, motivo: 'o modelo pede o nome do contato, que não foi informado' };
  }
  return { ok: false, motivo: 'o modelo do follow-up pode ter no máximo uma variável (o nome do contato)' };
}

// x: { cfg: { ativo, etapas, passos: [{ horas, texto, template }] }, modo, canalAtivo, contato, conversa, etapa,
//      ultimaEntradaEm, ultimaSaidaEm, leadPorUltimo (a última mensagem da conversa é do lead), feitos (passos já disparados desde a última mensagem do lead),
//      rascunhoPendente, horario, templates, agora }
// Devolve { acao: 'nenhum', motivo } | { acao: 'aguardar', motivo, em } | { acao: 'criar', indice, passo, forma, template, parametros }.
export function decidirFollowup(x) {
  const nenhum = (motivo) => ({ acao: 'nenhum', motivo });
  const cfg = x.cfg || {};
  if (!cfg.ativo || !cfg.passos?.length) return nenhum('follow-up desligado');
  if (!['aprovacao', 'automatico'].includes(x.modo)) return nenhum('modo sombra');
  if (x.contato?.anonimizado_em) return nenhum('contato anonimizado');
  if (x.contato?.opt_out_em) return nenhum('contato pediu para não receber mensagens');
  if (!x.canalAtivo) return nenhum('canal desligado no Comercial');
  if (x.conversa?.estado === 'com_pessoa') return nenhum('conversa com uma pessoa (handoff)');
  if (x.conversa?.estado !== 'aberta') return nenhum('conversa encerrada');
  if (x.conversa?.agente_pausado) return nenhum('agente pausado nesta conversa');
  if (!(cfg.etapas || []).includes(x.etapa || 'novo')) return nenhum('etapa do lead fora do follow-up');
  if (!x.ultimaSaidaEm) return nenhum('nenhuma mensagem enviada ao lead ainda');
  // Pela ordem das mensagens (id), não pelo horário: o WhatsApp informa a hora da entrada só em segundos.
  if (x.leadPorUltimo) return nenhum('o lead respondeu por último');
  if (x.rascunhoPendente) return nenhum('há rascunho esperando aprovação');
  const indice = x.feitos || 0;
  if (indice >= cfg.passos.length) return nenhum('cadência concluída');
  const passo = cfg.passos[indice];
  const agora = x.agora || new Date();
  const em = new Date(new Date(x.ultimaSaidaEm).getTime() + passo.horas * HORA);
  if (agora < em) return { acao: 'aguardar', motivo: 'antes do prazo do passo', em };
  if (!dentroDoHorario(x.horario, agora)) return { acao: 'aguardar', motivo: 'fora do horário de atendimento', em };

  if (x.conversa.canal === 'whatsapp' && !janelaWhatsApp(x.ultimaEntradaEm, agora).aberta) {
    if (!passo.template) return nenhum('fora da janela de 24 horas do WhatsApp e o passo não tem modelo aprovado');
    const t = (x.templates || []).find((m) => m.nome === passo.template);
    const p = parametrosDoModelo(t, x.contato);
    if (!p.ok) return nenhum(p.motivo);
    const c = conferirTemplate(x.templates, passo.template, p.parametros);
    if (!c.ok) return nenhum(c.erro);
    return { acao: 'criar', indice, passo, forma: 'modelo', template: { nome: passo.template, parametros: p.parametros } };
  }
  if (!passo.texto) return nenhum('o passo só tem modelo e a conversa não precisa dele; escreva também um texto');
  return { acao: 'criar', indice, passo, forma: 'texto', template: null };
}

// O follow-up sai sozinho (modo automático) só nas etapas do automático e dentro do limite diário da conversa.
// Senão vira rascunho para uma pessoa aprovar.
export function followupAutomatico({ modo, automatico, etapa, enviadosHoje }) {
  if (modo !== 'automatico') return false;
  if (!(automatico?.etapas || []).includes(etapa || 'novo')) return false;
  return (enviadosHoje || 0) < (automatico?.maxPorConversaDia || 0);
}
