// Gestor Comercial IA, fase 5.3: cálculos do painel (funil, taxas, mediana) e CSV da exportação. Puro e testado; o
// servidor só junta as contagens do banco. Todo número sai com a fonte (tabela e regra) que o produziu.

export const ETAPAS_LEAD = ['novo', 'em_qualificacao', 'qualificado', 'reuniao_agendada', 'com_pessoa', 'descartado', 'encerrado'];

// Percentual com uma casa; null quando a base é zero (a tela mostra "sem base" em vez de 0%).
export function percentual(parte, base) {
  if (!base) return null;
  return Math.round((parte / base) * 1000) / 10;
}

export function mediana(valores) {
  const v = valores.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// Funil pela etapa atual dos leads que entraram no período. Cada degrau conta quem está nele ou além dele no caminho
// principal (novo → em qualificação → qualificado → reunião). Com pessoa, descartado e encerrado ficam fora dos degraus
// (não dá para saber em que ponto saíram) e aparecem como saídas.
export function funil(porEtapa = {}) {
  const n = (e) => Number(porEtapa[e] || 0);
  const total = ETAPAS_LEAD.reduce((s, e) => s + n(e), 0);
  const degraus = [
    { id: 'entraram', rotulo: 'Entraram', valor: total },
    { id: 'em_qualificacao', rotulo: 'Em qualificação ou além', valor: n('em_qualificacao') + n('qualificado') + n('reuniao_agendada') },
    { id: 'qualificado', rotulo: 'Qualificados ou além', valor: n('qualificado') + n('reuniao_agendada') },
    { id: 'reuniao_agendada', rotulo: 'Com reunião agendada', valor: n('reuniao_agendada') },
  ].map((d) => ({ ...d, taxa: percentual(d.valor, total) }));
  const saidas = [
    { id: 'com_pessoa', rotulo: 'Com uma pessoa', valor: n('com_pessoa') },
    { id: 'descartado', rotulo: 'Descartados', valor: n('descartado') },
    { id: 'encerrado', rotulo: 'Encerrados', valor: n('encerrado') },
  ].map((d) => ({ ...d, taxa: percentual(d.valor, total) }));
  return { total, degraus, saidas, ainda_novos: n('novo') };
}

// Período do painel: datas AAAA-MM-DD, padrão os últimos 30 dias, no máximo 366 dias.
export function periodoDoPainel({ de, ate } = {}, hoje = new Date()) {
  const dia = (d) => d.toISOString().slice(0, 10);
  const valida = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());
  const fim = valida(ate) ? ate : dia(hoje);
  const inicio = valida(de) ? de : dia(new Date(new Date(`${fim}T00:00:00Z`).getTime() - 29 * 86400000));
  const dias = Math.round((new Date(`${fim}T00:00:00Z`) - new Date(`${inicio}T00:00:00Z`)) / 86400000) + 1;
  if (dias < 1) return { erro: 'O início do período precisa ser antes do fim.' };
  if (dias > 366) return { erro: 'Use um período de no máximo 366 dias.' };
  return { de: inicio, ate: fim, dias };
}

// CSV para planilha (separador ponto e vírgula, padrão do Excel em português). Célula que começa com = + - @ ou
// tabulação ganha um apóstrofo: a planilha não executa fórmula vinda de texto do contato.
export function celulaCsv(v) {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'number' ? String(v).replace('.', ',') : String(v);
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csv(cabecalho, linhas) {
  return `\uFEFF${[cabecalho, ...linhas].map((l) => l.map(celulaCsv).join(';')).join('\r\n')}\r\n`;
}
