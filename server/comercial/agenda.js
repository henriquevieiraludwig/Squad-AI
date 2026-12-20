// Gestor Comercial IA, fase 4.4: agenda da empresa para o agente. Lê os eventos ocupados da conta da empresa
// (Microsoft 365 ou Google Workspace, conectada em Configurações > Integrações), calcula os horários livres em
// domain/agendaComercial.js e, quando uma pessoa aprova o rascunho com o agendamento, confere a agenda de novo e cria
// o evento. Sem agenda ou com falha na leitura, o agente recebe "indisponível" e passa a conversa para uma pessoa.
import { comOrg } from './banco.js';
import { credentialsFor, ConnectorError } from '../connectors/index.js';
import { request } from '../connectors/http.js';
import { horariosLivres, janelaDoPeriodo, periodoForaDoAlcance, conflita, horarioAindaValido, textoHorario } from '../../domain/agendaComercial.js';

export class AgendaError extends Error {
  constructor(message, status = 409, codigo = 'conflito') {
    super(message);
    this.status = status;
    this.codigo = codigo;
  }
}

// MS_GRAPH_URL e GOOGLE_CALENDAR_URL só nos testes (provedores falsos).
const graphBase = () => process.env.MS_GRAPH_URL || 'https://graph.microsoft.com/v1.0';
const googleBase = () => process.env.GOOGLE_CALENDAR_URL || 'https://www.googleapis.com/calendar/v3';
const MAX_PAGINAS = 5;
const isoUtc = (ms) => new Date(ms).toISOString();

// Eventos ocupados da conta da empresa entre dois instantes: [{ inicio, fim }] em ISO (UTC).
export async function ocupadosNaAgenda(orgId, provedor, deMs, ateMs, fuso) {
  const { access_token: token } = await credentialsFor(orgId, provedor);
  const out = [];
  if (provedor === 'microsoft') {
    const q = new URLSearchParams({ startDateTime: isoUtc(deMs), endDateTime: isoUtc(ateMs), $select: 'start,end,showAs,isCancelled', $top: '100' });
    let url = `${graphBase()}/me/calendarView?${q}`;
    for (let i = 0; url && i < MAX_PAGINAS; i += 1) {
      const data = await request(url, { token, provider: 'Microsoft 365', headers: { Prefer: 'outlook.timezone="UTC"' } });
      for (const e of data?.value || []) {
        if (e.isCancelled || e.showAs === 'free' || e.showAs === 'workingElsewhere') continue;
        out.push({ inicio: utc(e.start?.dateTime), fim: utc(e.end?.dateTime) });
      }
      url = data?.['@odata.nextLink'] || null;
    }
  } else if (provedor === 'google') {
    let pagina = null;
    for (let i = 0; i < MAX_PAGINAS; i += 1) {
      const q = new URLSearchParams({ timeMin: isoUtc(deMs), timeMax: isoUtc(ateMs), singleEvents: 'true', maxResults: '250', timeZone: 'UTC', ...(pagina ? { pageToken: pagina } : {}) });
      const data = await request(`${googleBase()}/calendars/primary/events?${q}`, { token, provider: 'Google Workspace' });
      for (const e of data?.items || []) {
        if (e.status === 'cancelled' || e.transparency === 'transparent') continue;
        // Evento de dia inteiro: ocupa o dia todo no fuso da empresa.
        const ini = e.start?.dateTime ? utc(e.start.dateTime) : e.start?.date ? diaInteiro(e.start.date, fuso) : null;
        const fim = e.end?.dateTime ? utc(e.end.dateTime) : e.end?.date ? diaInteiro(e.end.date, fuso) : null;
        if (ini && fim) out.push({ inicio: ini, fim });
      }
      pagina = data?.nextPageToken;
      if (!pagina) break;
    }
  } else {
    throw new AgendaError('Agenda não configurada.', 422, 'sem_agenda');
  }
  return out.filter((o) => o.inicio && o.fim);
}

