// Diagnóstico Consultivo da empresa (7 etapas) e o roteiro das entrevistas da EC11. Quem tem a função
// 'planejamento' conduz; só o dono revisa as dores da Matriz e fecha a proposta. Plano 'penn' não tem o
// Consultivo (é outra assinatura). Tudo auditado; a outra empresa nunca vê nada (org_id da sessão).
import { db, json } from '../db.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { studioOrgIds } from '../estudio.js';
import { soProprietario } from './metodo.js';
import {
  ETAPAS,
  BLOCOS,
  SETOR_IDS,
  ConsultivoError,
  roteiro,
  limparRoteiroSetor,
  perguntasDo,
  limparRespostasSetor,
  setorEntrevistado,
  limparReuniao,
  estado,
  exigirEtapa,
  criticasDaOperacao,
  limparDor,
  proposta,
  tarefaDaDor,
  KPIS,
  KPI_STATUS,
  PILARES,
  CONTRATO_DE_CONFIANCA,
  REGRAS_DO_JOGO,
  NIVEIS,
  ehAchado,
  limparKpis,
  limparPilares,
  limparHonorarios,
  DECLARACAO,
} from '../../domain/consultivo.js';

const actor = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name });
const soDono = (req, res, next) => (req.cx.dono ? next() : res.status(403).json({ error: 'Só o dono da empresa confirma ou descarta cada dor da Matriz.' }));
const hc = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof ConsultivoError) return res.status(err.status).json({ error: err.message });
      throw err;
    }
  });

// O Consultivo é uma assinatura à parte: só a empresa com o plano 'consultivo' (a EC11 define em Clientes).
const PLANO_MSG = 'O Diagnóstico Consultivo é uma assinatura à parte. Fale com a EC11 para contratar.';
async function daEmpresa(req, res, next) {
  const o = await db.get('SELECT plano FROM organizations WHERE id = $1', [req.user.orgId]);
  if (o?.plano !== 'consultivo') return res.status(403).json({ error: PLANO_MSG, code: 'plano' });
  req.cx = { orgId: req.user.orgId, userId: req.user.id, dono: req.user.role === 'owner', consultor: false, actor: actor(req) };
  next();
}
// Consultor da EC11 (pessoa da empresa da EC11) conduz na conta do cliente, só se o dono liberou. A empresa vem
// do endereço, mas só vale a do mesmo parceiro, com o plano e com a liberação gravada pelo dono (o servidor confere).
async function doConsultor(req, res, next) {
  if (!req.user.isStudio) return res.status(403).json({ error: 'Só a equipe da EC11 conduz o Diagnóstico Consultivo de um cliente.' });
  const o = await db.get(
    `SELECT o.id, o.name FROM organizations o JOIN consultivos c ON c.org_id = o.id
      WHERE o.id = $1 AND o.partner_id = $2 AND o.plano = 'consultivo' AND COALESCE(o.is_studio, false) = false AND c.consultor_liberado_em IS NOT NULL`,
    [Number(req.params.orgId), req.user.partnerId],
  );
  if (!o) return res.status(404).json({ error: 'Este cliente não liberou a EC11 para conduzir o diagnóstico.' });
  req.cx = { orgId: o.id, userId: null, dono: false, consultor: true, actor: { orgId: o.id, actorType: 'pessoa', actorId: null, actorLabel: `${req.user.name} (consultor da EC11)` } };
  next();
}

