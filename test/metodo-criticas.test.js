// Banco de Críticas do método EC11: só os proprietários da EC11 leem e mantêm; importação da planilha (.xlsx),
// edição com versão, desativação e auditoria. Planilha e críticas de teste são fictícias.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { startPlatform } from './helpers.js';
import { lerPlanilha, limparCritica, palavrasDaCritica, CriticaError } from '../domain/bancoCriticas.js';

const CAB = ['ID da Crítica', 'Setor', 'Assunto', 'Crítica (Problema)', 'Sintomas/Indicadores Típicos', 'Perguntas de Problema Relacionadas (Para o Consultor)', 'Implicações Típicas (Gerais)', 'Perguntas de Implicação Sugeridas (Para o Consultor)', 'Benefícios da Solução / Need-Payoff Típicos (Gerais)', 'Perguntas de Necessidade de Solução Sugeridas (Para o Consultor)', 'Métricas/KPIs Associadas', 'Soluções Recomendadas (Gerais/Categorias)'];
const LINHAS = [
  ['TST-001', 'Financeiro', 'Controles', 'Números controlados em planilhas soltas', 'Planilhas diferentes; fechamento demorado', 'Como fecha o mês?', 'Decisão com número errado', 'Quanto custa errar?', 'Número confiável', 'O que mudaria?', 'Prazo de fechamento', 'ERP'],
  ['TST-002', 'Comercial', 'Metas', 'Metas sem acompanhamento', 'Ninguém cobra a meta', 'Quem acompanha?', 'Venda abaixo do potencial', 'Quanto deixou de vender?', 'Equipe focada', 'Como seria?', 'Atingimento de meta', 'Rotina de reunião'],
];

async function planilha(linhas) {
  const zip = new JSZip();
  const cel = (v, c, r) => `<c r="${String.fromCharCode(65 + c)}${r}" t="inlineStr"><is><t>${String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</t></is></c>`;
  const rows = linhas.map((l, i) => `<row r="${i + 1}">${l.map((v, c) => cel(v, c, i + 1)).join('')}</row>`).join('');
  zip.file('xl/workbook.xml', '<workbook><sheets><sheet name="Banco de criticas" sheetId="1"/></sheets></workbook>');
  zip.file('xl/worksheets/sheet1.xml', `<worksheet><sheetData>${rows}</sheetData></worksheet>`);
  return (await zip.generateAsync({ type: 'nodebuffer' })).toString('base64');
}

describe('Banco de Críticas: domínio', () => {
  it('lê a planilha pelo cabeçalho e aponta as linhas com erro', () => {
    const { criticas, erros } = lerPlanilha([CAB, ...LINHAS, ['', 'Financeiro', '', 'Sem ID']]);
    assert.equal(criticas.length, 2);
    assert.equal(criticas[0].codigo, 'TST-001');
    assert.equal(criticas[0].perguntasImplicacao, 'Quanto custa errar?');
    assert.equal(criticas[0].estrutural, true, 'planilha e número: estrutural sugerido');
    assert.equal(criticas[1].estrutural, false);
    assert.equal(erros.length, 1);
    assert.equal(erros[0].linha, 4);
  });
  it('valida o ID e os campos obrigatórios', () => {
    assert.throws(() => limparCritica({ codigo: 'x', setor: 'A', critica: 'B' }), CriticaError);
    assert.throws(() => limparCritica({ codigo: 'ABC-1', setor: '', critica: 'B' }), CriticaError);
    assert.equal(limparCritica({ codigo: 'abc-1', setor: 'A', critica: 'B', estrutural: false }).codigo, 'ABC-1');
  });
  it('palavras do motor: as escritas valem como fortes', () => {
    const p = palavrasDaCritica(limparCritica({ codigo: 'A-1', setor: 'Financeiro', critica: 'Caixa sem projeção', palavrasChave: 'fluxo de caixa, inadimplência' }));
    assert.ok(p.fortes.includes('inadi'));
    assert.ok(p.fracas.includes('caixa'));
  });
});

