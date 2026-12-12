// Organograma da empresa: quadro livre, como o fluxograma dos processos. Blocos (cargo, nota, texto) em qualquer
// lugar, ligados por setas. A seta "responde a" vai do superior para o subordinado; a pontilhada é só relação
// funcional e não muda o mapa. É outra forma de preencher o mapa de responsáveis. Sem dependência de server/.

export class OrganogramaError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

export const MAX_CAIXAS = 300;
export const MAX_SETAS = 600;
export const TIPOS = {
  cargo: { label: 'Cargo', w: 200, h: 80 },
  nota: { label: 'Nota', w: 180, h: 110 },
  texto: { label: 'Texto', w: 200, h: 44 },
};
export const TIPOS_SETA = {
  linha: { label: 'Responde a', ajuda: 'Hierarquia: define o superior no mapa de responsáveis.' },
  funcional: { label: 'Relação funcional', ajuda: 'Linha pontilhada: só aparece no desenho, não muda o mapa.' },
};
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

const limpa = (v, max) =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
const limpaTexto = (v, max) =>
  String(v ?? '')
    .replace(/\r/g, '')
    .trim()
    .slice(0, max);
const idValido = (v) => /^[A-Za-z0-9_-]{1,40}$/.test(String(v ?? ''));
const num = (v, min, max, padrao) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : padrao;
};
const pessoa = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

// Seta que conta para o mapa: "responde a", entre dois blocos de cargo.
export function setasDeHierarquia(doc) {
  const cargo = new Set(doc.nodes.filter((n) => n.tipo === 'cargo').map((n) => n.id));
  return doc.edges.filter((e) => e.tipo === 'linha' && cargo.has(e.from) && cargo.has(e.to));
}

export function temCiclo(ids, setas) {
  const filhos = new Map(ids.map((id) => [id, []]));
  for (const e of setas) filhos.get(e.from)?.push(e.to);
  const estado = new Map();
  const visita = (id) => {
    estado.set(id, 1);
    for (const f of filhos.get(id) || []) {
      if (estado.get(f) === 1) return true;
      if (!estado.has(f) && visita(f)) return true;
    }
    estado.set(id, 2);
    return false;
  };
  return ids.some((id) => !estado.has(id) && visita(id));
}

// Normaliza o que veio da tela (ou o que estava salvo). Aceita o formato antigo (lista de caixas com parentId).
export function normalizar(entrada) {
  if (Array.isArray(entrada)) return deArvore(entrada);
  const listaN = Array.isArray(entrada?.nodes) ? entrada.nodes : [];
  const listaE = Array.isArray(entrada?.edges) ? entrada.edges : [];
  if (!listaE.length && listaN.some((n) => n && (n.parentId || !Number.isFinite(Number(n.x))))) return deArvore(listaN);
  if (listaN.length > MAX_CAIXAS) throw new OrganogramaError(`O organograma aceita até ${MAX_CAIXAS} blocos.`);
  if (listaE.length > MAX_SETAS) throw new OrganogramaError(`O organograma aceita até ${MAX_SETAS} setas.`);
  const nodes = [];
  const ids = new Set();
  for (const n of listaN) {
    if (!idValido(n?.id) || ids.has(String(n.id))) throw new OrganogramaError('Bloco com identificação inválida ou repetida.');
    ids.add(String(n.id));
    const tipo = TIPOS[n.tipo] ? n.tipo : 'cargo';
    const base = TIPOS[tipo];
    const out = {
      id: String(n.id),
      tipo,
      titulo: tipo === 'cargo' ? limpa(n.titulo, 80) : limpaTexto(n.titulo, 300),
      x: num(n.x, -100000, 100000, 0),
      y: num(n.y, -100000, 100000, 0),
      w: num(n.w, 60, 800, base.w),
      h: num(n.h, 30, 600, base.h),
    };
    if (tipo === 'cargo') {
      out.nome = limpa(n.nome, 80);
      out.detalhe = limpa(n.detalhe, 120);
      out.pessoaId = pessoa(n.pessoaId);
      out.cor = COR_BY_ID[n.cor] ? n.cor : 'azul';
    } else if (tipo === 'nota') {
      out.cor = COR_BY_ID[n.cor] ? n.cor : 'areia';
    }
    nodes.push(out);
  }
  const edges = [];
  const eids = new Set();
  const pares = new Set();
  for (const e of listaE) {
    if (!idValido(e?.id) || eids.has(String(e.id))) throw new OrganogramaError('Seta com identificação inválida ou repetida.');
    const from = String(e.from ?? '');
    const to = String(e.to ?? '');
    if (!ids.has(from) || !ids.has(to) || from === to) continue;
    if (pares.has(`${from}>${to}`)) continue;
    eids.add(String(e.id));
    pares.add(`${from}>${to}`);
    edges.push({ id: String(e.id), from, to, tipo: TIPOS_SETA[e.tipo] ? e.tipo : 'linha', seta: e.seta !== false });
  }
  const doc = { nodes, edges };
  if (temCiclo([...ids], setasDeHierarquia(doc))) throw new OrganogramaError('As setas formam um ciclo: um cargo ficaria acima e abaixo de outro.');
  return doc;
}

