import { useCallback, useEffect, useRef, useState } from "react";
import AgentAvatar from "../../components/AgentAvatar.jsx";
import ProcessBoard from "./ProcessBoard.jsx";
import { api } from "../../api.js";
import { can } from "../../auth.jsx";
import { IconProcess, IconPlus, IconTrash } from "../../components/Icons.jsx";
import {
  PageHead,
  SearchInput,
  FilterChips,
  EmptyState,
  ErrorState,
  LoadingRows,
  formatDate,
} from "./common.jsx";
import Select from '../../components/Select.jsx';

const toForm = (p) => ({
  ...p,
  agentId: p.agentId || "",
  stepAgents: (p.stepAgents || []).map((a) => (a ? String(a) : "")),
});
const hasFlow = (d) =>
  Boolean(d?.nodes?.some((n) => n.type === "step" || n.type === "decision"));

const EMPTY = {
  title: "",
  agentId: "",
  trigger: "",
  steps: [""],
  stepAgents: [""],
  rules: "",
  proof: "",
  active: true,
};

// Habilidade: selo do ciclo de vida (domain/habilidades.js).
function StatusPill({ p }) {
  if (p.status === "em_curadoria") return <span className="pill pill-warn">Em curadoria</span>;
  if (p.status === "rascunho") return <span className="pill pill-neutral">Rascunho</span>;
  if (p.status === "aposentada") return <span className="pill pill-neutral">Aposentada</span>;
  return (
    <span className={`pill ${p.active ? "pill-ok" : "pill-neutral"}`}>
      {p.active ? "Ativo" : "Pausado"} · v{p.version || 1}
    </span>
  );
}

