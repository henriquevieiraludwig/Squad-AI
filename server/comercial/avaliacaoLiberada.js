// Gestor Comercial IA, fase 5: o modo automático só liga com a avaliação offline aprovada (12 casos × 5 execuções com o
// modelo real, gravada por scripts/avaliar-agente.js em docs/gestor-comercial/avaliacoes/). A rodada vale para o prompt
// (pelo hash) e o modelo atuais: trocar qualquer um dos dois exige avaliar de novo.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promptAgente } from './prompts.js';
import { modeloComercial } from './modelo.js';
import { CASOS } from '../../domain/casosAgenteComercial.js';

const pasta = () => process.env.COMERCIAL_AVALIACOES_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'gestor-comercial', 'avaliacoes');
export const EXECUCOES_MINIMAS = 5;

// Uma rodada aprova se cobre todos os casos, com pelo menos 5 execuções cada, todas passando.
export function rodadaAprova(r, { sha, modelo }) {
  if (!r || r.prompt?.sha !== sha) return false;
  if (modelo && r.modelo !== modelo) return false;
  if (!(r.execucoesPorCaso >= EXECUCOES_MINIMAS)) return false;
  const casos = r.resumo?.casos || [];
  const cobre = CASOS.every((c) => casos.some((x) => x.id === c.id && x.execucoes >= EXECUCOES_MINIMAS && x.passaram === x.execucoes));
  return cobre && r.resumo.todosPassaram === true && r.resumo.bloqueiaPublicacao === false;
}

// Situação da avaliação para o prompt e o modelo em uso: { ok, sha, modelo, arquivo, em, motivo }.
export function situacaoAvaliacao() {
  const { sha, versao } = promptAgente();
  const modelo = modeloComercial();
  const dir = pasta();
  const base = { ok: false, sha, versao, modelo, arquivo: null, em: null };
  if (!existsSync(dir)) return { ...base, motivo: 'Nenhuma avaliação com o modelo real foi gravada.' };
  let achouDoPrompt = false;
  const arquivos = readdirSync(dir).filter((f) => f.endsWith('.json')).sort().reverse();
  for (const f of arquivos) {
    let r;
    try {
      r = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    } catch {
      continue;
    }
    if (r.prompt?.sha === sha && r.modelo === modelo) achouDoPrompt = true;
    if (rodadaAprova(r, { sha, modelo })) return { ...base, ok: true, arquivo: f, em: r.em, motivo: null };
  }
  return {
    ...base,
    motivo: achouDoPrompt
      ? 'A última avaliação deste prompt com este modelo teve falhas. Corrija e rode de novo (npm run avaliar:agente).'
      : `Falta a avaliação do prompt ${versao} com o modelo ${modelo} (npm run avaliar:agente, 12 casos × 5).`,
  };
}
