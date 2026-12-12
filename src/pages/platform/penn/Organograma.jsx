// Organograma desenhável: a outra forma de preencher o mapa de responsáveis (Equipe). Caixas livres com cargo,
// nome, área, cor e hierarquia; arrastar uma caixa sobre outra muda o superior. Salvar grava cargo, área e
// superiores das pessoas ligadas às caixas. O desenho vem de domain/organograma.js, o mesmo que o servidor usa.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../../api.js";
import { can } from "../../../auth.jsx";
import Select from "../../../components/Select.jsx";
import { CARGOS, AREAS_EQUIPE } from "../../../../shared/cargos.js";
import {
  CORES,
  COR_BY_ID,
  desenhar,
  descendentes,
  doMapa,
  quebrar,
} from "../../../../domain/organograma.js";

const PAD = 24;
const novoId = () =>
  `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function Organograma({ user, notify, onSalvo }) {
  const editavel = can(user, "equipe");
  const [salvo, setSalvo] = useState(null);
  const [nodes, setNodes] = useState([]);
  const [hist, setHist] = useState([]);
  const [sel, setSel] = useState(null);
  const [people, setPeople] = useState([]);
  const [info, setInfo] = useState(null);
  const [rascunho, setRascunho] = useState(false); // montado a partir da tabela, ainda não salvo
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [arraste, setArraste] = useState(null); // { id, x, y, alvo }
  const svgRef = useRef(null);
  const areaRef = useRef(null);
  const inicioArraste = useRef(null);

  const carregar = useCallback(async () => {
    setErro("");
    try {
      const [o, p] = await Promise.all([
        api("/organograma"),
        api("/people").catch(() => ({ people: [] })),
      ]);
      setSalvo(o.nodes || []);
      setNodes(o.nodes || []);
      setInfo({ updatedAt: o.updatedAt, updatedByName: o.updatedByName });
      setRascunho(o.salvo === false && (o.nodes || []).length > 0);
      setPeople(p.people || []);
      setHist([]);
    } catch (e) {
      setErro(e.message);
      setSalvo([]);
    }
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  // Na primeira carga, cabe na largura da tela.
  const ajustouRef = useRef(false);
  useEffect(() => {
    if (ajustouRef.current || !nodes.length || !areaRef.current) return;
    ajustouRef.current = true;
    ajustar(nodes);
  });

  const alterado =
    salvo !== null && JSON.stringify(salvo) !== JSON.stringify(nodes);
  const desenho = useMemo(() => desenhar(nodes), [nodes]);
  const porId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const atual = sel ? porId.get(sel) : null;

  function mudar(fn) {
    setHist((h) => [...h.slice(-49), nodes]);
    setNodes((ns) => fn(ns));
  }
  const desfazer = () => {
    if (!hist.length) return;
    setNodes(hist[hist.length - 1]);
    setHist((h) => h.slice(0, -1));
  };
  const editar = (id, campos) =>
    mudar((ns) => ns.map((n) => (n.id === id ? { ...n, ...campos } : n)));

  function adicionar(parentId, depoisDe = null) {
    const n = {
      id: novoId(),
      titulo: "Novo cargo",
      nome: "",
      detalhe: "",
      cor: parentId ? porId.get(parentId)?.cor || "azul" : "tinta",
      parentId,
      pessoaId: null,
      assessoria: false,
    };
    if (parentId && porId.get(parentId)?.assessoria) {
      notify("Caixa de assessoria não tem subordinados.", "error");
      return;
    }
    mudar((ns) => {
      if (!depoisDe) return [...ns, n];
      const i = ns.findIndex((x) => x.id === depoisDe);
      return [...ns.slice(0, i + 1), n, ...ns.slice(i + 1)];
    });
    setSel(n.id);
  }

  function excluir(id) {
    const alvo = porId.get(id);
    mudar((ns) =>
      ns
        .filter((n) => n.id !== id)
        .map((n) =>
          n.parentId === id
            ? { ...n, parentId: alvo.parentId, assessoria: false }
            : n,
        ),
    );
    setSel(null);
  }

  function mover(id, passo) {
    mudar((ns) => {
      const n = ns.find((x) => x.id === id);
      const irmaos = ns.filter(
        (x) =>
          x.parentId === n.parentId &&
          Boolean(x.assessoria) === Boolean(n.assessoria),
      );
      const k = irmaos.findIndex((x) => x.id === id);
      const outro = irmaos[k + passo];
      if (!outro) return ns;
      const a = ns.indexOf(n);
      const b = ns.indexOf(outro);
      const out = [...ns];
      [out[a], out[b]] = [out[b], out[a]];
      return out;
    });
  }

  function podeFicarAbaixo(id, novoPai) {
    if (!novoPai) return true;
    if (novoPai === id) return false;
    if (porId.get(novoPai)?.assessoria) return false;
    return !descendentes(nodes, id).has(novoPai);
  }

  function reposicionar(id, novoPai) {
    if (!podeFicarAbaixo(id, novoPai)) {
      notify(
        porId.get(novoPai)?.assessoria
          ? "Caixa de assessoria não tem subordinados."
          : "Uma caixa não pode ficar abaixo de quem está abaixo dela.",
        "error",
      );
      return;
    }
    // Vai para o fim da fila de irmãos do novo superior.
    mudar((ns) => {
      const n = { ...ns.find((x) => x.id === id), parentId: novoPai || null };
      if (!novoPai) n.assessoria = false;
      return [...ns.filter((x) => x.id !== id), n];
    });
  }

  function montarDoMapa() {
    if (
      nodes.length &&
      !window.confirm(
        "Recriar a partir da tabela substitui o desenho atual (dá para desfazer antes de salvar). Continuar?",
      )
    )
      return;
    const novo = doMapa(people);
    if (!novo.length) {
      notify("O mapa de responsáveis ainda está vazio.", "error");
      return;
    }
    mudar(() => novo);
    setSel(null);
    ajustar(novo);
  }

  async function salvar() {
    setSalvando(true);
    try {
      const r = await api("/organograma", { method: "PUT", body: { nodes } });
      setSalvo(r.nodes);
      setNodes(r.nodes);
      setHist([]);
      setInfo({
        updatedAt: new Date().toISOString(),
        updatedByName: user.name,
      });
      setRascunho(false);
      notify(
        r.pessoasAtualizadas
          ? `Organograma salvo. Mapa de responsáveis atualizado para ${r.pessoasAtualizadas} pessoa(s).`
          : "Organograma salvo.",
      );
      onSalvo?.();
    } catch (e) {
      notify(e.message, "error");
    } finally {
      setSalvando(false);
    }
  }

  function ajustar(lista = nodes) {
    const d = desenhar(lista);
    const w = areaRef.current?.clientWidth || 800;
    setZoom(Math.max(0.3, Math.min(1, (w - 8) / (d.largura + PAD * 2 || 1))));
  }

  // ---------- Arrastar uma caixa sobre outra muda o superior ----------
  function pontoSvg(e) {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!m) return { x: 0, y: 0 };
    const p = svg.createSVGPoint();
    p.x = e.clientX;
    p.y = e.clientY;
    const q = p.matrixTransform(m.inverse());
    return { x: q.x - PAD, y: q.y - PAD };
  }
  function caixaEm(pt, exceto) {
    for (const [id, r] of desenho.pos) {
      if (id === exceto) continue;
      if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h)
        return id;
    }
    return null;
  }
  function aoPressionar(e, id) {
    if (!editavel || e.button !== 0) return;
    inicioArraste.current = { id, cx: e.clientX, cy: e.clientY };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }
  function aoMover(e) {
    const ini = inicioArraste.current;
    if (!ini) return;
    if (!arraste && Math.hypot(e.clientX - ini.cx, e.clientY - ini.cy) < 6)
      return;
    const pt = pontoSvg(e);
    const alvo = caixaEm(pt, ini.id);
    setArraste({
      id: ini.id,
      x: pt.x,
      y: pt.y,
      alvo,
      valido: alvo ? podeFicarAbaixo(ini.id, alvo) : false,
    });
  }
  function aoSoltar(e, id) {
    const ini = inicioArraste.current;
    inicioArraste.current = null;
    if (arraste) {
      if (arraste.alvo && arraste.alvo !== porId.get(arraste.id)?.parentId)
        reposicionar(arraste.id, arraste.alvo);
      setArraste(null);
      return;
    }
    if (ini && ini.id === id) setSel((s) => (s === id ? null : id));
  }

  async function baixar() {
    const svg = svgRef.current;
    if (!svg) return;
    const clone = svg.cloneNode(true);
    const w = desenho.largura + PAD * 2;
    const h = desenho.altura + PAD * 2;
    clone.setAttribute("width", w);
    clone.setAttribute("height", h);
    clone.querySelectorAll(".org-sel-ring").forEach((x) => x.remove());
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], {
      type: "image/svg+xml;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const k = 2;
      const c = document.createElement("canvas");
      c.width = w * k;
      c.height = h * k;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.scale(k, k);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      c.toBlob((b) => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(b);
        a.download = "organograma.png";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }, "image/png");
    };
    img.src = url;
  }

  if (salvo === null) return null;
  const vazio = nodes.length === 0;
  const opcoesAcima = atual
    ? nodes.filter((n) => n.id !== atual.id && podeFicarAbaixo(atual.id, n.id))
    : [];

  return (
    <div className="org-wrap" aria-label="Organograma">
      <div className="org-status">
        {rascunho && !alterado && (
          <span className="muted org-info">
            Montado a partir da tabela. Ajuste e salve para guardar o desenho.
          </span>
        )}
        {info?.updatedAt && !alterado && (
          <span className="muted org-info">
            Salvo {new Date(info.updatedAt).toLocaleDateString("pt-BR")}
            {info.updatedByName ? ` por ${info.updatedByName}` : ""}
          </span>
        )}
        {alterado && <span className="org-dirty">Alterações não salvas</span>}
      </div>
      {erro && <p className="form-alert">{erro}</p>}

      {vazio ? (
        <div className="org-empty">
          <p>
            Desenhe a estrutura da empresa: cargos, nomes, áreas, cores e quem
            fica abaixo de quem.
          </p>
          {editavel ? (
            <div className="org-empty-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={montarDoMapa}
                disabled={!people.length}
              >
                Montar a partir da tabela
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => adicionar(null)}
              >
                Começar do zero
              </button>
            </div>
          ) : (
            <p className="muted">Ainda não há organograma desenhado.</p>
          )}
        </div>
      ) : (
        <>
          <div className="org-toolbar" role="toolbar" aria-label="Organograma">
            {editavel && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    adicionar(atual && !atual.assessoria ? atual.id : null)
                  }
                >
                  {atual && !atual.assessoria
                    ? "+ Subordinado"
                    : "+ Caixa no topo"}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={montarDoMapa}
                  disabled={!people.length}
                >
                  Recriar da tabela
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={desfazer}
                  disabled={!hist.length}
                >
                  Desfazer
                </button>
              </>
            )}
            <span className="org-zoom">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label="Diminuir"
                onClick={() =>
                  setZoom((z) => Math.max(0.3, +(z - 0.1).toFixed(2)))
                }
              >
                −
              </button>
              <span aria-live="polite">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label="Aumentar"
                onClick={() =>
                  setZoom((z) => Math.min(2, +(z + 0.1).toFixed(2)))
                }
              >
                +
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => ajustar()}
              >
                Ajustar
              </button>
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={baixar}
            >
              Baixar imagem
            </button>
            {editavel && alterado && (
              <span className="org-save">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setNodes(salvo);
                    setHist([]);
                    setSel(null);
                  }}
                >
                  Descartar
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={salvar}
                  disabled={salvando}
                >
                  {salvando && <span className="spinner" aria-hidden="true" />}
                  Salvar
                </button>
              </span>
            )}
          </div>

          <div className="org-canvas" ref={areaRef}>
            <svg
              ref={svgRef}
              xmlns="http://www.w3.org/2000/svg"
              width={(desenho.largura + PAD * 2) * zoom}
              height={(desenho.altura + PAD * 2) * zoom}
              viewBox={`0 0 ${desenho.largura + PAD * 2} ${desenho.altura + PAD * 2}`}
              onPointerMove={aoMover}
              onPointerLeave={() => {
                if (arraste) {
                  setArraste(null);
                  inicioArraste.current = null;
                }
              }}
              fontFamily="Montserrat, Arial, sans-serif"
              role="img"
              aria-label="Organograma da empresa"
            >
              <g transform={`translate(${PAD} ${PAD})`}>
                {desenho.ligacoes.map((l, i) => (
                  <polyline
                    key={i}
                    points={l.pontos.map((p) => p.join(",")).join(" ")}
                    fill="none"
                    stroke={l.tipo === "staff" ? "#868d97" : "#2a313b"}
                    strokeWidth="2"
                    strokeDasharray={l.tipo === "staff" ? "5 4" : undefined}
                    strokeLinecap="round"
                  />
                ))}
                {nodes.map((n) => {
                  const r = desenho.pos.get(n.id);
                  if (!r) return null;
                  const cor = COR_BY_ID[n.cor] || COR_BY_ID.azul;
                  const titulo = quebrar(n.titulo, 22, n.nome ? 2 : 3);
                  const nome = n.nome ? quebrar(n.nome, 26, 1) : [];
                  const linhas = titulo.length + nome.length;
                  const y0 = r.y + r.h / 2 - ((linhas - 1) * 16) / 2;
                  const ativo = sel === n.id;
                  const alvo = arraste?.alvo === n.id;
                  return (
                    <g
                      key={n.id}
                      className={`org-node${editavel ? " is-editable" : ""}${arraste?.id === n.id ? " is-dragging" : ""}`}
                      tabIndex={editavel ? 0 : -1}
                      role={editavel ? "button" : undefined}
                      aria-label={`${n.titulo}${n.nome ? `, ${n.nome}` : ""}`}
                      aria-pressed={editavel ? ativo : undefined}
                      onPointerDown={(e) => aoPressionar(e, n.id)}
                      onPointerUp={(e) => aoSoltar(e, n.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setSel(ativo ? null : n.id);
                        }
                      }}
                    >
                      {(ativo || alvo) && (
                        <rect
                          className="org-sel-ring"
                          x={r.x - 5}
                          y={r.y - 5}
                          width={r.w + 10}
                          height={r.h + 10}
                          rx={20}
                          fill="none"
                          stroke={
                            alvo
                              ? arraste.valido
                                ? "#2e7d5b"
                                : "#b42318"
                              : "#c89b2c"
                          }
                          strokeWidth="3"
                        />
                      )}
                      <rect
                        x={r.x}
                        y={r.y}
                        width={r.w}
                        height={r.h}
                        rx={16}
                        fill={cor.fundo}
                        stroke={cor.borda || "none"}
                        strokeWidth={cor.borda ? 1.5 : 0}
                      />
                      {titulo.map((t, i) => (
                        <text
                          key={`t${i}`}
                          x={r.x + r.w / 2}
                          y={y0 + i * 16}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill={cor.texto}
                          fontSize="13.5"
                          fontWeight="700"
                        >
                          {t}
                        </text>
                      ))}
                      {nome.map((t, i) => (
                        <text
                          key={`n${i}`}
                          x={r.x + r.w / 2}
                          y={y0 + (titulo.length + i) * 16 + 1}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill={cor.texto}
                          fontSize="12"
                          opacity="0.9"
                        >
                          {t}
                        </text>
                      ))}
                      {n.detalhe && <title>{n.detalhe}</title>}
                    </g>
                  );
                })}
                {arraste && (
                  <rect
                    x={arraste.x - 70}
                    y={arraste.y - 22}
                    width={140}
                    height={44}
                    rx={12}
                    fill="#0b0f14"
                    opacity="0.25"
                    pointerEvents="none"
                  />
                )}
              </g>
            </svg>
          </div>
          {editavel && (
            <p className="hint">
              Clique numa caixa para editar; arraste uma caixa sobre outra para
              colocá-la abaixo dela. Ao salvar, cada caixa com uma pessoa da
              equipe preenche o cargo, a área e o superior dela no mapa. Para
              dar dois superiores a alguém, ponha a pessoa em duas caixas.
            </p>
          )}

          {editavel && atual && (
            <div
              className="org-editor"
              aria-label={`Editar ${atual.titulo || atual.nome}`}
            >
              <div className="org-editor-grid">
                <div className="field">
                  <label htmlFor="org-titulo">Cargo ou título</label>
                  <Select
                    id="org-titulo"
                    allowCustom
                    searchPlaceholder="Buscar ou digitar…"
                    value={atual.titulo}
                    onChange={(e) =>
                      editar(atual.id, { titulo: e.target.value })
                    }
                  >
                    {Object.entries(CARGOS).map(([g, l]) => (
                      <optgroup key={g} label={g}>
                        {l.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                </div>
                <div className="field">
                  <label htmlFor="org-nome">Nome</label>
                  <Select
                    id="org-nome"
                    allowCustom
                    searchPlaceholder="Buscar pessoa ou digitar…"
                    value={atual.pessoaId ? String(atual.pessoaId) : atual.nome}
                    onChange={(e) => {
                      const v = e.target.value;
                      const p = people.find((x) => String(x.id) === v);
                      editar(
                        atual.id,
                        p
                          ? { pessoaId: p.id, nome: p.name }
                          : { pessoaId: null, nome: v },
                      );
                    }}
                  >
                    <option value="">Sem nome (só o cargo)</option>
                    <optgroup label="Pessoas da equipe">
                      {people.map((p) => (
                        <option key={p.id} value={String(p.id)}>
                          {p.name}
                        </option>
                      ))}
                    </optgroup>
                  </Select>
                </div>
                <div className="field">
                  <label htmlFor="org-detalhe">Área</label>
                  <Select
                    id="org-detalhe"
                    allowCustom
                    searchPlaceholder="Buscar ou digitar a área…"
                    value={atual.detalhe}
                    onChange={(e) =>
                      editar(atual.id, { detalhe: e.target.value })
                    }
                  >
                    <option value="">—</option>
                    {[...new Set(AREAS_EQUIPE.map((a) => a.grupo))].map((g) => (
                      <optgroup key={g} label={g}>
                        {AREAS_EQUIPE.filter((a) => a.grupo === g).map((a) => (
                          <option key={a.label} value={a.label}>
                            {a.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </Select>
                </div>
                <div className="field">
                  <label htmlFor="org-acima">Fica abaixo de</label>
                  <Select
                    id="org-acima"
                    value={atual.parentId || ""}
                    onChange={(e) =>
                      reposicionar(atual.id, e.target.value || null)
                    }
                  >
                    <option value="">Ninguém (topo)</option>
                    {opcoesAcima.map((n) => (
                      <option key={n.id} value={n.id}>
                        {[n.titulo, n.nome].filter(Boolean).join(" · ")}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <div className="org-editor-row">
                <div
                  className="org-cores"
                  role="radiogroup"
                  aria-label="Cor da caixa"
                >
                  {CORES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={atual.cor === c.id}
                      aria-label={c.label}
                      title={c.label}
                      className={`org-cor${atual.cor === c.id ? " is-on" : ""}`}
                      style={{
                        background: c.fundo,
                        borderColor: c.borda || c.fundo,
                      }}
                      onClick={() => editar(atual.id, { cor: c.id })}
                    />
                  ))}
                </div>
                {atual.parentId && (
                  <div
                    className="segmented"
                    role="radiogroup"
                    aria-label="Tipo de ligação"
                  >
                    {[
                      [false, "Linha"],
                      [true, "Assessoria"],
                    ].map(([v, l]) => (
                      <label
                        key={l}
                        className={
                          Boolean(atual.assessoria) === v ? "is-on" : ""
                        }
                      >
                        <input
                          type="radio"
                          name="org-tipo"
                          checked={Boolean(atual.assessoria) === v}
                          onChange={() => {
                            if (v && nodes.some((n) => n.parentId === atual.id))
                              return notify(
                                "Assessoria não tem subordinados: mova os de baixo antes.",
                                "error",
                              );
                            editar(atual.id, { assessoria: v });
                          }}
                        />
                        {l}
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <div className="org-editor-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => mover(atual.id, -1)}
                  aria-label="Mover para a esquerda"
                >
                  ← Esquerda
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => mover(atual.id, 1)}
                  aria-label="Mover para a direita"
                >
                  Direita →
                </button>
                {!atual.assessoria && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => adicionar(atual.id)}
                  >
                    + Subordinado
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => adicionar(atual.parentId, atual.id)}
                >
                  + Ao lado
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => excluir(atual.id)}
                >
                  Excluir caixa
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setSel(null)}
                >
                  Fechar
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