export default function Processes({ user, agents, notify }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("todos");
  const [editing, setEditing] = useState(null);
  const [board, setBoard] = useState(null);
  const editable = can(user, "configurar");

  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      setList((await api("/processes")).processes);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const q = query.trim().toLowerCase();
  const shown = list?.filter(
    (p) =>
      (filter === "todos" ||
        (filter === "curadoria" ? p.status === "em_curadoria" : filter === "ativos" ? p.active : !p.active && p.status !== "em_curadoria")) &&
      (!q || `${p.title} ${p.trigger}`.toLowerCase().includes(q)),
  );

  return (
    <>
      <PageHead
        title="Processos"
        lede="Desenhe o fluxograma de cada processo. As etapas do desenho são o passo a passo que os gestores seguem à risca."
      >
        {editable && (
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <IconPlus />
            Novo processo
          </button>
        )}
      </PageHead>

      {list?.length > 0 && (
        <div className="toolbar">
          <SearchInput
            id="process-search"
            label="Buscar processos"
            value={query}
            onChange={setQuery}
            placeholder="Buscar por nome ou situação"
          />
          <FilterChips
            label="Filtrar processos"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "todos", label: "Todos", count: list.length },
              {
                value: "ativos",
                label: "Ativos",
                count: list.filter((p) => p.active).length,
              },
              {
                value: "curadoria",
                label: "Em curadoria",
                count: list.filter((p) => p.status === "em_curadoria").length,
              },
              {
                value: "pausados",
                label: "Pausados",
                count: list.filter((p) => !p.active && p.status !== "em_curadoria").length,
              },
            ]}
          />
        </div>
      )}

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !list ? (
        <LoadingRows rows={3} />
      ) : list.length === 0 ? (
        <section className="panel">
          <EmptyState
            icon={<IconProcess />}
            title="Nenhum processo mapeado ainda"
            text="Comece pelo que mais se repete: reembolso, agendamento, troca, abertura de chamado. Você dá o nome e desenha o fluxograma."
          >
            {editable && (
              <button
                className="btn btn-primary"
                onClick={() => setCreating(true)}
              >
                Desenhar o primeiro processo
              </button>
            )}
          </EmptyState>
        </section>
      ) : (
        <ul className="process-list">
          {shown.map((p) => (
            <li
              key={p.id}
              className={`process-card ${p.active ? "" : "is-paused"}`}
            >
              <div className="process-card-head">
                <div>
                  <h3>{p.title}</h3>
                  <p className="muted">
                    {new Set((p.stepAgents || []).filter(Boolean)).size > 1
                      ? `Com ${new Set(p.stepAgents.filter(Boolean)).size} agentes`
                      : p.agentName
                        ? `Só para ${p.agentName}`
                        : "Para todos os gestores"}
                    , atualizado em {formatDate(p.updatedAt)}
                  </p>
                </div>
                <StatusPill p={p} />
              </div>
              {p.trigger && (
                <p className="process-trigger">Quando usar: {p.trigger}</p>
              )}
              <ol className="process-steps">
                {p.steps.map((s, i) => {
                  const owner = (agents || []).find(
                    (a) => a.id === p.stepAgents?.[i],
                  );
                  return (
                    <li key={i}>
                      {s}
                      {owner && (
                        <span className="step-owner">
                          <AgentAvatar
                            avatar={owner.avatar}
                            name={owner.name}
                            area={owner.area}
                            size={18}
                          />
                          {owner.name}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
              {p.rules && <p className="process-rules">Regras: {p.rules}</p>}
              {p.proof && <p className="process-rules">Prova: {p.proof}</p>}
              {p.curationNote && p.status === "rascunho" && (
                <p className="process-rules">Devolvida pela curadoria: {p.curationNote}</p>
              )}
              {p.diagram && (
                <DiagramThumb diagram={p.diagram} onOpen={() => setBoard(p)} />
              )}
              <div className="process-actions">
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => setBoard(p)}
                >
                  {p.diagram
                    ? "Abrir fluxograma"
                    : editable
                      ? "Desenhar fluxograma"
                      : "Ver fluxograma"}
                </button>
                {editable && (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => setEditing(toForm(p))}
                  >
                    Detalhes
                  </button>
                )}
                {editable && <Curadoria p={p} onDone={load} notify={notify} />}
              </div>
            </li>
          ))}
          {shown.length === 0 && (
            <li className="panel empty">
              Nenhum processo encontrado com esses filtros.
            </li>
          )}
        </ul>
      )}

      {creating && (
        <NewProcessDialog
          onClose={() => setCreating(false)}
          onCreated={(p) => {
            setCreating(false);
            load();
            setBoard(p);
          }}
        />
      )}

      {board && (
        <ProcessBoard
          process={board}
          agents={agents || []}
          editable={editable}
          notify={notify}
          onSaved={(p) =>
            setBoard((b) =>
              b && b.id === p.id ? { ...b, ...p, diagram: b.diagram } : b,
            )
          }
          onDetails={editable ? () => setEditing(toForm(board)) : undefined}
          onClose={() => {
            setBoard(null);
            load();
          }}
        />
      )}

      {editing && (
        <ProcessDialog
          initial={editing}
          agents={agents || []}
          onClose={() => setEditing(null)}
          onSaved={(msg, saved) => {
            setEditing(null);
            notify(msg);
            if (saved && board && saved.id === board.id)
              setBoard((b) => ({ ...b, ...saved, diagram: b.diagram }));
            if (msg === "Processo removido.") setBoard(null);
            load();
          }}
          notify={notify}
        />
      )}
    </>
  );
}

// Novo processo: só o nome (e, se quiser, quando usar). Em seguida abre o quadro para desenhar.
function NewProcessDialog({ onClose, onCreated }) {
  const ref = useRef(null);
  const [title, setTitle] = useState("");
  const [trigger, setTrigger] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  async function submit(e) {
    e.preventDefault();
    if (!title.trim()) return setError("Dê um nome ao processo.");
    setBusy(true);
    try {
      const { process } = await api("/processes", {
        method: "POST",
        body: { title, trigger, steps: [], active: true },
      });
      onCreated(process);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className="dialog"
      onClose={onClose}
      aria-labelledby="np-title"
    >
      <form onSubmit={submit} noValidate>
        <div className="dialog-head">
          <h2 id="np-title">Novo processo</h2>
          <p>
            Dê um nome e desenhe o fluxograma no quadro. As etapas do desenho
            viram o passo a passo dos gestores.
          </p>
        </div>
        <div className="dialog-body">
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}
          <div className="field">
            <label htmlFor="np-name">Nome do processo</label>
            <input
              id="np-name"
              className="input"
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Reembolso de despesas"
            />
          </div>
          <div className="field">
            <label htmlFor="np-trigger">Quando usar (opcional)</label>
            <input
              id="np-trigger"
              className="input"
              value={trigger}
              onChange={(e) => setTrigger(e.target.value)}
              placeholder="Ex.: Quando um colaborador pedir reembolso de despesa de viagem"
            />
          </div>
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            Criar e desenhar
          </button>
        </div>
      </form>
    </dialog>
  );
}

// Miniatura do fluxograma no cartão do processo.
function DiagramThumb({ diagram, onOpen }) {
  const nodes = diagram.nodes || [];
  if (!nodes.length) return null;
  const minX = Math.min(...nodes.map((n) => n.x)) - 20;
  const minY = Math.min(...nodes.map((n) => n.y)) - 20;
  const maxX = Math.max(...nodes.map((n) => n.x + n.w)) + 20;
  const maxY = Math.max(...nodes.map((n) => n.y + n.h)) + 20;
  const by = new Map(nodes.map((n) => [n.id, n]));
  const c = (n) => [n.x + n.w / 2, n.y + n.h / 2];
  return (
    <button
      type="button"
      className="process-thumb"
      onClick={onOpen}
      aria-label="Abrir fluxograma"
    >
      <svg
        viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`}
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        {(diagram.edges || []).map((e) => {
          const a = by.get(e.from);
          const b = by.get(e.to);
          if (!a || !b) return null;
          const [x1, y1] = c(a);
          const [x2, y2] = c(b);
          return (
            <line
              key={e.id}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              className="pt-edge"
            />
          );
        })}
        {nodes.map((n) =>
          n.type === "decision" ? (
            <path
              key={n.id}
              d={`M${n.x + n.w / 2} ${n.y} L${n.x + n.w} ${n.y + n.h / 2} L${n.x + n.w / 2} ${n.y + n.h} L${n.x} ${n.y + n.h / 2} Z`}
              className="pt-node pt-decision"
            />
          ) : (
            <rect
              key={n.id}
              x={n.x}
              y={n.y}
              width={n.w}
              height={n.h}
              rx={n.type === "start" || n.type === "end" ? n.h / 2 : 8}
              className={`pt-node pt-${n.type}`}
            />
          ),
        )}
      </svg>
    </button>
  );
}

function ProcessDialog({ initial, agents, onClose, onSaved, notify }) {
  const ref = useRef(null);
  const [v, setV] = useState(() => {
    const steps = initial.steps?.length ? initial.steps : [""];
    return {
      ...initial,
      steps,
      stepAgents: steps.map((_, i) => (initial.stepAgents || [])[i] || ""),
    };
  });
  const [fields, setFields] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const set = (k, val) => setV((x) => ({ ...x, [k]: val }));
  const setStep = (i, val) =>
    setV((x) => ({ ...x, steps: x.steps.map((s, j) => (j === i ? val : s)) }));
  const setStepAgent = (i, val) =>
    setV((x) => ({
      ...x,
      stepAgents: x.stepAgents.map((s, j) => (j === i ? val : s)),
    }));
  const removeStep = (i) =>
    setV((x) => ({
      ...x,
      steps: x.steps.filter((_, j) => j !== i),
      stepAgents: x.stepAgents.filter((_, j) => j !== i),
    }));
  const addStep = () =>
    setV((x) => ({
      ...x,
      steps: [...x.steps, ""],
      stepAgents: [...x.stepAgents, ""],
    }));
  const move = (i, d) =>
    setV((x) => {
      const steps = [...x.steps];
      const stepAgents = [...x.stepAgents];
      const j = i + d;
      if (j < 0 || j >= steps.length) return x;
      [steps[i], steps[j]] = [steps[j], steps[i]];
      [stepAgents[i], stepAgents[j]] = [stepAgents[j], stepAgents[i]];
      return { ...x, steps, stepAgents };
    });

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setFields({});
    const keep = v.steps
      .map((s, i) => [s, v.stepAgents[i]])
      .filter(([s]) => s.trim());
    const body = {
      ...v,
      agentId: v.agentId || null,
      steps: keep.map(([s]) => s),
      stepAgents: keep.map(([, a]) => (a ? Number(a) : null)),
    };
    try {
      const r = initial.id
        ? await api(`/processes/${initial.id}`, { method: "PUT", body })
        : await api("/processes", { method: "POST", body });
      onSaved(
        initial.id
          ? "Processo atualizado."
          : "Processo criado. Os gestores já seguem estas etapas.",
        r?.process,
      );
    } catch (err) {
      setError(err.message);
      setFields(err.fields || {});
      setBusy(false);
    }
  }

  async function remove() {
    try {
      await api(`/processes/${initial.id}`, { method: "DELETE" });
      onSaved("Processo removido.");
    } catch (err) {
      notify(err.message, "error");
    }
  }

  return (
    <dialog
      ref={ref}
      className="dialog dialog-wide"
      onClose={onClose}
      aria-labelledby="process-title"
    >
      <form onSubmit={submit} noValidate>
        <div className="dialog-head">
          <h2 id="process-title">
            {initial.id ? "Detalhes do processo" : "Novo processo"}
          </h2>
          <p>
            {hasFlow(initial.diagram)
              ? "Nome, quando usar, quem segue e regras. As etapas vêm do fluxograma."
              : "Escreva como explicaria para alguém novo na equipe, uma etapa por linha."}
          </p>
        </div>
        <div className="dialog-body">
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}
          <div className="field-row">
            <div className="field">
              <label htmlFor="p-title">Nome do processo</label>
              <input
                id="p-title"
                className="input"
                value={v.title}
                onChange={(e) => set("title", e.target.value)}
                placeholder="Ex.: Reembolso de despesas"
                aria-invalid={fields.title ? "true" : undefined}
              />
              {fields.title && (
                <span className="field-error">{fields.title}</span>
              )}
            </div>
            <div className="field">
              <label htmlFor="p-agent">Quem segue</label>
              <Select
                id="p-agent"
                className="input"
                value={v.agentId}
                onChange={(e) => set("agentId", e.target.value)}
              >
                <option value="">Todos os agentes</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="p-trigger">Quando usar</label>
            <input
              id="p-trigger"
              className="input"
              value={v.trigger}
              onChange={(e) => set("trigger", e.target.value)}
              placeholder="Ex.: Quando um colaborador pedir reembolso de despesa de viagem"
            />
          </div>
          {hasFlow(initial.diagram) ? (
            <div className="field">
              <span className="label">Etapas (do fluxograma)</span>
              {v.steps.filter((x) => x.trim()).length ? (
                <ol className="process-steps">
                  {v.steps
                    .filter((x) => x.trim())
                    .map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                </ol>
              ) : (
                <span className="hint">
                  Nenhuma etapa com texto no desenho ainda.
                </span>
              )}
              <span className="hint">
                Para mudar as etapas, edite o fluxograma.
              </span>
            </div>
          ) : (
            <fieldset className="field steps-editor">
              <legend className="label">Etapas</legend>
              {agents.length > 1 && (
                <span className="hint">
                  Escolha o agente de cada etapa para montar um processo com
                  vários agentes: quando chegar a etapa de outro agente, a
                  tarefa é passada para ele e o resultado volta para continuar.
                </span>
              )}
              {v.steps.map((s, i) => (
                <div key={i} className="step-row">
                  <span className="step-index tabular" aria-hidden="true">
                    {i + 1}
                  </span>
                  <input
                    className="input"
                    value={s}
                    onChange={(e) => setStep(i, e.target.value)}
                    aria-label={`Etapa ${i + 1}`}
                    placeholder={
                      i === 0
                        ? "Ex.: Pedir a foto do recibo ou da nota fiscal"
                        : "Próxima etapa"
                    }
                  />
                  {agents.length > 1 && (
                    <Select
                      className="input step-agent"
                      value={v.stepAgents[i] || ""}
                      onChange={(e) => setStepAgent(i, e.target.value)}
                      aria-label={`Agente responsável pela etapa ${i + 1}`}
                    >
                      <option value="">Quem segue</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                    </Select>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    aria-label={`Subir etapa ${i + 1}`}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => move(i, 1)}
                    disabled={i === v.steps.length - 1}
                    aria-label={`Descer etapa ${i + 1}`}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => removeStep(i)}
                    disabled={v.steps.length === 1}
                    aria-label={`Remover etapa ${i + 1}`}
                  >
                    <IconTrash />
                  </button>
                </div>
              ))}
              {fields.steps && (
                <span className="field-error">{fields.steps}</span>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm add-step"
                onClick={addStep}
              >
                <IconPlus />
                Adicionar etapa
              </button>
            </fieldset>
          )}
          <div className="field">
            <label htmlFor="p-rules">Regras obrigatórias</label>
            <textarea
              id="p-rules"
              className="input"
              value={v.rules}
              onChange={(e) => set("rules", e.target.value)}
              placeholder="Ex.: Nunca prometer reembolso acima de R$ 300 sem aprovação da diretoria."
            />
          </div>
          <div className="field">
            <label htmlFor="p-proof">Prova (onde e como funcionou)</label>
            <textarea
              id="p-proof"
              className="input"
              value={v.proof || ""}
              onChange={(e) => set("proof", e.target.value)}
              placeholder="Ex.: Usado no fechamento de novembro; o caixa bateu com o extrato (carga aprovada em 02/12)."
            />
          </div>
          <label className="check-line">
            <input
              type="checkbox"
              checked={v.active}
              onChange={(e) => set("active", e.target.checked)}
            />
            Processo ativo (os agentes seguem este processo)
          </label>
        </div>
        <div className="dialog-foot">
          {initial.id &&
            (confirmDelete ? (
              <button
                type="button"
                className="btn btn-danger dialog-foot-left"
                onClick={remove}
              >
                Confirmar remoção
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-ghost dialog-foot-left"
                onClick={() => setConfirmDelete(true)}
              >
                Remover processo
              </button>
            ))}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            Salvar processo
          </button>
        </div>
      </form>
    </dialog>
  );
}

// Curadoria da habilidade: quem propôs não aprova (o servidor confere); devolver exige dizer o que falta.
function Curadoria({ p, onDone, notify }) {
  const [busy, setBusy] = useState(false);
  async function go(path, body, msg) {
    setBusy(true);
    try {
      await api(`/processes/${p.id}/${path}`, { method: "POST", body });
      notify(msg);
      onDone();
    } catch (err) {
      notify(err.message, "error");
    } finally {
      setBusy(false);
    }
  }
  if (p.status === "em_curadoria")
    return (
      <>
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => go("curadoria", { decisao: "aprovar" }, "Habilidade aprovada. Os gestores já seguem estas etapas.")}>
          Aprovar
        </button>
        <button
          className="btn btn-ghost btn-sm"
          disabled={busy}
          onClick={() => {
            const nota = window.prompt("O que falta para aprovar esta habilidade?");
            if (nota) go("curadoria", { decisao: "devolver", nota }, "Habilidade devolvida.");
          }}
        >
          Devolver
        </button>
      </>
    );
  if (p.status === "rascunho")
    return (
      <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => go("enviar", {}, "Enviada para a curadoria.")}>
        Enviar para curadoria
      </button>
    );
  if (p.status === "aprovada")
    return (
      <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => go("aposentar", {}, "Habilidade aposentada.")}>
        Aposentar
      </button>
    );
  return null;
}