async function roteiroEfetivo() {
  const ids = await studioOrgIds();
  const linhas = ids.length ? await db.all('SELECT setor, blocos FROM consultivo_roteiro WHERE org_id = $1', [ids[0]]) : [];
  return roteiro(linhas);
}
async function carregar(orgId) {
  const [c, dores, rot] = await Promise.all([
    db.get('SELECT * FROM consultivos WHERE org_id = $1', [orgId]),
    db.all('SELECT * FROM consultivo_dores WHERE org_id = $1 ORDER BY urgencia DESC, id', [orgId]),
    roteiroEfetivo(),
  ]);
  const base = c || { reuniao: {}, coleta_concluida: false, coleta_notas: '', em_pe: null, setores: {} };
  const setores = Object.fromEntries(Object.entries(base.setores || {}).map(([k, v]) => [k, v?.respostas || {}]));
  const est = estado({ reuniao: base.reuniao, coletaConcluida: base.coleta_concluida, emPe: base.em_pe, setores, dores, roteiroEfetivo: rot, pilares: base.pilares || {} });
  return { c: base, dores, rot, setores, est };
}
// Responsável escolhido na equipe da própria empresa: grava o id e o nome. Fora da equipe, não vale.
async function responsavelDa(orgId, body, d) {
  if (body?.responsavelId === undefined) return null;
  if (body.responsavelId === null || body.responsavelId === '') return { id: null, nome: d.responsavel };
  const u = await db.get('SELECT id, name FROM users WHERE id = $1 AND org_id = $2', [Number(body.responsavelId), orgId]);
  if (!u) throw new ConsultivoError('Escolha uma pessoa da equipe da empresa.');
  return { id: u.id, nome: u.name };
}
const garantir = (orgId) => db.run('INSERT INTO consultivos (org_id) VALUES ($1) ON CONFLICT (org_id) DO NOTHING', [orgId]);
const dorView = (d) => ({
  id: d.id,
  origem: d.origem,
  codigo: d.codigo_critica,
  setor: d.setor,
  dor: d.dor,
  implicacao: d.implicacao,
  urgencia: d.urgencia,
  solucao: d.solucao,
  gerente: d.gerente,
  responsavel: d.responsavel,
  responsavelId: d.responsavel_id || null,
  tarefaId: d.task_id || null,
  prazo: d.prazo ? String(d.prazo instanceof Date ? d.prazo.toISOString() : d.prazo).slice(0, 10) : null,
  ancora: d.ancora_trecho ? { trecho: d.ancora_trecho, sobre: d.ancora_sobre } : null,
  impacto: d.impacto || 'medio',
  esforco: d.esforco || 'medio',
  evidencia: d.evidencia || '',
  discordancia: d.discordancia || '',
  achado: ehAchado({ ancoraTrecho: d.ancora_trecho, evidencia: d.evidencia }),
  status: d.status,
  revisadoEm: d.revisado_em,
});

