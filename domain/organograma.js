// Organograma da empresa: caixas livres (cargo, nome, cor) ligadas em árvore, desenhadas de cima para baixo.
// Totalmente personalizável pela equipe; pode nascer do mapa de responsáveis. Sem dependência de server/.

export class OrganogramaError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

export const MAX_CAIXAS = 300;
export const CORES = [
  { id: 'tinta', label: 'Tinta', fundo: '#0b0f14', texto: '#ffffff' },
  { id: 'azul', label: 'Azul', fundo: '#2f5fb8', texto: '#ffffff' },
  { id: 'verde', label: 'Verde', fundo: '#2e7d5b', texto: '#ffffff' },
  { id: 'vinho', label: 'Vinho', fundo: '#8a2f3b', texto: '#ffffff' },
  { id: 'roxo', label: 'Roxo', fundo: '#5b3f9e', texto: '#ffffff' },
  { id: 'ouro', label: 'Ouro', fundo: '#c89b2c', texto: '#0b0f14' },
  { id: 'areia', label: 'Areia', fundo: '#f3ead6', texto: '#0b0f14' },
  { id: 'cinza', label: 'Cinza', fundo: '#e7e8ea', texto: '#0b0f14' },
  { id: 'branco', label: 'Branco', fundo: '#ffffff', texto: '#0b0f14', borda: '#868d97' },
];
export const COR_BY_ID = Object.fromEntries(CORES.map((c) => [c.id, c]));

const limpa = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const idValido = (v) => /^[A-Za-z0-9_-]{1,40}$/.test(String(v ?? ''));

// Normaliza o que veio da tela: campos conhecidos, ids únicos, superior existente e sem ciclo.
export function normalizar(entrada) {
  const lista = Array.isArray(entrada) ? entrada : [];
  if (lista.length > MAX_CAIXAS) throw new OrganogramaError(`O organograma aceita até ${MAX_CAIXAS} caixas.`);
  const nodes = [];
  const ids = new Set();
  for (const n of lista) {
    if (!idValido(n?.id) || ids.has(String(n.id))) throw new OrganogramaError('Caixa com identificação inválida ou repetida.');
    ids.add(String(n.id));
    const titulo = limpa(n.titulo, 80);
    const nome = limpa(n.nome, 80);
    if (!titulo && !nome) throw new OrganogramaError('Toda caixa precisa de um cargo ou de um nome.');
    nodes.push({
      id: String(n.id),
      titulo,
      nome,
      detalhe: limpa(n.detalhe, 120),
      cor: COR_BY_ID[n.cor] ? n.cor : 'azul',
      parentId: n.parentId ? String(n.parentId) : null,
      pessoaId: Number.isInteger(Number(n.pessoaId)) && Number(n.pessoaId) > 0 ? Number(n.pessoaId) : null,
      assessoria: Boolean(n.assessoria),
    });
  }
  for (const n of nodes) {
    if (n.parentId && !ids.has(n.parentId)) n.parentId = null;
    if (n.parentId === n.id) throw new OrganogramaError('Uma caixa não pode ficar abaixo dela mesma.');
  }
  // Assessoria (staff) fica ao lado do superior e não tem subordinados.
  const assessoria = new Set(nodes.filter((n) => n.assessoria).map((n) => n.id));
  for (const n of nodes) {
    if (n.parentId && assessoria.has(n.parentId)) throw new OrganogramaError('Caixa de assessoria não tem subordinados: mude a caixa de cima para "linha".');
    if (n.assessoria && !n.parentId) n.assessoria = false;
  }
  const pai = Object.fromEntries(nodes.map((n) => [n.id, n.parentId]));
  for (const n of nodes) {
    const vistos = new Set([n.id]);
    let p = pai[n.id];
    while (p) {
      if (vistos.has(p)) throw new OrganogramaError('O organograma tem um ciclo: uma caixa ficaria acima e abaixo de outra.');
      vistos.add(p);
      p = pai[p];
    }
  }
  return nodes;
}

export function descendentes(nodes, id) {
  const filhos = new Map();
  for (const n of nodes) if (n.parentId) (filhos.get(n.parentId) || filhos.set(n.parentId, []).get(n.parentId)).push(n.id);
  const out = new Set();
  const fila = [...(filhos.get(id) || [])];
  while (fila.length) {
    const x = fila.shift();
    if (out.has(x)) continue;
    out.add(x);
    fila.push(...(filhos.get(x) || []));
  }
  return out;
}