function utc(v) {
  if (!v) return null;
  const s = /(Z|[+-]\d{2}:?\d{2})$/.test(v) ? v : `${v}Z`;
  const t = new Date(s).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
const diaInteiro = (data, fuso) => {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: fuso, timeZoneName: 'longOffset' }).formatToParts(new Date(`${data}T12:00:00Z`)).find((x) => x.type === 'timeZoneName')?.value || 'GMT';
  const off = p === 'GMT' ? 'Z' : p.replace('GMT', '');
  return new Date(`${data}T00:00:00${off}`).toISOString();
};

// Reuniões que o próprio PENN já reservou ou criou (contam como ocupadas mesmo antes de a agenda mostrar).
async function reservasDoPenn(orgId, deMs, ateMs) {
  const rows = await comOrg(orgId, (t) => t.all("SELECT inicio, fim FROM com_reunioes WHERE status IN ('reservando', 'criada') AND inicio < $2 AND fim > $1", [isoUtc(deMs), isoUtc(ateMs)]));
  return rows.map((r) => ({ inicio: new Date(r.inicio).toISOString(), fim: new Date(r.fim).toISOString() }));
}

const SEM_AGENDA = 'A empresa não tem agenda conectada. Faça o handoff para uma pessoa marcar a reunião.';
const INDISPONIVEL = 'Agenda indisponível no momento. Faça o handoff para uma pessoa marcar a reunião.';

// ctx: { orgId, cfgAgente, estado, agora? }
export async function consultarHorarios(ctx, periodo = 'proximos_dias') {
  const { agenda, horario } = ctx.cfgAgente;
  if (!agenda?.provedor) return { disponivel: false, motivo: SEM_AGENDA };
  const agora = ctx.agora ? new Date(ctx.agora).getTime() : Date.now();
  const fora = periodoForaDoAlcance(periodo, agora, horario.fuso);
  if (fora) return { disponivel: false, motivo: `${fora} Pergunte outra data ao lead.` };
  const janela = janelaDoPeriodo(periodo, agora, horario.fuso);
  let ocupados;
  try {
    ocupados = [...(await ocupadosNaAgenda(ctx.orgId, agenda.provedor, janela.de, janela.ate, horario.fuso)), ...(await reservasDoPenn(ctx.orgId, janela.de, janela.ate))];
  } catch (err) {
    if (err instanceof ConnectorError || err instanceof AgendaError) {
      ctx.estado.falhaAgenda = err.message.slice(0, 200);
      return { disponivel: false, motivo: INDISPONIVEL };
    }
    throw err;
  }
  const horarios = horariosLivres({ horario, ocupados, agora, duracaoMin: agenda.reuniaoMinutos, antecedenciaHoras: agenda.antecedenciaHoras, periodo });
  if (!horarios.length) return { disponivel: false, motivo: periodo === 'proximos_dias' ? 'Sem horário livre nos próximos dias. Faça o handoff para uma pessoa marcar.' : 'Sem horário livre nessa data. Ofereça consultar outra data.' };
  return { disponivel: true, duracaoMinutos: agenda.reuniaoMinutos, horarios: horarios.map(({ inicio, texto }) => ({ inicio, texto })) };
}

// Com aprovação, o agente só registra a escolha; o evento é criado quando uma pessoa aprova o rascunho.
export async function reservarHorario(ctx, horario) {
  ctx.estado.agendamento = { horario, duracaoMinutos: ctx.cfgAgente.agenda.reuniaoMinutos };
  return { registrado: true, horario, observacao: 'O horário fica confirmado depois que a equipe aprovar a resposta.' };
}

