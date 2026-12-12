// Mapa de responsáveis (trava 2) e a autonomia de cada gestor de IA.
import { useCallback, useEffect, useState } from "react";
import { api } from "../../../api.js";
import { can } from "../../../auth.jsx";
import AgentAvatar from "../../../components/AgentAvatar.jsx";
import { GESTORES } from "../../../../shared/gestores.js";
import { AutonomyLevel, Pill } from "./ui.jsx";
import Select from "../../../components/Select.jsx";
import { CARGOS, AREAS_EQUIPE } from "../../../../shared/cargos.js";
import { Organograma } from "./Organograma.jsx";

const ROLE = {
  owner: "Dono",
  superior: "Superior",
  responsavel: "Responsável de área",
  colaborador: "Colaborador",
};

export function MapaResponsaveis({ user, notify }) {
  const [people, setPeople] = useState(null);
  const [editing, setEditing] = useState(null);
  // Duas formas de preencher o mesmo mapa: a tabela (como sempre) ou o organograma desenhado.
  const [modo, setModoBruto] = useState(() => {
    try {
      return localStorage.getItem("penn.mapa.modo") === "organograma"
        ? "organograma"
        : "tabela";
    } catch {
      return "tabela";
    }
  });
  const setModo = (m) => {
    setModoBruto(m);
    setEditing(null);
    try {
      localStorage.setItem("penn.mapa.modo", m);
    } catch {
      /* sem armazenamento: só não lembra a escolha */
    }
  };
  const editable = can(user, "equipe");
  const load = useCallback(
    () => api("/people").then((r) => setPeople(r.people)),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  if (!people) return null;
  const supsDe = (p) => p.superiorIds || (p.superiorId ? [p.superiorId] : []);
  const nomeDe = Object.fromEntries(people.map((p) => [p.id, p.name]));
  const missing = people.filter(
    (p) => (!supsDe(p).length && p.role !== "owner") || !p.jobTitle,
  ).length;

  async function save() {
    try {
      await api(`/people/${editing.id}`, {
        method: "PUT",
        body: {
          jobTitle: editing.jobTitle,
          area: editing.area,
          superiorIds: editing.superiorIds,
          superiorId: editing.superiorIds[0] || null,
          responsibilities: editing.responsibilities || "",
        },
      });
      notify("Mapa de responsáveis atualizado.");
      setEditing(null);
      load();
    } catch (e) {
      notify(e.message, "error");
    }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Mapa de responsáveis</h2>
        <Pill tone={missing ? "gold" : "ok"}>
          {missing ? `${missing} pessoa(s) sem cargo ou superior` : "Completo"}
        </Pill>
        <div
          className="segmented mapa-modo"
          role="radiogroup"
          aria-label="Como preencher o mapa"
        >
          {[
            ["tabela", "Preencher em tabela"],
            ["organograma", "Desenhar organograma"],
          ].map(([v, l]) => (
            <label key={v} className={modo === v ? "is-on" : ""}>
              <input
                type="radio"
                name="mapa-modo"
                value={v}
                checked={modo === v}
                onChange={() => setModo(v)}
              />
              {l}
            </label>
          ))}
        </div>
      </div>
      {modo === "organograma" ? (
        <Organograma user={user} notify={notify} onSalvo={load} />
      ) : (
        <div className="ptable-wrap">
          <table className="ptable">
            <thead>
              <tr>
                <th>Pessoa</th>
                <th>Cargo</th>
                <th>Área</th>
                <th>Superiores</th>
                <th>Responsabilidades</th>
                <th>Papel</th>
                {editable && <th aria-label="Ações" />}
              </tr>
            </thead>
            <tbody>
              {people.map((p) =>
                editing?.id === p.id ? (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>
                      <Select
                        allowCustom
                        placeholder="Escolha o cargo"
                        searchPlaceholder="Buscar ou digitar o cargo…"
                        value={editing.jobTitle || ""}
                        onChange={(e) =>
                          setEditing({ ...editing, jobTitle: e.target.value })
                        }
                        aria-label="Cargo"
                      >
                        <option value="">—</option>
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
                    </td>
                    <td>
                      <Select
                        allowCustom
                        placeholder="Escolha a área"
                        searchPlaceholder="Buscar ou digitar a área…"
                        value={editing.area || ""}
                        onChange={(e) =>
                          setEditing({ ...editing, area: e.target.value })
                        }
                        aria-label="Área"
                      >
                        <option value="">—</option>
                        {[...new Set(AREAS_EQUIPE.map((a) => a.grupo))].map(
                          (g) => (
                            <optgroup key={g} label={g}>
                              {AREAS_EQUIPE.filter((a) => a.grupo === g).map(
                                (a) => (
                                  <option key={a.label} value={a.label}>
                                    {a.label}
                                  </option>
                                ),
                              )}
                            </optgroup>
                          ),
                        )}
                      </Select>
                    </td>
                    <td>
                      <div className="sup-edit">
                        {editing.superiorIds.length > 0 && (
                          <ul
                            className="sup-chips"
                            aria-label="Superiores escolhidos"
                          >
                            {editing.superiorIds.map((s, i) => (
                              <li key={s} className="sup-chip">
                                <span>
                                  {nomeDe[s] || "Pessoa"}
                                  {i === 0 &&
                                    editing.superiorIds.length > 1 && (
                                      <span className="muted">
                                        {" "}
                                        · principal
                                      </span>
                                    )}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Tirar ${nomeDe[s] || "pessoa"} dos superiores`}
                                  onClick={() =>
                                    setEditing({
                                      ...editing,
                                      superiorIds: editing.superiorIds.filter(
                                        (x) => x !== s,
                                      ),
                                    })
                                  }
                                >
                                  ×
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {people.some(
                          (x) =>
                            x.id !== p.id &&
                            !editing.superiorIds.includes(x.id),
                        ) && (
                          <Select
                            value=""
                            placeholder={
                              editing.superiorIds.length
                                ? "Adicionar outro superior"
                                : "Escolha o superior"
                            }
                            onChange={(e) =>
                              Number(e.target.value) &&
                              setEditing({
                                ...editing,
                                superiorIds: [
                                  ...editing.superiorIds,
                                  Number(e.target.value),
                                ],
                              })
                            }
                            aria-label={
                              editing.superiorIds.length
                                ? "Adicionar outro superior"
                                : "Superior imediato"
                            }
                          >
                            {people
                              .filter(
                                (x) =>
                                  x.id !== p.id &&
                                  !editing.superiorIds.includes(x.id),
                              )
                              .map((x) => (
                                <option key={x.id} value={x.id}>
                                  {x.name}
                                </option>
                              ))}
                          </Select>
                        )}
                      </div>
                    </td>
                    <td>
                      <textarea
                        className="input"
                        rows={2}
                        value={editing.responsibilities || ""}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            responsibilities: e.target.value,
                          })
                        }
                        aria-label="Responsabilidades"
                        placeholder="Ex.: fecha o caixa; aprova compras até R$ 2 mil"
                      />
                    </td>
                    <td>{ROLE[p.role]}</td>
                    <td className="pactions">
                      <button
                        className="btn btn-ghost btn-sm"
                        onClick={() => setEditing(null)}
                      >
                        Cancelar
                      </button>
                      <button className="btn btn-primary btn-sm" onClick={save}>
                        Salvar
                      </button>
                    </td>
                  </tr>
                ) : (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>{p.jobTitle || <span className="muted">—</span>}</td>
                    <td>{p.area || <span className="muted">—</span>}</td>
                    <td>
                      {supsDe(p).length ? (
                        supsDe(p).map((s) => (
                          <span key={s} className="sup-line">
                            {nomeDe[s] || "—"}
                          </span>
                        ))
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      {p.responsibilities || <span className="muted">—</span>}
                    </td>
                    <td>{ROLE[p.role]}</td>
                    {editable && (
                      <td>
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            setEditing({ ...p, superiorIds: supsDe(p) })
                          }
                        >
                          Editar
                        </button>
                      </td>
                    )}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint">
        Sem mapa de responsáveis aprovado, nenhuma tarefa entra no plano com
        escalonamento correto: a régua escala ao superior imediato.
      </p>
    </section>
  );
}

export function GestoresAutonomia() {
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Gestores de IA e autonomia máxima</h2>
      </div>
      <ul className="plist">
        {GESTORES.map((g) => (
          <li key={g.id} className="prow">
            <AgentAvatar gestor={g.id} size={32} />
            <div>
              <strong>{g.role}</strong>
              <span className="muted">Nunca: {g.never}</span>
            </div>
            <AutonomyLevel level={g.maxLevel} limit={g.levelNote} />
          </li>
        ))}
      </ul>
      <p className="hint">
        Níveis 3 e 4 exigem limite numérico escrito e registro. A autonomia de
        cada ação se ajusta em Administração · Gestores.
      </p>
    </section>
  );
}
