// Leitura dos dados da empresa usada pelas rotas e pelos gestores (ferramenta ler_financeiro).
// Sem fonte liberada não sai número (RN-14); todo valor sai com a origem (RN-01).
import { db, json } from './db.js';
import { PORTAS, compararCargas, podeAprovar, lancamentosEfetivos } from '../domain/cargas.js';
import { leituraDoMes, somarPorCategoria, margemBruta, despesasPorCategoria, faturamentoAteDia, metaDoMes, variacaoPercentual } from '../domain/financeiro.js';
import { somarMeses } from '../domain/erp.js';
import { decorrido, ritmo } from '../domain/estrategia.js';

export async function dePara(orgId) {
  const rows = await db.all('SELECT account, category FROM account_map WHERE org_id = $1', [orgId]);
  return Object.fromEntries(rows.map((r) => [r.account, r.category]));
}

export const toLanc = (r) => ({ data: String(r.entry_date instanceof Date ? r.entry_date.toISOString() : r.entry_date).slice(0, 10), conta: r.account, centroCusto: r.cost_center, valor: Number(r.amount), descricao: r.description });

// Trava 1 (RN-14): fonte aprovada com pelo menos uma carga aprovada.
export async function fonteLiberada(orgId) {
  const r = await db.get(
    `SELECT l.id FROM data_loads l JOIN data_sources s ON s.id = l.source_id
     WHERE l.org_id = $1 AND l.status = 'aprovada' AND s.status = 'aprovada' LIMIT 1`,
    [orgId],
  );
  return Boolean(r);
}

// Trava 2 (RN-14): todas as pessoas com cargo e, exceto o dono, com superior imediato.
export async function mapaCompleto(orgId) {
  const people = await db.all(
    `SELECT u.role, u.job_title, COALESCE(u.superior_id, (SELECT s.superior_id FROM user_superiors s WHERE s.user_id = u.id ORDER BY s.position LIMIT 1)) AS superior_id
       FROM users u WHERE u.org_id = $1`,
    [orgId],
  );
  const semCargo = people.filter((p) => !p.job_title).length;
  const semSuperior = people.filter((p) => p.role !== 'owner' && !p.superior_id).length;
  return { ok: people.length > 1 && !semCargo && !semSuperior, pessoas: people.length, semCargo, semSuperior };
}

// Leitura do mês com proveniência. Sem fonte liberada não sai número (RN-14); sem lançamento, só aviso.
export async function leituraFinanceira(orgId, period) {
  if (!(await fonteLiberada(orgId))) return { status: 'sem_fonte', periodo: period, kpis: {}, dre: [], avisos: ['Sem fonte de dados aprovada: nenhum número financeiro é gerado (RN-14).'] };
  const loads = await db.all(
    `SELECT l.id, l.file_name, l.approved_at, s.name AS source_name, s.port, s.system
     FROM data_loads l JOIN data_sources s ON s.id = l.source_id
     WHERE l.org_id = $1 AND l.period = $2 AND l.status = 'aprovada' AND s.status = 'aprovada'
       AND EXISTS (SELECT 1 FROM entries e WHERE e.load_id = l.id AND e.active)
     ORDER BY l.approved_at DESC`,
    [orgId, period],
  );
  if (!loads.length) return { status: 'sem_carga', periodo: period, kpis: {}, dre: [], avisos: [`Nenhuma carga aprovada para ${period}.`] };
  const rows = await db.all(
    `SELECT e.* FROM entries e JOIN data_sources s ON s.id = e.source_id
     WHERE e.org_id = $1 AND e.period = $2 AND e.active AND s.status = 'aprovada'`,
    [orgId, period],
  );
  const fonte = {
    porta: loads[0].port,
    rotulo: PORTAS[loads[0].port]?.label,
    cargas: loads.map((l) => ({ id: l.id, arquivo: l.file_name, fonte: l.source_name, porta: l.port, rotulo: PORTAS[l.port]?.label, sistema: l.system, aprovadaEm: l.approved_at })),
  };
  const r = leituraDoMes({ lancamentos: rows.map(toLanc), dePara: await dePara(orgId), periodo: period, fonte });
  return { status: 'ok', ...r };
}


