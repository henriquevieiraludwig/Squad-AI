// MVP com três gerentes (Financeiro, Comercial, Marketing): só eles aparecem e conversam; cada área vê só o seu,
// o dono vê os três; empresa nova já começa com eles; skills importadas de um .docx entram no chat sem ser chamadas.
// Documento e skills de teste são fictícios.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { startPlatform } from '../helpers.js';
import { separarSkills, sugerirDestino } from '../../domain/importarSkills.js';

const TEXTO = [
  '1. #Controladoria de Teste',
  '',
  'Use para fechar o mês da empresa e explicar margem, caixa e resultado com fonte.',
  'Passo 1: confira a carga do mês. Passo 2: explique cada número.',
  '',
  'Esta linha cita 23. #Algo fora da sequência e não vira skill.',
  '2. #Rotina Semanal (base)',
  '',
  'Use para montar a rotina da semana com prazos e responsáveis de cada área.',
  'Liste compromissos, prioridades e o que ficou pendente.',
  '3. #Campanha de Teste',
  '',
  'Use para planejar a campanha do mês com objetivo, público, canal e orçamento.',
  'Monte o calendário e os textos como rascunho.',
];

async function docx(linhas) {
  const zip = new JSZip();
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${linhas.map((l) => `<w:p><w:r><w:t xml:space="preserve">${esc(l)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`);
  return (await zip.generateAsync({ type: 'nodebuffer' })).toString('base64');
}

describe('importar skills: domínio', () => {
  it('separa pelos títulos em sequência e sugere o gerente', () => {
    const ks = separarSkills(TEXTO.join('\n\n'));
    assert.deepEqual(ks.map((k) => k.nome), ['Controladoria de Teste', 'Rotina Semanal', 'Campanha de Teste']);
    assert.deepEqual(ks.map((k) => k.sugestao), ['financeiro', 'todos', 'marketing']);
    assert.match(ks[0].descricao, /fechar o mês/);
    assert.ok(ks[0].instrucoes.includes('23. #Algo'), 'título fora da sequência fica no corpo');
    assert.equal(sugerirDestino('CRM e Relacionamento'), 'comercial');
  });
});

describe('MVP: três gerentes, cada área com o seu', () => {
  let P;
  let ec11;
  let ec11Org;
  let dono;
  const pessoas = {};

  async function pessoa(admin, { name, email, role, area }) {
    const r = await admin.post('/api/team/members', { name, email, role, password: 'senhaforte1' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await admin.put(`/api/people/${r.body.id}`, { area, jobTitle: 'Analista' })).status, 200);
    const c = P.client();
    assert.equal((await c.post('/api/auth/login', { email, password: 'senhaforte1' })).status, 200);
    return c;
  }
  const nomes = async (c) => (await c.get('/api/agents')).body.agents.filter((a) => a.area !== 'Interlocutor').map((a) => a.name).sort();

  before(async () => {
    P = await startPlatform();
    const { createToken } = await import('../../server/routes/auth.js');
    const raw = await createToken({ kind: 'convite', partnerId: P.platform.id, email: 'socio@ec11.com', role: 'partner_admin', ttlMs: 60_000 });
    ec11 = P.client();
    await ec11.post(`/api/invites/${raw}/accept`, { name: 'Sócio', password: 'senhaforte1' });
    await ec11.post('/api/platform/my-company', { name: 'EC11' });
    ec11Org = (await ec11.get('/api/auth/me')).body.user.orgId;
    // EC11 que já existia antes do MVP: o Comercial com o nome de fábrica antigo e um gestor fora do MVP.
    await P.db.run("INSERT INTO agents (org_id, name, area, role_description, gestor, status) VALUES ($1, 'Comercial e Marketing', 'Comercial e Marketing', 'Treino antigo da EC11.', 'comercial', 'publicado')", [ec11Org]);
    await P.db.run("INSERT INTO agents (org_id, name, area, role_description, gestor, status) VALUES ($1, 'Secretária Executiva', 'Transversal', 'x', 'secretaria', 'publicado')", [ec11Org]);
  });
  after(async () => {
    await P.stop();
  });

  it('na EC11 só aparecem os três gerentes, com os nomes novos; o treino da EC11 não é sobrescrito', async () => {
    assert.deepEqual(await nomes(ec11), ['Gerente Comercial', 'Gerente Financeiro', 'Gerente de Marketing']);
    const com = await P.db.get("SELECT name, area, role_description FROM agents WHERE org_id = $1 AND gestor = 'comercial'", [ec11Org]);
    assert.equal(com.area, 'Comercial');
    assert.equal(com.role_description, 'Treino antigo da EC11.');
    const sec = await P.db.get("SELECT id FROM agents WHERE org_id = $1 AND gestor = 'secretaria'", [ec11Org]);
    assert.equal((await ec11.post(`/api/agents/${sec.id}/chat`, { message: 'oi' })).status, 403, 'fora do MVP não conversa, nem o dono');
  });

  it('empresa nova já começa com os três gerentes da EC11', async () => {
    dono = P.client();
    assert.equal((await dono.post('/api/auth/signup', { name: 'Ana', company: 'Cantina Três', email: 'ana@tres.com', password: 'senhaforte1', acceptTerms: true })).status, 201);
    assert.deepEqual(await nomes(dono), ['Gerente Comercial', 'Gerente Financeiro', 'Gerente de Marketing']);
    pessoas.fin = await pessoa(dono, { name: 'Rui', email: 'rui@tres.com', role: 'responsavel', area: 'Financeiro' });
    pessoas.com = await pessoa(dono, { name: 'Bia', email: 'bia@tres.com', role: 'responsavel', area: 'Comercial' });
    pessoas.mkt = await pessoa(dono, { name: 'Leo', email: 'leo@tres.com', role: 'colaborador', area: 'Marketing' });
  });

  it('cada área vê e conversa só com o próprio gerente; o dono vê os três', async () => {
    assert.deepEqual(await nomes(pessoas.fin), ['Gerente Financeiro']);
    assert.deepEqual(await nomes(pessoas.com), ['Gerente Comercial']);
    assert.deepEqual(await nomes(pessoas.mkt), ['Gerente de Marketing'], 'o Comercial não aparece no Marketing');
    const todos = (await dono.get('/api/agents')).body.agents;
    const com = todos.find((a) => a.name === 'Gerente Comercial');
    const fin = todos.find((a) => a.name === 'Gerente Financeiro');
    assert.equal((await pessoas.mkt.post(`/api/agents/${com.id}/chat`, { message: 'oi' })).status, 403);
    assert.equal((await pessoas.com.post(`/api/agents/${fin.id}/chat`, { message: 'oi' })).status, 403);
    const pm = (await pessoas.mkt.get('/api/areas/marketing/pessoas')).body;
    assert.deepEqual(pm.agents.map((a) => a.name), ['Gerente de Marketing']);
  });

  it('importa skills do .docx: prévia, confirmação com troca de gerente, e o chat do cliente recebe as skills', async () => {
    const data = await docx(TEXTO);
    assert.equal((await dono.post('/api/estudio/skills/importar', { fileName: 's.docx', data })).status, 403, 'cliente não importa');
    const pv = await ec11.post('/api/estudio/skills/importar', { fileName: 's.docx', data });
    assert.equal(pv.status, 200, JSON.stringify(pv.body));
    assert.equal(pv.body.skills.length, 3);
    // Rotina vai para os três; a campanha, trocada para o Comercial.
    const ok = await ec11.post('/api/estudio/skills/importar', { fileName: 's.docx', data, previa: false, destinos: { 2: 'comercial' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.criadas, 5);
    assert.equal(ok.body.porGerente['Gerente Comercial'], 2);
    const de2 = await ec11.post('/api/estudio/skills/importar', { fileName: 's.docx', data, previa: false, destinos: { 2: 'comercial' } });
    assert.equal(de2.body.atualizadas, 5, 'reimportar atualiza pelo nome');

    const fin = (await dono.get('/api/agents')).body.agents.find((a) => a.name === 'Gerente Financeiro');
    const antes = P.fakes.claude.requests.length;
    const ch = await dono.post(`/api/agents/${fin.id}/chat`, { message: 'Como fechou o mês?' });
    assert.equal(ch.status, 200, JSON.stringify(ch.body));
    const pedido = JSON.stringify(P.fakes.claude.requests.slice(antes));
    assert.ok(pedido.includes('Controladoria de Teste'));
    assert.ok(pedido.includes('Rotina Semanal'));
    assert.ok(!pedido.includes('Campanha de Teste'), 'skill de outro gerente não entra');
    assert.ok(pedido.includes('não chama a skill pelo nome'));
    const acoes = (await P.db.all("SELECT action FROM audit_log WHERE org_id = $1 AND action = 'importou skills de um documento'", [ec11Org])).length;
    assert.equal(acoes, 2);
  });
});