// Monta o organograma a partir do mapa de responsáveis: uma caixa por pessoa, abaixo do superior principal.
// Quem tem mais de um superior ganha uma caixa extra abaixo de cada outro (assim salvar não perde ninguém).
export function doMapa(people) {
  const ids = new Set(people.map((p) => p.id));
  const out = [];
  const extras = [];
  for (const p of people) {
    const sups = (p.superiorIds || (p.superiorId ? [p.superiorId] : [])).filter((s) => ids.has(s) && s !== p.id);
    const base = { titulo: p.jobTitle || (p.role === 'owner' ? 'Dono' : ''), nome: p.name, detalhe: p.area || '', pessoaId: p.id, assessoria: false };
    out.push({ id: `p${p.id}`, ...base, cor: sups.length ? 'azul' : 'tinta', parentId: sups[0] ? `p${sups[0]}` : null });
    for (const s of sups.slice(1)) extras.push({ id: `p${p.id}s${s}`, ...base, cor: 'azul', parentId: `p${s}` });
  }
  return [...out, ...extras];
}

// Desenho: árvore de cima para baixo. Cada subárvore ocupa a largura dos filhos; o pai fica centrado.
// Caixas de assessoria (staff) ficam ao lado da linha do superior, entre ele e os subordinados.
export function desenhar(nodes, { largura = 190, altura = 72, gapX = 24, gapY = 56 } = {}) {
  const porId = new Map(nodes.map((n) => [n.id, n]));
  const filhos = new Map();
  for (const n of nodes) {
    const p = n.parentId && porId.has(n.parentId) ? n.parentId : null;
    const k = p || '__raiz';
    if (!filhos.has(k)) filhos.set(k, []);
    filhos.get(k).push(n.id);
  }
  const linha = (id) => (filhos.get(id) || []).filter((c) => !porId.get(c).assessoria);
  const staff = (id) => (filhos.get(id) || []).filter((c) => porId.get(c).assessoria);
  const larg = new Map();
  function medir(id) {
    const cs = linha(id);
    const soma = cs.reduce((s, c, i) => s + medir(c) + (i ? gapX : 0), 0);
    const st = staff(id).length;
    const comStaff = st ? largura + 2 * (largura + gapX) : largura;
    const w = Math.max(comStaff, soma);
    larg.set(id, w);
    return w;
  }
  const pos = new Map();
  const ligacoes = [];
  let maxY = 0;
  function colocar(id, x0, y) {
    const w = larg.get(id);
    const cx = x0 + w / 2;
    pos.set(id, { x: cx - largura / 2, y, w: largura, h: altura });
    maxY = Math.max(maxY, y + altura);
    const st = staff(id);
    const temStaff = st.length > 0;
    const yStaff = y + altura + gapY / 2;
    st.forEach((c, i) => {
      const lado = i % 2 === 0 ? 1 : -1;
      const fileira = Math.floor(i / 2);
      const sy = yStaff + fileira * (altura + gapY / 2);
      const sx = lado > 0 ? cx + gapX : cx - gapX - largura;
      pos.set(c, { x: sx, y: sy, w: largura, h: altura });
      maxY = Math.max(maxY, sy + altura);
      ligacoes.push({ de: id, para: c, tipo: 'staff', pontos: [[cx, sy + altura / 2], [lado > 0 ? sx : sx + largura, sy + altura / 2]] });
    });
    const cs = linha(id);
    if (!cs.length) return;
    const fileirasStaff = Math.ceil(st.length / 2);
    const yFilhos = y + altura + gapY + (temStaff ? fileirasStaff * (altura + gapY / 2) : 0);
    const somaFilhos = cs.reduce((s, c, i) => s + larg.get(c) + (i ? gapX : 0), 0);
    let x = cx - somaFilhos / 2;
    const meio = yFilhos - gapY / 2;
    const centros = [];
    for (const c of cs) {
      colocar(c, x, yFilhos);
      centros.push(x + larg.get(c) / 2);
      x += larg.get(c) + gapX;
    }
    ligacoes.push({ de: id, tipo: 'tronco', pontos: [[cx, y + altura], [cx, meio]] });
    if (centros.length > 1) ligacoes.push({ de: id, tipo: 'barra', pontos: [[Math.min(cx, centros[0]), meio], [Math.max(cx, centros[centros.length - 1]), meio]] });
    cs.forEach((c, i) => ligacoes.push({ de: id, para: c, tipo: 'ramo', pontos: [[centros[i], meio], [centros[i], yFilhos]] }));
    if (centros.length === 1 && centros[0] !== cx) ligacoes.push({ de: id, tipo: 'barra', pontos: [[Math.min(cx, centros[0]), meio], [Math.max(cx, centros[0]), meio]] });
  }
  const raizes = filhos.get('__raiz') || [];
  let x = 0;
  for (const r of raizes) {
    medir(r);
    colocar(r, x, 0);
    x += larg.get(r) + gapX * 2;
  }
  const largura_total = Math.max(0, x - gapX * 2);
  return { pos, ligacoes, largura: largura_total, altura: maxY };
}

