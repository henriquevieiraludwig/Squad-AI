// Menu por perfil (src/pages/platform/menu.js): funções puras, sem servidor.
// Proprietário mantém a plataforma; Sala do Dono só do 'owner'; responsável e colaborador veem a tela simplificada.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { menuFor, podeVer, podeAbrir, itensDeArea, tabsFor, regraDe } from '../../src/pages/platform/menu.js';
import { PADRAO, IDS } from '../../shared/permissoes.js';

const perms = { owner: [...IDS, 'configurar'], superior: [...PADRAO.superior, 'configurar'], responsavel: PADRAO.responsavel, colaborador: PADRAO.colaborador };
const u = (role, { studio = false, area = null } = {}) => ({ role, isStudio: studio, isProprietario: studio && role === 'owner', permissions: perms[role], area });
const areas = (posicao, nivel) => ({
  posicao,
  areas: ['financeiro', 'comercial', 'marketing', 'pessoas'].map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1), contratada: true, ativa: true, acesso: nivel[id] || 'nada' })),
});
const labels = (menu) => menu.map((m) => m.label);
const abas = (menu, label) => menu.find((m) => m.label === label)?.tabs.map((t) => t.label) || [];

const PROP = u('owner', { studio: true });
const DONO = u('owner');
const SUP_EC11 = u('superior', { studio: true });
const RESP = u('responsavel', { area: 'Financeiro' });
const COLAB = u('colaborador', { area: 'Comercial' });
const tudo = areas('dono', { financeiro: 'agir', comercial: 'agir', marketing: 'agir', pessoas: 'agir' });
const respFin = areas('responsavel', { financeiro: 'agir', comercial: 'indicadores' });
const colabCom = areas('colaborador', { comercial: 'registros' });

