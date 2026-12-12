// Organograma desenhável, no mesmo jeito do fluxograma dos processos: blocos em qualquer lugar do quadro,
// ligados por setas. Arraste para mover, puxe uma bolinha até outro bloco para ligar, clique na bolinha para
// criar o próximo bloco já ligado. A seta "responde a" (cheia) define o superior no mapa de responsáveis;
// a pontilhada é só relação funcional. Salvar grava cargo, área e superiores das pessoas ligadas aos blocos.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../api.js';
import { can } from '../../../auth.jsx';
import Select from '../../../components/Select.jsx';
import { CARGOS, AREAS_EQUIPE } from '../../../../shared/cargos.js';
import { CORES, COR_BY_ID, TIPOS, TIPOS_SETA, doMapa, organizar, quebrar, mapaDoOrganograma, setasDeHierarquia, temCiclo } from '../../../../domain/organograma.js';
import '../process-board.css';

const GRID = 10;
const snap = (v) => Math.round(v / GRID) * GRID;
const uid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const TINTA = '#2a313b';
const VAZIO = { nodes: [], edges: [] };
const GRUPOS_AREA = [...new Set(AREAS_EQUIPE.map((a) => a.grupo))];

const TOOLS = [
  { id: 'select', label: 'Selecionar e mover (V)', key: 'v' },
  { id: 'cargo', label: 'Bloco de cargo (C)', key: 'c' },
  { id: 'nota', label: 'Nota adesiva (N)', key: 'n' },
  { id: 'texto', label: 'Texto (T)', key: 't' },
];

function ToolIcon({ id }) {
  const p = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (id === 'select')
    return (
      <svg {...p}>
        <path d="M5 3l14 8-6 2-2 6z" />
      </svg>
    );
  if (id === 'cargo')
    return (
      <svg {...p}>
        <rect x="8" y="3" width="8" height="5" rx="1.2" />
        <rect x="2.5" y="16" width="7" height="5" rx="1.2" />
        <rect x="14.5" y="16" width="7" height="5" rx="1.2" />
        <path d="M12 8v4M6 16v-4h12v4" />
      </svg>
    );
  if (id === 'nota')
    return (
      <svg {...p}>
        <path d="M4 4h16v11l-5 5H4z" />
        <path d="M15 20v-5h5" />
      </svg>
    );
  if (id === 'texto')
    return (
      <svg {...p}>
        <path d="M5 6h14M12 6v13" />
      </svg>
    );
  return null;
}

// Caminho em ângulo reto, como num organograma: sai de baixo e entra por cima quando o outro bloco está abaixo.
function rota(a, b) {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  let pts;
  if (b.y >= a.y + a.h + 8) {
    const p = { x: ac.x, y: a.y + a.h };
    const q = { x: bc.x, y: b.y };
    const m = (p.y + q.y) / 2;
    pts = [p, { x: p.x, y: m }, { x: q.x, y: m }, q];
  } else if (b.y + b.h <= a.y - 8) {
    const p = { x: ac.x, y: a.y };
    const q = { x: bc.x, y: b.y + b.h };
    const m = (p.y + q.y) / 2;
    pts = [p, { x: p.x, y: m }, { x: q.x, y: m }, q];
  } else if (b.x >= a.x + a.w) {
    const p = { x: a.x + a.w, y: ac.y };
    const q = { x: b.x, y: bc.y };
    const m = (p.x + q.x) / 2;
    pts = [p, { x: m, y: p.y }, { x: m, y: q.y }, q];
  } else if (b.x + b.w <= a.x) {
    const p = { x: a.x, y: ac.y };
    const q = { x: b.x + b.w, y: bc.y };
    const m = (p.x + q.x) / 2;
    pts = [p, { x: m, y: p.y }, { x: m, y: q.y }, q];
  } else pts = [ac, bc];
  return `M${pts.map((p) => `${Math.round(p.x)} ${Math.round(p.y)}`).join(' L')}`;
}

// Linhas de texto de cada bloco (SVG puro, para a imagem baixada sair igual à tela).
function linhasDo(n, editavel) {
  const porLinha = (px) => Math.max(6, Math.floor((n.w - 20) / px));
  if (n.tipo === 'cargo') {
    const out = [];
    const titulo = n.titulo || (n.nome ? '' : editavel ? 'Cargo' : '');
    for (const t of quebrar(titulo, porLinha(7.6), n.h >= 90 ? 3 : 2)) out.push({ t, size: 13, peso: 700 });
    if (n.nome) for (const t of quebrar(n.nome, porLinha(6.6), 1)) out.push({ t, size: 12, peso: 500 });
    if (n.detalhe && out.length < Math.floor((n.h - 12) / 15)) for (const t of quebrar(n.detalhe, porLinha(6.2), 1)) out.push({ t, size: 11, peso: 500, op: 0.75 });
    return out;
  }
  const max = Math.max(1, Math.floor((n.h - 12) / 17));
  const texto = n.titulo || (editavel ? (n.tipo === 'nota' ? 'Nota' : 'Texto') : '');
  const linhas = texto.split('\n').flatMap((l) => quebrar(l, porLinha(7), max));
  return linhas.slice(0, max).map((t) => ({ t, size: 13, peso: n.tipo === 'texto' ? 600 : 500 }));
}

