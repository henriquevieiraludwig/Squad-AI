// Sincronização automática do ERP conectado (porta "dado nativo").
// Conectou o ERP, o PENN lê sozinho: os últimos 12 meses na conexão e depois todo dia, sem ninguém precisar
// apertar botão nem aprovar. Cada mês vira uma carga auditada pela mesma régua da planilha (domain/cargas.js):
// - mês sem nada que não bata: aprovada na hora e já vale nos painéis;
// - mês aberto (o corrente e o anterior até o dia de fechamento): o que mudou no ERP é atualizado direto;
// - mês fechado que mudou no ERP: vira pendência e o valor anterior segue valendo até a decisão (RN-08).
// Conta nova do ERP entra no de-para com uma classificação automática, marcada para revisão na Fundação.
import { db, json } from './db.js';
import { audit } from './audit.js';
import { registerJob, enqueue } from './jobs.js';
import { encrypt, decrypt } from './crypto.js';
import { dePara, toLanc, gravarCarga, aprovarCarga } from './dados.js';
import { ADAPTADORES, erpDaFonte } from './connectors/erp.js';
import { auditarCarga, agregar } from '../domain/cargas.js';
import { periodosDaJanela, mesAberto, agruparPorPeriodo, classificarContaErp, REGIMES } from '../domain/erp.js';

const INTERVALO_HORAS = 20; // uma leitura por dia, com folga para o horário variar
const emCurso = new Set();

// Brasília (UTC-3): o mês vira à meia-noite daqui, não à de Greenwich.
const agoraBrasil = () => new Date(Date.now() - 3 * 3600_000);
const mesmo = (a, b) => {
  const x = agregar(a);
  const y = agregar(b);
  const k = new Set([...Object.keys(x), ...Object.keys(y)]);
  return [...k].every((c) => (x[c] || 0) === (y[c] || 0));
};

async function lerDoErp(s, periodos) {
  const erp = erpDaFonte(s);
  const ad = erp && ADAPTADORES[erp];
  if (!ad) throw new Error(`A leitura do ${s.system} ainda não está ligada.`);
  // Token renovado no meio da leitura é gravado na hora: o ERP pode descartar o anterior.
  const gravar = (novo) => db.run('UPDATE data_sources SET credentials_enc = $3 WHERE id = $1 AND org_id = $2', [s.id, s.org_id, encrypt(novo)]);
  const cred = decrypt(s.credentials_enc);
  if (ad.lerTudo) {
    const lido = await ad.lerTudo(cred, { regime: s.regime }, gravar);
    return { grupos: agruparPorPeriodo(lido.lancamentos), completo: lido.completo, ignorados: lido.ignorados.length, fotos: () => ad.fotos?.(cred, { receitas: lido.receitas, hoje: agoraBrasil() }) };
  }
  const grupos = {};
  let completo = true;
  let ignorados = 0;
  for (const period of periodos) {
    const lido = await ad.ler(cred, { period, regime: s.regime }, gravar);
    grupos[period] = lido.lancamentos;
    completo &&= lido.completo;
    ignorados += lido.ignorados.length;
  }
  return { grupos, completo, ignorados };
}

// Conta do ERP que ainda não está no de-para entra com a classificação automática (revisável na Fundação).
async function completarDePara(orgId, contas) {
  const atual = await dePara(orgId);
  const novas = [...new Set(contas)].filter((c) => !atual[c]).map((c) => ({ account: c, category: classificarContaErp(c) }));
  if (!novas.length) return [];
  await db.tx(async (t) => {
    for (const x of novas) {
      await t.run("INSERT INTO account_map (org_id, account, category, label, auto) VALUES ($1, $2, $3, 'Classificada automaticamente', true) ON CONFLICT (org_id, account) DO NOTHING", [
        orgId,
        x.account,
        x.category,
      ]);
    }
  });
  return novas;
}

