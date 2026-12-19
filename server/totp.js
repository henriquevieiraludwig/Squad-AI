// Código de verificação em duas etapas (TOTP, RFC 6238): 6 dígitos, passo de 30 s, SHA-1.
// Funciona com Google Authenticator, Microsoft Authenticator, 1Password e similares.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALFABETO[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALFABETO[(value << (5 - bits)) & 31];
  return out;
}

export function fromBase32(str) {
  const clean = String(str).replace(/=+$/, '').replace(/\s/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out = [];
  for (const c of clean) {
    const i = ALFABETO.indexOf(c);
    if (i < 0) throw new Error('segredo inválido');
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const novoSegredo = () => base32(randomBytes(20));

export function codigo(segredo, instante = Date.now()) {
  const contador = Math.floor(instante / 30_000);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(contador));
  const h = createHmac('sha1', fromBase32(segredo)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

// Aceita o código do passo atual e de um passo antes ou depois (relógio do celular adiantado ou atrasado).
export function confere(segredo, recebido, instante = Date.now()) {
  const r = String(recebido || '').replace(/\D/g, '');
  if (r.length !== 6) return false;
  return [-1, 0, 1].some((k) => {
    const c = Buffer.from(codigo(segredo, instante + k * 30_000));
    return timingSafeEqual(c, Buffer.from(r));
  });
}

export const otpauth = (segredo, conta, emissor = 'PENN App') =>
  `otpauth://totp/${encodeURIComponent(`${emissor}:${conta}`)}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&digits=6&period=30`;

// Como confere, mas devolve o passo (contador de 30 s) do código aceito, ou null. Serve para recusar o mesmo código
// duas vezes (reuso de um código visto por alguém por cima do ombro ou capturado).
export function passoDoCodigo(segredo, recebido, instante = Date.now()) {
  const r = String(recebido || '').replace(/\D/g, '');
  if (r.length !== 6) return null;
  let achado = null;
  for (const k of [-1, 0, 1]) {
    const t = instante + k * 30_000;
    if (timingSafeEqual(Buffer.from(codigo(segredo, t)), Buffer.from(r))) achado = Math.floor(t / 30_000);
  }
  return achado;
}