// Grava uma carga já convertida em lançamentos: compara com a última carga aprovada do mesmo período e
// guarda as pendências. Vale para a planilha e para o ERP; nada substitui o valor antigo sozinho (RN-08).
// decididas: pendências que já nascem decididas por regra (mês aberto do ERP), registradas para a auditoria.
export async function gravarCarga({ orgId, userId = null, source, period, lancamentos, erros, auditoria, fileName, original, mesAberto = false }) {
  const validos = lancamentos.filter((x) => x.data.startsWith(period));
  const prev = await db.get("SELECT id FROM data_loads WHERE org_id = $1 AND source_id = $2 AND period = $3 AND status = 'aprovada' ORDER BY approved_at DESC LIMIT 1", [orgId, source.id, period]);
  let pendencias = auditoria.pendencias;
  let diferencas = [];
  if (prev) {
    const anteriores = (await db.all('SELECT * FROM entries WHERE load_id = $1 AND active', [prev.id])).map(toLanc);
    diferencas = compararCargas(anteriores, validos);
    if (!mesAberto) pendencias = [...pendencias, ...diferencas];
  }
  const load = await db.tx(async (t) => {
    const l = await t.get(
      `INSERT INTO data_loads (org_id, source_id, period, file_name, original, declared_total, computed_total, by_center, row_errors, rows, previous_load_id, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [orgId, source.id, period, fileName, original, auditoria.totalInformado, auditoria.total, json(auditoria.porCentro), json(erros.slice(0, 200)), json(validos), prev?.id || null, userId],
    );
    for (const p of pendencias) {
      await t.run('INSERT INTO data_pending (org_id, load_id, kind, key, previous_value, new_value, difference, text) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [orgId, l.id, p.tipo, p.chave, p.valorAnterior, p.valorNovo, p.diferenca, p.texto]);
    }
    // Mês aberto no ERP: a diferença fica registrada, já aceita pela regra (o ERP ainda está mudando o mês).
    if (mesAberto) {
      for (const p of diferencas) {
        await t.run(
          "INSERT INTO data_pending (org_id, load_id, kind, key, previous_value, new_value, difference, text, status, decision, decided_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'decidida', 'aceitar', now())",
          [orgId, l.id, p.tipo, p.chave, p.valorAnterior, p.valorNovo, p.diferenca, `${p.texto} Mês aberto no ERP: atualizado na leitura automática.`],
        );
      }
    }
    return l;
  });
  return { load, pendencias, diferencas };
}

// Aprova a carga (pendências já decididas): os lançamentos efetivos passam a valer no financeiro.
export async function aprovarCarga(l, userId = null) {
  const pend = (await db.all('SELECT * FROM data_pending WHERE load_id = $1', [l.id])).map((p) => ({ tipo: p.kind, chave: p.key, status: p.status, decisao: p.decision }));
  const gate = podeAprovar(pend);
  if (!gate.ok) return { ok: false, motivo: gate.motivo };
  const src = await db.get('SELECT port FROM data_sources WHERE id = $1', [l.source_id]);
  const anteriores = l.previous_load_id ? (await db.all('SELECT * FROM entries WHERE load_id = $1 AND active', [l.previous_load_id])).map(toLanc) : [];
  const efetivos = lancamentosEfetivos({ novos: l.rows, anteriores, pendencias: pend });
  await db.tx(async (t) => {
    await t.run('UPDATE entries SET active = false WHERE org_id = $1 AND source_id = $2 AND period = $3 AND active', [l.org_id, l.source_id, l.period]);
    for (const x of efetivos) {
      await t.run('INSERT INTO entries (org_id, load_id, source_id, period, entry_date, account, cost_center, amount, description, port) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [l.org_id, l.id, l.source_id, l.period, x.data, x.conta, x.centroCusto, x.valor, x.descricao || '', src.port]);
    }
    await t.run("UPDATE data_loads SET status = 'aprovada', approved_by = $2, approved_at = now() WHERE id = $1", [l.id, userId]);
  });
  return { ok: true, entries: efetivos.length };
}

// Painel do Início: faturamento do mês (com o mesmo trecho do mês anterior), margem bruta, caixa e inadimplência
// (fotos do ERP), faturamento dos últimos 12 meses contra a meta e despesas do mês. Cada número leva a origem.
// hoje: data no fuso de Brasília (o mês aberto é comparado até o mesmo dia do mês anterior).
export async function painelFinanceiro(orgId, { period = null, hoje = new Date(Date.now() - 3 * 3600_000) } = {}) {
  if (!(await fonteLiberada(orgId))) return { status: 'sem_fonte', avisos: ['Sem fonte de dados aprovada: nenhum número financeiro é gerado (RN-14).'] };
  const atual = hoje.toISOString().slice(0, 7);
  const aprovados = (await db.all("SELECT DISTINCT period FROM data_loads WHERE org_id = $1 AND status = 'aprovada' ORDER BY period DESC", [orgId])).map((r) => r.period);
  // Sem mês pedido: o mês corrente; sem carga nele, o último mês com carga aprovada.
  const periodo = period || (aprovados.includes(atual) || !aprovados.length ? atual : aprovados.find((p) => p <= atual) || aprovados[0]);
  const janela = Array.from({ length: 12 }, (_, i) => somarMeses(periodo, i - 11));
  const [leitura, rows, mapa, metas, fotos] = await Promise.all([
    leituraFinanceira(orgId, periodo),
    db.all(
      `SELECT e.* FROM entries e JOIN data_sources s ON s.id = e.source_id
        WHERE e.org_id = $1 AND e.period = ANY($2) AND e.active AND s.status = 'aprovada'`,
      [orgId, janela],
    ),
    dePara(orgId),
    db.all(
      `SELECT g.id, g.title, g.target, o.period_start, o.period_end, o.status FROM goals g JOIN objectives o ON o.id = g.objective_id
        WHERE g.org_id = $1 AND o.org_id = $1 AND g.kind = 'indicador' AND g.kpi_area = 'financeiro' AND g.kpi_id = 'faturamento' AND o.status <> 'cancelado'`,
      [orgId],
    ),
    db.all(
      `SELECT DISTINCT ON (f.kind) f.kind, f.value, f.percent, f.detail, f.taken_at, s.name AS source_name, s.system
         FROM erp_snapshots f JOIN data_sources s ON s.id = f.source_id
        WHERE f.org_id = $1 AND s.org_id = $1 AND s.status = 'aprovada' AND s.credentials_enc IS NOT NULL
        ORDER BY f.kind, f.taken_at DESC, f.id DESC`,
      [orgId],
    ),
  ]);
  const porMes = {};
  for (const r of rows) (porMes[r.period] ||= []).push(toLanc(r));
  const origemMes = leitura.origem || null;
  const portaApi = { porta: 'api', rotulo: PORTAS.api?.label };

  // Faturamento do mês e comparação: mês aberto contra o mesmo trecho do mês anterior; mês fechado, contra o anterior inteiro.
  const fat = leitura.kpis?.faturamento?.valor ?? null;
  const anteriorP = somarMeses(periodo, -1);
  const doAnterior = porMes[anteriorP] || [];
  const aberto = periodo === atual;
  const diaHoje = Number(hoje.toISOString().slice(8, 10));
  const base = doAnterior.length ? (aberto ? faturamentoAteDia(doAnterior, mapa, diaHoje) : somarPorCategoria(doAnterior, mapa).faturamento) : null;
  const faturamento =
    fat === null
      ? null
      : { valor: fat, origem: origemMes, comparacao: base === null ? null : { periodo: anteriorP, ateDia: aberto ? diaHoje : null, valor: base, variacao: variacaoPercentual(fat, base) } };

  const mb = leitura.categorias ? margemBruta(leitura.categorias) : null;
  const mbAnterior = doAnterior.length ? margemBruta(somarPorCategoria(doAnterior, mapa)) : null;
  // Meta do mês: quanto do faturamento já entrou contra o quanto do mês já passou (mês fechado: o mês inteiro).
  const metaMes = metaDoMes(metas, periodo);
  if (faturamento && metaMes && metaMes.valor > 0) {
    const fimMes = new Date(Date.UTC(Number(periodo.slice(0, 4)), Number(periodo.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const esperado = aberto ? decorrido(`${periodo}-01`, fimMes, hoje.toISOString().slice(0, 10)) : 1;
    const progresso = fat / metaMes.valor;
    faturamento.meta = { valor: metaMes.valor, titulo: metaMes.titulo, percentual: Math.round(progresso * 1000) / 10, ritmo: ritmo(progresso, esperado) };
  }
  const foto = (kind) => {
    const f = fotos.find((x) => x.kind === kind);
    if (!f) return null;
    return { valor: Number(f.value), percentual: f.percent === null ? null : Number(f.percent), detalhe: f.detail, origem: { ...portaApi, fonte: f.source_name, sistema: f.system, em: f.taken_at, filtro: 'empresa toda' } };
  };

  const serie = janela.map((p) => {
    const l = porMes[p] || [];
    const meta = metaDoMes(metas, p);
    return { periodo: p, faturamento: l.length ? somarPorCategoria(l, mapa).faturamento : null, meta: meta ? meta.valor : null, metaTitulo: meta?.titulo || null };
  });
  const desp = despesasPorCategoria(porMes[periodo] || [], mapa);

  return {
    status: leitura.status === 'ok' ? 'ok' : leitura.status,
    periodo,
    aberto,
    periodos: aprovados,
    faturamento,
    margemBruta: mb
      ? { ...mb, formula: 'Margem bruta = (Faturamento − CMV) ÷ Faturamento', origem: origemMes, anterior: mbAnterior ? { periodo: anteriorP, percentual: mbAnterior.percentual, diferencaPp: Math.round((mb.percentual - mbAnterior.percentual) * 10) / 10 } : null }
      : null,
    caixa: foto('caixa'),
    inadimplencia: foto('inadimplencia'),
    serie: { pontos: serie, temMeta: serie.some((x) => x.meta !== null), origem: origemMes ? { ...origemMes, periodo: `${janela[0]} a ${periodo}` } : null },
    despesas: { ...desp, periodo, origem: origemMes },
    avisos: leitura.avisos || [],
  };
}

// Foto mais nova do ERP de um tipo (caixa, inadimplencia, comercial, estoque), só de fonte aprovada e conectada.
export async function fotoErp(orgId, kind) {
  return db.get(
    `SELECT f.value, f.percent, f.detail, f.taken_at, s.name AS source_name, s.system
       FROM erp_snapshots f JOIN data_sources s ON s.id = f.source_id
      WHERE f.org_id = $1 AND s.org_id = $1 AND f.kind = $2 AND s.status = 'aprovada' AND s.credentials_enc IS NOT NULL
      ORDER BY f.taken_at DESC, f.id DESC LIMIT 1`,
    [orgId, kind],
  );
}

// CMV dos 12 meses até o período (cargas aprovadas, pelo de-para). null sem carga nenhuma na janela.
export async function cmvDe12Meses(orgId, periodo) {
  const janela = Array.from({ length: 12 }, (_, i) => somarMeses(periodo, i - 11));
  const [rows, mapa] = await Promise.all([
    db.all(
      `SELECT e.* FROM entries e JOIN data_sources s ON s.id = e.source_id
        WHERE e.org_id = $1 AND e.period = ANY($2) AND e.active AND s.status = 'aprovada'`,
      [orgId, janela],
    ),
    dePara(orgId),
  ]);
  if (!rows.length) return null;
  const cmv = somarPorCategoria(rows.map(toLanc), mapa).cmv || 0;
  return cmv > 0 ? Math.round(cmv * 100) / 100 : null;
}
