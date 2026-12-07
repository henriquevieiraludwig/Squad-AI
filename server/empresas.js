// Nome de empresa não se repete dentro do mesmo parceiro: "Padaria São João", "padaria sao joao" e
// "Padaria São João." são a mesma empresa. Vale no cadastro, no console e na troca de nome.
import { db } from './db.js';

export const chaveNome = (nome) =>
  String(nome || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

export async function nomeEmUso(partnerId, nome, excetoId = null, q = db) {
  const alvo = chaveNome(nome);
  if (!alvo) return null;
  const rows = await q.all('SELECT id, name FROM organizations WHERE partner_id = $1', [partnerId]);
  return rows.find((o) => o.id !== excetoId && chaveNome(o.name) === alvo) || null;
}

export const MSG_NOME_REPETIDO = (nome) => `Já existe uma empresa cadastrada com o nome "${nome}". Para entrar nela, peça um convite a quem administra a empresa (Empresa → Equipe → Convidar). Se for outra empresa, use um nome diferente.`;