// Formato antigo (árvore com parentId) → quadro livre: posições pelo desenho automático, uma seta por ligação.
export function deArvore(lista) {
  const arv = (Array.isArray(lista) ? lista : []).filter((n) => n && idValido(n.id)).slice(0, MAX_CAIXAS);
  const ids = new Set(arv.map((n) => String(n.id)));
  const paiDe = (n) => (n.parentId && ids.has(String(n.parentId)) && String(n.parentId) !== String(n.id) ? String(n.parentId) : null);
  const { pos } = desenhar(arv.map((n) => ({ id: String(n.id), parentId: paiDe(n), assessoria: Boolean(n.assessoria) })));
  return normalizar({
    nodes: arv.map((n) => ({ ...n, tipo: 'cargo', ...(pos.get(String(n.id)) || { x: 0, y: 0 }) })),
    edges: arv.filter(paiDe).map((n) => ({ id: `e${n.id}`.slice(0, 40), from: paiDe(n), to: String(n.id), tipo: 'linha' })),
  });
}

// Monta o organograma a partir do mapa de responsáveis: um bloco por pessoa e uma seta de cada superior.
export function doMapa(people) {
  const ids = new Set(people.map((p) => p.id));
  const sups = new Map(people.map((p) => [p.id, (p.superiorIds || (p.superiorId ? [p.superiorId] : [])).filter((s) => ids.has(s) && s !== p.id)]));
  const { pos } = desenhar(people.map((p) => ({ id: `p${p.id}`, parentId: sups.get(p.id)[0] ? `p${sups.get(p.id)[0]}` : null })));
  const nodes = people.map((p) => ({
    id: `p${p.id}`,
    tipo: 'cargo',
    titulo: p.jobTitle || (p.role === 'owner' ? 'Dono' : ''),
    nome: p.name,
    detalhe: p.area || '',
    pessoaId: p.id,
    cor: sups.get(p.id).length ? 'azul' : 'tinta',
    ...(pos.get(`p${p.id}`) || { x: 0, y: 0 }),
  }));
  const edges = [];
  for (const p of people) for (const s of sups.get(p.id)) edges.push({ id: `e${s}-${p.id}`, from: `p${s}`, to: `p${p.id}`, tipo: 'linha', seta: true });
  try {
    return normalizar({ nodes, edges });
  } catch {
    // Mapa com ciclo (não deveria acontecer): fica só o superior principal.
    return normalizar({ nodes, edges: edges.filter((e) => sups.get(Number(e.to.slice(1)))[0] === Number(e.from.slice(1))) });
  }
}

