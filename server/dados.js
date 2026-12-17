// Leitura dos dados da empresa usada pelas rotas e pelos gestores (ferramenta ler_financeiro).
// Sem fonte liberada não sai número (RN-14); todo valor sai com a origem (RN-01).
import { db } from './db.js';
import { PORTAS } from '../domain/cargas.js';
import { leituraDoMes } from '../domain/financeiro.js';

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


const MESES_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesPorExtenso = (p) => `${MESES_PT[Number(p.slice(5, 7)) - 1]} de ${p.slice(0, 4)}`;

// Painel do Início: o mês mais recente com carga aprovada, a série de faturamento dos últimos meses aprovados e,
// enquanto o número não pode sair, o que falta para ele sair (fonte, leitura, pendências, aprovação, de-para).
export async function painelFinanceiro(orgId) {
  const [fontes, pendentes, aprovados] = await Promise.all([
    db.all('SELECT id, name, system, port, status, last_sync_at FROM data_sources WHERE org_id = $1 ORDER BY id', [orgId]),
    db.all(
      `SELECT l.id, l.period, s.system,
              (SELECT COUNT(*) FROM data_pending p WHERE p.load_id = l.id AND p.status = 'aberta')::int AS abertas,
              (SELECT COUNT(*) FROM data_pending p WHERE p.load_id = l.id AND p.status = 'aberta' AND p.kind = 'de_para')::int AS sem_de_para
         FROM data_loads l JOIN data_sources s ON s.id = l.source_id
        WHERE l.org_id = $1 AND l.status = 'pendente' ORDER BY l.period DESC, l.id DESC`,
      [orgId],
    ),
    db.all(
      `SELECT DISTINCT l.period FROM data_loads l JOIN data_sources s ON s.id = l.source_id
        WHERE l.org_id = $1 AND l.status = 'aprovada' AND s.status = 'aprovada' ORDER BY l.period DESC LIMIT 12`,
      [orgId],
    ),
  ]);
  const falta = [];
  if (!fontes.length) falta.push('Conectar o ERP ou cadastrar a planilha padronizada (Fundação → Dados).');
  for (const f of fontes) {
    if (f.status !== 'aprovada') falta.push(`Aprovar a fonte ${f.system || f.name}: está cadastrada, mas ainda não foi aprovada (Fundação → Dados).`);
  }
  const lidas = await db.get('SELECT COUNT(*)::int AS n FROM data_loads WHERE org_id = $1', [orgId]);
  if (fontes.length && !lidas.n) falta.push(`Ler o primeiro mês ${fontes.some((f) => f.port === 'api') ? 'do ERP' : 'da planilha'} (Fundação → Dados).`);
  for (const l of pendentes) {
    const quando = `${mesPorExtenso(l.period)} do ${l.system}`;
    if (l.abertas) {
      const dePara = l.sem_de_para ? `: ${l.sem_de_para} conta(s) sem de-para. Aponte cada conta para uma categoria (Faturamento, CMV, Custo fixo…) e confirme` : '';
      falta.push(`Decidir ${l.abertas} pendência(s) da leitura de ${quando}${dePara}. Depois, aprovar a leitura.`);
    } else falta.push(`Aprovar a leitura de ${quando}: não tem pendências.`);
  }
  const periodos = aprovados.map((r) => r.period);
  if (!periodos.length) return { status: 'sem_numero', falta, serie: [] };
  const leituras = await Promise.all(periodos.map((p) => leituraFinanceira(orgId, p)));
  const atual = leituras[0];
  if (atual.status === 'ok' && !atual.kpis.faturamento) {
    falta.push(`Nenhuma conta da leitura de ${mesPorExtenso(atual.periodo)} aponta para Faturamento no de-para: aponte as contas de receita para Faturamento.`);
  }
  const serie = leituras
    .filter((l) => l.status === 'ok')
    .map((l) => ({ periodo: l.periodo, faturamento: l.kpis.faturamento?.valor ?? null }))
    .reverse();
  return { status: atual.status, periodo: atual.periodo, kpis: atual.kpis || {}, categorias: atual.categorias || {}, origem: atual.origem || null, avisos: atual.avisos || [], serie, falta };
}