// Caixa e inadimplência são fotos do dia (não lançamentos): cada leitura grava uma, com a data e a fonte.
async function gravarFotos(s, fotos) {
  if (!fotos) return {};
  let f;
  try {
    f = (await fotos()) || {};
  } catch (err) {
    return { erro: err.message };
  }
  const tiradas = {};
  for (const kind of ['caixa', 'inadimplencia', 'comercial', 'estoque']) {
    if (!f[kind]) continue;
    await db.run('INSERT INTO erp_snapshots (org_id, source_id, kind, value, percent, detail) VALUES ($1, $2, $3, $4, $5, $6)', [
      s.org_id,
      s.id,
      kind,
      f[kind].valor,
      f[kind].percentual,
      json(f[kind].detalhe),
    ]);
    tiradas[kind] = f[kind].valor;
  }
  for (const e of ['erroCaixa', 'erroComercial', 'erroEstoque']) if (f[e]) tiradas[e] = String(f[e]).slice(0, 200);
  return tiradas;
}

// Lê o ERP e atualiza as cargas dos meses pedidos (por padrão, os últimos 12 e o corrente).
export async function sincronizarFonte(sourceId, { periodos = null, userId = null, actorLabel = 'PENN (leitura automática do ERP)', hoje = agoraBrasil() } = {}) {
  if (emCurso.has(sourceId)) return { emCurso: true, periodos: [], titulos: 0 };
  emCurso.add(sourceId);
  try {
    const s = await db.get('SELECT * FROM data_sources WHERE id = $1', [sourceId]);
    if (!s || s.port !== 'api' || !s.credentials_enc) return { periodos: [], titulos: 0 };
    const orgId = s.org_id;
    const janela = periodos || periodosDaJanela(hoje);
    const { grupos, completo, ignorados, fotos } = await lerDoErp(s, janela);

    // Conectar o ERP já é a aprovação da fonte: quem conecta tem de agir no Financeiro.
    if (s.status !== 'aprovada') {
      await db.run("UPDATE data_sources SET status = 'aprovada', approved_by = COALESCE(approved_by, $2), approved_at = now() WHERE id = $1", [s.id, userId]);
      await audit({
        orgId,
        actorType: userId ? 'pessoa' : 'sistema',
        actorId: userId,
        actorLabel,
        action: `aprovou a fonte ${s.system} (ERP conectado)`,
        entity: 'fonte',
        entityId: s.id,
        before: { status: s.status },
        after: { status: 'aprovada' },
      });
    }

    const contas = janela.flatMap((p) => (grupos[p] || []).map((x) => x.conta));
    const novas = await completarDePara(orgId, contas);
    const mapa = await dePara(orgId);
    const erros = completo ? [] : [{ linha: 0, erro: 'O ERP tem mais de 20 mil títulos; a leitura parou no limite. Fale com a EC11.' }];

    const resumo = [];
    let titulos = 0;
    for (const period of janela) {
      const doMes = grupos[period] || [];
      titulos += doMes.length;
      const aprovada = await db.get("SELECT id FROM data_loads WHERE org_id = $1 AND source_id = $2 AND period = $3 AND status = 'aprovada' ORDER BY approved_at DESC LIMIT 1", [orgId, s.id, period]);
      if (!doMes.length && !aprovada) continue;
      if (aprovada) {
        const vigentes = (await db.all('SELECT * FROM entries WHERE load_id = $1 AND active', [aprovada.id])).map(toLanc);
        if (mesmo(vigentes, doMes)) continue; // nada mudou no ERP
      }
      // Uma carga esperando decisão: igual, segue esperando; diferente, a leitura mais nova toma o lugar.
      const esperando = await db.get("SELECT id, rows FROM data_loads WHERE org_id = $1 AND source_id = $2 AND period = $3 AND status = 'pendente' ORDER BY id DESC LIMIT 1", [orgId, s.id, period]);
      if (esperando) {
        if (mesmo(esperando.rows || [], doMes)) {
          resumo.push({ period, loadId: esperando.id, status: 'pendente', titulos: doMes.length });
          continue;
        }
        await db.run("UPDATE data_loads SET status = 'recusada', reject_reason = 'Substituída por uma leitura mais nova do ERP.' WHERE id = $1 AND status = 'pendente'", [esperando.id]);
      }
      const total = Math.round(doMes.reduce((t, x) => t + x.valor, 0) * 100) / 100;
      const auditoria = auditarCarga({ lancamentos: doMes, periodo: period, totalInformado: String(total).replace('.', ','), dePara: mapa });
      const aberto = mesAberto(period, hoje);
      const original = JSON.stringify({ erp: s.system, regime: s.regime, periodo: period, titulos: doMes.length, ignorados, automatica: true });
      const { load, pendencias } = await gravarCarga({ orgId, userId, source: s, period, lancamentos: doMes, erros, auditoria, fileName: `${s.system} ${period}`, original, mesAberto: aberto });
      let status = 'pendente';
      if (!pendencias.length) {
        const r = await aprovarCarga(load, userId);
        if (r.ok) status = 'aprovada';
      }
      resumo.push({ period, loadId: load.id, status, pendencias: pendencias.length, titulos: doMes.length, total: auditoria.total, aberto });
    }

    const tiradas = await gravarFotos(s, fotos);
    await db.run('UPDATE data_sources SET last_sync_at = now(), sync_attempt_at = now(), sync_error = NULL WHERE id = $1', [s.id]);
    const mudou = resumo.filter((r) => r.loadId);
    await audit({
      orgId,
      actorType: userId ? 'pessoa' : 'sistema',
      actorId: userId,
      actorLabel,
      action: `leu o ${s.system}`,
      entity: 'fonte',
      entityId: s.id,
      after: {
        regime: REGIMES[s.regime],
        meses: janela.length,
        titulos,
        atualizados: mudou.filter((r) => r.status === 'aprovada').map((r) => r.period),
        aguardandoDecisao: mudou.filter((r) => r.status === 'pendente').map((r) => r.period),
        contasClassificadas: novas.length,
        fotos: tiradas,
      },
    });
    return { periodos: resumo, titulos, contasNovas: novas, completo };
  } finally {
    emCurso.delete(sourceId);
  }
}

