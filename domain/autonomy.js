// Escada de autonomia dos gestores de IA.
// 1 recomenda; 2 prepara e põe na fila de aprovação; 3 executa dentro de limite autorizado;
// 4 decide e executa dentro de política, com registro. Níveis 3 e 4 exigem limite numérico escrito e log.

export class AutonomyError extends Error {}

export const LEVEL_LABELS = { 1: 'Recomendar', 2: 'Preparar', 3: 'Executar', 4: 'Decidir e executar' };

// Normaliza a política de uma ferramenta. O gateway recusa "auto" sem limite em ação de escrita.
export function normalizePolicy({ mode, autonomyLevel, limit, risk = 'write' }) {
  if (!['off', 'approval', 'auto'].includes(mode)) throw new AutonomyError('Modo inválido.');
  if (mode === 'off') return { mode };
  const lvl = Number(autonomyLevel) || (mode === 'auto' ? 3 : 2);
  if (lvl < 1 || lvl > 4) throw new AutonomyError('Nível de autonomia vai de 1 a 4.');
  const lim = String(limit ?? '').trim().slice(0, 200);
  if (mode === 'auto' && risk === 'write') {
    if (lvl < 3) throw new AutonomyError('Executar sozinho exige nível 3 ou 4.');
    if (!lim) throw new AutonomyError('Para executar sozinho, escreva o limite autorizado (ex.: "até R$ 500" ou "lembretes dentro da cadência aprovada").');
  }
  if (mode === 'approval' && lvl > 2) return { mode, autonomyLevel: 2, limit: lim || null };
  return { mode, autonomyLevel: lvl, limit: lim || null };
}

// Decide no momento da ação: executa direto só se a política permitir; senão vai para a fila.
export function decide(policy, { risk = 'write', amount } = {}) {
  if (!policy || policy.mode === 'off') return 'bloqueada';
  if (risk === 'read') return policy.mode === 'auto' ? 'executa' : 'aprovacao';
  if (policy.mode !== 'auto') return 'aprovacao';
  if (!policy.limit || (policy.autonomyLevel || 0) < 3) return 'aprovacao';
  const cap = parseMoney(policy.limit);
  if (cap !== null && amount !== undefined && Number(amount) > cap) return 'aprovacao';
  return 'executa';
}

// Lê um teto em reais do texto do limite ("até R$ 1.500,00" → 1500). null quando o limite não é numérico.
export function parseMoney(text) {
  const m = String(text || '').match(/R\$\s*([\d.]+(?:,\d{1,2})?)/i);
  if (!m) return null;
  return Number(m[1].replace(/\./g, '').replace(',', '.'));
}
