// Fluxograma de um processo (quadro no estilo Miro). O desenho é guardado como dado:
// { nodes: [{ id, type, x, y, w, h, text, color?, agentId? }], edges: [{ id, from, to, label }] }
// Servidor e tela usam as mesmas regras: limpeza, conversão em etapas e desenho a partir das etapas.

export const NODE_TYPES = {
  start: { label: 'Início', w: 160, h: 56 },
  end: { label: 'Fim', w: 160, h: 56 },
  step: { label: 'Etapa', w: 200, h: 80 },
  decision: { label: 'Decisão', w: 180, h: 120 },
  note: { label: 'Nota', w: 170, h: 150 },
  text: { label: 'Texto', w: 200, h: 48 },
};
export const NOTE_COLORS = ['amarelo', 'verde', 'azul', 'rosa'];
export const LIMITS = { nodes: 200, edges: 400, text: 300, label: 60, coord: 100_000 };

export class DiagramError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const str = (v, max) => String(v ?? '').replace(/\r/g, '').slice(0, max);
const num = (v, min, max, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

// Aceita só o formato conhecido; descarta campos estranhos, ligações quebradas e duplicadas.
export function cleanDiagram(input) {
  if (input === null || input === undefined) return null;
  if (typeof input !== 'object' || !Array.isArray(input.nodes) || !Array.isArray(input.edges)) throw new DiagramError('Fluxograma inválido.');
  if (input.nodes.length > LIMITS.nodes) throw new DiagramError(`O fluxograma aceita até ${LIMITS.nodes} formas.`);
  if (input.edges.length > LIMITS.edges) throw new DiagramError(`O fluxograma aceita até ${LIMITS.edges} conectores.`);
  const ids = new Set();
  const nodes = [];
  for (const n of input.nodes) {
    const type = NODE_TYPES[n?.type] ? n.type : null;
    const id = str(n?.id, 40);
    if (!type || !id || ids.has(id)) continue;
    ids.add(id);
    const base = NODE_TYPES[type];
    const node = {
      id,
      type,
      x: num(n.x, -LIMITS.coord, LIMITS.coord, 0),
      y: num(n.y, -LIMITS.coord, LIMITS.coord, 0),
      w: num(n.w, 60, 800, base.w),
      h: num(n.h, 36, 800, base.h),
      text: str(n.text, LIMITS.text),
    };
    if (type === 'note') node.color = NOTE_COLORS.includes(n.color) ? n.color : NOTE_COLORS[0];
    if (type === 'step' && Number.isInteger(Number(n.agentId)) && Number(n.agentId) > 0) node.agentId = Number(n.agentId);
    nodes.push(node);
  }
  const seen = new Set();
  const edges = [];
  for (const e of input.edges) {
    const from = str(e?.from, 40);
    const to = str(e?.to, 40);
    const key = `${from}>${to}`;
    if (!ids.has(from) || !ids.has(to) || from === to || seen.has(key)) continue;
    seen.add(key);
    edges.push({ id: str(e.id, 40) || `e-${edges.length + 1}`, from, to, label: str(e.label, LIMITS.label) });
  }
  return { nodes, edges };
}

const FLOW = new Set(['step', 'decision']);
const oneLine = (t) => t.replace(/\s+/g, ' ').trim();

// Converte o desenho em etapas, na ordem do fluxo a partir do Início. Decisões viram "Decidir: …"
// e o caminho que sai delas leva o rótulo do conector ("Se sim: …"). Formas soltas entram no fim.
export function stepsFromDiagram(diagram) {
  const d = cleanDiagram(diagram) || { nodes: [], edges: [] };
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  const out = new Map(d.nodes.map((n) => [n.id, []]));
  const incoming = new Map(d.nodes.map((n) => [n.id, 0]));
  for (const e of d.edges) {
    out.get(e.from).push(e);
    incoming.set(e.to, incoming.get(e.to) + 1);
  }
  const roots = [
    ...d.nodes.filter((n) => n.type === 'start'),
    ...d.nodes.filter((n) => n.type !== 'start' && FLOW.has(n.type) && incoming.get(n.id) === 0).sort((a, b) => a.y - b.y || a.x - b.x),
  ];
  const visited = new Set();
  const steps = [];
  const visit = (id, prefix) => {
    if (visited.has(id)) return;
    visited.add(id);
    const n = byId.get(id);
    const text = oneLine(n.text);
    if (n.type === 'step' && text) steps.push({ text: `${prefix}${text}`, agentId: n.agentId || null });
    if (n.type === 'decision' && text) steps.push({ text: `${prefix}Decidir: ${text}`, agentId: null });
    for (const e of out.get(id)) {
      const label = oneLine(e.label);
      visit(e.to, n.type === 'decision' && label ? `Se ${label.toLowerCase()}: ` : '');
    }
  };
  roots.forEach((r) => visit(r.id, ''));
  d.nodes
    .filter((n) => FLOW.has(n.type) && !visited.has(n.id))
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .forEach((n) => visit(n.id, ''));
  return steps.slice(0, 40);
}

// Desenho inicial a partir das etapas escritas: Início, uma etapa abaixo da outra, Fim.
export function diagramFromSteps(steps = [], stepAgents = []) {
  const cx = 0;
  const gap = 40;
  const nodes = [{ id: 'n-inicio', type: 'start', x: cx - 80, y: 0, w: 160, h: 56, text: 'Início' }];
  let y = 56 + gap;
  steps.forEach((text, i) => {
    const node = { id: `n-${i + 1}`, type: 'step', x: cx - 100, y, w: 200, h: 80, text: String(text).slice(0, LIMITS.text) };
    if (stepAgents[i]) node.agentId = Number(stepAgents[i]);
    nodes.push(node);
    y += 80 + gap;
  });
  nodes.push({ id: 'n-fim', type: 'end', x: cx - 80, y, w: 160, h: 56, text: 'Fim' });
  const edges = nodes.slice(1).map((n, i) => ({ id: `e-${i + 1}`, from: nodes[i].id, to: n.id, label: '' }));
  return { nodes, edges };
}