// Guarda o erro na fonte (aparece na Fundação) e devolve se vale tentar de novo.
async function registrarErro(sourceId, err) {
  await db.run('UPDATE data_sources SET sync_error = $2 WHERE id = $1', [sourceId, String(err.message || err).slice(0, 300)]);
  return !(err.status >= 400 && err.status < 429); // token recusado não adianta repetir
}

export function registerErpSync() {
  registerJob('erp_sync', async ({ sourceId }) => {
    try {
      await sincronizarFonte(sourceId);
    } catch (err) {
      if (await registrarErro(sourceId, err)) throw err; // a fila tenta de novo com espera crescente
    }
  });
}

// Fontes de ERP que não são lidas há um dia entram na fila. A reserva (sync_attempt_at) impede leitura dobrada.
export async function enfileirarLeiturasDoErp() {
  const due = await db.all(
    `SELECT id FROM data_sources WHERE port = 'api' AND credentials_enc IS NOT NULL
       AND (sync_attempt_at IS NULL OR sync_attempt_at < now() - ($1 || ' hours')::interval) ORDER BY id LIMIT 50`,
    [String(INTERVALO_HORAS)],
  );
  let n = 0;
  for (const { id } of due) {
    const claimed = await db.get(`UPDATE data_sources SET sync_attempt_at = now() WHERE id = $1 AND (sync_attempt_at IS NULL OR sync_attempt_at < now() - ($2 || ' hours')::interval) RETURNING id`, [
      id,
      String(INTERVALO_HORAS),
    ]);
    if (!claimed) continue;
    await enqueue('erp_sync', { sourceId: id });
    n++;
  }
  return n;
}

let timer = null;
export function startErpSync(intervalMs = 15 * 60_000) {
  const tick = () => enfileirarLeiturasDoErp().catch((err) => console.error('[erp] erro ao agendar leituras:', err.message));
  timer = setInterval(tick, intervalMs);
  timer.unref();
  tick();
}