// Divide um texto em até `linhas` linhas de no máximo `max` caracteres, com reticências no fim se sobrar.
export function quebrar(texto, max, linhas = 2) {
  const palavras = String(texto || '').split(/\s+/).filter(Boolean);
  const out = [];
  let atual = '';
  for (const p of palavras) {
    const tentativa = atual ? `${atual} ${p}` : p;
    if (tentativa.length <= max) atual = tentativa;
    else {
      if (atual) out.push(atual);
      atual = p.length > max ? `${p.slice(0, max - 1)}…` : p;
    }
  }
  if (atual) out.push(atual);
  if (out.length > linhas) {
    const corte = out.slice(0, linhas);
    corte[linhas - 1] = `${corte[linhas - 1].slice(0, max - 1).replace(/\s+\S*$/, '') || corte[linhas - 1].slice(0, max - 1)}…`;
    return corte;
  }
  return out;
}

// ---------- Organograma ⇄ mapa de responsáveis ----------
// O organograma é outra forma de preencher o mapa. Cada caixa ligada a uma pessoa define o cargo e a área dela;
// os superiores são as pessoas das caixas mais próximas acima (pulando caixas sem pessoa, como "Diretoria").
// A mesma pessoa pode aparecer em mais de uma caixa: os superiores somam (é assim que se tem dois superiores).
export function mapaDoOrganograma(nodes) {
  const porId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map();
  for (const n of nodes) {
    if (!n.pessoaId) continue;
    let p = n.parentId ? porId.get(n.parentId) : null;
    while (p && !p.pessoaId) p = p.parentId ? porId.get(p.parentId) : null;
    const sup = p && p.pessoaId !== n.pessoaId ? p.pessoaId : null;
    const atual = out.get(n.pessoaId);
    if (!atual) out.set(n.pessoaId, { titulo: n.titulo, area: n.detalhe, superiorIds: sup ? [sup] : [] });
    else if (sup && !atual.superiorIds.includes(sup)) atual.superiorIds.push(sup);
  }
  // Sem ciclo entre pessoas (a mesma pessoa acima e abaixo de outra em caixas diferentes).
  for (const [id] of out) {
    const vistos = new Set();
    const fila = [...out.get(id).superiorIds];
    while (fila.length) {
      const x = fila.shift();
      if (x === id) throw new OrganogramaError('Uma pessoa ficaria acima e abaixo de outra no organograma. Revise as caixas repetidas.');
      if (vistos.has(x)) continue;
      vistos.add(x);
      fila.push(...(out.get(x)?.superiorIds || []));
    }
  }
  return out;
}

// Mudança feita na tabela do mapa chega ao organograma: cargo e área nas caixas da pessoa e, se o superior
// principal mudou, a primeira caixa dela passa para baixo da caixa desse superior (quando ela existe e não cria ciclo).
export function aplicarPessoa(nodes, { pessoaId, titulo, area, superiorIds = [] }) {
  let out = nodes.map((n) => (n.pessoaId === pessoaId ? { ...n, titulo: titulo || n.titulo, detalhe: area ?? n.detalhe } : n));
  const minha = out.find((n) => n.pessoaId === pessoaId);
  if (!minha) return out;
  const atual = mapaDoOrganograma(out).get(pessoaId)?.superiorIds || [];
  const principal = superiorIds[0] || null;
  if (atual[0] === principal || (!principal && !atual.length)) return out;
  const caixaSup = principal ? out.find((n) => n.pessoaId === principal && !n.assessoria) : null;
  if (principal && !caixaSup) return out;
  if (caixaSup && descendentes(out, minha.id).has(caixaSup.id)) return out;
  out = out.map((n) => (n.id === minha.id ? { ...n, parentId: caixaSup ? caixaSup.id : null, assessoria: caixaSup ? n.assessoria : false } : n));
  return out;
}