describe('Banco de Críticas: console da EC11', () => {
  let P;
  let dono;
  let cliente;
  let colab;
  before(async () => {
    P = await startPlatform();
    const { createToken } = await import('../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'socio@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    dono = P.client();
    await dono.post(`/api/invites/${raw}/accept`, { name: 'Sócio', password: 'senhaforte1' });
    await dono.post('/api/platform/my-company', { name: 'EC11' });
    const r = await dono.post('/api/team/members', { name: 'Colab EC11', email: 'colab@ec11.com', role: 'colaborador', password: 'senhaforte1' });
    assert.equal(r.status, 201);
    colab = P.client();
    await colab.post('/api/auth/login', { email: 'colab@ec11.com', password: 'senhaforte1' });
    cliente = P.client();
    await cliente.post('/api/auth/signup', { name: 'Ana', company: 'Cliente Críticas', email: 'ana@criticas.com', password: 'senhaforte1' });
  });
  after(async () => {
    await P.stop();
  });

  it('só o proprietário da EC11 vê o banco (nem cliente, nem colaborador da EC11)', async () => {
    assert.equal((await dono.get('/api/metodo/criticas')).status, 200);
    assert.equal((await cliente.get('/api/metodo/criticas')).status, 403);
    assert.equal((await colab.get('/api/metodo/criticas')).status, 403);
    assert.equal((await cliente.post('/api/metodo/criticas', { codigo: 'X-1', setor: 'A', critica: 'B' })).status, 403);
  });

  it('confere e importa a planilha; reimportar atualiza pelo ID', async () => {
    const data = await planilha([CAB, ...LINHAS]);
    const previa = await dono.post('/api/metodo/criticas/importar', { fileName: 'banco.xlsx', data, previa: true });
    assert.equal(previa.status, 200, JSON.stringify(previa.body));
    assert.equal(previa.body.novas, 2);
    assert.equal((await dono.get('/api/metodo/criticas')).body.criticas.length, 0, 'prévia não grava');
    const imp = await dono.post('/api/metodo/criticas/importar', { fileName: 'banco.xlsx', data });
    assert.equal(imp.body.novas, 2);
    const de2 = await dono.post('/api/metodo/criticas/importar', { fileName: 'banco.xlsx', data: await planilha([CAB, [...LINHAS[0].slice(0, 3), 'Números em planilhas soltas e sem conferência', ...LINHAS[0].slice(4)]]) });
    assert.equal(de2.body.atualizadas, 1);
    const lista = (await dono.get('/api/metodo/criticas')).body.criticas;
    const t1 = lista.find((c) => c.codigo === 'TST-001');
    assert.equal(t1.versao, 2);
    assert.match(t1.critica, /sem conferência/);
    assert.equal((await dono.post('/api/metodo/criticas/importar', { fileName: 'banco.csv', data })).status, 400);
  });

  it('ID automático: prefixo do setor e o próximo número livre, mantendo a largura', async () => {
    const { proximoCodigo, setorDaLista } = await import('../domain/bancoCriticas.js');
    assert.equal(proximoCodigo('FIN', ['FIN-016', 'COM-020', 'FIN-009']), 'FIN-017');
    assert.equal(proximoCodigo('FIN', ['FIN-07']), 'FIN-08');
    assert.equal(proximoCodigo('RH', []), 'RH-001');
    assert.equal(setorDaLista('LOGÍSTICA').prefixo, 'LOG');
    assert.equal(setorDaLista('qualquer'), null);
  });

  it('cria, edita com versão e desativa sem apagar; tudo auditado', async () => {
    const c = await dono.post('/api/metodo/criticas', { codigo: 'TST-003', setor: 'Marketing', critica: 'Marketing sem calendário', palavrasChave: 'post, instagram' });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.equal(c.body.critica.codigo, 'MKT-001', 'o ID vem do setor; o enviado é ignorado');
    assert.equal((await dono.post('/api/metodo/criticas', { setor: 'Setor inventado', critica: 'Outra' })).status, 400, 'setor fora da lista');
    const fin = await dono.post('/api/metodo/criticas', { setor: 'financeiro', critica: 'Caixa sem projeção' });
    assert.equal(fin.body.critica.codigo, 'FIN-001');
    assert.equal(fin.body.critica.setor, 'Financeiro');
    const e = await dono.put(`/api/metodo/criticas/${c.body.critica.id}`, { assunto: 'Calendário', codigo: 'OUTRO-9' });
    assert.equal(e.status, 200);
    assert.equal(e.body.critica.codigo, 'MKT-001', 'o ID não muda na edição');
    assert.equal(e.body.critica.versao, 2);
    assert.equal(e.body.critica.palavrasChave, 'post, instagram');
    const d = await dono.post(`/api/metodo/criticas/${c.body.critica.id}/ativa`, { ativa: false });
    assert.equal(d.body.critica.ativa, false);
    assert.equal((await dono.get('/api/metodo/criticas')).body.criticas.length, 4);
    assert.ok((await dono.get('/api/metodo/criticas')).body.setores.some((x) => x.prefixo === 'RH'));
    const acoes = (await P.db.all("SELECT action FROM audit_log WHERE entity = 'critica' ORDER BY id")).map((x) => x.action);
    assert.ok(acoes.includes('importou a planilha do Banco de Críticas'));
    assert.ok(acoes.includes('editou uma crítica do Banco de Críticas'));
    assert.ok(acoes.includes('desativou uma crítica do Banco de Críticas'));
  });
});