async function criarEvento(orgId, provedor, { titulo, inicio, fim, convidado, descricao }) {
  const { access_token: token } = await credentialsFor(orgId, provedor);
  if (provedor === 'microsoft') {
    const ev = await request(`${graphBase()}/me/events`, {
      method: 'POST',
      token,
      provider: 'Microsoft 365',
      body: {
        subject: titulo,
        body: { contentType: 'Text', content: descricao },
        start: { dateTime: inicio.slice(0, 19), timeZone: 'UTC' },
        end: { dateTime: fim.slice(0, 19), timeZone: 'UTC' },
        attendees: convidado ? [{ emailAddress: { address: convidado }, type: 'required' }] : [],
        isOnlineMeeting: true,
        onlineMeetingProvider: 'teamsForBusiness',
      },
    });
    return { id: ev?.id || null, link: ev?.onlineMeeting?.joinUrl || ev?.webLink || null };
  }
  const ev = await request(`${googleBase()}/calendars/primary/events?sendUpdates=${convidado ? 'all' : 'none'}&conferenceDataVersion=1`, {
    method: 'POST',
    token,
    provider: 'Google Workspace',
    body: {
      summary: titulo,
      description: descricao,
      start: { dateTime: inicio, timeZone: 'UTC' },
      end: { dateTime: fim, timeZone: 'UTC' },
      attendees: convidado ? [{ email: convidado }] : [],
      conferenceData: { createRequest: { requestId: `penn-com-${orgId}-${Date.parse(inicio)}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
    },
  });
  return { id: ev?.id || null, link: ev?.hangoutLink || ev?.htmlLink || null };
}

// Aprovação de um rascunho com agendamento: confere de novo (antecedência, horário de atendimento, agenda externa e
// reservas do PENN), reserva o horário e cria o evento. Idempotente por rascunho: aprovar de novo devolve a mesma.
// Devolve { reuniao } ou lança AgendaError (409 quando o horário não está mais livre).
export async function confirmarReuniao(orgId, { cfgAgente, conversaId, mensagemId, agendamento, aprovadoPor, empresaNome, agora = Date.now() }) {
  const { agenda, horario } = cfgAgente;
  if (!agenda?.provedor) throw new AgendaError('A empresa não tem agenda conectada. Descarte o rascunho e marque a reunião com o lead.', 422, 'sem_agenda');
  const existente = await comOrg(orgId, (t) => t.get('SELECT * FROM com_reunioes WHERE mensagem_id = $1', [mensagemId]));
  if (existente?.status === 'criada') return { reuniao: existente, repetida: true };
  if (existente?.status === 'reservando') throw new AgendaError('Esta reunião já está sendo criada. Aguarde um instante.', 409, 'em_andamento');

  const duracao = Number(agendamento?.duracaoMinutos) || agenda.reuniaoMinutos;
  const inicioMs = new Date(agendamento?.horario).getTime();
  if (!horarioAindaValido({ horario, inicio: inicioMs, agora, duracaoMin: duracao, antecedenciaHoras: agenda.antecedenciaHoras })) {
    throw new AgendaError('O horário escolhido já não respeita a antecedência mínima ou o horário de atendimento. Descarte o rascunho para o agente oferecer outros.', 409, 'fora_da_regra');
  }
  const fimMs = inicioMs + duracao * 60_000;
  let ocupados;
  try {
    ocupados = await ocupadosNaAgenda(orgId, agenda.provedor, inicioMs, fimMs, horario.fuso);
  } catch (err) {
    if (err instanceof ConnectorError) throw new AgendaError(`Não foi possível conferir a agenda: ${err.message}`, 502, 'agenda_indisponivel');
    throw err;
  }
  if (conflita(inicioMs, fimMs, ocupados)) throw new AgendaError('O horário não está mais livre na agenda. Descarte o rascunho para o agente oferecer outros.', 409, 'ocupado');

  // Reserva no banco antes de criar o evento: o índice único por horário impede dois leads no mesmo início, e o
  // único por rascunho impede dois eventos para a mesma aprovação.
  const conv = await comOrg(orgId, (t) => t.get('SELECT c.contato_id, k.canal, k.endereco FROM com_conversas c JOIN com_contatos k ON k.id = c.contato_id WHERE c.id = $1', [conversaId]));
  if (!conv) throw new AgendaError('Conversa não encontrada.', 404, 'sem_conversa');
  let reuniao;
  try {
    reuniao = await comOrg(orgId, async (t) => {
      // Uma reunião sobreposta (não só com o mesmo início) também conflita.
      const cruza = await t.get("SELECT id FROM com_reunioes WHERE status IN ('reservando', 'criada') AND inicio < $2 AND fim > $1 AND mensagem_id <> $3 LIMIT 1", [isoUtc(inicioMs), isoUtc(fimMs), mensagemId]);
      if (cruza) throw new AgendaError('Outra reunião do Comercial já ocupa esse horário. Descarte o rascunho para o agente oferecer outros.', 409, 'ocupado');
      if (existente) {
        return t.get("UPDATE com_reunioes SET status = 'reservando', inicio = $2, fim = $3, provedor = $4, motivo = NULL, aprovado_por = $5, atualizado_em = now() WHERE id = $1 RETURNING *", [existente.id, isoUtc(inicioMs), isoUtc(fimMs), agenda.provedor, aprovadoPor]);
      }
      return t.get(
        "INSERT INTO com_reunioes (org_id, conversa_id, contato_id, mensagem_id, inicio, fim, provedor, status, aprovado_por) VALUES (current_setting('app.org_id')::int, $1, $2, $3, $4, $5, $6, 'reservando', $7) RETURNING *",
        [conversaId, conv.contato_id, mensagemId, isoUtc(inicioMs), isoUtc(fimMs), agenda.provedor, aprovadoPor],
      );
    });
  } catch (err) {
    if (err instanceof AgendaError) throw err;
    if (err?.code === '23505') throw new AgendaError('Outra reunião do Comercial já ocupa esse horário. Descarte o rascunho para o agente oferecer outros.', 409, 'ocupado');
    throw err;
  }

  const titulo = String(agenda.titulo || 'Conversa com {{empresa_nome}}').replace(/\{\{\s*empresa_nome\s*\}\}/g, empresaNome || 'a empresa').slice(0, 200);
  // Convite só para o e-mail que o próprio lead usou no canal de e-mail (nenhum dado além do necessário).
  const convidado = conv.canal === 'email' ? conv.endereco : null;
  const descricao = `Reunião marcada pelo agente do Comercial IA e aprovada pela equipe. Conversa nº ${conversaId} no PENN App.`;
  try {
    const ev = await criarEvento(orgId, agenda.provedor, { titulo, inicio: isoUtc(inicioMs), fim: isoUtc(fimMs), convidado, descricao });
    reuniao = await comOrg(orgId, async (t) => {
      const r = await t.get("UPDATE com_reunioes SET status = 'criada', evento_id = $2, link = $3, atualizado_em = now() WHERE id = $1 RETURNING *", [reuniao.id, ev.id, ev.link]);
      await t.run("UPDATE com_leads SET etapa = 'reuniao_agendada', atualizado_em = now() WHERE contato_id = $1 AND etapa NOT IN ('descartado', 'encerrado')", [conv.contato_id]);
      await t.run("UPDATE com_conversas SET horarios_ofertados = '[]' WHERE id = $1", [conversaId]);
      return r;
    });
  } catch (err) {
    const motivo = String(err?.message || 'falha').slice(0, 300);
    await comOrg(orgId, (t) => t.run("UPDATE com_reunioes SET status = 'falhou', motivo = $2, atualizado_em = now() WHERE id = $1", [reuniao.id, motivo]));
    if (err instanceof ConnectorError) throw new AgendaError(`A agenda recusou o evento: ${motivo}`, 502, 'falha_evento');
    throw err;
  }
  return { reuniao, texto: textoHorario(inicioMs, horario.fuso) };
}
