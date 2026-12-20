// Gestor Comercial IA: regras puras usadas pelo servidor e pela tela (sem banco).

export const CANAIS = ['whatsapp', 'email'];

export const ETAPAS = [
  { id: 'novo', label: 'Novo' },
  { id: 'em_qualificacao', label: 'Em qualificação' },
  { id: 'qualificado', label: 'Qualificado' },
  { id: 'reuniao_agendada', label: 'Reunião agendada' },
  { id: 'com_pessoa', label: 'Com uma pessoa' },
  { id: 'descartado', label: 'Descartado' },
  { id: 'encerrado', label: 'Encerrado' },
];
export const ETAPA_IDS = ETAPAS.map((e) => e.id);

// Dados mínimos: o endereço é o que identifica o contato no canal. WhatsApp: só dígitos, com DDI (10 a 15 dígitos).
// E-mail: minúsculo e sem espaços. Devolve null se não for válido.
export function normalizarEndereco(canal, valor) {
  const v = String(valor ?? '').trim();
  if (canal === 'whatsapp') {
    const d = v.replace(/\D/g, '');
    return d.length >= 10 && d.length <= 15 ? d : null;
  }
  if (canal === 'email') {
    const e = v.toLowerCase();
    return e.length <= 254 && /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/.test(e) ? e : null;
  }
  return null;
}

// Para log e auditoria: nunca o endereço inteiro.
export function mascararEndereco(canal, endereco) {
  const v = String(endereco ?? '');
  if (canal === 'whatsapp') return v.length > 4 ? `${'*'.repeat(v.length - 4)}${v.slice(-4)}` : '****';
  const [u, d] = v.split('@');
  return d ? `${(u || '').slice(0, 1)}***@${d}` : '***';
}

// Nome livre vindo de fora: sem controle, sem marcação, curto.
export const limparNome = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
