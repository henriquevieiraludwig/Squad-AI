// Quadro do processo no estilo Miro: desenhe o fluxograma com formas, conectores e notas.
// Arraste para mover, arraste o fundo para navegar, roda do mouse para o zoom, clique duplo para escrever.
// Puxe uma das bolinhas da forma até outra para ligar; clique na bolinha para criar a próxima etapa já ligada.
// Salva sozinho. "Usar como etapas" transforma o desenho nas etapas que os gestores seguem.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api.js';
import { NODE_TYPES, NOTE_COLORS, diagramFromSteps, stepsFromDiagram } from '../../../shared/fluxograma.js';
import './process-board.css';
import Select from '../../components/Select.jsx';

const GRID = 10;
const snap = (v) => Math.round(v / GRID) * GRID;
const uid = (p) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const NOTE_FILL = { amarelo: '#FFF1B8', verde: '#DDF5E5', azul: '#DCEBFF', rosa: '#FDE2E4' };

const TOOLS = [
  { id: 'select', label: 'Selecionar e mover (V)', key: 'v' },
  { id: 'step', label: 'Etapa (R)', key: 'r' },
  { id: 'decision', label: 'Decisão (D)', key: 'd' },
  { id: 'start', label: 'Início', key: null },
  { id: 'end', label: 'Fim', key: null },
  { id: 'note', label: 'Nota adesiva (N)', key: 'n' },
  { id: 'text', label: 'Texto (T)', key: 't' },
];

