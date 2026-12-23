// Ficha do pré-diagnóstico presencial (doc 07, seções 11 e 12): a discordância e a saída são obrigatórias para fechar;
// cada caminho apresentado ao cliente declara vantagem e desvantagem; é da equipe da EC11 e fica na empresa da EC11.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startPlatform } from '../helpers.js';
import { limparFicha, faltasParaFechar, fichaEmTexto, FichaError } from '../../domain/fichaPresencial.js';

const COMPLETA = {
  contato: 'Ana, sócia',
  empresa: 'Padaria Exemplo',
  origem: 'Indicação de um cliente',
  problema: '"A gente vende bem e no fim do mês não sobra nada"',
  implicacao: 'Caixa negativo todo dia 10; empréstimo para pagar fornecedor',
  clienteAcha: 'O problema é o preço do fornecedor',
  consultorAvalia: 'O problema é não conhecer a margem de cada produto',
  porque: 'Três produtos mais vendidos são precificados sem custo; a sócia não soube dizer a margem de nenhum',
  opcoes: [
    { nome: 'Trocar de fornecedor', como: 'Cotação com outros dois', vantagem: 'Custo menor rápido', desvantagem: 'Não resolve o preço sem margem' },
    { nome: 'Planilha de formação de preço', como: 'Custo por produto e margem', vantagem: 'Ataca a causa', desvantagem: 'Exige disciplina de atualizar o custo', recomendada: true },
  ],
  fornecedores: [{ quem: 'Suporte do ERP', oque: 'O módulo de custo já vem no plano atual', quando: '2026-12-20' }],
  saida: 'proposta',
  proximoPasso: 'Enviar a proposta e marcar a apresentação',
  quando: '2027-01-08',
};

describe('ficha presencial: domínio', () => {
  it('limpa só os campos conhecidos e recusa duas opções recomendadas', () => {
    const f = limparFicha({ ...COMPLETA, invasor: 'x', quando: 'amanhã' });
    assert.equal(f.invasor, undefined);
    assert.equal(f.quando, '', 'data fora do formato não entra');
    assert.throws(() => limparFicha({ opcoes: [{ nome: 'A', recomendada: true }, { nome: 'B', recomendada: true }] }), FichaError);
  });

  it('sem discordância, sem saída ou com opção sem desvantagem, não fecha', () => {
    assert.deepEqual(faltasParaFechar(limparFicha(COMPLETA)), []);
    const faltas = faltasParaFechar(limparFicha({ ...COMPLETA, consultorAvalia: '', saida: '', opcoes: [{ nome: 'Cartão', vantagem: 'Sem inadimplência' }] }));
    assert.ok(faltas.some((x) => /discordância/.test(x)));
    assert.ok(faltas.some((x) => /formato de saída/.test(x)));
    assert.ok(faltas.some((x) => /desvantagem declaradas da opção "Cartão"/.test(x)));
    assert.ok(faltasParaFechar(limparFicha({ ...COMPLETA, quando: '' })).some((x) => /próximo passo e quando/.test(x)));
    assert.deepEqual(faltasParaFechar(limparFicha({ ...COMPLETA, saida: 'recusa', proximoPasso: '', quando: '' })), [], 'recusa não pede próximo passo');
  });

  it('o texto traz a discordância, os caminhos com desvantagem e o sigilo', () => {
    const md = fichaEmTexto(limparFicha(COMPLETA), { consultor: 'Leo', data: '20/12/2026' });
    assert.match(md, /O consultor avalia que…:\*\* O problema é não conhecer a margem/);
    assert.match(md, /Planilha de formação de preço \(recomendada pelo consultor\)/);
    assert.match(md, /\*\*Desvantagem:\*\* Exige disciplina/);
    assert.match(md, /LGPD/);
  });
});

