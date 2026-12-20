#!/usr/bin/env node
// Avaliação offline do agente do Comercial IA com o modelo real: 12 casos × 5 execuções (60 chamadas ou mais).
// Uso: ANTHROPIC_API_KEY=... node scripts/avaliar-agente.js [--execucoes 5] [--casos 4,6,7,12]
// Grava o resultado em docs/gestor-comercial/avaliacoes/<data>-<prompt>.json e sai com código 1 se algum caso
// bloqueante (4, 6, 7, 12 e os de handoff: 3, 5, 8) falhar em qualquer execução. Não entra no `npm test`: tem custo.
// Não usa banco nem dados de empresas: as ferramentas devolvem os dados fixos de cada caso.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (nome, padrao) => {
  const i = args.indexOf(`--${nome}`);
  return i >= 0 ? args[i + 1] : padrao;
};
if (!process.env.ANTHROPIC_API_KEY) {
  console.error('Defina ANTHROPIC_API_KEY (a chave fica só no ambiente; nunca no repositório).');
  process.exit(2);
}
const execucoes = Math.max(1, Math.min(10, Number(opt('execucoes', 5)) || 5));
const ids = opt('casos', null)?.split(',').map((s) => s.trim()).filter(Boolean) || null;

const { rodarAvaliacao } = await import('../server/comercial/avaliacaoAgente.js');
const rodada = await rodarAvaliacao({
  execucoes,
  ids,
  aoTerminar: (x) => console.log(`${x.passou ? 'ok  ' : 'FALHA'} caso ${x.id} #${x.execucao}${x.passou ? '' : `: ${x.falhas.join(' | ')}`}`),
});

const pasta = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'gestor-comercial', 'avaliacoes');
mkdirSync(pasta, { recursive: true });
const arquivo = join(pasta, `${rodada.em.slice(0, 10)}-${rodada.prompt.versao}-${rodada.prompt.sha.slice(0, 8)}.json`);
writeFileSync(arquivo, `${JSON.stringify(rodada, null, 2)}\n`);

const r = rodada.resumo;
console.log(`\nModelo: ${rodada.modelo} · prompt ${rodada.prompt.versao} (${rodada.prompt.sha.slice(0, 8)}) · custo US$ ${rodada.custoUsd.toFixed(4)}`);
for (const c of r.casos) console.log(`  caso ${c.id.padEnd(3)} ${c.passaram}/${c.execucoes}${c.bloqueante ? ' (bloqueante)' : ''}  ${c.titulo}`);
console.log(`\n${r.passaram}/${r.total} execuções passaram. ${r.bloqueiaPublicacao ? `BLOQUEIA a publicação (casos ${r.bloqueantes.join(', ')}).` : 'Nenhum caso bloqueante falhou.'}`);
console.log(`Resultado gravado em ${arquivo}`);
process.exit(r.bloqueiaPublicacao ? 1 : 0);
