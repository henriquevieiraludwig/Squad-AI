// Checklist de conformidade (item 40): os 40 itens estão lá, com status conhecido, e cada evidência citada existe.
// Se alguém mover ou apagar um arquivo de evidência, este teste avisa.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { DOCUMENTOS, ACEITE_OBRIGATORIO } from '../shared/legal.js';
import { RETENCAO } from '../shared/retencao.js';
import { SUBOPERADORES } from '../shared/suboperadores.js';

const texto = readFileSync('docs/conformidade/checklist.md', 'utf8');
const linhas = texto
  .split('\n')
  .map((l) => l.match(/^\|\s*(\d+)\s*\|([^|]+)\|\s*([^|]+?)\s*\|(.+)\|\s*$/))
  .filter(Boolean)
  .map(([, n, item, status, evidencia]) => ({ n: Number(n), item: item.trim(), status, evidencia }));

describe('checklist de conformidade', () => {
  it('tem os 40 itens, uma vez cada, com status conhecido', () => {
    assert.deepEqual(
      linhas.map((l) => l.n).sort((a, b) => a - b),
      Array.from({ length: 40 }, (_, i) => i + 1),
    );
    for (const l of linhas) assert.ok(['OK', 'Parcial', 'Externo', 'Jurídico'].includes(l.status), `item ${l.n}: status "${l.status}"`);
  });

  it('toda evidência em arquivo existe', () => {
    let conferidas = 0;
    for (const l of linhas) {
      for (const [, ref] of l.evidencia.matchAll(/`([^`]+)`/g)) {
        if (!/^[\w.-]+(\/[\w.@-]+)+$|^[\w-]+\.(md|js|jsx|yml|json)$/.test(ref)) continue; // rotas, funções, comandos
        assert.ok(existsSync(ref), `item ${l.n}: evidência ${ref} não existe`);
        conferidas++;
      }
    }
    assert.ok(conferidas > 50, `poucas evidências conferidas (${conferidas})`);
  });

  it('item OK não depende de validação: textos jurídicos não aparecem como OK', () => {
    for (const n of [11, 12, 14, 16, 21, 25, 35]) assert.notEqual(linhas.find((l) => l.n === n).status, 'OK', `item ${n}`);
  });

  it('documentos legais sem revisão jurídica ficam marcados como rascunho', () => {
    for (const [id, d] of Object.entries(DOCUMENTOS)) {
      assert.match(d.versao, /^\d{4}-\d{2}-\d{2}$/, id);
      assert.equal(typeof d.revisado, 'boolean');
    }
    const pendencias = readFileSync('docs/conformidade/pendencias-validacao.md', 'utf8');
    if (Object.values(DOCUMENTOS).some((d) => !d.revisado)) assert.match(pendencias, /Textos legais/);
    assert.ok(ACEITE_OBRIGATORIO.every((d) => DOCUMENTOS[d]));
  });

  it('retenção e suboperadores têm o mínimo para publicar', () => {
    for (const r of RETENCAO) assert.ok(r.tabela && r.regra && Number.isInteger(r.dias), r.tabela);
    for (const s of SUBOPERADORES) assert.ok(s.nome && s.finalidade && s.dados && s.pais && s.dpa, s.nome);
  });

  it('nenhum CNPJ escrito no código ou nos textos (vem só das variáveis LEGAL_*)', () => {
    const arquivos = ['src/pages/site/Legal.jsx', 'src/pages/site/SiteChrome.jsx', 'server/legal.js', 'shared/legal.js', 'docs/conformidade/pendencias-validacao.md'];
    for (const a of arquivos) assert.doesNotMatch(readFileSync(a, 'utf8'), /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/, a);
  });
});
