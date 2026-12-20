// Gestor Comercial IA: prompts versionados no repositório. Um arquivo por versão (prompts/agente.v1.md); versão
// publicada não muda: para mudar o texto, crie a próxima versão e troque PROMPT_AGENTE. Cada execução do agente grava
// a versão e o hash do texto usado, para a auditoria saber exatamente o que o modelo recebeu.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { variaveisDoTemplate } from '../../domain/agenteComercial.js';

const cache = new Map();

export function carregarPrompt(versao) {
  if (!/^[a-z]+\.v\d+$/.test(versao)) throw new Error('Versão de prompt inválida.');
  if (!cache.has(versao)) {
    const texto = readFileSync(fileURLToPath(new URL(`./prompts/${versao}.md`, import.meta.url)), 'utf8');
    cache.set(versao, { versao, texto, sha: createHash('sha256').update(texto).digest('hex'), variaveis: variaveisDoTemplate(texto) });
  }
  return cache.get(versao);
}

export const PROMPT_AGENTE = 'agente.v1';
export const promptAgente = () => carregarPrompt(PROMPT_AGENTE);
