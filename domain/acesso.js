// Acesso entre áreas (arquitetura dos três andares): indicador × registro.
// - Colaborador: age só nas próprias tarefas; não consulta nada de outras áreas.
// - Responsável de área: age só na própria área e não vê as outras (nem indicadores).
// - Superior: age nas áreas abaixo dele (árvore do mapa de responsáveis) e vê o consolidado delas.
// - Dono (perfil 'owner' da empresa, inclusive o proprietário na EC11): tudo da própria empresa.
// Na EC11 quem não é proprietário segue exatamente as mesmas regras do mesmo perfil num cliente.
// Indicador é agregado com origem; registro é a linha (tarefa, lançamento, pessoa). Sem dependência de server/.

export const NIVEIS = ['nada', 'indicadores', 'registros', 'agir'];
const ordem = (n) => NIVEIS.indexOf(n);

// pessoas: [{ id, superiorIds (ou superiorId), areaId }]: uma pessoa pode ter mais de um superior. · afeta: { areaId: [areaIds] } · todas: lista de ids de área.
// responsavelDe: áreas em que o dono nomeou esta pessoa responsável (age nelas, qualquer que seja o perfil).
// inativas: áreas que o dono desativou; para quem não é dono, ficam sem acesso.
export function escopo(args) {
  const e = escopoBase(args);
  const { user, responsavelDe = [], inativas = [] } = args;
  const dono = user.role === 'owner';
  if (!dono) {
    for (const a of responsavelDe) {
      if (a in e.nivel) e.nivel[a] = 'agir';
    }
    if (responsavelDe.length && e.posicao === 'colaborador') e.soPropriasTarefas = false;
    for (const a of inativas) if (a in e.nivel) e.nivel[a] = 'nada';
    e.consolidado = e.consolidado.filter((a) => !inativas.includes(a));
  }
  e.responsavelDe = responsavelDe;
  return e;
}

function escopoBase({ user, pessoas = [], afeta = {}, todas = [] }) {
  const nivel = Object.fromEntries(todas.map((a) => [a, 'nada']));
  const sobe = (a, n) => {
    if (a && a in nivel && ordem(n) > ordem(nivel[a])) nivel[a] = n;
  };
  const role = user.role;
  if (role === 'owner') {
    for (const a of todas) nivel[a] = 'agir';
    return { posicao: 'dono', nivel, consolidado: [...todas], soPropriasTarefas: false };
  }
  if (role === 'superior') {
    const abaixo = descendentes(user.id, pessoas);
    const areas = new Set([user.areaId, ...pessoas.filter((p) => abaixo.has(p.id)).map((p) => p.areaId)].filter(Boolean));
    for (const a of areas) sobe(a, 'agir');
    for (const a of areas) for (const b of afeta[a] || []) sobe(b, 'indicadores');
    return { posicao: 'superior', nivel, consolidado: [...areas], soPropriasTarefas: false };
  }
  if (role === 'responsavel') {
    sobe(user.areaId, 'agir');
    return { posicao: 'responsavel', nivel, consolidado: [], soPropriasTarefas: false };
  }
  // Colaborador: só as próprias tarefas, dentro da própria área.
  sobe(user.areaId, 'registros');
  return { posicao: 'colaborador', nivel, consolidado: [], soPropriasTarefas: true };
}

export const pode = (esc, areaId, precisa) => ordem(esc.nivel[areaId] || 'nada') >= ordem(precisa);

export function descendentes(id, pessoas) {
  const filhos = new Map();
  for (const p of pessoas) {
    for (const s of p.superiorIds || (p.superiorId ? [p.superiorId] : [])) {
      if (!filhos.has(s)) filhos.set(s, []);
      filhos.get(s).push(p.id);
    }
  }
  const vistos = new Set();
  const fila = [...(filhos.get(id) || [])];
  while (fila.length) {
    const x = fila.shift();
    if (vistos.has(x) || x === id) continue;
    vistos.add(x);
    fila.push(...(filhos.get(x) || []));
  }
  return vistos;
}

// Indicador sem origem não é exibido como número: vira "Aguardando fonte" (zero número sem fonte).
export function indicador({ id, label, kpi, unidade = 'brl', semAcesso = false }) {
  if (semAcesso) return { id, label, unidade, valor: null, estado: 'sem_acesso', texto: 'Só para quem vê o financeiro' };
  if (!kpi || kpi.valor === null || kpi.valor === undefined || !kpi.origem) return { id, label, unidade, valor: null, estado: 'aguardando_fonte', texto: 'Aguardando fonte' };
  return { id, label, unidade, valor: kpi.valor, percentual: kpi.percentual ?? null, origem: kpi.origem, formula: kpi.formula || null, estado: 'ok' };
}
