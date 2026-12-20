// Gestor Comercial IA, fase 4.4: horários livres para reunião. Cálculo puro: horário de atendimento da empresa,
// eventos ocupados da agenda, antecedência mínima e duração da reunião. Sem biblioteca de datas: o fuso sai do Intl.

const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const minutosDe = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const dois = (n) => String(n).padStart(2, '0');

// Partes da data e hora locais de um instante num fuso.
export function partesLocais(instante, fuso) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short', hourCycle: 'h23' })
      .formatToParts(new Date(instante))
      .map((x) => [x.type, x.value]),
  );
  return {
    ano: Number(p.year),
    mes: Number(p.month),
    dia: Number(p.day),
    hora: Number(p.hour),
    minuto: Number(p.minute),
    segundo: Number(p.second),
    diaSemana: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday),
  };
}

export const dataLocal = (instante, fuso) => {
  const p = partesLocais(instante, fuso);
  return `${p.ano}-${dois(p.mes)}-${dois(p.dia)}`;
};

// Diferença entre a hora local do fuso e o UTC, em ms, num instante.
function deslocamento(instanteMs, fuso) {
  const p = partesLocais(instanteMs, fuso);
  return Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto, p.segundo) - Math.floor(instanteMs / 1000) * 1000;
}

// Instante (ms UTC) de uma data e hora locais num fuso ('2026-12-22', '14:00').
export function instanteLocal(data, hhmm, fuso) {
  const [a, m, d] = data.split('-').map(Number);
  const ingenuo = Date.UTC(a, m - 1, d, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3, 5)));
  let t = ingenuo - deslocamento(ingenuo, fuso);
  t = ingenuo - deslocamento(t, fuso); // segunda passada acerta a virada de horário de verão
  return t;
}

const somarDias = (data, n) => {
  const [a, m, d] = data.split('-').map(Number);
  const x = new Date(Date.UTC(a, m - 1, d + n));
  return `${x.getUTCFullYear()}-${dois(x.getUTCMonth() + 1)}-${dois(x.getUTCDate())}`;
};

// Texto do horário para o lead: "terça-feira, 22/12, às 14h" (no fuso da empresa).
export function textoHorario(instante, fuso) {
  const p = partesLocais(instante, fuso);
  const hora = p.minuto ? `${p.hora}h${dois(p.minuto)}` : `${p.hora}h`;
  return `${DIAS_SEMANA[p.diaSemana]}, ${dois(p.dia)}/${dois(p.mes)}, às ${hora}`;
}

// Algum evento ocupado cruza o intervalo [inicio, fim)?
export function conflita(inicioMs, fimMs, ocupados) {
  return (ocupados || []).some((o) => {
    const a = new Date(o.inicio).getTime();
    const b = new Date(o.fim).getTime();
    return Number.isFinite(a) && Number.isFinite(b) && inicioMs < b && fimMs > a;
  });
}

export const JANELA_DIAS = 10; // "próximos dias": até 10 dias corridos
export const MAX_DIAS_A_FRENTE = 60; // data pedida pelo lead: até 60 dias
export const MAX_OPCOES = 3;
const PASSO_MIN = 30;

// Janela que precisa ser lida da agenda para um período.
export function janelaDoPeriodo(periodo, agora, fuso) {
  const hoje = dataLocal(agora, fuso);
  if (periodo && periodo !== 'proximos_dias') return { de: instanteLocal(periodo, '00:00', fuso), ate: instanteLocal(somarDias(periodo, 1), '00:00', fuso), datas: [periodo] };
  const datas = Array.from({ length: JANELA_DIAS + 1 }, (_, i) => somarDias(hoje, i));
  return { de: instanteLocal(hoje, '00:00', fuso), ate: instanteLocal(somarDias(hoje, JANELA_DIAS + 1), '00:00', fuso), datas };
}

// Data pedida fora do alcance (passado ou longe demais)? Devolve o motivo, ou null.
export function periodoForaDoAlcance(periodo, agora, fuso) {
  if (!periodo || periodo === 'proximos_dias') return null;
  const hoje = dataLocal(agora, fuso);
  if (periodo < hoje) return 'Essa data já passou.';
  if (periodo > somarDias(hoje, MAX_DIAS_A_FRENTE)) return `Só é possível marcar até ${MAX_DIAS_A_FRENTE} dias à frente.`;
  return null;
}

// Horários livres: dentro do horário de atendimento, depois da antecedência mínima, sem cruzar evento ocupado.
// Devolve até MAX_OPCOES opções: em "próximos dias", a primeira de cada dia (dias diferentes); numa data, espalhadas.
// horario: { dias:[0..6], inicio:'HH:MM', fim:'HH:MM', fuso }
export function horariosLivres({ horario, ocupados = [], agora = Date.now(), duracaoMin = 30, antecedenciaHoras = 2, periodo = 'proximos_dias' }) {
  if (!horario?.dias?.length || !horario.inicio || !horario.fim) return [];
  const fuso = horario.fuso || 'America/Sao_Paulo';
  if (periodoForaDoAlcance(periodo, agora, fuso)) return [];
  const minimo = new Date(agora).getTime() + antecedenciaHoras * 3600_000;
  const durMs = duracaoMin * 60_000;
  const ini = minutosDe(horario.inicio);
  const fim = minutosDe(horario.fim);
  const porDia = [];
  for (const data of janelaDoPeriodo(periodo, agora, fuso).datas) {
    const diaSemana = new Date(`${data}T12:00:00Z`).getUTCDay();
    if (!horario.dias.includes(diaSemana)) continue;
    const livres = [];
    for (let m = ini; m + duracaoMin <= fim; m += PASSO_MIN) {
      const s = instanteLocal(data, `${dois(Math.floor(m / 60))}:${dois(m % 60)}`, fuso);
      if (s < minimo || conflita(s, s + durMs, ocupados)) continue;
      livres.push(s);
    }
    if (livres.length) porDia.push(livres);
  }
  let escolhidos;
  if (periodo && periodo !== 'proximos_dias') {
    const l = porDia[0] || [];
    escolhidos = l.length <= MAX_OPCOES ? l : [...new Set([l[0], l[Math.floor((l.length - 1) / 2)], l[l.length - 1]])];
  } else {
    escolhidos = porDia.slice(0, MAX_OPCOES).map((l) => l[0]);
  }
  return escolhidos.map((s) => ({ inicio: new Date(s).toISOString(), fim: new Date(s + durMs).toISOString(), texto: textoHorario(s, fuso) }));
}

// Um horário escolhido ainda vale? (antecedência e horário de atendimento; a agenda é conferida à parte)
export function horarioAindaValido({ horario, inicio, agora = Date.now(), duracaoMin = 30, antecedenciaHoras = 2 }) {
  const s = new Date(inicio).getTime();
  if (!Number.isFinite(s)) return false;
  if (s < new Date(agora).getTime() + antecedenciaHoras * 3600_000) return false;
  const fuso = horario?.fuso || 'America/Sao_Paulo';
  const p = partesLocais(s, fuso);
  const m = p.hora * 60 + p.minuto;
  return Boolean(horario?.dias?.includes(p.diaSemana)) && m >= minutosDe(horario.inicio) && m + duracaoMin <= minutosDe(horario.fim);
}