describe('ficha presencial: API', () => {
  let P;
  let ec11;
  let consultor;
  let cliente;
  before(async () => {
    P = await startPlatform();
    const { createToken } = await import('../../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'socio@ec11-ficha.com', role: 'partner_admin', ttlMs: 60_000 });
    ec11 = P.client();
    await ec11.post(`/api/invites/${raw}/accept`, { name: 'Sócio', password: 'senhaforte1' });
    await ec11.post('/api/platform/my-company', { name: 'EC11' });
    assert.equal((await ec11.post('/api/team/members', { name: 'Leo', email: 'leo@ec11-ficha.com', role: 'colaborador', password: 'senhaforte1' })).status, 201);
    consultor = P.client();
    await consultor.post('/api/auth/login', { email: 'leo@ec11-ficha.com', password: 'senhaforte1' });
    cliente = P.client();
    await cliente.post('/api/auth/signup', { name: 'Dona', company: 'Loja Cliente', email: 'dona@cliente-ficha.com', password: 'senhaforte1' });
  });
  after(async () => {
    await P.stop();
  });

  let id;
  it('só a equipe da EC11 usa; o consultor abre e salva o rascunho', async () => {
    assert.equal((await cliente.get('/api/metodo/fichas-presenciais')).status, 403);
    assert.equal((await cliente.post('/api/metodo/fichas-presenciais', {})).status, 403);
    const g = await consultor.get('/api/metodo/fichas-presenciais');
    assert.equal(g.status, 200, JSON.stringify(g.body));
    assert.equal(g.body.momentos.length, 7);
    const c = await consultor.post('/api/metodo/fichas-presenciais', { dados: { empresa: 'Padaria Exemplo' } });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    id = c.body.ficha.id;
    assert.equal(c.body.ficha.status, 'rascunho');
    assert.ok(c.body.ficha.faltas.length > 0);
    const s = await consultor.put(`/api/metodo/fichas-presenciais/${id}`, { dados: { ...COMPLETA, saida: '' } });
    assert.equal(s.status, 200);
    assert.deepEqual(s.body.ficha.faltas, ['O formato de saída: proposta, apresentação, café ou recusa (7)']);
  });

  it('não fecha sem a saída; fecha completa, trava a edição e só o proprietário reabre', async () => {
    const f1 = await consultor.post(`/api/metodo/fichas-presenciais/${id}/fechar`);
    assert.equal(f1.status, 409);
    assert.ok(f1.body.faltas.length === 1);
    await consultor.put(`/api/metodo/fichas-presenciais/${id}`, { dados: COMPLETA });
    const f2 = await consultor.post(`/api/metodo/fichas-presenciais/${id}/fechar`);
    assert.equal(f2.status, 200, JSON.stringify(f2.body));
    assert.equal(f2.body.ficha.status, 'fechada');
    assert.equal((await consultor.put(`/api/metodo/fichas-presenciais/${id}`, { dados: COMPLETA })).status, 409);
    assert.equal((await consultor.post(`/api/metodo/fichas-presenciais/${id}/reabrir`)).status, 403);
    assert.equal((await ec11.post(`/api/metodo/fichas-presenciais/${id}/reabrir`)).status, 200);
    const t = await ec11.get(`/api/metodo/fichas-presenciais/${id}/texto`);
    assert.match(t.body.markdown, /Consultor: Leo/);
    const acoes = (await P.db.all("SELECT action FROM audit_log WHERE entity = 'ficha_presencial' ORDER BY id")).map((x) => x.action);
    assert.deepEqual(acoes, ['abriu uma ficha de pré-diagnóstico presencial', 'fechou a ficha de pré-diagnóstico presencial', 'reabriu a ficha de pré-diagnóstico presencial']);
  });

  it('outra pessoa da EC11 que não escreveu e não é proprietária não edita; outra empresa não vê a ficha', async () => {
    assert.equal((await ec11.post('/api/team/members', { name: 'Bia', email: 'bia@ec11-ficha.com', role: 'colaborador', password: 'senhaforte1' })).status, 201);
    const bia = P.client();
    await bia.post('/api/auth/login', { email: 'bia@ec11-ficha.com', password: 'senhaforte1' });
    assert.equal((await bia.put(`/api/metodo/fichas-presenciais/${id}`, { dados: COMPLETA })).status, 403);
    const row = await P.db.get('SELECT org_id FROM fichas_presenciais WHERE id = $1', [id]);
    const orgCliente = (await cliente.get('/api/auth/me')).body.user.orgId;
    assert.notEqual(row.org_id, orgCliente);
    assert.equal((await cliente.get(`/api/metodo/fichas-presenciais/${id}/texto`)).status, 403);
  });
});
