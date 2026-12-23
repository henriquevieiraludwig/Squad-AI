import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HAIKU, SONNET, modeloPermitido, modeloPadrao, modeloAnalise, temFallback } from '../shared/modelos.js';
import { costUsd } from '../shared/pricing.js';

test('padrão é Haiku; análise é Sonnet', () => {
  const antes = { a: process.env.AGENT_MODEL, m: process.env.MODELO_ANALISE };
  delete process.env.AGENT_MODEL;
  delete process.env.MODELO_ANALISE;
  assert.equal(modeloPadrao(), HAIKU);
  assert.equal(modeloAnalise(), SONNET);
  if (antes.a !== undefined) process.env.AGENT_MODEL = antes.a;
  if (antes.m !== undefined) process.env.MODELO_ANALISE = antes.m;
});

test('Opus e valores estranhos são recusados e voltam ao padrão', () => {
  assert.equal(modeloPermitido('claude-opus-5-5', HAIKU), HAIKU);
  assert.equal(modeloPermitido('claude-fable-5-2', HAIKU), HAIKU);
  assert.equal(modeloPermitido('', HAIKU), HAIKU);
  assert.equal(modeloPermitido('claude-sonnet-5-6', HAIKU), 'claude-sonnet-5-6');
  assert.equal(modeloPermitido('claude-haiku-5-5', SONNET), 'claude-haiku-5-5');
});

test('troca automática só no Sonnet; preço do Sonnet 5.6 conhecido', () => {
  assert.equal(temFallback(SONNET), true);
  assert.equal(temFallback(HAIKU), false);
  assert.equal(costUsd(SONNET, { input: 1e6, output: 1e6 }), 12);
  assert.equal(costUsd(HAIKU, { input: 1e6, output: 1e6 }), 0.6);
});