// Desenho automático: árvore de cima para baixo. Cada subárvore ocupa a largura dos filhos; o pai fica centrado.
// Caixas de assessoria (staff, formato antigo) ficam ao lado da linha do superior, entre ele e os subordinados.
export function desenhar(nodes, { largura = 200, altura = 80, gapX = 32, gapY = 70 } = {}) {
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
    const comStaff = staff(id).length ? largura + 2 * (largura + gapX) : largura;
    const w = Math.max(comStaff, soma);
    larg.set(id, w);
    return w;
  }
  const pos = new Map();
  let maxY = 0;
  function colocar(id, x0, y) {
    const w = larg.get(id);
    const cx = x0 + w / 2;
    pos.set(id, { x: Math.round(cx - largura / 2), y, w: largura, h: altura });
    maxY = Math.max(maxY, y + altura);
    const st = staff(id);
    const yStaff = y + altura + gapY / 2;
    st.forEach((c, i) => {
      const lado = i % 2 === 0 ? 1 : -1;
      const sy = yStaff + Math.floor(i / 2) * (altura + gapY / 2);
      pos.set(c, { x: Math.round(lado > 0 ? cx + gapX : cx - gapX - largura), y: sy, w: largura, h: altura });
      maxY = Math.max(maxY, sy + altura);
    });
    const cs = linha(id);
    if (!cs.length) return;
    const yFilhos = y + altura + gapY + (st.length ? Math.ceil(st.length / 2) * (altura + gapY / 2) : 0);
    const somaFilhos = cs.reduce((s, c, i) => s + larg.get(c) + (i ? gapX : 0), 0);
    let x = cx - somaFilhos / 2;
    for (const c of cs) {
      colocar(c, x, yFilhos);
      x += larg.get(c) + gapX;
    }
  }
  let x = 0;
  for (const r of filhos.get('__raiz') || []) {
    medir(r);
    colocar(r, x, 0);
    x += larg.get(r) + gapX * 2;
  }
  return { pos, largura: Math.max(0, x - gapX * 2), altura: maxY };
}

// "Organizar": arruma os blocos de cargo em árvore pelas setas "responde a" (a primeira seta de cada bloco manda).
// Notas e textos ficam onde estão; o tamanho de cada bloco é mantido; o desenho começa onde já começava.
export function organizar(doc) {
  const cargos = doc.nodes.filter((n) => n.tipo === 'cargo');
  if (!cargos.length) return doc;
  const ids = new Set(cargos.map((n) => n.id));
  const pai = new Map();
  for (const e of doc.edges) if (e.tipo === 'linha' && ids.has(e.from) && ids.has(e.to) && !pai.has(e.to)) pai.set(e.to, e.from);
  // Ordem dos irmãos: da esquerda para a direita, como estão no quadro.
  const ordenados = [...cargos].sort((a, b) => a.x - b.x || a.y - b.y);
  const altura = Math.max(...cargos.map((n) => n.h));
  const largura = Math.max(...cargos.map((n) => n.w));
  const { pos } = desenhar(
    ordenados.map((n) => ({ id: n.id, parentId: pai.get(n.id) || null })),
    { largura, altura },
  );
  const x0 = Math.min(...cargos.map((n) => n.x));
  const y0 = Math.min(...cargos.map((n) => n.y));
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      const p = pos.get(n.id);
      return p ? { ...n, x: Math.round(p.x + x0 + (p.w - n.w) / 2), y: Math.round(p.y + y0 + (p.h - n.h) / 2) } : n;
    }),
  };
}

