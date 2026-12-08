// Gestores prontos da Documentação Técnica: o estúdio da EC11 começa com Comercial e Marketing, Financeiro,
// Gerente de Projetos e Secretária Executiva, cada um com o papel, o teto de autonomia e o que nunca faz.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GESTORES_PRONTOS, promptOf } from '../../server/agent/gestoresProntos.js';
import { GESTORES } from '../../shared/gestores.js';

describe('gestores prontos (catálogo)', () => {
  it('cada um tem papel, teto de autonomia e as regras que não se quebram', () => {
    assert.deepEqual(GESTORES_PRONTOS.map((g) => g.gestor), ['comercial', 'financeiro', 'projetos', 'secretaria', 'especialista_marketing', 'pessoas', 'estoque', 'fiscal', 'juridico', 'processos', 'compliance', 'comunicacao', 'notas', 'ensino', 'marketing', 'social', 'site', 'atendimento']);
    for (const g of GESTORES_PRONTOS) {
      const p = promptOf(g);
      assert.match(p, /teto de autonomia é \d/, g.gestor);
      assert.match(p, /Você nunca:/, g.gestor);
      assert.match(p, /RN-01/, g.gestor);
      assert.match(p, /RN-05/, g.gestor);
      assert.match(p, /RN-06/, g.gestor);
      const cat = GESTORES.find((x) => x.id === g.gestor);
      assert.ok(cat, `${g.gestor} está no catálogo`);
      assert.ok(p.includes(`teto de autonomia é ${cat.maxLevel}`), `${g.gestor}: teto igual ao catálogo`);
    }
  });
});
// A criação no estúdio da EC11 e a liberação para os clientes estão em test/mvp/estudio.test.js.