function Bloco({ n, editavel }) {
  const cor = COR_BY_ID[n.cor] || COR_BY_ID.areia;
  const linhas = linhasDo(n, editavel);
  const lh = 16;
  const y0 = n.y + n.h / 2 - (linhas.length * lh) / 2 + lh * 0.72;
  const vazio = (n.tipo === 'cargo' && !n.titulo && !n.nome) || (n.tipo !== 'cargo' && !n.titulo);
  const corTexto = n.tipo === 'texto' ? '#0b0f14' : cor.texto;
  return (
    <>
      {n.tipo === 'cargo' && <rect x={n.x} y={n.y} width={n.w} height={n.h} rx="10" fill={cor.fundo} stroke={cor.borda || cor.fundo} strokeWidth="1.4" className={`og-box og-cor-${n.cor}`} />}
      {n.tipo === 'nota' && <rect x={n.x} y={n.y} width={n.w} height={n.h} rx="3" fill={cor.fundo} stroke={cor.borda || 'none'} className="og-nota" />}
      {n.tipo === 'texto' && <rect x={n.x} y={n.y} width={n.w} height={n.h} rx="4" fill="transparent" className="og-texto-area" />}
      <text
        fontFamily="Montserrat, Arial, sans-serif"
        textAnchor="middle"
        fill={corTexto}
        className={`${n.tipo === 'texto' ? 'og-texto-livre' : ''} ${vazio ? 'og-vazio' : ''}`}
        style={{ pointerEvents: 'none', userSelect: 'none' }}
      >
        {linhas.map((l, i) => (
          <tspan key={i} x={n.x + n.w / 2} y={y0 + i * lh} fontSize={l.size} fontWeight={l.peso} opacity={vazio ? 0.55 : l.op || 1}>
            {l.t}
          </tspan>
        ))}
      </text>
    </>
  );
}