function ToolIcon({ id }) {
  const p = { width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (id === 'select') return <svg {...p}><path d="M5 3l14 8-6 2-2 6z" /></svg>;
  if (id === 'step') return <svg {...p}><rect x="3" y="6" width="18" height="12" rx="2.5" /></svg>;
  if (id === 'decision') return <svg {...p}><path d="M12 3l9 9-9 9-9-9z" /></svg>;
  if (id === 'start') return <svg {...p}><rect x="3" y="7" width="18" height="10" rx="5" /><path d="M10 10l4 2-4 2z" /></svg>;
  if (id === 'end') return <svg {...p}><rect x="3" y="7" width="18" height="10" rx="5" /><rect x="10" y="10" width="4" height="4" /></svg>;
  if (id === 'note') return <svg {...p}><path d="M4 4h16v11l-5 5H4z" /><path d="M15 20v-5h5" /></svg>;
  if (id === 'text') return <svg {...p}><path d="M5 6h14M12 6v13" /></svg>;
  return null;
}

// Ponto de saída/chegada do conector: meio do lado voltado para a outra forma.
function anchor(n, toward) {
  const cx = n.x + n.w / 2;
  const cy = n.y + n.h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (Math.abs(dx) * n.h > Math.abs(dy) * n.w) return dx > 0 ? { x: n.x + n.w, y: cy, side: 'r' } : { x: n.x, y: cy, side: 'l' };
  return dy > 0 ? { x: cx, y: n.y + n.h, side: 'b' } : { x: cx, y: n.y, side: 't' };
}
const OUT = { r: [1, 0], l: [-1, 0], b: [0, 1], t: [0, -1] };

// Procura um lugar livre: primeiro na direção pedida, depois ao lado na mesma distância, depois mais longe.
// A forma nova nunca nasce em cima de outra.
function freeSpot(nodes, x, y, w, h, [dx, dy]) {
  const m = 24;
  const hits = (px, py) => nodes.some((n) => px < n.x + n.w + m && px + w + m > n.x && py < n.y + n.h + m && py + h + m > n.y);
  for (let depth = 0; depth < 8; depth++) {
    const bx = x + dx * depth * (w + m);
    const by = y + dy * depth * (h + m);
    for (const k of [0, 1, -1, 2, -2, 3, -3]) {
      const px = bx + (dy ? k * (w + m) : 0);
      const py = by + (dx ? k * (h + m) : 0);
      if (!hits(px, py)) return { x: snap(px), y: snap(py) };
    }
  }
  return { x: snap(x), y: snap(y) };
}

function edgePath(a, b) {
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const p = anchor(a, cb);
  const q = anchor(b, ca);
  const d = Math.max(30, Math.hypot(q.x - p.x, q.y - p.y) * 0.4);
  const [ax, ay] = OUT[p.side];
  const [bx, by] = OUT[q.side];
  return { d: `M${p.x} ${p.y} C${p.x + ax * d} ${p.y + ay * d} ${q.x + bx * d} ${q.y + by * d} ${q.x} ${q.y}`, mid: { x: (p.x + q.x) / 2 + (ax + bx) * d * 0.375, y: (p.y + q.y) / 2 + (ay + by) * d * 0.375 } };
}

function Shape({ n }) {
  const common = { className: `pb-shape pb-${n.type}` };
  if (n.type === 'start' || n.type === 'end') return <rect {...common} x={n.x} y={n.y} width={n.w} height={n.h} rx={Math.min(n.h / 2, 28)} />;
  if (n.type === 'step') return <rect {...common} x={n.x} y={n.y} width={n.w} height={n.h} rx="10" />;
  if (n.type === 'decision') return <path {...common} d={`M${n.x + n.w / 2} ${n.y} L${n.x + n.w} ${n.y + n.h / 2} L${n.x + n.w / 2} ${n.y + n.h} L${n.x} ${n.y + n.h / 2} Z`} />;
  if (n.type === 'note') return <rect {...common} x={n.x} y={n.y} width={n.w} height={n.h} rx="3" style={{ fill: NOTE_FILL[n.color] || NOTE_FILL.amarelo }} />;
  return <rect {...common} x={n.x} y={n.y} width={n.w} height={n.h} rx="4" />;
}

export default function ProcessBoard({ process, agents = [], editable, onClose, onSaved, onDetails, notify }) {
  // Sem desenho: começa pelas etapas escritas; processo novo começa com Início, uma etapa em branco e Fim.
  const initial = useMemo(() => process.diagram || diagramFromSteps(process.steps?.length ? process.steps : [''], process.stepAgents || []), [process.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [doc, setDoc] = useState(initial);
  const [sel, setSel] = useState({ nodes: [], edge: null });
  const [tool, setTool] = useState('select');
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [editing, setEditing] = useState(null); // { kind: 'node'|'edge', id, value }
  const [drag, setDrag] = useState(null);
  const [status, setStatus] = useState(process.diagram ? 'salvo' : 'novo');
  const hist = useRef({ past: [], future: [] });
  const wrap = useRef(null);
  const docRef = useRef(doc);
  docRef.current = doc;
  const viewRef = useRef(view);
  viewRef.current = view;
  const firstSave = useRef(!process.diagram);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const byId = useMemo(() => new Map(doc.nodes.map((n) => [n.id, n])), [doc]);

  // ---------- histórico (desfazer/refazer) ----------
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

  // ---------- salvar sozinho ----------
  useEffect(() => {
    if (!editable) return undefined;
    if (doc === initial && !firstSave.current) return undefined;
    setStatus('salvando');
    const t = setTimeout(async () => {
      try {
        const r = await api(`/processes/${process.id}/diagram`, { method: 'PUT', body: { diagram: docRef.current } });
        firstSave.current = false;
        setStatus('salvo');
        if (r?.process) onSavedRef.current?.(r.process);
      } catch (err) {
        setStatus('erro');
        notify?.(err.message, 'error');
      }
    }, 700);
    return () => clearTimeout(t);
  }, [doc, editable, initial, process.id, notify]);

  // ---------- coordenadas ----------
  const toWorld = useCallback((clientX, clientY) => {
    const r = wrap.current.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (clientX - r.left - v.x) / v.k, y: (clientY - r.top - v.y) / v.k };
  }, []);

  const fit = useCallback(() => {
    const nodes = docRef.current.nodes;
    const r = wrap.current?.getBoundingClientRect();
    if (!r) return;
    if (!nodes.length) return setView({ x: r.width / 2, y: r.height / 3, k: 1 });
    const minX = Math.min(...nodes.map((n) => n.x));
    const minY = Math.min(...nodes.map((n) => n.y));
    const maxX = Math.max(...nodes.map((n) => n.x + n.w));
    const maxY = Math.max(...nodes.map((n) => n.y + n.h));
    const pad = 80;
    const k = Math.min(1.4, Math.max(0.2, Math.min((r.width - pad * 2) / (maxX - minX || 1), (r.height - pad * 2) / (maxY - minY || 1))));
    setView({ k, x: r.width / 2 - ((minX + maxX) / 2) * k, y: r.height / 2 - ((minY + maxY) / 2) * k });
  }, []);
  useLayoutEffect(() => {
    fit();
  }, [fit]);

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

  // Leva a tela até a forma, se ela estiver fora da área visível.
  const reveal = useCallback((n) => {
    const r = wrap.current?.getBoundingClientRect();
    if (!r) return;
    setView((v) => {
      const pad = 60;
      const sx = v.x + n.x * v.k;
      const sy = v.y + n.y * v.k;
      const ex = sx + n.w * v.k;
      const ey = sy + n.h * v.k;
      let x = v.x;
      let y = v.y;
      if (sx < pad) x += pad - sx;
      else if (ex > r.width - pad) x -= ex - (r.width - pad);
      if (sy < pad) y += pad - sy;
      else if (ey > r.height - pad) y -= ey - (r.height - pad);
      return x === v.x && y === v.y ? v : { ...v, x, y };
    });
  }, []);

  // Roda do mouse: zoom no ponto do cursor (precisa de listener não passivo para não rolar a página).
  useEffect(() => {
    const el = wrap.current;
    const onWheel = (e) => {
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
  }, [zoomAt]);

  // ---------- criar, apagar, duplicar ----------
  const addNode = useCallback(
    (type, at, extra = {}) => {
      const base = NODE_TYPES[type];
      const n = { id: uid('n'), type, x: snap(at.x - base.w / 2), y: snap(at.y - base.h / 2), w: base.w, h: base.h, text: type === 'start' ? 'Início' : type === 'end' ? 'Fim' : '', ...extra };
      if (type === 'note') n.color = n.color || NOTE_COLORS[0];
      commit({ ...docRef.current, nodes: [...docRef.current.nodes, n] });
      setSel({ nodes: [n.id], edge: null });
      return n;
    },
    [commit],
  );

  const removeSelection = useCallback(() => {
    const d = docRef.current;
    if (sel.edge) {
      commit({ ...d, edges: d.edges.filter((e) => e.id !== sel.edge) });
    } else if (sel.nodes.length) {
      const gone = new Set(sel.nodes);
      commit({ nodes: d.nodes.filter((n) => !gone.has(n.id)), edges: d.edges.filter((e) => !gone.has(e.from) && !gone.has(e.to)) });
    }
    setSel({ nodes: [], edge: null });
  }, [sel, commit]);

  const duplicate = useCallback(() => {
    const d = docRef.current;
    const map = new Map();
    const copies = d.nodes.filter((n) => sel.nodes.includes(n.id)).map((n) => {
      const c = { ...n, id: uid('n'), x: n.x + 30, y: n.y + 30 };
      map.set(n.id, c.id);
      return c;
    });
    if (!copies.length) return;
    const edges = d.edges.filter((e) => map.has(e.from) && map.has(e.to)).map((e) => ({ ...e, id: uid('e'), from: map.get(e.from), to: map.get(e.to) }));
    commit({ nodes: [...d.nodes, ...copies], edges: [...d.edges, ...edges] });
    setSel({ nodes: copies.map((c) => c.id), edge: null });
  }, [sel, commit]);

  const connect = useCallback(
    (from, to) => {
      const d = docRef.current;
      if (from === to || d.edges.some((e) => e.from === from && e.to === to)) return;
      const src = d.nodes.find((n) => n.id === from);
      commit({ ...d, edges: [...d.edges, { id: uid('e'), from, to, label: src?.type === 'decision' && !d.edges.some((e) => e.from === from) ? 'Sim' : src?.type === 'decision' ? 'Não' : '' }] });
    },
    [commit],
  );

  // Clique na bolinha: cria a próxima etapa já ligada, na direção da bolinha.
  const growFrom = useCallback(
    (n, side) => {
      const [dx, dy] = OUT[side];
      const base = NODE_TYPES.step;
      const gap = 70;
      const at = { x: n.x + n.w / 2 + dx * (n.w / 2 + gap + base.w / 2), y: n.y + n.h / 2 + dy * (n.h / 2 + gap + base.h / 2) };
      const d = docRef.current;
      // Além da forma, na direção da bolinha (abaixo, à direita...).
      const beyond = (m) => (dy > 0 ? m.y >= n.y + n.h : dy < 0 ? m.y + m.h <= n.y : dx > 0 ? m.x >= n.x + n.w : m.x + m.w <= n.x);
      const outs = d.edges.filter((e) => e.from === n.id);
      const next = n.type !== 'decision' && outs.length === 1 ? d.nodes.find((m) => m.id === outs[0].to && beyond(m)) : null;
      if (next) {
        // Insere no meio do fluxo: a etapa entra entre as duas e o que vem depois abre espaço.
        const shift = dy ? base.h + gap : base.w + gap;
        const x = snap(at.x - base.w / 2);
        const y = snap(at.y - base.h / 2);
        const created = { id: uid('n'), type: 'step', x, y, w: base.w, h: base.h, text: '' };
        const nodes = d.nodes.map((m) => (m.id !== n.id && beyond(m) ? { ...m, x: m.x + dx * shift, y: m.y + dy * shift } : m));
        const edges = d.edges.map((e) => (e.id === outs[0].id ? { ...e, from: created.id } : e));
        commit({ nodes: [...nodes, created], edges: [...edges, { id: uid('e'), from: n.id, to: created.id, label: '' }] });
        setSel({ nodes: [created.id], edge: null });
        reveal(created);
        setEditing({ kind: 'node', id: created.id, value: '' });
        return;
      }
      const spot = freeSpot(d.nodes, at.x - base.w / 2, at.y - base.h / 2, base.w, base.h, [dx, dy]);
      const created = { id: uid('n'), type: 'step', x: spot.x, y: spot.y, w: base.w, h: base.h, text: '' };
      const label = n.type === 'decision' ? (d.edges.some((e) => e.from === n.id) ? 'Não' : 'Sim') : '';
      commit({ nodes: [...d.nodes, created], edges: [...d.edges, { id: uid('e'), from: n.id, to: created.id, label }] });
      setSel({ nodes: [created.id], edge: null });
      reveal(created);
      setEditing({ kind: 'node', id: created.id, value: '' });
    },
    [commit, reveal],
  );

  const updateNode = useCallback((id, patch) => commit({ ...docRef.current, nodes: docRef.current.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }), [commit]);

  // ---------- teclado ----------
  useEffect(() => {
    const onKey = (e) => {
      if (editing) return;
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (!editable) return;
        return e.shiftKey ? redo() : undo();
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        return editable && redo();
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        return editable && duplicate();
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        return setSel({ nodes: docRef.current.nodes.map((n) => n.id), edge: null });
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && editable) {
        e.preventDefault();
        return removeSelection();
      }
      if (e.key === 'Escape') {
        setTool('select');
        return setSel({ nodes: [], edge: null });
      }
      if (e.key === 'Enter' && sel.nodes.length === 1 && editable) {
        e.preventDefault();
        const n = docRef.current.nodes.find((x) => x.id === sel.nodes[0]);
        if (n) setEditing({ kind: 'node', id: n.id, value: n.text });
        return;
      }
      if (e.key === '+' || e.key === '=') return zoomAt(1.2);
      if (e.key === '-') return zoomAt(1 / 1.2);
      if (e.key === '0' && e.shiftKey) return fit();
      if (!mod && editable) {
        const t = TOOLS.find((x) => x.key === e.key.toLowerCase());
        if (t) setTool(t.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, editable, sel, undo, redo, duplicate, removeSelection, zoomAt, fit]);

  // ---------- ponteiro ----------
  const onBackgroundDown = (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    const w = toWorld(e.clientX, e.clientY);
    if (editable && tool !== 'select' && e.button === 0) {
      e.preventDefault(); // não deixa o clique tirar o foco da caixa de texto que acabou de abrir
      const n = addNode(tool, w);
      setTool('select');
      if (n.type !== 'start' && n.type !== 'end') setEditing({ kind: 'node', id: n.id, value: '' });
      return;
    }
    if (e.shiftKey && e.button === 0) {
      setDrag({ kind: 'marquee', x0: w.x, y0: w.y, x1: w.x, y1: w.y });
    } else {
      setSel({ nodes: [], edge: null });
      setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y });
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const onNodeDown = (e, n) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    let nodes = sel.nodes;
    if (e.shiftKey) nodes = nodes.includes(n.id) ? nodes.filter((x) => x !== n.id) : [...nodes, n.id];
    else if (!nodes.includes(n.id)) nodes = [n.id];
    setSel({ nodes, edge: null });
    if (!editable) return;
    const w = toWorld(e.clientX, e.clientY);
    const start = new Map(docRef.current.nodes.filter((x) => nodes.includes(x.id)).map((x) => [x.id, { x: x.x, y: x.y }]));
    setDrag({ kind: 'move', w0: w, start, before: docRef.current, moved: false });
    wrap.current.setPointerCapture?.(e.pointerId);
  };

  const onHandleDown = (e, n, side) => {
    e.stopPropagation();
    if (!editable || e.button !== 0) return;
    const w = toWorld(e.clientX, e.clientY);
    setDrag({ kind: 'connect', from: n.id, side, x: w.x, y: w.y, sx: e.clientX, sy: e.clientY, moved: false });
    wrap.current.setPointerCapture?.(e.pointerId);
  };

  const onResizeDown = (e, n) => {
    e.stopPropagation();
    if (!editable || e.button !== 0) return;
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
      const moved = drag.moved || Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 4;
      setDrag({ ...drag, x: w.x, y: w.y, moved });
    } else if (drag.kind === 'resize') {
      const nw = Math.max(80, snap(drag.size.w + w.x - drag.w0.x));
      const nh = Math.max(40, snap(drag.size.h + w.y - drag.w0.y));
      setDoc((d) => ({ ...d, nodes: d.nodes.map((n) => (n.id === drag.id ? { ...n, w: nw, h: nh } : n)) }));
    } else if (drag.kind === 'marquee') {
      setDrag({ ...drag, x1: w.x, y1: w.y });
    }
  };

  const onUp = (e) => {
    if (!drag) return;
    if (drag.kind === 'move' && drag.moved) {
      hist.current.past.push(drag.before);
      hist.current.future = [];
    } else if (drag.kind === 'resize') {
      hist.current.past.push(drag.before);
      hist.current.future = [];
    } else if (drag.kind === 'connect') {
      const src = byId.get(drag.from);
      if (!drag.moved) {
        growFrom(src, drag.side);
      } else {
        const w = toWorld(e.clientX, e.clientY);
        const target = [...docRef.current.nodes].reverse().find((n) => n.id !== drag.from && w.x >= n.x && w.x <= n.x + n.w && w.y >= n.y && w.y <= n.y + n.h);
        if (target) connect(drag.from, target.id);
        else {
          // Soltou no vazio: cria uma etapa ali, já ligada.
          const base = NODE_TYPES.step;
          const created = { id: uid('n'), type: 'step', x: snap(w.x - base.w / 2), y: snap(w.y - base.h / 2), w: base.w, h: base.h, text: '' };
          const d = docRef.current;
          const label = src.type === 'decision' ? (d.edges.some((x) => x.from === src.id) ? 'Não' : 'Sim') : '';
          commit({ nodes: [...d.nodes, created], edges: [...d.edges, { id: uid('e'), from: src.id, to: created.id, label }] });
          setSel({ nodes: [created.id], edge: null });
          setEditing({ kind: 'node', id: created.id, value: '' });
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

  const onBackgroundDouble = (e) => {
    if (!editable || e.target.closest?.('.pb-node, .pb-edge')) return;
    const w = toWorld(e.clientX, e.clientY);
    // Com o ponteiro capturado, o duplo clique numa forma chega aqui: edita a forma em vez de criar outra.
    const hit = [...docRef.current.nodes].reverse().find((n) => w.x >= n.x && w.x <= n.x + n.w && w.y >= n.y && w.y <= n.y + n.h);
    if (hit) return setEditing({ kind: 'node', id: hit.id, value: hit.text || '' });
    const n = addNode('step', w);
    setEditing({ kind: 'node', id: n.id, value: '' });
  };

  // ---------- edição de texto ----------
  const finishEdit = (save) => {
    if (!editing) return;
    if (save) {
      const d = docRef.current;
      if (editing.kind === 'node') {
        const n = d.nodes.find((x) => x.id === editing.id);
        if (n && n.text !== editing.value) commit({ ...d, nodes: d.nodes.map((x) => (x.id === editing.id ? { ...x, text: editing.value.slice(0, 300) } : x)) });
      } else {
        const ed = d.edges.find((x) => x.id === editing.id);
        if (ed && ed.label !== editing.value) commit({ ...d, edges: d.edges.map((x) => (x.id === editing.id ? { ...x, label: editing.value.slice(0, 60) } : x)) });
      }
    }
    setEditing(null);
  };

  const editBox = (() => {
    if (!editing) return null;
    const v = view;
    if (editing.kind === 'node') {
      const n = byId.get(editing.id);
      if (!n) return null;
      const inset = n.type === 'decision' ? 0.18 : 0;
      return { left: v.x + (n.x + n.w * inset) * v.k, top: v.y + (n.y + n.h * inset) * v.k, width: n.w * (1 - inset * 2) * v.k, height: n.h * (1 - inset * 2) * v.k, font: 14 * v.k, multi: true };
    }
    const ed = doc.edges.find((x) => x.id === editing.id);
    if (!ed) return null;
    const { mid } = edgePath(byId.get(ed.from), byId.get(ed.to));
    return { left: v.x + mid.x * v.k - 60, top: v.y + mid.y * v.k - 15, width: 120, height: 30, font: 13, multi: false };
  })();

  // As etapas acompanham o desenho: o servidor converte a cada salvamento.
  const stepCount = useMemo(() => stepsFromDiagram(doc).length, [doc]);

  const selectedNode = sel.nodes.length === 1 ? byId.get(sel.nodes[0]) : null;
  const connectSrc = drag?.kind === 'connect' && drag.moved ? byId.get(drag.from) : null;
  const marquee = drag?.kind === 'marquee' ? drag : null;

  return (
    <div className="pb" role="dialog" aria-modal="true" aria-label={`Fluxograma: ${process.title}`}>
      <header className="pb-top">
        <div className="pb-title">
          <b>{process.title}</b>
          <span className={`pb-status is-${status}`} aria-live="polite">
            {!editable
              ? 'Somente leitura'
              : status === 'salvando'
                ? 'Salvando…'
                : status === 'erro'
                  ? 'Não salvou: tente de novo'
                  : `Salvo · ${stepCount} ${stepCount === 1 ? 'etapa' : 'etapas'} para os gestores seguirem`}
          </span>
        </div>
        <div className="pb-top-actions">
          {editable && (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={undo} disabled={!hist.current.past.length} title="Desfazer (Ctrl+Z)">
                Desfazer
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={redo} disabled={!hist.current.future.length} title="Refazer (Ctrl+Shift+Z)">
                Refazer
              </button>
              {onDetails && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onDetails} title="Nome, quando usar, quem segue e regras obrigatórias">
                  Detalhes
                </button>
              )}
            </>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
            Fechar
          </button>
        </div>
      </header>

      <div className="pb-body">
        {editable && (
          <div className="pb-tools" role="toolbar" aria-label="Formas" aria-orientation="vertical">
            {TOOLS.map((t) => (
              <button key={t.id} type="button" className={`pb-tool ${tool === t.id ? 'on' : ''}`} aria-pressed={tool === t.id} title={t.label} aria-label={t.label} onClick={() => setTool(t.id)}>
                <ToolIcon id={t.id} />
              </button>
            ))}
          </div>
        )}

        <div
          ref={wrap}
          className={`pb-canvas ${drag?.kind === 'pan' ? 'is-panning' : ''} ${editable && tool !== 'select' ? 'is-placing' : ''}`}
          style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${24 * view.k}px ${24 * view.k}px` }}
          onPointerDown={onBackgroundDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => setDrag(null)}
          onDoubleClick={onBackgroundDouble}
        >
          <svg className="pb-svg" width="100%" height="100%">
            <defs>
              <marker id="pb-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                <path d="M0 0 L10 5 L0 10 z" fill="#0B0F14" />
              </marker>
              <marker id="pb-arrow-sel" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                <path d="M0 0 L10 5 L0 10 z" fill="#C89B2C" />
              </marker>
            </defs>
            <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
              {doc.edges.map((ed) => {
                const a = byId.get(ed.from);
                const b = byId.get(ed.to);
                if (!a || !b) return null;
                const { d, mid } = edgePath(a, b);
                const on = sel.edge === ed.id;
                return (
                  <g
                    key={ed.id}
                    className={`pb-edge ${on ? 'on' : ''}`}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setSel({ nodes: [], edge: ed.id });
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (editable) setEditing({ kind: 'edge', id: ed.id, value: ed.label });
                    }}
                  >
                    <path d={d} className="pb-edge-hit" />
                    <path d={d} className="pb-edge-line" markerEnd={`url(#${on ? 'pb-arrow-sel' : 'pb-arrow'})`} />
                    {ed.label && !(editing?.kind === 'edge' && editing.id === ed.id) && (
                      <g transform={`translate(${mid.x} ${mid.y})`}>
                        <rect x={-ed.label.length * 3.8 - 8} y="-11" width={ed.label.length * 7.6 + 16} height="22" rx="11" className="pb-edge-label-bg" />
                        <text textAnchor="middle" dy="4" className="pb-edge-label">
                          {ed.label}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}

              {connectSrc && <path d={edgePath(connectSrc, { x: drag.x - 1, y: drag.y - 1, w: 2, h: 2 }).d} className="pb-edge-line pb-edge-temp" markerEnd="url(#pb-arrow-sel)" />}

              {doc.nodes.map((n) => {
                const on = sel.nodes.includes(n.id);
                const isEditing = editing?.kind === 'node' && editing.id === n.id;
                const agent = n.agentId ? agents.find((a) => a.id === n.agentId) : null;
                const inset = n.type === 'decision' ? 0.2 : 0;
                return (
                  <g
                    key={n.id}
                    className={`pb-node ${on ? 'on' : ''}`}
                    onPointerDown={(e) => onNodeDown(e, n)}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      if (editable) setEditing({ kind: 'node', id: n.id, value: n.text });
                    }}
                  >
                    <Shape n={n} />
                    {!isEditing && (
                      <foreignObject x={n.x + n.w * inset} y={n.y + n.h * inset} width={n.w * (1 - inset * 2)} height={n.h * (1 - inset * 2)} style={{ pointerEvents: 'none' }}>
                        <div className={`pb-text pb-text-${n.type} ${n.text ? '' : 'is-empty'}`}>
                          {n.text || (editable ? (n.type === 'decision' ? 'Pergunta?' : n.type === 'note' ? 'Nota' : 'Escreva aqui') : '')}
                          {agent && <span className="pb-agent">{agent.name}</span>}
                        </div>
                      </foreignObject>
                    )}
                    {on && <rect x={n.x - 4} y={n.y - 4} width={n.w + 8} height={n.h + 8} rx="8" className="pb-sel" />}
                    {editable && on && sel.nodes.length === 1 && !isEditing && (
                      <>
                        {['t', 'r', 'b', 'l'].map((side) => {
                          const cx = side === 'r' ? n.x + n.w + 18 : side === 'l' ? n.x - 18 : n.x + n.w / 2;
                          const cy = side === 'b' ? n.y + n.h + 18 : side === 't' ? n.y - 18 : n.y + n.h / 2;
                          return (
                            <g key={side} className="pb-handle" onPointerDown={(e) => onHandleDown(e, n, side)}>
                              <title>Arraste até outra forma para ligar · clique para criar a próxima etapa</title>
                              <circle cx={cx} cy={cy} r="11" className="pb-handle-hit" />
                              <circle cx={cx} cy={cy} r="7" className="pb-handle-dot" />
                              <path d={`M${cx - 3} ${cy} H${cx + 3} M${cx} ${cy - 3} V${cy + 3}`} className="pb-handle-plus" />
                            </g>
                          );
                        })}
                        <rect x={n.x + n.w - 5} y={n.y + n.h - 5} width="10" height="10" rx="2" className="pb-resize" onPointerDown={(e) => onResizeDown(e, n)}>
                          <title>Arraste para mudar o tamanho</title>
                        </rect>
                      </>
                    )}
                  </g>
                );
              })}

              {marquee && <rect x={Math.min(marquee.x0, marquee.x1)} y={Math.min(marquee.y0, marquee.y1)} width={Math.abs(marquee.x1 - marquee.x0)} height={Math.abs(marquee.y1 - marquee.y0)} className="pb-marquee" />}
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
              className={`pb-edit ${editBox.multi ? '' : 'pb-edit-line'}`}
              style={{ left: editBox.left, top: editBox.top, width: editBox.width, height: editBox.height, fontSize: editBox.font }}
              value={editing.value}
              maxLength={editing.kind === 'node' ? 300 : 60}
              onChange={(e) => setEditing({ ...editing, value: e.target.value })}
              onBlur={() => finishEdit(true)}
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') finishEdit(false);
                if (e.key === 'Enter' && (!e.shiftKey || !editBox.multi)) {
                  e.preventDefault();
                  finishEdit(true);
                }
              }}
              aria-label={editing.kind === 'node' ? 'Texto da forma' : 'Rótulo do conector'}
            />
          )}

          {doc.nodes.length === 0 && (
            <div className="pb-empty">
              <b>Quadro vazio</b>
              <span>Escolha uma forma à esquerda e clique no quadro, ou dê um clique duplo para criar uma etapa.</span>
            </div>
          )}
        </div>

        {editable && (selectedNode || sel.edge) && (
          <aside className="pb-props" aria-label="Propriedades">
            {selectedNode && (
              <>
                <b>{NODE_TYPES[selectedNode.type].label}</b>
                {selectedNode.type === 'step' && agents.length > 0 && (
                  <label className="field">
                    <span className="label">Gestor que faz esta etapa</span>
                    <Select className="input" value={selectedNode.agentId || ''} onChange={(e) => updateNode(selectedNode.id, { agentId: e.target.value ? Number(e.target.value) : undefined })}>
                      <option value="">Quem segue o processo</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </Select>
                  </label>
                )}
                {selectedNode.type === 'note' && (
                  <div className="pb-colors" role="radiogroup" aria-label="Cor da nota">
                    {NOTE_COLORS.map((c) => (
                      <button key={c} type="button" role="radio" aria-checked={selectedNode.color === c} aria-label={c} title={c} className={`pb-color ${selectedNode.color === c ? 'on' : ''}`} style={{ background: NOTE_FILL[c] }} onClick={() => updateNode(selectedNode.id, { color: c })} />
                    ))}
                  </div>
                )}
                <div className="pb-type-switch">
                  <span className="label">Trocar forma</span>
                  <div>
                    {['step', 'decision', 'start', 'end', 'note', 'text'].map((t) => (
                      <button key={t} type="button" className={`pb-tool pb-tool-sm ${selectedNode.type === t ? 'on' : ''}`} title={NODE_TYPES[t].label} aria-label={NODE_TYPES[t].label} onClick={() => updateNode(selectedNode.id, { type: t, w: NODE_TYPES[t].w, h: NODE_TYPES[t].h, ...(t === 'note' ? { color: selectedNode.color || NOTE_COLORS[0] } : {}) })}>
                        <ToolIcon id={t} />
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            {sel.edge && (
              <>
                <b>Conector</b>
                <span className="muted">Clique duplo na linha para escrever o rótulo (ex.: Sim, Não).</span>
              </>
            )}
            <div className="pb-props-actions">
              {selectedNode && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={duplicate}>
                  Duplicar
                </button>
              )}
              <button type="button" className="btn btn-ghost btn-sm" onClick={removeSelection}>
                Apagar
              </button>
            </div>
          </aside>
        )}

        <div className="pb-zoom" role="group" aria-label="Zoom">
          <button type="button" onClick={() => zoomAt(1 / 1.2)} aria-label="Diminuir zoom">
            −
          </button>
          <button type="button" className="pb-zoom-val" onClick={fit} title="Enquadrar tudo (Shift+0)">
            {Math.round(view.k * 100)}%
          </button>
          <button type="button" onClick={() => zoomAt(1.2)} aria-label="Aumentar zoom">
            +
          </button>
        </div>
        <p className="pb-hint">Arraste o fundo para navegar · roda do mouse para o zoom · Shift + arrastar seleciona várias · Delete apaga</p>
      </div>
    </div>
  );
}
