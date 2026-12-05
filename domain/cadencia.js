// Horário comercial da empresa e diretrizes de cadência (T-407). Fuso de Brasília (sem horário de verão).
// Fora do horário nada sai: a tarefa agendada é adiada para a próxima abertura.
// A diretriz "nada no domingo" (ou no sábado) fecha o dia inteiro, mesmo que o horário diga outra coisa.
// Sem dependência de server/.

export class CadenciaError extends Error {}

export const FUSO = 'America/Sao_Paulo';
const OFFSET_MIN = -180;
const MS_MIN = 60_000;
export const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export const HORARIO_PADRAO = Object.freeze({
  dias: {
    0: null,
    1: { abre: '08:00', fecha: '18:00' },
    2: { abre: '08:00', fecha: '18:00' },
    3: { abre: '08:00', fecha: '18:00' },
    4: { abre: '08:00', fecha: '18:00' },
    5: { abre: '08:00', fecha: '18:00' },
    6: { abre: '08:00', fecha: '12:00' },
  },
});

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const minutos = (t) => {
  const m = HHMM.exec(String(t || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

// Confere e normaliza o horário: cada dia é null (fechado) ou { abre, fecha } com abre < fecha.
export function validarHorario(h) {
  const dias = {};
  for (let d = 0; d < 7; d++) {
    const v = h?.dias?.[d] ?? h?.dias?.[String(d)] ?? null;
    if (!v) {
      dias[d] = null;
      continue;
    }
    const a = minutos(v.abre);
    const f = minutos(v.fecha);
    if (a === null || f === null) throw new CadenciaError(`${DIAS[d]}: use o formato HH:MM.`);
    if (a >= f) throw new CadenciaError(`${DIAS[d]}: a abertura precisa ser antes do fechamento.`);
    dias[d] = { abre: v.abre, fecha: v.fecha };
  }
  if (!Object.values(dias).some(Boolean)) throw new CadenciaError('Deixe ao menos um dia aberto.');
  return { dias };
}

// Dias que as diretrizes do dono fecham: "nada no domingo", "não mandar mensagem sábado", "sem cobrança aos domingos".
const NEGA = /\b(nada|nenhum|nenhuma|não|nao|sem|nunca)\b/i;
const DIA_RE = [
  [0, /\bdomingos?\b/i],
  [6, /\bs[áa]bados?\b/i],
];
const PARCIAL = /^\s*(à|a|de|pela|após|apos|depois|antes|até|ate|manhã|manha|tarde|noite)(?=[\s,.;]|$)/i;
export function diasFechadosPorDiretriz(textos = []) {
  const out = new Set();
  for (const t of textos) {
    const s = String(t || '');
    if (!NEGA.test(s)) continue;
    for (const [d, re] of DIA_RE) {
      const m = re.exec(s);
      // "sábado à tarde", "domingo depois das 14h": fecha só parte do dia, então não fecha o dia inteiro.
      if (m && !PARCIAL.test(s.slice(m.index + m[0].length, m.index + m[0].length + 25))) out.add(d);
    }
  }
  return out;
}

// Horário que vale de fato: o cadastrado, com os dias fechados pelas diretrizes.
export function horarioEfetivo(horario, diretrizes = []) {
  const base = horario ? validarHorario(horario) : validarHorario(HORARIO_PADRAO);
  const fechados = diasFechadosPorDiretriz(diretrizes);
  const dias = { ...base.dias };
  for (const d of fechados) dias[d] = null;
  return { dias, fechadosPorDiretriz: [...fechados].sort() };
}

const local = (instante) => new Date(new Date(instante).getTime() + OFFSET_MIN * MS_MIN);
const instanteDe = (y, m, d, min) => new Date(Date.UTC(y, m, d, 0, min) - OFFSET_MIN * MS_MIN);

export function dentroDoHorario(instante, horario) {
  const l = local(instante);
  const dia = horario.dias[l.getUTCDay()];
  if (!dia) return false;
  const agora = l.getUTCHours() * 60 + l.getUTCMinutes();
  return agora >= minutos(dia.abre) && agora < minutos(dia.fecha);
}

// O próprio instante, se estiver no horário; senão, a próxima abertura. null se não houver dia aberto.
export function proximaAbertura(instante, horario) {
  if (dentroDoHorario(instante, horario)) return new Date(instante);
  const l = local(instante);
  const agora = l.getUTCHours() * 60 + l.getUTCMinutes();
  for (let i = 0; i < 8; i++) {
    const dia = new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate() + i));
    const h = horario.dias[dia.getUTCDay()];
    if (!h) continue;
    const abre = minutos(h.abre);
    if (i === 0 && agora >= abre) continue;
    return instanteDe(dia.getUTCFullYear(), dia.getUTCMonth(), dia.getUTCDate(), abre);
  }
  return null;
}

// Frase curta para o prompt e para a tela: "segunda a sexta 08:00–18:00; sábado 08:00–12:00; domingo fechado".
export function descreverHorario(horario) {
  const partes = [];
  let i = 1;
  const ordem = [1, 2, 3, 4, 5, 6, 0];
  while (i <= 7) {
    const d = ordem[i - 1];
    const h = horario.dias[d];
    let j = i;
    while (j < 7 && JSON.stringify(horario.dias[ordem[j]]) === JSON.stringify(h)) j++;
    const nome = j - i > 1 ? `${DIAS[d]} a ${DIAS[ordem[j - 1]]}` : j > i ? `${DIAS[d]} e ${DIAS[ordem[j - 1]]}` : DIAS[d];
    partes.push(h ? `${nome} ${h.abre}–${h.fecha}` : `${nome} fechado`);
    i = j + 1;
  }
  return partes.join('; ');
}