// As rotas do diagnóstico, montadas duas vezes: para a empresa (/api/consultivo) e para o consultor da EC11
// (/api/metodo/consultivos/:orgId), com a empresa e quem age em req.cx.
function rotas(app, base, acesso) {
  app.get(`${base}`, ...acesso, hc(async (req, res) => {
    const { c, dores, rot, est } = await carregar(req.cx.orgId);
    const cargas = await db.get("SELECT COUNT(*)::int AS n, MAX(period) AS ultimo FROM data_loads WHERE org_id = $1 AND status = 'aprovada'", [req.cx.orgId]);
    res.json({
      etapas: est.etapas,
      concluidas: est.concluidas,
      blocos: BLOCOS,
      declaracao: DECLARACAO,
      reuniao: c.reuniao || {},
      coleta: { concluida: c.coleta_concluida, notas: c.coleta_notas, cargasAprovadas: cargas.n, ultimoPeriodo: cargas.ultimo },
      emPe: c.em_pe,
      setores: rot.map((s) => ({ id: s.id, titulo: s.titulo, mvp: s.mvp, perguntas: perguntasDo(s), entrevistado: c.setores?.[s.id]?.entrevistado || '', respostas: c.setores?.[s.id]?.respostas || {}, feito: setorEntrevistado(s, c.setores?.[s.id]?.respostas || {}) })),
      dores: dores.map(dorView),
      podeRevisar: req.cx.dono,
      metodo: { contrato: CONTRATO_DE_CONFIANCA, regras: REGRAS_DO_JOGO, kpis: KPIS, kpiStatus: KPI_STATUS, pilares: PILARES, niveis: NIVEIS },
      kpis: c.kpis || {},
      pilares: c.pilares || {},
      parecer: c.parecer || '',
      honorarios: limparHonorarios(c.honorarios || {}),
      equipe: await db.all("SELECT id, name FROM users WHERE org_id = $1 ORDER BY name", [req.cx.orgId]),
      consultor: { liberado: Boolean(c.consultor_liberado_em), em: c.consultor_liberado_em || null, conduzindo: req.cx.consultor },
    });
  }));

  // Etapa 1: reunião com o dono.
  app.put(`${base}/reuniao`, ...acesso, hc(async (req, res) => {
    const r = limparReuniao(req.body);
    await garantir(req.cx.orgId);
    await db.run('UPDATE consultivos SET reuniao = $2, atualizado_por = $3, atualizado_em = now() WHERE org_id = $1', [req.cx.orgId, json(r), req.cx.userId]);
    res.json({ ok: true });
  }));

  // Etapa 2: coleta de dados (o que já está na Fundação aparece sozinho; o dono marca a etapa feita).
  app.put(`${base}/coleta`, ...acesso, hc(async (req, res) => {
    await garantir(req.cx.orgId);
    await db.run('UPDATE consultivos SET coleta_concluida = $2, coleta_notas = $3, atualizado_por = $4, atualizado_em = now() WHERE org_id = $1', [req.cx.orgId, req.body?.concluida === true, String(req.body?.notas ?? '').trim().slice(0, 3000), req.cx.userId]);
    res.json({ ok: true });
  }));

  // Etapa 3: reunião em pé (notas ou pulada com motivo).
  app.put(`${base}/em-pe`, ...acesso, hc(async (req, res) => {
    const notas = String(req.body?.notas ?? '').trim().slice(0, 3000);
    const pulada = req.body?.pulada === true;
    if (pulada && String(req.body?.motivo ?? '').trim().length < 5) throw new ConsultivoError('Diga por que a reunião em pé não vai acontecer.');
    await garantir(req.cx.orgId);
    await db.run('UPDATE consultivos SET em_pe = $2, atualizado_por = $3, atualizado_em = now() WHERE org_id = $1', [req.cx.orgId, json({ notas, pulada, motivo: pulada ? String(req.body.motivo).trim().slice(0, 500) : '' }), req.cx.userId]);
    res.json({ ok: true });
  }));

  // Etapa 4: entrevista de um setor.
  app.put(`${base}/setores/:setor`, ...acesso, hc(async (req, res) => {
    const id = req.params.setor;
    if (!SETOR_IDS.includes(id)) throw new ConsultivoError('Setor não encontrado.', 404);
    const rot = await roteiroEfetivo();
    const s = rot.find((x) => x.id === id);
    await garantir(req.cx.orgId);
    const atual = (await db.get('SELECT setores FROM consultivos WHERE org_id = $1', [req.cx.orgId])).setores || {};
    const respostas = { ...(atual[id]?.respostas || {}), ...limparRespostasSetor(req.body?.respostas, s) };
    for (const [k, v] of Object.entries(req.body?.respostas || {})) if (String(v ?? '').trim() === '') delete respostas[k];
    const entrevistado = req.body?.entrevistado !== undefined ? String(req.body.entrevistado).trim().slice(0, 120) : atual[id]?.entrevistado || '';
    const novo = { ...atual, [id]: { entrevistado, respostas } };
    await db.run('UPDATE consultivos SET setores = $2, atualizado_por = $3, atualizado_em = now() WHERE org_id = $1', [req.cx.orgId, json(novo), req.cx.userId]);
    res.json({ ok: true, feito: setorEntrevistado(s, respostas) });
  }));

  // Etapa 5: as respostas cruzadas com o Banco de Críticas da EC11 viram dores pendentes. Dor já revisada pelo dono
  // não é substituída (RN-08); só as pendentes vindas do banco são refeitas.
  app.post(`${base}/criticas`, ...acesso, hc(async (req, res) => {
    const { c, setores, rot, est, dores } = await carregar(req.cx.orgId);
    exigirEtapa(est, 5);
    const ids = await studioOrgIds();
    const banco = ids.length ? await db.all('SELECT * FROM metodo_criticas WHERE org_id = $1 AND ativa = true', [ids[0]]) : [];
    if (!banco.length) throw new ConsultivoError('O Banco de Críticas da EC11 está vazio. A EC11 precisa importar as críticas antes.', 409);
    const achadas = criticasDaOperacao({ reuniao: c.reuniao, setores, roteiroEfetivo: rot, notasEmPe: c.em_pe?.notas }, banco);
    const revisadas = new Set(dores.filter((d) => d.status !== 'pendente' && d.codigo_critica).map((d) => d.codigo_critica));
    const novas = achadas.filter((a) => !revisadas.has(a.codigo));
    await db.tx(async (t) => {
      await t.run("DELETE FROM consultivo_dores WHERE org_id = $1 AND origem = 'banco' AND status = 'pendente'", [req.cx.orgId]);
      for (const a of novas) {
        await t.run(
          `INSERT INTO consultivo_dores (org_id, origem, codigo_critica, setor, dor, implicacao, urgencia, solucao, gerente, ancora_trecho, ancora_sobre)
           VALUES ($1, 'banco', $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [req.cx.orgId, a.codigo, a.setor, a.dor.slice(0, 600), (a.implicacao || '').slice(0, 1000), a.urgencia, (a.solucao || '').slice(0, 1000), a.gerente, a.ancora.trecho.slice(0, 400), a.ancora.sobre.slice(0, 300)],
        );
      }
      await t.run('UPDATE consultivos SET criticas_em = now() WHERE org_id = $1', [req.cx.orgId]);
    });
    await audit({ ...req.cx.actor, action: 'cruzou as entrevistas com o Banco de Críticas', entity: 'consultivo', after: { dores: novas.length, mantidas: revisadas.size } });
    res.json({ dores: novas.length, mantidas: revisadas.size });
  }));

  // Dor acrescentada pelo dono (sem crítica do banco).
  app.post(`${base}/dores`, ...acesso, hc(async (req, res) => {
    const { est } = await carregar(req.cx.orgId);
    exigirEtapa(est, 5);
    const d = limparDor(req.body);
    const resp = await responsavelDa(req.cx.orgId, req.body, d);
    const r = await db.get(
      `INSERT INTO consultivo_dores (org_id, origem, setor, dor, implicacao, urgencia, solucao, gerente, responsavel, prazo, responsavel_id, impacto, esforco, evidencia)
       VALUES ($1, 'dono', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
      [req.cx.orgId, d.setor, d.dor, d.implicacao, d.urgencia, d.solucao, d.gerente, resp ? resp.nome : d.responsavel, d.prazo, resp?.id ?? null, d.impacto, d.esforco, d.evidencia],
    );
    await audit({ ...req.cx.actor, action: 'acrescentou uma dor à Matriz de Dores', entity: 'consultivo_dor', entityId: r.id });
    res.status(201).json({ id: r.id });
  }));

  // Etapa 6: o dono edita e revisa cada dor (confirma ou descarta). Dor confirmada não muda sem voltar a pendente.
  app.put(`${base}/dores/:id`, ...acesso, hc(async (req, res) => {
    const atual = await db.get('SELECT * FROM consultivo_dores WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.cx.orgId]);
    if (!atual) throw new ConsultivoError('Dor não encontrada.', 404);
    const d = limparDor({ ...dorView(atual), ...req.body });
    const resp = await responsavelDa(req.cx.orgId, req.body, d);
    await db.run(
      'UPDATE consultivo_dores SET setor = $3, dor = $4, implicacao = $5, urgencia = $6, solucao = $7, gerente = $8, responsavel = $9, prazo = $10, responsavel_id = $11, impacto = $12, esforco = $13, evidencia = $14 WHERE id = $1 AND org_id = $2',
      [atual.id, req.cx.orgId, d.setor, d.dor, d.implicacao, d.urgencia, d.solucao, d.gerente, resp ? resp.nome : d.responsavel, d.prazo, resp ? resp.id : atual.responsavel_id, d.impacto, d.esforco, d.evidencia],
    );
    res.json({ ok: true });
  }));

  app.post(`${base}/dores/:id/revisar`, ...acesso, soDono, hc(async (req, res) => {
    const status = req.body?.status;
    if (!['confirmada', 'descartada', 'pendente'].includes(status)) throw new ConsultivoError('Escolha confirmar ou descartar.');
    const atual = await db.get('SELECT * FROM consultivo_dores WHERE id = $1 AND org_id = $2', [Number(req.params.id), req.cx.orgId]);
    if (!atual) throw new ConsultivoError('Dor não encontrada.', 404);
    // Hipótese não se confirma: precisa da frase da entrevista ou da evidência escrita (dado, relatório).
    if (status === 'confirmada' && !dorView(atual).achado) throw new ConsultivoError('Esta dor ainda é hipótese. Escreva a evidência (o dado ou o documento que confirma) antes de confirmar.', 409);
    // A discordância do dono fica registrada, como em ata; não se contesta na sala.
    const motivo = String(req.body?.motivo ?? '').trim().slice(0, 600);
    if (status === 'descartada' && motivo.length < 5) throw new ConsultivoError('Registre por que o dono discorda desta dor.');
    const r = await db.get(
      'UPDATE consultivo_dores SET status = $3, revisado_por = $4, revisado_em = now(), discordancia = $5 WHERE id = $1 AND org_id = $2 RETURNING id, dor',
      [atual.id, req.cx.orgId, status, req.cx.userId, status === 'descartada' ? motivo : atual.discordancia || ''],
    );
    await audit({ ...req.cx.actor, action: `${status === 'confirmada' ? 'confirmou' : status === 'descartada' ? 'descartou' : 'voltou para revisão'} uma dor da Matriz`, entity: 'consultivo_dor', entityId: r.id, after: { status, ...(status === 'descartada' ? { motivo } : {}) } });
    res.json({ ok: true });
  }));

  // Passo 2: indicadores pedidos (recebido, pedido ou a empresa não mede: a falta de medição já é achado).
  app.put(`${base}/kpis`, ...acesso, hc(async (req, res) => {
    await garantir(req.cx.orgId);
    const kpis = limparKpis(req.body?.kpis);
    await db.run('UPDATE consultivos SET kpis = $2, atualizado_por = $3, atualizado_em = now() WHERE org_id = $1', [req.cx.orgId, json(kpis), req.cx.userId]);
    res.json({ kpis });
  }));

  // Regra de ouro do consultor: todo pedido que sai de uma entrevista vai na hora para a pessoa, com prazo.
  // Vira tarefa no ToDo dela (com lembrete e escalonamento da régua).
  app.post(`${base}/pedidos`, ...acesso, hc(async (req, res) => {
    const texto = String(req.body?.texto ?? '').trim().slice(0, 300);
    if (texto.length < 5) throw new ConsultivoError('Diga o que está sendo pedido.');
    const prazo = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.prazo || '')) ? req.body.prazo : null;
    if (!prazo) throw new ConsultivoError('Combine o prazo de resposta.');
    const u = await db.get('SELECT id, name FROM users WHERE id = $1 AND org_id = $2', [Number(req.body?.responsavelId), req.cx.orgId]);
    if (!u) throw new ConsultivoError('Escolha a pessoa da equipe que vai enviar.');
    const t = await db.get(
      `INSERT INTO tasks (org_id, what, why, how, responsible_id, level, state, due_date, origin, created_by)
       VALUES ($1, $2, $3, $4, $5, 'importante', 2, $6, 'consultivo', $7) RETURNING id`,
      [req.cx.orgId, `Enviar para o diagnóstico: ${texto}`.slice(0, 300), 'Pedido do Diagnóstico Consultivo: sem este dado a implicação da dor não pode ser medida.', 'Anexe o arquivo ou escreva o número com a fonte. Se a empresa não mede, diga isso.', u.id, prazo, req.cx.userId],
    );
    await audit({ ...req.cx.actor, action: 'pediu um dado para o Diagnóstico Consultivo', entity: 'consultivo', after: { tarefa: t.id, para: u.name, prazo } });
    res.status(201).json({ tarefaId: t.id });
  }));

  // Passo 7: os cinco pilares (1 a 5, com o que se encontrou) e o parecer resumido.
  app.put(`${base}/pilares`, ...acesso, hc(async (req, res) => {
    await garantir(req.cx.orgId);
    const pilares = limparPilares(req.body?.pilares);
    const parecer = String(req.body?.parecer ?? '').trim().slice(0, 4000);
    await db.run('UPDATE consultivos SET pilares = $2, parecer = $3, atualizado_por = $4, atualizado_em = now() WHERE org_id = $1', [req.cx.orgId, json(pilares), parecer, req.cx.userId]);
    res.json({ pilares, parecer });
  }));

  // Proposta: prazo, investimento, pagamento, despesas, carga horária, facilitador e validade. Sem valor sugerido.
  app.put(`${base}/honorarios`, ...acesso, hc(async (req, res) => {
    await garantir(req.cx.orgId);
    const h = limparHonorarios(req.body);
    await db.run('UPDATE consultivos SET honorarios = $2, atualizado_por = $3, atualizado_em = now() WHERE org_id = $1', [req.cx.orgId, json(h), req.cx.userId]);
    res.json({ honorarios: h });
  }));

  // Dores confirmadas viram tarefas do ToDo (agenda, com o prazo da dor). Só o dono leva ao ToDo; a dor que já tem
  // tarefa não gera outra, e a tarefa não muda se a dor for editada depois (RN-08: o ToDo é a fonte do que foi feito).
  app.post(`${base}/tarefas`, ...acesso, soDono, hc(async (req, res) => {
    const dores = await db.all("SELECT * FROM consultivo_dores WHERE org_id = $1 AND status = 'confirmada' AND task_id IS NULL ORDER BY urgencia DESC, id", [req.cx.orgId]);
    const faltam = [];
    const criadas = [];
    await db.tx(async (t) => {
      for (const row of dores) {
        const tf = tarefaDaDor(dorView(row));
        if (tf.falta) {
          faltam.push({ id: row.id, dor: row.dor, motivo: tf.falta });
          continue;
        }
        const ok = await t.get("SELECT id FROM users WHERE id = $1 AND org_id = $2", [tf.responsibleId, req.cx.orgId]);
        if (!ok) {
          faltam.push({ id: row.id, dor: row.dor, motivo: 'O responsável não está mais na equipe.' });
          continue;
        }
        const task = await t.get(
          `INSERT INTO tasks (org_id, what, why, how, responsible_id, level, state, due_date, origin, created_by, area)
           VALUES ($1, $2, $3, $4, $5, $6, 2, $7, 'consultivo', $8, $9) RETURNING id`,
          [req.cx.orgId, tf.what, tf.why, tf.how, tf.responsibleId, tf.level, tf.dueDate, req.cx.userId, tf.area],
        );
        await t.run('UPDATE consultivo_dores SET task_id = $3 WHERE id = $1 AND org_id = $2', [row.id, req.cx.orgId, task.id]);
        criadas.push({ dorId: row.id, taskId: task.id });
      }
    });
    if (criadas.length) await audit({ ...req.cx.actor, action: 'levou as dores confirmadas ao ToDo', entity: 'consultivo', after: { tarefas: criadas.map((c) => c.taskId) } });
    res.json({ criadas: criadas.length, faltam });
  }));

  // Etapa 7: proposta e plano de ação (só dores confirmadas).
  app.get(`${base}/proposta`, ...acesso, hc(async (req, res) => {
    const { c, dores, est } = await carregar(req.cx.orgId);
    exigirEtapa(est, 7);
    const empresa = (await db.get('SELECT name FROM organizations WHERE id = $1', [req.cx.orgId]))?.name || 'Empresa';
    const md = proposta({
      empresa,
      reuniao: c.reuniao,
      dores: dores.map((d) => ({ ...dorView(d), ancoraTrecho: d.ancora_trecho, ancoraSobre: d.ancora_sobre })),
      geradoEm: new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
      pilares: c.pilares || {},
      parecer: c.parecer || '',
      kpis: c.kpis || {},
      honorarios: c.honorarios,
    });
    const pronta = est.etapas[6].feita;
    res.json({ markdown: md, pronta, falta: pronta ? null : 'Para fechar: avalie os cinco pilares (nota e o que encontrou) e defina responsável e prazo de cada dor confirmada.' });
  }));
}

export function registerConsultivoRoutes(app) {
  rotas(app, '/api/consultivo', [requireOrg('planejamento'), daEmpresa]);
  rotas(app, '/api/metodo/consultivos/:orgId', [requireOrg(), doConsultor]);

  // O dono libera (ou tira) a condução pelo consultor da EC11.
  app.post('/api/consultivo/consultor', requireOrg('planejamento'), daEmpresa, (req, res, next) => (req.cx.dono ? next() : res.status(403).json({ error: 'Só o dono libera a EC11 para conduzir.' })), hc(async (req, res) => {
    const liberar = req.body?.liberar === true;
    await garantir(req.cx.orgId);
    await db.run('UPDATE consultivos SET consultor_liberado_em = $2, consultor_liberado_por = $3 WHERE org_id = $1', [req.cx.orgId, liberar ? new Date() : null, liberar ? req.user.id : null]);
    await audit({ ...req.cx.actor, action: liberar ? 'liberou a EC11 para conduzir o Diagnóstico Consultivo' : 'tirou da EC11 a condução do Diagnóstico Consultivo', entity: 'consultivo' });
    res.json({ ok: true, liberado: liberar });
  }));

  // Console da EC11: os clientes do Consultivo, e quais liberaram a condução.
  app.get('/api/metodo/consultivos', requireOrg(), hc(async (req, res) => {
    if (!req.user.isStudio) return res.status(403).json({ error: 'Só a equipe da EC11.' });
    const rows = await db.all(
      `SELECT o.id, o.name, c.consultor_liberado_em, c.atualizado_em,
              (SELECT COUNT(*)::int FROM consultivo_dores d WHERE d.org_id = o.id AND d.status = 'confirmada') AS confirmadas,
              (SELECT COUNT(*)::int FROM consultivo_dores d WHERE d.org_id = o.id AND d.status = 'pendente') AS pendentes
         FROM organizations o LEFT JOIN consultivos c ON c.org_id = o.id
        WHERE o.partner_id = $1 AND o.plano = 'consultivo' AND COALESCE(o.is_studio, false) = false ORDER BY o.name`,
      [req.user.partnerId],
    );
    res.json({ clientes: rows.map((r) => ({ id: r.id, nome: r.name, liberado: Boolean(r.consultor_liberado_em), atualizadoEm: r.atualizado_em, confirmadas: r.confirmadas, pendentes: r.pendentes })) });
  }));

  // ---------- Roteiro das entrevistas (EC11) ----------
  app.get('/api/metodo/consultivo-roteiro', requireOrg(), soProprietario, hc(async (req, res) => {
    const linhas = await db.all('SELECT setor, blocos FROM consultivo_roteiro WHERE org_id = $1', [req.user.orgId]);
    res.json({ blocos: BLOCOS, setores: roteiro(linhas), etapas: ETAPAS });
  }));
  app.put('/api/metodo/consultivo-roteiro/:setor', requireOrg(), soProprietario, hc(async (req, res) => {
    const id = req.params.setor;
    if (!SETOR_IDS.includes(id)) throw new ConsultivoError('Setor não encontrado.', 404);
    const blocos = limparRoteiroSetor(req.body);
    await db.run(
      `INSERT INTO consultivo_roteiro (org_id, setor, blocos, atualizado_por) VALUES ($1, $2, $3, $4)
       ON CONFLICT (org_id, setor) DO UPDATE SET blocos = EXCLUDED.blocos, versao = consultivo_roteiro.versao + 1, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()`,
      [req.user.orgId, id, json(blocos), req.user.id],
    );
    await audit({ ...actor(req), action: 'atualizou o roteiro das entrevistas do Consultivo', entity: 'consultivo_roteiro', after: { setor: id } });
    res.json({ ok: true });
  }));
  app.delete('/api/metodo/consultivo-roteiro/:setor', requireOrg(), soProprietario, hc(async (req, res) => {
    await db.run('DELETE FROM consultivo_roteiro WHERE org_id = $1 AND setor = $2', [req.user.orgId, String(req.params.setor)]);
    await audit({ ...actor(req), action: 'voltou o roteiro do setor ao inicial', entity: 'consultivo_roteiro', after: { setor: req.params.setor } });
    res.json({ ok: true });
  }));
}