export function Organograma({ user, notify, onSalvo }) {
  const editavel = can(user, 'equipe');
  const [doc, setDoc] = useState(VAZIO);
  const [salvoStr, setSalvoStr] = useState(null);
  const [info, setInfo] = useState(null);
  const [rascunho, setRascunho] = useState(false);
  const [people, setPeople] = useState([]);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [sel, setSel] = useState({ nodes: [], edge: null });
  const [tool, setTool] = useState('select');
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [editing, setEditing] = useState(null); // { id, value }
  const [drag, setDrag] = useState(null);
  const [cheia, setCheia] = useState(false);
  const [, forcar] = useState(0);
  const hist = useRef({ past: [], future: [] });
  const wrap = useRef(null);
  const svgRef = useRef(null);
  const boardRef = useRef(null);
  const ativo = useRef(false);
  const docRef = useRef(doc);
  docRef.current = doc;
  const viewRef = useRef(view);
  viewRef.current = view;
  const byId = useMemo(() => new Map(doc.nodes.map((n) => [n.id, n])), [doc]);
  const alterado = salvoStr !== null && JSON.stringify(doc) !== salvoStr;

  // ---------- coordenadas e zoom ----------
  const toWorld = useCallback((clientX, clientY) => {
    const r = wrap.current.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (clientX - r.left - v.x) / v.k, y: (clientY - r.top - v.y) / v.k };
  }, []);

  const fit = useCallback((d = docRef.current) => {
    const nodes = d.nodes;
    const r = wrap.current?.getBoundingClientRect();
    if (!r || !r.width) return;
    if (!nodes.length) return setView({ x: r.width / 2, y: r.height / 3, k: 1 });
    const minX = Math.min(...nodes.map((n) => n.x));
    const minY = Math.min(...nodes.map((n) => n.y));
    const maxX = Math.max(...nodes.map((n) => n.x + n.w));
    const maxY = Math.max(...nodes.map((n) => n.y + n.h));
    const pad = 48;
    const k = Math.min(1.2, Math.max(0.2, Math.min((r.width - pad * 2) / (maxX - minX || 1), (r.height - pad * 2) / (maxY - minY || 1))));
    setView({ k, x: r.width / 2 - ((minX + maxX) / 2) * k, y: r.height / 2 - ((minY + maxY) / 2) * k });
  }, []);

  // ---------- carregar ----------
  const carregar = useCallback(async () => {
    setErro('');
    try {
      const [o, p] = await Promise.all([api('/organograma'), api('/people').catch(() => ({ people: [] }))]);
      const d = { nodes: o.nodes || [], edges: o.edges || [] };
      setDoc(d);
      setSalvoStr(JSON.stringify(d));
      setRascunho(o.salvo === false);
      setInfo({ updatedAt: o.updatedAt, updatedByName: o.updatedByName });
      setPeople(p.people || []);
      hist.current = { past: [], future: [] };
      setSel({ nodes: [], edge: null });
      setTimeout(() => fit(d), 30);
    } catch (e) {
      setErro(e.message);
      setSalvoStr(JSON.stringify(VAZIO));
    }
  }, [fit]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  // Aviso ao sair da página com desenho não salvo.
  useEffect(() => {
    if (!alterado) return undefined;
    const fn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', fn);
    return () => window.removeEventListener('beforeunload', fn);
  }, [alterado]);

  useEffect(() => {
    const t = setTimeout(() => fit(), 60);
    return () => clearTimeout(t);
  }, [cheia, fit]);

  // ---------- histórico ----------
  const commit = useCallback((next) => {
    hist.current.past.push(docRef.current);
    if (hist.current.past.length > 100) hist.current.past.shift();
    hist.current.future = [];
    setDoc(next);
  }, []);
  const undo = useCallback(() => {
    const prev = hist.current.past.pop();
    if (!prev) return;
    hist.current.future.push(docRef.current);
    setDoc(prev);
    setSel({ nodes: [], edge: null });
  }, []);
  const redo = useCallback(() => {
    const next = hist.current.future.pop();
    if (!next) return;
    hist.current.past.push(docRef.current);
    setDoc(next);
  }, []);

  const zoomAt = useCallback((factor, cx, cy) => {
    setView((v) => {
      const k = Math.min(3, Math.max(0.15, v.k * factor));
      const r = wrap.current.getBoundingClientRect();
      const px = cx ?? r.left + r.width / 2;
      const py = cy ?? r.top + r.height / 2;
      const wx = (px - r.left - v.x) / v.k;
      const wy = (py - r.top - v.y) / v.k;
      return { k, x: px - r.left - wx * k, y: py - r.top - wy * k };
    });
  }, []);

  // Roda do mouse: na página, só com Ctrl (para não prender a rolagem); em tela cheia, como no fluxograma.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (!cheia && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        if (!e.ctrlKey && !e.metaKey && e.shiftKey) return setView((v) => ({ ...v, x: v.x - e.deltaY }));
        zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY);
      } else {
        setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt, cheia, salvoStr]);

  // ---------- criar, ligar, apagar ----------
  const novoBloco = useCallback((tipo, at, extra = {}) => {
    const base = TIPOS[tipo];
    const n = { id: uid('b'), tipo, titulo: '', x: snap(at.x - base.w / 2), y: snap(at.y - base.h / 2), w: base.w, h: base.h };
    if (tipo === 'cargo') Object.assign(n, { nome: '', detalhe: '', pessoaId: null, cor: 'azul' });
    if (tipo === 'nota') n.cor = 'areia';
    return { ...n, ...extra };
  }, []);

  // Uma seta "responde a" não pode fechar um ciclo (alguém acima e abaixo de outro).
  const fechaCiclo = useCallback((d, edge) => {
    const teste = { ...d, edges: [...d.edges, edge] };
    if (
      temCiclo(
        d.nodes.map((n) => n.id),
        setasDeHierarquia(teste),
      )
    )
      return true;
    try {
      mapaDoOrganograma(teste);
      return false;
    } catch {
      return true;
    }
  }, []);

  const ligar = useCallback(
    (from, to) => {
      const d = docRef.current;
      if (from === to || d.edges.some((e) => (e.from === from && e.to === to) || (e.from === to && e.to === from))) return;
      const edge = { id: uid('e'), from, to, tipo: 'linha', seta: true };
      if (fechaCiclo(d, edge)) {
        edge.tipo = 'funcional';
        notify?.('Essa seta fecharia um ciclo na hierarquia; ficou como relação funcional (pontilhada).', 'error');
      }
      commit({ ...d, edges: [...d.edges, edge] });
      setSel({ nodes: [], edge: edge.id });
    },
    [commit, fechaCiclo, notify],
  );

  // Clique na bolinha: cria o bloco ao lado já ligado. Embaixo = subordinado; em cima = superior;
  // dos lados = mesmo nível (ligado ao mesmo superior).
  const crescer = useCallback(
    (n, lado) => {
      const d = docRef.current;
      const porId = new Map(d.nodes.map((m) => [m.id, m]));
      const base = TIPOS.cargo;
      const gapY = 70;
      const gapX = 40;
      let x = n.x + (n.w - base.w) / 2;
      let y = n.y + n.h + gapY;
      if (lado === 't') y = n.y - gapY - base.h;
      if (lado === 'r' || lado === 'l') {
        y = n.y + (n.h - base.h) / 2;
        x = lado === 'r' ? n.x + n.w + gapX : n.x - gapX - base.w;
      }
      if (lado === 'b') {
        // Abaixo de quem já tem subordinados: entra à direita do último.
        const filhos = d.edges
          .filter((e) => e.from === n.id && e.tipo === 'linha')
          .map((e) => porId.get(e.to))
          .filter(Boolean);
        if (filhos.length) {
          const ultimo = filhos.reduce((a, b) => (b.x > a.x ? b : a));
          x = ultimo.x + ultimo.w + gapX;
          y = ultimo.y;
        }
      }
      // Não nasce em cima de outro bloco.
      const ocupa = (px, py) => d.nodes.some((m) => px < m.x + m.w + 12 && px + base.w + 12 > m.x && py < m.y + m.h + 12 && py + base.h + 12 > m.y);
      for (let i = 0; i < 30 && ocupa(x, y); i += 1) x += (lado === 'l' ? -1 : 1) * (base.w + gapX);
      const criado = novoBloco('cargo', { x: x + base.w / 2, y: y + base.h / 2 }, { cor: n.tipo === 'cargo' ? n.cor : 'azul' });
      const edges = [...d.edges];
      if (lado === 'b') edges.push({ id: uid('e'), from: n.id, to: criado.id, tipo: 'linha', seta: true });
      else if (lado === 't') edges.push({ id: uid('e'), from: criado.id, to: n.id, tipo: 'linha', seta: true });
      else {
        const pai = d.edges.find((e) => e.to === n.id && e.tipo === 'linha');
        if (pai) edges.push({ id: uid('e'), from: pai.from, to: criado.id, tipo: 'linha', seta: true });
      }
      commit({ nodes: [...d.nodes, criado], edges });
      setSel({ nodes: [criado.id], edge: null });
      setEditing({ id: criado.id, value: '' });
    },
    [commit, novoBloco],
  );

  const apagar = useCallback(() => {
    const d = docRef.current;
    if (sel.edge) commit({ ...d, edges: d.edges.filter((e) => e.id !== sel.edge) });
    else if (sel.nodes.length) {
      const fora = new Set(sel.nodes);
      commit({ nodes: d.nodes.filter((n) => !fora.has(n.id)), edges: d.edges.filter((e) => !fora.has(e.from) && !fora.has(e.to)) });
    }
    setSel({ nodes: [], edge: null });
  }, [sel, commit]);

  const duplicar = useCallback(() => {
    const d = docRef.current;
    const mapa = new Map();
    const copias = d.nodes
      .filter((n) => sel.nodes.includes(n.id))
      .map((n) => {
        const c = { ...n, id: uid('b'), x: n.x + 30, y: n.y + 30 };
        mapa.set(n.id, c.id);
        return c;
      });
    if (!copias.length) return;
    const edges = d.edges.filter((e) => mapa.has(e.from) && mapa.has(e.to)).map((e) => ({ ...e, id: uid('e'), from: mapa.get(e.from), to: mapa.get(e.to) }));
    commit({ nodes: [...d.nodes, ...copias], edges: [...d.edges, ...edges] });
    setSel({ nodes: copias.map((c) => c.id), edge: null });
  }, [sel, commit]);

  const mudarBloco = useCallback((id, patch) => commit({ ...docRef.current, nodes: docRef.current.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }), [commit]);
  const mudarSeta = useCallback(
    (id, patch) => {
      const d = docRef.current;
      const atual = d.edges.find((e) => e.id === id);
      const nova = { ...atual, ...patch };
      if (nova.tipo === 'linha' && fechaCiclo({ ...d, edges: d.edges.filter((e) => e.id !== id) }, nova)) {
        notify?.('Assim a hierarquia ficaria em ciclo (alguém acima e abaixo de outro).', 'error');
        return;
      }
      commit({ ...d, edges: d.edges.map((e) => (e.id === id ? nova : e)) });
    },
    [commit, fechaCiclo, notify],
  );

  const alinhar = useCallback(
    (modo) => {
      const d = docRef.current;
      const alvo = d.nodes.filter((n) => sel.nodes.includes(n.id));
      if (alvo.length < 2) return;
      let patch;
      if (modo === 'linha') {
        const y = Math.min(...alvo.map((n) => n.y));
        patch = new Map(alvo.map((n) => [n.id, { y }]));
      } else if (modo === 'coluna') {
        const cx = alvo.reduce((s, n) => s + n.x + n.w / 2, 0) / alvo.length;
        patch = new Map(alvo.map((n) => [n.id, { x: snap(cx - n.w / 2) }]));
      } else {
        const ord = [...alvo].sort((a, b) => a.x - b.x);
        const total = ord.reduce((s, n) => s + n.w, 0);
        const ini = ord[0].x;
        const fim = Math.max(...ord.map((n) => n.x + n.w));
        const gap = Math.max(24, (fim - ini - total) / (ord.length - 1));
        let x = ini;
        patch = new Map(
          ord.map((n) => {
            const p = { x: snap(x) };
            x += n.w + gap;
            return [n.id, p];
          }),
        );
      }
      commit({ ...d, nodes: d.nodes.map((n) => (patch.has(n.id) ? { ...n, ...patch.get(n.id) } : n)) });
    },
    [sel, commit],
  );

  // ---------- teclado (só quando o quadro está em uso) ----------
  useEffect(() => {
    const onDown = (e) => {
      ativo.current = Boolean(boardRef.current?.contains(e.target));
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (editing || !ativo.current) return;
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.closest?.('.sel-pop')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') {
        if (cheia && !sel.nodes.length && !sel.edge) setCheia(false);
        setTool('select');
        return setSel({ nodes: [], edge: null });
      }
      if (!editavel) return;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        return redo();
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        return duplicar();
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        return setSel({ nodes: docRef.current.nodes.map((n) => n.id), edge: null });
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && (sel.nodes.length || sel.edge)) {
        e.preventDefault();
        return apagar();
      }
      if (e.key === 'Enter' && sel.nodes.length === 1) {
        e.preventDefault();
        const n = docRef.current.nodes.find((x) => x.id === sel.nodes[0]);
        if (n) setEditing({ id: n.id, value: n.titulo || '' });
        return;
      }
      if (!mod && !e.altKey) {
        const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
        if (t) setTool(t.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, editavel, sel, undo, redo, duplicar, apagar, cheia]);

  // ---------- ponteiro ----------
  const onFundoDown = (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    const w = toWorld(e.clientX, e.clientY);
    if (editavel && tool !== 'select' && e.button === 0) {
      e.preventDefault();
      const n = novoBloco(tool, w);
      commit({ ...docRef.current, nodes: [...docRef.current.nodes, n] });
      setSel({ nodes: [n.id], edge: null });
      setTool('select');
      setEditing({ id: n.id, value: '' });
      return;
    }
    if (e.shiftKey && e.button === 0) setDrag({ kind: 'marquee', x0: w.x, y0: w.y, x1: w.x, y1: w.y });
    else {
      setSel({ nodes: [], edge: null });
      setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y });
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onBlocoDown = (e, n) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    let nodes = sel.nodes;
    if (e.shiftKey) nodes = nodes.includes(n.id) ? nodes.filter((x) => x !== n.id) : [...nodes, n.id];
    else if (!nodes.includes(n.id)) nodes = [n.id];
    setSel({ nodes, edge: null });
    if (!editavel) return;
    const w = toWorld(e.clientX, e.clientY);
    const start = new Map(docRef.current.nodes.filter((x) => nodes.includes(x.id)).map((x) => [x.id, { x: x.x, y: x.y }]));
    setDrag({ kind: 'move', w0: w, start, before: docRef.current, moved: false });
    wrap.current.setPointerCapture?.(e.pointerId);
  };

  const onBolinhaDown = (e, n, lado) => {
    e.stopPropagation();
    if (!editavel || e.button !== 0) return;
    const w = toWorld(e.clientX, e.clientY);
    setDrag({ kind: 'connect', from: n.id, lado, x: w.x, y: w.y, sx: e.clientX, sy: e.clientY, moved: false });
    wrap.current.setPointerCapture?.(e.pointerId);
  };

  const onTamanhoDown = (e, n) => {
    e.stopPropagation();
    if (!editavel || e.button !== 0) return;
    setDrag({ kind: 'resize', id: n.id, w0: toWorld(e.clientX, e.clientY), size: { w: n.w, h: n.h }, before: docRef.current });
    wrap.current.setPointerCapture?.(e.pointerId);
  };

  const onMove = (e) => {
    if (!drag) return;
    if (drag.kind === 'pan') return setView((v) => ({ ...v, x: drag.vx + e.clientX - drag.sx, y: drag.vy + e.clientY - drag.sy }));
    const w = toWorld(e.clientX, e.clientY);
    if (drag.kind === 'move') {
      const dx = w.x - drag.w0.x;
      const dy = w.y - drag.w0.y;
      if (!drag.moved && Math.hypot(dx, dy) < 3 / viewRef.current.k) return;
      if (!drag.moved) setDrag({ ...drag, moved: true });
      setDoc((d) => ({ ...d, nodes: d.nodes.map((n) => (drag.start.has(n.id) ? { ...n, x: snap(drag.start.get(n.id).x + dx), y: snap(drag.start.get(n.id).y + dy) } : n)) }));
    } else if (drag.kind === 'connect') {
      setDrag({ ...drag, x: w.x, y: w.y, moved: drag.moved || Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4 });
    } else if (drag.kind === 'resize') {
      const nw = Math.max(80, snap(drag.size.w + w.x - drag.w0.x));
      const nh = Math.max(36, snap(drag.size.h + w.y - drag.w0.y));
      setDoc((d) => ({ ...d, nodes: d.nodes.map((n) => (n.id === drag.id ? { ...n, w: nw, h: nh } : n)) }));
    } else if (drag.kind === 'marquee') setDrag({ ...drag, x1: w.x, y1: w.y });
  };

  const onUp = (e) => {
    if (!drag) return;
    if ((drag.kind === 'move' && drag.moved) || drag.kind === 'resize') {
      hist.current.past.push(drag.before);
      hist.current.future = [];
      forcar((x) => x + 1);
    } else if (drag.kind === 'connect') {
      const src = byId.get(drag.from);
      if (!drag.moved) crescer(src, drag.lado);
      else {
        const w = toWorld(e.clientX, e.clientY);
        const alvo = [...docRef.current.nodes].reverse().find((n) => n.id !== drag.from && w.x >= n.x && w.x <= n.x + n.w && w.y >= n.y && w.y <= n.y + n.h);
        // Puxada pela bolinha de cima: o outro bloco fica acima (é o superior).
        if (alvo) {
          if (drag.lado === 't') ligar(alvo.id, src.id);
          else ligar(src.id, alvo.id);
        } else {
          const d = docRef.current;
          const criado = novoBloco('cargo', w, { cor: src.tipo === 'cargo' ? src.cor : 'azul' });
          const edge = drag.lado === 't' ? { id: uid('e'), from: criado.id, to: src.id, tipo: 'linha', seta: true } : { id: uid('e'), from: src.id, to: criado.id, tipo: 'linha', seta: true };
          commit({ nodes: [...d.nodes, criado], edges: [...d.edges, edge] });
          setSel({ nodes: [criado.id], edge: null });
          setEditing({ id: criado.id, value: '' });
        }
      }
    } else if (drag.kind === 'marquee') {
      const x0 = Math.min(drag.x0, drag.x1);
      const x1 = Math.max(drag.x0, drag.x1);
      const y0 = Math.min(drag.y0, drag.y1);
      const y1 = Math.max(drag.y0, drag.y1);
      setSel({ nodes: docRef.current.nodes.filter((n) => n.x >= x0 && n.x + n.w <= x1 && n.y >= y0 && n.y + n.h <= y1).map((n) => n.id), edge: null });
    }
    setDrag(null);
  };

  const onFundoDuplo = (e) => {
    if (!editavel) return;
    const w = toWorld(e.clientX, e.clientY);
    const hit = [...docRef.current.nodes].reverse().find((n) => w.x >= n.x && w.x <= n.x + n.w && w.y >= n.y && w.y <= n.y + n.h);
    if (hit) return setEditing({ id: hit.id, value: hit.titulo || '' });
    if (e.target.closest?.('.og-edge')) return;
    const n = novoBloco('cargo', w);
    commit({ ...docRef.current, nodes: [...docRef.current.nodes, n] });
    setSel({ nodes: [n.id], edge: null });
    setEditing({ id: n.id, value: '' });
  };

  const terminarEdicao = (gravar) => {
    if (!editing) return;
    if (gravar) {
      const n = docRef.current.nodes.find((x) => x.id === editing.id);
      const valor = n?.tipo === 'cargo' ? editing.value.replace(/\s+/g, ' ').trim().slice(0, 80) : editing.value.slice(0, 300);
      if (n && n.titulo !== valor) mudarBloco(n.id, { titulo: valor });
    }
    setEditing(null);
  };

  // ---------- salvar, descartar, recriar ----------
  async function salvar() {
    setSalvando(true);
    try {
      const r = await api('/organograma', { method: 'PUT', body: docRef.current });
      const d = { nodes: r.nodes, edges: r.edges };
      setDoc(d);
      setSalvoStr(JSON.stringify(d));
      setRascunho(false);
      setInfo({ updatedAt: new Date().toISOString(), updatedByName: user?.name });
      notify?.(r.pessoasAtualizadas ? `Organograma salvo. ${r.pessoasAtualizadas} pessoa(s) atualizada(s) no mapa de responsáveis.` : 'Organograma salvo.');
      onSalvo?.();
    } catch (err) {
      notify?.(err.message, 'error');
    } finally {
      setSalvando(false);
    }
  }
  function descartar() {
    if (!window.confirm('Descartar as mudanças que ainda não foram salvas?')) return;
    carregar();
  }
  function recriar() {
    if (doc.nodes.length && !window.confirm('Montar o organograma de novo a partir da tabela do mapa? O desenho atual será substituído (dá para desfazer).')) return;
    const d = doMapa(people);
    commit(d);
    setSel({ nodes: [], edge: null });
    setTimeout(() => fit(d), 30);
  }
  function arrumar() {
    const d = organizar(docRef.current);
    commit(d);
    setTimeout(() => fit(d), 30);
  }
  const foraDoDesenho = useMemo(() => {
    const dentro = new Set(doc.nodes.filter((n) => n.pessoaId).map((n) => n.pessoaId));
    return people.filter((p) => !dentro.has(p.id));
  }, [doc, people]);
  function incluirFaltantes() {
    const d = docRef.current;
    const y = d.nodes.length ? Math.max(...d.nodes.map((n) => n.y + n.h)) + 80 : 0;
    const x0 = d.nodes.length ? Math.min(...d.nodes.map((n) => n.x)) : 0;
    const novos = foraDoDesenho.map((p, i) => novoBloco('cargo', { x: x0 + i * 232 + 100, y: y + 40 }, { titulo: p.jobTitle || '', nome: p.name, detalhe: p.area || '', pessoaId: p.id }));
    const prox = { ...d, nodes: [...d.nodes, ...novos] };
    commit(prox);
    setSel({ nodes: novos.map((n) => n.id), edge: null });
    setTimeout(() => fit(prox), 30);
  }

  // ---------- imagem ----------
  function baixar() {
    const svg = svgRef.current;
    const nodes = docRef.current.nodes;
    if (!svg || !nodes.length) return;
    const pad = 32;
    const minX = Math.min(...nodes.map((n) => n.x));
    const minY = Math.min(...nodes.map((n) => n.y));
    const w = Math.max(...nodes.map((n) => n.x + n.w)) - minX + pad * 2;
    const h = Math.max(...nodes.map((n) => n.y + n.h)) - minY + pad * 2;
    const clone = svg.cloneNode(true);
    clone.setAttribute('width', w);
    clone.setAttribute('height', h);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.querySelector('.og-world').setAttribute('transform', `translate(${pad - minX} ${pad - minY})`);
    clone.querySelectorAll('.pb-sel, .pb-handle, .pb-resize, .pb-marquee, .og-edge-hit, .pb-edge-temp, .og-vazio').forEach((x) => x.remove());
    // A imagem sai sempre no tema claro.
    clone.querySelectorAll('.og-edge-line').forEach((x) => {
      x.setAttribute('stroke', TINTA);
      if (x.getAttribute('marker-end')) x.setAttribute('marker-end', 'url(#og-arrow)');
    });
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const k = 2;
      const c = document.createElement('canvas');
      c.width = w * k;
      c.height = h * k;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.scale(k, k);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      c.toBlob((b) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = 'organograma.png';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }, 'image/png');
    };
    img.src = url;
  }

  // ---------- derivados ----------
  const nomeDe = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const { mapa, erroMapa } = useMemo(() => {
    try {
      return { mapa: mapaDoOrganograma(doc), erroMapa: '' };
    } catch (e) {
      return { mapa: null, erroMapa: e.message };
    }
  }, [doc]);

  if (salvoStr === null) return null;

  const umBloco = sel.nodes.length === 1 ? byId.get(sel.nodes[0]) : null;
  const umaSeta = sel.edge ? doc.edges.find((e) => e.id === sel.edge) : null;
  const ligando = drag?.kind === 'connect' && drag.moved ? byId.get(drag.from) : null;
  const marquee = drag?.kind === 'marquee' ? drag : null;
  const editNode = editing ? byId.get(editing.id) : null;
  const editBox = editNode
    ? { left: view.x + editNode.x * view.k, top: view.y + editNode.y * view.k, width: editNode.w * view.k, height: editNode.h * view.k, font: 13 * view.k, multi: editNode.tipo !== 'cargo' }
    : null;
  const nomeBloco = (id) => {
    const n = byId.get(id);
    return n?.titulo || n?.nome || 'bloco';
  };

  const status = erro
    ? `Não carregou: ${erro}`
    : alterado
      ? 'Mudanças não salvas'
      : rascunho
        ? 'Montado a partir da tabela. Ajuste e salve para guardar o desenho.'
        : info?.updatedAt
          ? `Salvo em ${new Date(info.updatedAt).toLocaleDateString('pt-BR')}${info.updatedByName ? ` por ${info.updatedByName}` : ''}`
          : '';

  return (
    <div ref={boardRef} className={`og-board ${cheia ? 'is-full' : ''}`} role={cheia ? 'dialog' : 'region'} aria-modal={cheia || undefined} aria-label="Organograma">
      <header className="og-top">
        <div className="og-status">
          {cheia && <b>Organograma</b>}
          <span className={alterado ? 'og-dirty' : 'muted'} aria-live="polite">
            {status}
          </span>
          {erroMapa && <span className="og-erro">{erroMapa}</span>}
          {editavel && foraDoDesenho.length > 0 && (
            <button type="button" className="og-chip" onClick={incluirFaltantes} title="Coloca no quadro um bloco para cada pessoa que ainda não está no desenho">
              {foraDoDesenho.length} {foraDoDesenho.length === 1 ? 'pessoa fora' : 'pessoas fora'} do desenho · incluir
            </button>
          )}
        </div>
        <div className="og-actions">
          {editavel && (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={undo} disabled={!hist.current.past.length} title="Desfazer (Ctrl+Z)">
                Desfazer
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={redo} disabled={!hist.current.future.length} title="Refazer (Ctrl+Shift+Z)">
                Refazer
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={arrumar} disabled={!doc.nodes.length} title="Arruma os blocos em árvore, seguindo as setas">
                Organizar
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={recriar} title="Monta o desenho a partir da tabela do mapa">
                Recriar da tabela
              </button>
            </>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={baixar} disabled={!doc.nodes.length}>
            Baixar imagem
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCheia((c) => !c)} aria-pressed={cheia}>
            {cheia ? 'Sair da tela cheia' : 'Tela cheia'}
          </button>
          {editavel && (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={descartar} disabled={!alterado || salvando}>
                Descartar
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={salvar} disabled={(!alterado && !rascunho) || salvando || Boolean(erroMapa)}>
                {salvando ? 'Salvando…' : 'Salvar'}
              </button>
            </>
          )}
        </div>
      </header>

      <div className="pb-body og-body">
        {editavel && (
          <div className="pb-tools" role="toolbar" aria-label="Blocos" aria-orientation="vertical">
            {TOOLS.map((t) => (
              <button key={t.id} type="button" className={`pb-tool ${tool === t.id ? 'on' : ''}`} aria-pressed={tool === t.id} title={t.label} aria-label={t.label} onClick={() => setTool(t.id)}>
                <ToolIcon id={t.id} />
              </button>
            ))}
          </div>
        )}

        <div
          ref={wrap}
          className={`pb-canvas ${drag?.kind === 'pan' ? 'is-panning' : ''} ${editavel && tool !== 'select' ? 'is-placing' : ''}`}
          style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${24 * view.k}px ${24 * view.k}px` }}
          onPointerDown={onFundoDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => setDrag(null)}
          onDoubleClick={onFundoDuplo}
        >
          <svg ref={svgRef} className="pb-svg" width="100%" height="100%">
            <defs>
              <marker id="og-arrow" className="og-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0 L10 5 L0 10 z" fill={TINTA} />
              </marker>
              <marker id="og-arrow-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0 L10 5 L0 10 z" fill="#C89B2C" />
              </marker>
            </defs>
            <g className="og-world" transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {doc.edges.map((ed) => {
                const a = byId.get(ed.from);
                const b = byId.get(ed.to);
                if (!a || !b) return null;
                const d = rota(a, b);
                const on = sel.edge === ed.id;
                return (
                  <g
                    key={ed.id}
                    className={`og-edge ${on ? 'on' : ''}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSel({ nodes: [], edge: ed.id });
                    }}
                  >
                    <title>{`${nomeBloco(ed.from)} → ${nomeBloco(ed.to)}`}</title>
                    <path d={d} className="og-edge-hit" fill="none" stroke="transparent" strokeWidth="14" />
                    <path
                      d={d}
                      className="og-edge-line"
                      fill="none"
                      stroke={TINTA}
                      strokeWidth="1.6"
                      strokeDasharray={ed.tipo === 'funcional' ? '6 5' : undefined}
                      markerEnd={ed.seta ? `url(#${on ? 'og-arrow-on' : 'og-arrow'})` : undefined}
                    />
                  </g>
                );
              })}

              {ligando && <path d={`M${ligando.x + ligando.w / 2} ${ligando.y + ligando.h / 2} L${drag.x} ${drag.y}`} className="pb-edge-line pb-edge-temp" markerEnd="url(#og-arrow-on)" />}

              {doc.nodes.map((n) => {
                const on = sel.nodes.includes(n.id);
                const editando = editing?.id === n.id;
                return (
                  <g
                    key={n.id}
                    className={`og-node ${on ? 'on' : ''}`}
                    onPointerDown={(e) => onBlocoDown(e, n)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (editavel) setEditing({ id: n.id, value: n.titulo || '' });
                    }}
                  >
                    {editando ? <rect x={n.x} y={n.y} width={n.w} height={n.h} rx="10" fill="transparent" /> : <Bloco n={n} editavel={editavel} />}
                    {on && <rect x={n.x - 4} y={n.y - 4} width={n.w + 8} height={n.h + 8} rx="12" className="pb-sel" />}
                    {editavel && on && sel.nodes.length === 1 && !editando && (
                      <>
                        {['t', 'r', 'b', 'l'].map((lado) => {
                          const cx = lado === 'r' ? n.x + n.w + 18 : lado === 'l' ? n.x - 18 : n.x + n.w / 2;
                          const cy = lado === 'b' ? n.y + n.h + 18 : lado === 't' ? n.y - 18 : n.y + n.h / 2;
                          const dica = lado === 'b' ? 'um subordinado' : lado === 't' ? 'um superior' : 'um bloco no mesmo nível';
                          return (
                            <g key={lado} className="pb-handle" onPointerDown={(e) => onBolinhaDown(e, n, lado)}>
                              <title>{`Clique para criar ${dica} · arraste até outro bloco para ligar`}</title>
                              <circle cx={cx} cy={cy} r="11" className="pb-handle-hit" />
                              <circle cx={cx} cy={cy} r="7" className="pb-handle-dot" />
                              <path d={`M${cx - 3} ${cy} H${cx + 3} M${cx} ${cy - 3} V${cy + 3}`} className="pb-handle-plus" />
                            </g>
                          );
                        })}
                        <rect x={n.x + n.w - 5} y={n.y + n.h - 5} width="10" height="10" rx="2" className="pb-resize" onPointerDown={(e) => onTamanhoDown(e, n)}>
                          <title>Arraste para mudar o tamanho</title>
                        </rect>
                      </>
                    )}
                  </g>
                );
              })}

              {marquee && (
                <rect
                  x={Math.min(marquee.x0, marquee.x1)}
                  y={Math.min(marquee.y0, marquee.y1)}
                  width={Math.abs(marquee.x1 - marquee.x0)}
                  height={Math.abs(marquee.y1 - marquee.y0)}
                  className="pb-marquee"
                />
              )}
            </g>
          </svg>

          {editBox && (
            <textarea
              ref={(el) => {
                if (el && document.activeElement !== el) {
                  el.focus({ preventScroll: true });
                  el.select();
                }
              }}
              className={`pb-edit ${editBox.multi ? '' : 'og-edit-line'}`}
              style={{ left: editBox.left, top: editBox.top, width: editBox.width, height: editBox.height, fontSize: editBox.font }}
              value={editing.value}
              maxLength={editBox.multi ? 300 : 80}
              placeholder={editBox.multi ? 'Escreva aqui' : 'Cargo'}
              onChange={(e) => setEditing({ ...editing, value: e.target.value })}
              onBlur={() => terminarEdicao(true)}
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') terminarEdicao(false);
                if (e.key === 'Enter' && (!e.shiftKey || !editBox.multi)) {
                  e.preventDefault();
                  terminarEdicao(true);
                }
              }}
              aria-label={editBox.multi ? 'Texto do bloco' : 'Cargo'}
            />
          )}

          {doc.nodes.length === 0 && (
            <div className="pb-empty">
              <b>Quadro vazio</b>
              <span>{editavel ? 'Escolha um bloco à esquerda e clique no quadro, dê um clique duplo, ou use "Recriar da tabela".' : 'A empresa ainda não desenhou o organograma.'}</span>
            </div>
          )}
        </div>

        {editavel && (umBloco || umaSeta || sel.nodes.length > 1) && (
          <aside className="pb-props og-props" aria-label="Propriedades">
            {umBloco?.tipo === 'cargo' && (
              <>
                <b>Bloco de cargo</b>
                <label className="field">
                  <span className="label">Cargo</span>
                  <Select allowCustom placeholder="Escolha ou digite" value={umBloco.titulo || ''} onChange={(e) => mudarBloco(umBloco.id, { titulo: e.target.value.slice(0, 80) })}>
                    <option value="">Sem cargo</option>
                    {Object.entries(CARGOS).map(([grupo, lista]) => (
                      <optgroup key={grupo} label={grupo}>
                        {lista.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                </label>
                <label className="field">
                  <span className="label">Pessoa</span>
                  <Select
                    value={umBloco.pessoaId ? String(umBloco.pessoaId) : ''}
                    onChange={(e) => {
                      const p = people.find((x) => String(x.id) === e.target.value);
                      if (!p) return mudarBloco(umBloco.id, { pessoaId: null, nome: '' });
                      mudarBloco(umBloco.id, { pessoaId: p.id, nome: p.name, titulo: umBloco.titulo || p.jobTitle || '', detalhe: umBloco.detalhe || p.area || '' });
                    }}
                  >
                    <option value="">Ninguém (só o cargo)</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </label>
                {!umBloco.pessoaId && (
                  <label className="field">
                    <span className="label">Nome escrito (sem ligar a uma pessoa)</span>
                    <input className="input" value={umBloco.nome || ''} maxLength={80} onChange={(e) => mudarBloco(umBloco.id, { nome: e.target.value })} />
                  </label>
                )}
                <label className="field">
                  <span className="label">Área</span>
                  <Select allowCustom placeholder="Escolha ou digite" value={umBloco.detalhe || ''} onChange={(e) => mudarBloco(umBloco.id, { detalhe: e.target.value.slice(0, 120) })}>
                    <option value="">Sem área</option>
                    {GRUPOS_AREA.map((g) => (
                      <optgroup key={g} label={g}>
                        {AREAS_EQUIPE.filter((a) => a.grupo === g).map((a) => (
                          <option key={a.label} value={a.label}>
                            {a.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                </label>
                <div className="pb-colors" role="radiogroup" aria-label="Cor do bloco">
                  {CORES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={umBloco.cor === c.id}
                      aria-label={c.label}
                      title={c.label}
                      className={`pb-color ${umBloco.cor === c.id ? 'on' : ''}`}
                      style={{ background: c.fundo, borderColor: c.borda || c.fundo }}
                      onClick={() => mudarBloco(umBloco.id, { cor: c.id })}
                    />
                  ))}
                </div>
                {umBloco.pessoaId && mapa && (
                  <p className="og-sup">
                    <span className="label">Superiores pelas setas</span>
                    {(mapa.get(umBloco.pessoaId)?.superiorIds || []).map((s) => nomeDe.get(s) || `#${s}`).join(', ') || 'Ninguém (topo)'}
                  </p>
                )}
              </>
            )}
            {umBloco && umBloco.tipo !== 'cargo' && (
              <>
                <b>{umBloco.tipo === 'nota' ? 'Nota' : 'Texto'}</b>
                <span className="muted">Clique duplo no bloco para escrever.</span>
                {umBloco.tipo === 'nota' && (
                  <div className="pb-colors" role="radiogroup" aria-label="Cor da nota">
                    {CORES.filter((c) => ['areia', 'ouro', 'cinza', 'branco'].includes(c.id)).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        role="radio"
                        aria-checked={umBloco.cor === c.id}
                        aria-label={c.label}
                        title={c.label}
                        className={`pb-color ${umBloco.cor === c.id ? 'on' : ''}`}
                        style={{ background: c.fundo }}
                        onClick={() => mudarBloco(umBloco.id, { cor: c.id })}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
            {sel.nodes.length > 1 && (
              <>
                <b>{sel.nodes.length} blocos</b>
                <div className="og-props-row">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => alinhar('linha')}>
                    Alinhar em linha
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => alinhar('coluna')}>
                    Alinhar em coluna
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => alinhar('distribuir')}>
                    Espaçar igual
                  </button>
                </div>
              </>
            )}
            {umaSeta && (
              <>
                <b>Seta</b>
                <span className="muted">
                  De {nomeBloco(umaSeta.from)} para {nomeBloco(umaSeta.to)}
                </span>
                <div className="segmented og-seg" role="radiogroup" aria-label="Tipo de ligação">
                  {Object.entries(TIPOS_SETA).map(([id, t]) => (
                    <label key={id} className={umaSeta.tipo === id ? 'is-on' : ''} title={t.ajuda}>
                      <input type="radio" name="og-tipo-seta" checked={umaSeta.tipo === id} onChange={() => mudarSeta(umaSeta.id, { tipo: id })} />
                      {t.label}
                    </label>
                  ))}
                </div>
                <span className="muted og-ajuda">{TIPOS_SETA[umaSeta.tipo].ajuda}</span>
                <label className="og-check">
                  <input type="checkbox" checked={umaSeta.seta} onChange={(e) => mudarSeta(umaSeta.id, { seta: e.target.checked })} /> Mostrar a ponta da seta
                </label>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => mudarSeta(umaSeta.id, { from: umaSeta.to, to: umaSeta.from })}>
                  Inverter direção
                </button>
              </>
            )}
            <div className="pb-props-actions">
              {umBloco?.tipo === 'cargo' && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => crescer(umBloco, 'b')}>
                  + Subordinado
                </button>
              )}
              {sel.nodes.length > 0 && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={duplicar}>
                  Duplicar
                </button>
              )}
              <button type="button" className="btn btn-ghost btn-sm" onClick={apagar}>
                Apagar
              </button>
            </div>
          </aside>
        )}

        <div className="pb-zoom" role="group" aria-label="Zoom">
          <button type="button" onClick={() => zoomAt(1 / 1.2)} aria-label="Diminuir zoom">
            −
          </button>
          <button type="button" className="pb-zoom-val" onClick={() => fit()} title="Enquadrar tudo">
            {Math.round(view.k * 100)}%
          </button>
          <button type="button" onClick={() => zoomAt(1.2)} aria-label="Aumentar zoom">
            +
          </button>
        </div>
        <p className="pb-hint">
          {editavel ? 'Arraste os blocos · puxe uma bolinha até outro bloco para ligar · clique na bolinha para criar já ligado · ' : ''}
          {cheia ? 'roda do mouse para o zoom' : 'Ctrl + roda para o zoom'} · Shift + arrastar seleciona vários
        </p>
      </div>
    </div>
  );
}