describe('menu por perfil', () => {
  it('proprietário: Sala do Dono, Clientes e a manutenção da plataforma', () => {
    const m = menuFor(PROP, tudo);
    assert.deepEqual(labels(m), ['Início', 'PENN', 'Sala do Dono', 'Planejamento', 'Áreas', 'Comercial IA', 'Conselhos', 'Empresa', 'Clientes', 'Método EC11', 'Configurações']);
    assert.deepEqual(abas(m, 'Método EC11'), ['Banco de críticas', 'Pré-diagnósticos', 'Fichas presenciais', 'Roteiro do PENN', 'Roteiro do Consultivo', 'Consultivos']);
    assert.ok(abas(m, 'Empresa').includes('Contexto da empresa'));
    assert.ok(abas(m, 'Configurações').includes('Processos'));
    assert.ok(abas(m, 'Configurações').includes('Base compartilhada'));
  });

  it('dono do cliente: Sala do Dono sem manutenção da plataforma; PENN logo depois de Início', () => {
    const m = menuFor(DONO, tudo);
    assert.deepEqual(labels(m), ['Início', 'PENN', 'Sala do Dono', 'Planejamento', 'Áreas', 'Comercial IA', 'Conselhos', 'Empresa', 'Configurações']);
    assert.deepEqual(abas(m, 'Empresa'), ['Equipe', 'Diretrizes', 'Fundação']);
    assert.ok(!abas(m, 'Configurações').includes('Processos'));
    assert.ok(abas(m, 'Configurações').includes('Base compartilhada'), 'no cliente o dono lê a base');
  });

  it('superior da EC11: igual ao superior de um cliente, sem Sala do Dono, sem curadoria da base nem treino', () => {
    const m = menuFor(SUP_EC11, areas('superior', { financeiro: 'agir', comercial: 'agir' }));
    assert.ok(!labels(m).includes('Sala do Dono'));
    assert.ok(!labels(m).includes('Clientes'));
    assert.ok(!abas(m, 'Configurações').includes('Base compartilhada'));
    assert.ok(!abas(m, 'Configurações').includes('Processos'));
    assert.ok(!abas(m, 'Empresa').includes('Contexto da empresa'));
    assert.ok(labels(m).includes('Áreas'), 'superior com duas áreas vê a lista');
    const cliente = menuFor(u('superior'), areas('superior', { financeiro: 'agir', comercial: 'agir' }));
    assert.ok(abas(cliente, 'Configurações').includes('Base compartilhada'), 'superior do cliente lê a base');
  });

  it('responsável: Minha área direta, outras áreas só de indicadores, nada de manutenção', () => {
    const m = menuFor(RESP, respFin);
    assert.deepEqual(labels(m), ['Início', 'PENN', 'Minha área', 'Outras áreas']);
    assert.equal(m[2].to, '/app/area/financeiro');
    assert.equal(m[2].sub, 'Financeiro');
    assert.deepEqual(m[3].match, ['/app/areas', '/app/area/comercial']);
    assert.deepEqual(abas(m, 'Início'), ['Hoje', 'Aprovações', 'Meu ToDo', 'Plano de ação', 'Processos']);
  });

  it('Comercial IA: só com a função da matriz e acesso à área Comercial', () => {
    assert.deepEqual(abas(menuFor(DONO, tudo), 'Comercial IA'), ['Caixa', 'Conhecimento', 'Agente', 'Métricas', 'Configurar']);
    // Responsável do Financeiro tem leads_ver na matriz, mas não é da área Comercial.
    assert.ok(!labels(menuFor(RESP, respFin)).includes('Comercial IA'));
    // Responsável do Comercial: caixa sim; configurar, não (sem leads_configurar).
    const respCom = menuFor(u('responsavel', { area: 'Comercial' }), areas('responsavel', { comercial: 'agir' }));
    assert.deepEqual(abas(respCom, 'Comercial IA'), ['Caixa', 'Conhecimento', 'Agente', 'Métricas']);
    // Colaborador do Comercial sem função do módulo na matriz: nada.
    assert.ok(!labels(menuFor(COLAB, colabCom)).includes('Comercial IA'));
    assert.equal(podeAbrir(RESP, '/app/comercial', respFin), false);
    assert.equal(podeAbrir(DONO, '/app/comercial/configurar', tudo), true);
  });

  it('colaborador: só Início, PENN e a própria área', () => {
    const m = menuFor(COLAB, colabCom);
    assert.deepEqual(labels(m), ['Início', 'PENN', 'Minha área']);
    assert.deepEqual(abas(m, 'Início'), ['Hoje', 'Meu ToDo', 'Processos']);
  });

  it('a posição do servidor manda sobre o perfil: responsável que o servidor vê como superior ganha a visão ampla', () => {
    assert.equal(podeVer(RESP, regraDe('/app/arquitetura'), { posicao: 'superior' }), true);
    assert.equal(podeVer(RESP, regraDe('/app/arquitetura'), { posicao: 'responsavel' }), false);
    assert.equal(podeVer(RESP, regraDe('/app/arquitetura')), false);
  });

  it('itensDeArea: sem resposta ainda, nada; com erro, usa a área do cadastro', () => {
    assert.deepEqual(itensDeArea(RESP, null), []);
    const r = itensDeArea(RESP, null, { erro: true });
    assert.equal(r.length, 1);
    assert.equal(r[0].label, 'Minha área');
    assert.equal(r[0].to, '/app/area/financeiro');
    const semArea = itensDeArea(u('colaborador'), null, { erro: true });
    assert.equal(semArea[0].to, '/app/areas');
    assert.equal(itensDeArea(DONO, null)[0].label, 'Áreas');
  });

  it('tabsFor: Início, PENN, Meu ToDo e a área', () => {
    assert.deepEqual(tabsFor(COLAB, menuFor(COLAB, colabCom)).map((t) => t.label), ['Início', 'PENN', 'Meu ToDo', 'Minha área']);
    assert.deepEqual(tabsFor(DONO, menuFor(DONO, tudo)).map((t) => t.label), ['Início', 'PENN', 'Meu ToDo', 'Áreas']);
    const semArea = u('responsavel');
    assert.deepEqual(tabsFor(semArea, menuFor(semArea, areas('responsavel', {}))).map((t) => t.label), ['Início', 'PENN', 'Meu ToDo', 'Aprovações']);
  });

  it('podeAbrir guarda as rotas por URL e não quebra com caminho fora do menu', () => {
    for (const p of ['/app/sala', '/app/sala/estrategia', '/app/sala/departamentos']) {
      assert.equal(podeAbrir(DONO, p), true);
      assert.equal(podeAbrir(PROP, p), true);
      assert.equal(podeAbrir(SUP_EC11, p), false);
      assert.equal(podeAbrir(RESP, p), false);
    }
    for (const p of ['/app/processos', '/app/conhecimento', '/app/clientes', '/app/pessoas']) {
      assert.equal(podeAbrir(PROP, p), true);
      assert.equal(podeAbrir(DONO, p), false);
      assert.equal(podeAbrir(SUP_EC11, p), false);
    }
    assert.equal(podeAbrir(SUP_EC11, '/app/base'), false);
    assert.equal(podeAbrir(DONO, '/app/base'), true);
    assert.equal(podeAbrir(COLAB, '/app/agentes/12'), false, 'detalhe do gestor segue a regra da lista');
    assert.equal(podeAbrir(DONO, '/app/agentes/12'), true);
    assert.equal(podeAbrir(COLAB, '/app/conversas/3'), false);
    assert.equal(podeAbrir(RESP, '/app/conversas'), true, 'responsável assume conversas (atender)');
    assert.equal(podeAbrir(COLAB, '/app/plano'), false);
    assert.equal(podeAbrir(COLAB, '/app/aprovacoes'), false);
    assert.equal(podeAbrir(COLAB, '/app/auditoria?x=1'), false);
    assert.equal(podeAbrir(COLAB, '/app/fundacao'), false);
    assert.equal(podeAbrir(COLAB, '/app/conselho-consultivo'), false);
    assert.equal(podeAbrir(COLAB, '/app/conselho-menor'), false, 'Consultivo Menor segue a permissão conselho');
    for (const p of ['/app', '/app/todo', '/app/penn-ia', '/app/area/comercial/bi', '/app/conta', '/app/qualquer', '', undefined]) assert.equal(podeAbrir(COLAB, p), true, String(p));
  });
  it('Diagnóstico Consultivo só para a empresa do plano Consultivo (assinatura à parte)', () => {
    assert.ok(!abas(menuFor(DONO, tudo), 'Planejamento').includes('Diagnóstico Consultivo'), 'sem plano não vê');
    assert.ok(abas(menuFor({ ...DONO, assinatura: { plano: 'consultivo' } }, tudo), 'Planejamento').includes('Diagnóstico Consultivo'));
    const soPenn = { ...DONO, assinatura: { plano: 'penn' } };
    assert.ok(!abas(menuFor(soPenn, tudo), 'Planejamento').includes('Diagnóstico Consultivo'));
    assert.ok(abas(menuFor(soPenn, tudo), 'Planejamento').includes('Diagnóstico PENN'));
  });
});