// Divide um texto em até `linhas` linhas de no máximo `max` caracteres, com reticências no fim se sobrar.
export function quebrar(texto, max, linhas = 2) {
  const palavras = String(texto || '')
    .split(/\s+/)
    .filter(Boolean);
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

// Pessoas acima de um bloco: segue as setas "responde a" para cima; bloco sem pessoa (ex.: "Diretoria") é atravessado.
function pessoasAcima(porId, entram, id, pessoaId) {
  const out = [];
  const vistos = new Set([id]);
  const fila = [...(entram.get(id) || [])];
  while (fila.length) {
    const x = fila.shift();
    if (vistos.has(x)) continue;
    vistos.add(x);
    const n = porId.get(x);
    if (n?.pessoaId) {
      if (n.pessoaId !== pessoaId && !out.includes(n.pessoaId)) out.push(n.pessoaId);
    } else fila.push(...(entram.get(x) || []));
  }
  return out;
}

function indices(doc) {
  const porId = new Map(doc.nodes.map((n) => [n.id, n]));
  const entram = new Map();
  for (const e of setasDeHierarquia(doc)) {
    if (!entram.has(e.to)) entram.set(e.to, []);
    entram.get(e.to).push(e.from);
  }
  return { porId, entram };
}

// O que o organograma diz de cada pessoa: cargo e área do primeiro bloco dela e os superiores pelas setas.
// A mesma pessoa pode estar em mais de um bloco: os superiores somam.
export function mapaDoOrganograma(doc) {
  const { porId, entram } = indices(doc);
  const out = new Map();
  for (const n of doc.nodes) {
    if (n.tipo !== 'cargo' || !n.pessoaId) continue;
    const sups = pessoasAcima(porId, entram, n.id, n.pessoaId);
    const atual = out.get(n.pessoaId);
    if (!atual) out.set(n.pessoaId, { titulo: n.titulo, area: n.detalhe, superiorIds: sups });
    else for (const s of sups) if (!atual.superiorIds.includes(s)) atual.superiorIds.push(s);
  }
  // Sem ciclo entre pessoas (a mesma pessoa acima e abaixo de outra em blocos diferentes).
  for (const [id] of out) {
    const vistos = new Set();
    const fila = [...out.get(id).superiorIds];
    while (fila.length) {
      const x = fila.shift();
      if (x === id) throw new OrganogramaError('Uma pessoa ficaria acima e abaixo de outra no organograma. Revise os blocos repetidos e as setas.');
      if (vistos.has(x)) continue;
      vistos.add(x);
      fila.push(...(out.get(x)?.superiorIds || []));
    }
  }
  return out;
}

// Mudança feita na tabela do mapa chega ao organograma: cargo e área nos blocos da pessoa; setas de superiores
// que saíram são retiradas e entra uma seta de cada superior novo que tenha bloco (sem criar ciclo).
// Setas vindas de blocos sem pessoa (agrupadores como "Diretoria") ficam.
export function aplicarPessoa(doc, { pessoaId, titulo, area, superiorIds = [] }) {
  const nodes = doc.nodes.map((n) => (n.tipo === 'cargo' && n.pessoaId === pessoaId ? { ...n, titulo: titulo || n.titulo, detalhe: area ?? n.detalhe } : n));
  let out = { nodes, edges: doc.edges };
  const meus = new Set(nodes.filter((n) => n.tipo === 'cargo' && n.pessoaId === pessoaId).map((n) => n.id));
  if (!meus.size) return out;
  const desejados = superiorIds.filter((s) => s !== pessoaId);
  const atual = mapaDoOrganograma(out).get(pessoaId)?.superiorIds || [];
  if (atual.length === desejados.length && atual.every((s) => desejados.includes(s))) return out;

  const { porId, entram } = indices(out);
  const hier = new Set(setasDeHierarquia(out).map((e) => e.id));
  out = {
    nodes,
    edges: out.edges.filter((e) => {
      if (!hier.has(e.id) || !meus.has(e.to)) return true;
      const src = porId.get(e.from);
      const acima = src.pessoaId ? [src.pessoaId] : pessoasAcima(porId, entram, src.id, pessoaId);
      return !acima.length || acima.some((s) => desejados.includes(s));
    }),
  };
  const primeiro = nodes.find((n) => meus.has(n.id));
  for (const s of desejados) {
    if ((mapaDoOrganograma(out).get(pessoaId)?.superiorIds || []).includes(s)) continue;
    const caixa = nodes.find((n) => n.tipo === 'cargo' && n.pessoaId === s);
    const id = `es${s}p${pessoaId}`;
    if (!caixa || out.edges.some((e) => e.id === id)) continue;
    const tentativa = { nodes, edges: [...out.edges, { id, from: caixa.id, to: primeiro.id, tipo: 'linha', seta: true }] };
    try {
      if (
        !temCiclo(
          nodes.map((n) => n.id),
          setasDeHierarquia(tentativa),
        )
      ) {
        mapaDoOrganograma(tentativa);
        out = tentativa;
      }
    } catch {
      // criaria ciclo entre pessoas: fica de fora
    }
  }
  return out;
}
