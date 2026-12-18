// Arquitetura organizacional (docs/arquitetura-organizacional.md): painel do dono, planejamento estratégico,
// departamentos, processos da área (quem executa / decide / aprova) e o bloco "O que você precisa fazer hoje".
// Nenhum número sem fonte: meta sem fonte aparece como "Aguardando fonte".
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { EmptyState, ErrorState, LoadingRows, PageHead, formatDate } from '../common.jsx';
import { Pill } from './ui.jsx';
import Select from '../../../components/Select.jsx';
import { useAuth } from '../../../auth.jsx';
import { podeAbrir } from '../menu.js';

const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const pct = (x) => `${Math.round(Number(x) * 100)}%`;
const KPI_LABEL = { faturamento: 'Faturamento', margemContribuicao: 'Margem de contribuição', pontoEquilibrio: 'Ponto de equilíbrio', resultado: 'Resultado', cmv: 'CMV', custoFixo: 'Custo fixo' };
const TOM_LABEL = { ok: 'No ritmo', warn: 'Atenção', danger: 'Fora do ritmo', neutral: 'Sem medição' };
const hojeISO = () => new Date().toISOString().slice(0, 10);
const fimDoAno = () => `${new Date().getUTCFullYear()}-12-31`;

function useLoad(path) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api(path).then(setD).catch((e) => setError(e.message)), [path]);
  useEffect(() => {
    load();
  }, [load]);
  return { d, error, reload: load };
}

// ---------- Pontos de atenção ----------
export function Atencao({ itens, vazio = 'Nada pedindo atenção agora.' }) {
  const { user } = useAuth();
  if (!itens?.length) return <p className="muted">{vazio}</p>;
  return (
    <ul className="org-atencao">
      {itens.map((a, i) => (
        <li key={i} className={`tone-${a.tom}`}>
          <span>{a.texto}</span>
          {/* Link que a pessoa não consegue abrir (ex.: Sala do Dono para quem não é dono) some; o texto fica. */}
          {a.link && podeAbrir(user, a.link) && (
            <Link to={a.link} className="btn btn-ghost btn-sm">
              Abrir
            </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

// ---------- Meta: barra de progresso contra o ritmo esperado ----------
function MetaLinha({ m, onRemove }) {
  const a = m.avaliacao;
  const medida = a.estado === 'ok';
  return (
    <li className="org-meta">
      <div className="org-meta-head">
        <strong>{m.title}</strong>
        {medida ? <Pill tone={a.tom}>{a.label}</Pill> : <Pill tone="neutral">{a.texto}</Pill>}
      </div>
      {medida && (
        <div className={`org-bar tone-${a.tom}`} role="img" aria-label={`Progresso ${pct(a.progresso)}; esperado ${pct(a.esperado)}`}>
          <span style={{ width: `${Math.min(100, Math.max(0, a.progresso * 100))}%` }} />
          <i style={{ left: `${Math.min(100, a.esperado * 100)}%` }} />
        </div>
      )}
      <small className="muted">
        {m.kind === 'indicador'
          ? `${m.kpiLabel || m.kpiId}: ${m.alvoOculto ? 'alvo visível só para quem vê os números' : `alvo ${brl(m.target)}`}${medida ? ` · atual ${brl(a.atual)}` : ''}`
          : medida
            ? `${a.feitas} de ${a.total} tarefas validadas`
            : 'Ligue tarefas do plano de ação a esta meta'}
        {' · '}
        esperado até hoje {pct(a.esperado)}
        {medida && a.origem?.rotulo ? ` · fonte: ${a.origem.rotulo}` : ''}
      </small>
      {onRemove && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onRemove}>
          Tirar meta
        </button>
      )}
    </li>
  );
}

function NovaMeta({ objetivo, indicadores, onDone, notify }) {
  const [v, setV] = useState({ title: '', kind: 'tarefas', kpi: '', target: '', baseline: '', direction: 'subir' });
  const [err, setErr] = useState('');
  const opcoes = indicadores.flatMap((a) => a.piso.map((p) => ({ value: `${a.area}:${p.id}`, label: `${a.label} · ${p.label}` })));
  const salvar = async (e) => {
    e.preventDefault();
    setErr('');
    const [kpiArea, kpiId] = v.kpi.split(':');
    try {
      await api(`/estrategia/objetivos/${objetivo.id}/metas`, { method: 'POST', body: { title: v.title, kind: v.kind, kpiArea, kpiId, target: v.target, baseline: v.baseline, direction: v.direction } });
      notify?.('Meta criada.');
      onDone();
    } catch (e2) {
      setErr(e2.message);
    }
  };
  return (
    <form className="org-form" onSubmit={salvar}>
      <input className="input" placeholder="Meta (ex.: Faturar R$ 1,2 mi no ano)" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} aria-label="Meta" />
      <Select className="input" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })} aria-label="Como medir">
        <option value="tarefas">Medir pelas tarefas ligadas</option>
        <option value="indicador">Medir por um indicador</option>
      </Select>
      {v.kind === 'indicador' && (
        <>
          <Select className="input" value={v.kpi} onChange={(e) => setV({ ...v, kpi: e.target.value })} aria-label="Indicador">
            <option value="">Escolha o indicador</option>
            {opcoes.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
          <input className="input" type="number" placeholder="Alvo" value={v.target} onChange={(e) => setV({ ...v, target: e.target.value })} aria-label="Alvo" />
          <input className="input" type="number" placeholder="Ponto de partida" value={v.baseline} onChange={(e) => setV({ ...v, baseline: e.target.value })} aria-label="Ponto de partida" />
          <Select className="input" value={v.direction} onChange={(e) => setV({ ...v, direction: e.target.value })} aria-label="Direção">
            <option value="subir">Quanto maior, melhor</option>
            <option value="descer">Quanto menor, melhor</option>
          </Select>
        </>
      )}
      <button className="btn btn-secondary btn-sm">Adicionar meta</button>
      {err && (
        <p className="form-error" role="alert">
          {err}
        </p>
      )}
    </form>
  );
}

function NovoObjetivo({ area, pais, people, onDone, notify }) {
  const [v, setV] = useState({ title: '', why: '', start: hojeISO(), end: fimDoAno(), ownerId: '', parentId: '' });
  const [err, setErr] = useState('');
  const [aberto, setAberto] = useState(false);
  if (!aberto)
    return (
      <button type="button" className="btn btn-primary btn-sm" onClick={() => setAberto(true)}>
        {area ? 'Novo objetivo da área' : 'Novo objetivo da empresa'}
      </button>
    );
  const salvar = async (e) => {
    e.preventDefault();
    setErr('');
    try {
      await api('/estrategia/objetivos', { method: 'POST', body: { ...v, area: area || null, parentId: v.parentId || null, ownerId: v.ownerId || null } });
      notify?.('Objetivo criado.');
      setAberto(false);
      onDone();
    } catch (e2) {
      setErr(e2.message);
    }
  };
  return (
    <form className="org-form org-form-col" onSubmit={salvar}>
      {area && (
        <label className="field">
          <span className="field-label">Desdobra qual objetivo da empresa?</span>
          <Select className="input" value={v.parentId} onChange={(e) => setV({ ...v, parentId: e.target.value })}>
            <option value="">Escolha</option>
            {pais.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </Select>
        </label>
      )}
      <label className="field">
        <span className="field-label">Objetivo</span>
        <input className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} />
      </label>
      <label className="field">
        <span className="field-label">Por quê</span>
        <input className="input" value={v.why} onChange={(e) => setV({ ...v, why: e.target.value })} />
      </label>
      <div className="org-form">
        <label className="field">
          <span className="field-label">Início</span>
          <input className="input" type="date" value={v.start} onChange={(e) => setV({ ...v, start: e.target.value })} />
        </label>
        <label className="field">
          <span className="field-label">Fim</span>
          <input className="input" type="date" value={v.end} onChange={(e) => setV({ ...v, end: e.target.value })} />
        </label>
        <label className="field">
          <span className="field-label">Dono do objetivo</span>
          <Select className="input" value={v.ownerId} onChange={(e) => setV({ ...v, ownerId: e.target.value })}>
            <option value="">Eu</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {err && (
        <p className="form-error" role="alert">
          {err}
        </p>
      )}
      <div className="org-form">
        <button className="btn btn-primary btn-sm">Criar objetivo</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAberto(false)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function ObjetivoCard({ ob, podeEditar, indicadores, reload, notify, filhos = [] }) {
  const remover = async (m) => {
    await api(`/estrategia/metas/${m.id}`, { method: 'DELETE' });
    notify?.('Meta removida.');
    reload();
  };
  const status = async (s) => {
    await api(`/estrategia/objetivos/${ob.id}`, { method: 'PUT', body: { status: s } });
    reload();
  };
  return (
    <article className="panel org-obj">
      <div className="panel-head">
        <div>
          <h2>{ob.title}</h2>
          <p className="muted">
            {ob.why} · {formatDate(ob.start)} a {formatDate(ob.end)}
            {ob.ownerName ? ` · ${ob.ownerName}` : ''}
            {ob.origin === 'conselho' ? ' · veio do Conselho Consultivo' : ''}
          </p>
        </div>
        {ob.status === 'concluido' ? (
          <Pill tone="ok">Concluído</Pill>
        ) : (
          podeEditar && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => status('concluido')}>
              Marcar concluído
            </button>
          )
        )}
      </div>
      {ob.metas.length ? (
        <ul className="org-metas">
          {ob.metas.map((m) => (
            <MetaLinha key={m.id} m={m} onRemove={podeEditar ? () => remover(m) : null} />
          ))}
        </ul>
      ) : (
        <p className="muted">Sem metas ainda.</p>
      )}
      {podeEditar && <NovaMeta objetivo={ob} indicadores={indicadores} onDone={reload} notify={notify} />}
      {filhos.length > 0 && (
        <div className="org-filhos">
          <span className="field-label">Desdobrado nas áreas</span>
          <ul>
            {filhos.map((f) => (
              <li key={f.id}>
                <Link to={`/app/area/${f.area}/planos`}>{f.areaLabel}</Link>: {f.title}
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

// Planejamento estratégico: sem área = objetivos da empresa; com área = objetivos da área (desdobrados).
export function Estrategia({ area = null, notify, embedded = false }) {
  const { d, error, reload } = useLoad('/estrategia');
  if (error) return <ErrorState message={error} />;
  if (!d) return <LoadingRows rows={3} />;
  const empresa = d.objetivos.filter((o) => !o.area);
  const lista = area ? d.objetivos.filter((o) => o.area === area.id) : empresa;
  const podeCriar = area ? d.areasQuePodeAgir.includes(area.id) : d.podeEmpresa;
  return (
    <>
      {!embedded && <PageHead title="Planejamento estratégico" lede="Objetivos da empresa com metas medidas por indicador com fonte ou pelas tarefas do plano. Cada área desdobra os seus." />}
      <div className="org-toolbar">
        {podeCriar && (area ? empresa.length > 0 : true) && <NovoObjetivo area={area?.id} pais={empresa} people={d.people} onDone={reload} notify={notify} />}
        {area && podeCriar && !empresa.length && <p className="muted">Para desdobrar, o dono precisa primeiro definir um objetivo da empresa.</p>}
      </div>
      {area && empresa.length > 0 && (
        <p className="muted">
          Objetivos da empresa: {empresa.map((o) => o.title).join(' · ')}
        </p>
      )}
      {lista.length === 0 ? (
        <EmptyState title="Nenhum objetivo ainda" text={area ? 'A área ainda não desdobrou objetivos da empresa.' : 'Defina os objetivos do período. Cada um com o porquê, o prazo e metas mensuráveis.'} />
      ) : (
        lista.map((ob) => (
          <ObjetivoCard
            key={ob.id}
            ob={ob}
            podeEditar={ob.area ? d.areasQuePodeAgir.includes(ob.area) : d.podeEmpresa}
            indicadores={d.indicadores}
            reload={reload}
            notify={notify}
            filhos={area ? [] : d.objetivos.filter((f) => f.parentId === ob.id)}
          />
        ))
      )}
    </>
  );
}

// ---------- Painel do dono ----------
export function PainelDono({ notify }) {
  const { d, error } = useLoad('/dono/painel');
  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />;
  if (!d) return <LoadingRows rows={5} />;
  const g = d.geral;
  const ativas = d.areas.filter((a) => a.active);
  return (
    <>
      <PageHead title="Sala do Dono" lede="A empresa inteira num lugar: diagnóstico, estratégia, resultados das áreas e o que pede a sua atenção.">
        <Link to="/app/penn-ia" className="btn btn-primary">
          Conversar com o PENN
        </Link>
      </PageHead>

      <section className="panel">
        <div className="panel-head">
          <h2>Diagnóstico geral</h2>
          <small className="muted">Período {g.financeiro.periodo}</small>
        </div>
        <div className="rkpis">
          {g.financeiro.kpis ? (
            Object.entries(g.financeiro.kpis)
              .slice(0, 4)
              .map(([k, v]) => (
                <div key={k} className="rkpi">
                  <span>{KPI_LABEL[k] || k}</span>
                  <b>{brl(v.valor)}</b>
                  <small>{v.formula}</small>
                </div>
              ))
          ) : (
            <div className="rkpi tone-none">
              <span>Financeiro do mês</span>
              <b>—</b>
              <small>{g.financeiro.aviso}</small>
            </div>
          )}
          <div className="rkpi">
            <span>Tarefas em aberto</span>
            <b>{g.tarefasAbertas}</b>
            <small>Fonte: plano de ação</small>
          </div>
          <div className={`rkpi ${g.tarefasAtrasadas ? 'tone-danger' : ''}`}>
            <span>Atrasadas</span>
            <b>{g.tarefasAtrasadas}</b>
            <small>Fonte: plano de ação</small>
          </div>
          <div className="rkpi">
            <span>Processos aprovados</span>
            <b>{g.processosAprovados}</b>
            <small>{g.processosEmCuradoria ? `${g.processosEmCuradoria} em curadoria` : 'Fonte: processos'}</small>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Pontos de atenção</h2>
        </div>
        <Atencao itens={d.atencao} />
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Objetivos da empresa</h2>
          <Link to="/app/sala/estrategia" className="btn btn-ghost btn-sm">
            Planejamento estratégico
          </Link>
        </div>
        {d.objetivos.length ? (
          <ul className="org-metas">
            {d.objetivos.map((ob) => (
              <li key={ob.id} className="org-meta">
                <div className="org-meta-head">
                  <strong>{ob.title}</strong>
                  <small className="muted">até {formatDate(ob.end)}</small>
                </div>
                {ob.metas.length ? (
                  <ul className="org-metas">
                    {ob.metas.map((m) => (
                      <MetaLinha key={m.id} m={m} />
                    ))}
                  </ul>
                ) : (
                  <small className="muted">Sem metas ainda.</small>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">
            Nenhum objetivo definido. <Link to="/app/sala/estrategia">Defina os objetivos do período</Link>.
          </p>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Áreas</h2>
          <Link to="/app/sala/departamentos" className="btn btn-ghost btn-sm">
            Configurar departamentos
          </Link>
        </div>
        <div className="org-table-wrap">
          <table className="org-table">
            <thead>
              <tr>
                <th>Área</th>
                <th>Situação</th>
                <th>Responsável</th>
                <th>Tarefas abertas</th>
                <th>Atrasadas</th>
                <th>Metas em risco</th>
                <th>Processos</th>
                <th>Indicadores</th>
              </tr>
            </thead>
            <tbody>
              {ativas.map((a) => (
                <tr key={a.id}>
                  <td>
                    <Link to={`/app/area/${a.id}/bi`}>{a.label}</Link>
                  </td>
                  <td>
                    <Pill tone={a.tom}>{a.situacao || TOM_LABEL[a.tom]}</Pill>
                  </td>
                  <td>{a.responsavel || <span className="muted">Sem responsável</span>}</td>
                  <td>{a.tarefas.abertas}</td>
                  <td>{a.tarefas.atrasadas}</td>
                  <td>
                    {a.metas.emRisco} de {a.metas.total}
                  </td>
                  <td>{a.processos}</td>
                  <td className="muted">{a.fonte}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">Situação: vermelho com tarefa atrasada ou meta mais de 10 pontos atrás do ritmo; âmbar até 10 pontos; verde no ritmo. Sem meta medida nem tarefa, a área fica sem medição.</p>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Conselhos</h2>
        </div>
        <ul className="area-grid">
          <li>
            <Link to="/app/conselho" className="area-card">
              <strong>Conselho Fiscal</strong>
              <span className="muted">No início do mês, o mês anterior fechado: resultados, desvios contra as metas, alertas e decisões que viram tarefa.</span>
            </Link>
          </li>
          <li>
            <Link to="/app/conselho-menor" className="area-card">
              <strong>Conselho Consultivo Menor</strong>
              <span className="muted">Mensal, tático, com a análise SWOT atualizada; as decisões viram tarefas.</span>
            </Link>
          </li>
          <li>
            <Link to="/app/conselho-consultivo" className="area-card">
              <strong>Conselho Consultivo Maior</strong>
              <span className="muted">Trimestral, estratégico, com a análise PESTAL; decisões viram tarefas e objetivos do planejamento.</span>
            </Link>
          </li>
        </ul>
      </section>
    </>
  );
}

// ---------- Departamentos ----------
export function Departamentos({ notify }) {
  const { d, error, reload } = useLoad('/departamentos');
  const [busy, setBusy] = useState('');
  if (error) return <ErrorState message={error} />;
  if (!d) return <LoadingRows rows={4} />;
  const salvar = async (id, body) => {
    setBusy(id);
    try {
      await api(`/departamentos/${id}`, { method: 'PUT', body });
      notify?.('Departamento atualizado.');
      await reload();
    } catch (e) {
      notify?.(e.message, 'error');
    } finally {
      setBusy('');
    }
  };
  return (
    <>
      <PageHead title="Departamentos" lede="Ative as áreas que a empresa usa e nomeie quem responde por cada uma. O responsável age na área e vê os indicadores das áreas que a afetam; área desativada some para a equipe." />
      <section className="panel">
        <div className="org-table-wrap">
          <table className="org-table">
            <thead>
              <tr>
                <th>Departamento</th>
                <th>Ativo</th>
                <th>Responsável</th>
                <th>Colaboradores</th>
              </tr>
            </thead>
            <tbody>
              {d.departamentos.map((a) => (
                <tr key={a.id}>
                  <td>
                    <strong>{a.label}</strong>
                    {!a.contratada && <small className="muted"> · fora do plano</small>}
                  </td>
                  <td>
                    <label className="check-line">
                      <input type="checkbox" checked={a.active} disabled={busy === a.id} onChange={(e) => salvar(a.id, { active: e.target.checked })} />
                      {a.active ? 'Ativo' : 'Desativado'}
                    </label>
                  </td>
                  <td>
                    <Select className="input" value={a.responsavelId || ''} disabled={busy === a.id} onChange={(e) => salvar(a.id, { responsavelId: Number(e.target.value) || null })} aria-label={`Responsável por ${a.label}`}>
                      <option value="">Sem responsável</option>
                      {d.people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.jobTitle ? ` · ${p.jobTitle}` : ''}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td>{a.colaboradores}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted">
          Quem trabalha em cada área e as responsabilidades de cada pessoa ficam em <Link to="/app/equipe">Empresa → Equipe</Link>. Quem executa, decide e aprova cada processo fica na aba Processos de cada área.
        </p>
      </section>
    </>
  );
}

// ---------- Processos da área (RACI) ----------
const processoVazio = () => ({ title: '', trigger: '', stepsText: '', executorIds: [], decisorId: '', ownerApproval: false });

function ProcessoForm({ area, inicial, people, onDone, onCancel, notify }) {
  const [v, setV] = useState(inicial ? { ...inicial, stepsText: (inicial.steps || []).join('\n'), decisorId: inicial.decisorId || '' } : processoVazio());
  const [err, setErr] = useState('');
  const toggle = (id) => setV((x) => ({ ...x, executorIds: x.executorIds.includes(id) ? x.executorIds.filter((y) => y !== id) : [...x.executorIds, id] }));
  const salvar = async (e) => {
    e.preventDefault();
    setErr('');
    const body = { title: v.title, trigger: v.trigger, steps: v.stepsText.split('\n'), executorIds: v.executorIds, decisorId: v.decisorId, ownerApproval: v.ownerApproval };
    try {
      if (inicial?.id) await api(`/areas/${area.id}/processos/${inicial.id}`, { method: 'PUT', body });
      else await api(`/areas/${area.id}/processos`, { method: 'POST', body });
      notify?.('Processo salvo.');
      onDone();
    } catch (e2) {
      setErr(e2.message);
    }
  };
  return (
    <form className="panel org-form-col" onSubmit={salvar}>
      <label className="field">
        <span className="field-label">Processo</span>
        <input className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="Ex.: Fechamento do caixa" />
      </label>
      <label className="field">
        <span className="field-label">Quando começa (gatilho)</span>
        <input className="input" value={v.trigger} onChange={(e) => setV({ ...v, trigger: e.target.value })} placeholder="Ex.: Todo dia útil às 18h" />
      </label>
      <label className="field">
        <span className="field-label">Etapas (uma por linha)</span>
        <textarea className="input" rows={4} value={v.stepsText} onChange={(e) => setV({ ...v, stepsText: e.target.value })} />
      </label>
      <fieldset className="field">
        <legend className="field-label">Quem executa</legend>
        <div className="org-chips">
          {people.map((p) => (
            <label key={p.id} className="check-line">
              <input type="checkbox" checked={v.executorIds.includes(p.id)} onChange={() => toggle(p.id)} />
              {p.name}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="field">
        <span className="field-label">Quem decide (valida as tarefas do processo)</span>
        <Select className="input" value={v.decisorId} onChange={(e) => setV({ ...v, decisorId: Number(e.target.value) || '' })}>
          <option value="">Escolha</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </label>
      <label className="check-line">
        <input type="checkbox" checked={v.ownerApproval} onChange={(e) => setV({ ...v, ownerApproval: e.target.checked })} />
        Depende da aprovação do dono (só o dono aprova e valida as tarefas deste processo)
      </label>
      {err && (
        <p className="form-error" role="alert">
          {err}
        </p>
      )}
      <div className="org-form">
        <button className="btn btn-primary btn-sm">Salvar processo</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

export function ProcessosArea({ area, notify }) {
  const { d, error, reload } = useLoad(`/areas/${area.id}/processos`);
  const [edit, setEdit] = useState(null);
  if (error) return <ErrorState message={error} />;
  if (!d) return <LoadingRows rows={3} />;
  if (edit) return <ProcessoForm area={area} inicial={edit === 'novo' ? null : edit} people={d.people} notify={notify} onCancel={() => setEdit(null)} onDone={() => (setEdit(null), reload())} />;
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Processos de {area.label}</h2>
        {d.podeEditar && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdit('novo')}>
            Novo processo
          </button>
        )}
      </div>
      <p className="muted">Cada processo diz quem executa, quem decide e se depende do dono. O sistema obriga: tarefa ligada ao processo só tem executor da lista, e só o decisor (ou o dono, quando exigido) aprova e valida.</p>
      {d.processos.length === 0 ? (
        <EmptyState title="Nenhum processo da área ainda" text="Documente o jeito de fazer da área. O Especialista em Processos ajuda a escrever." />
      ) : (
        <div className="org-table-wrap">
          <table className="org-table">
            <thead>
              <tr>
                <th>Processo</th>
                <th>Executa</th>
                <th>Decide</th>
                <th>Aprovação do dono</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {d.processos.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.title}</strong>
                    {p.trigger && <small className="muted"> · {p.trigger}</small>}
                  </td>
                  <td>{p.executores.join(', ') || '—'}</td>
                  <td>{p.decisor || '—'}</td>
                  <td>{p.ownerApproval ? <Pill tone="warn">Exige</Pill> : <span className="muted">Não</span>}</td>
                  <td>
                    {d.podeEditar && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEdit(p)}>
                        Editar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------- Pontos de atenção da área (aba BI) ----------
export function AtencaoArea({ area }) {
  const { d, error } = useLoad(`/areas/${area.id}/atencao`);
  if (error || !d) return null;
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Pontos de atenção</h2>
      </div>
      <Atencao itens={d.atencao} />
    </section>
  );
}

// ---------- O que você precisa fazer hoje ----------
export function Hoje() {
  const { d, error } = useLoad('/hoje');
  if (error) return null;
  if (!d) return <LoadingRows rows={2} />;
  const tarefa = (t) => (
    <li key={t.id}>
      <Link to="/app/todo">{t.what}</Link>
      <small className="muted">{t.diasAtraso ? ` · ${t.diasAtraso} dia(s) atrasada` : ` · vence ${formatDate(t.dueDate)}`}</small>
    </li>
  );
  const nada = !d.atrasadas.length && !d.deHoje.length && !d.proximas.length && !d.atencao.length;
  return (
    <section className="panel org-hoje">
      <div className="panel-head">
        <h2>O que você precisa fazer hoje</h2>
      </div>
      {nada ? (
        <p className="muted">Nada atrasado nem vencendo hoje. Bom momento para olhar as metas e os processos.</p>
      ) : (
        <div className="org-hoje-grid">
          {d.proximas.length > 0 && (
            <div>
              <span className="field-label">Próximas ações</span>
              <ol className="org-proximas">
                {d.proximas.map((p, i) => (
                  <li key={i}>
                    <Link to={p.link}>{p.texto}</Link>
                  </li>
                ))}
              </ol>
            </div>
          )}
          {(d.atrasadas.length > 0 || d.deHoje.length > 0) && (
            <div>
              <span className="field-label">Minhas tarefas</span>
              <ul className="org-lista">
                {d.atrasadas.map(tarefa)}
                {d.deHoje.map(tarefa)}
              </ul>
            </div>
          )}
          {d.atencao.length > 0 && (
            <div>
              <span className="field-label">Pontos de atenção</span>
              <Atencao itens={d.atencao.slice(0, 5)} />
            </div>
          )}
          {d.emAndamento.length > 0 && (
            <div>
              <span className="field-label">Em andamento nas minhas áreas</span>
              <ul className="org-lista">
                {d.emAndamento.map((a) => (
                  <li key={a.area}>
                    <Link to={`/app/area/${a.area}/acoes`}>{a.label}</Link>
                    <small className="muted"> · {a.n} tarefa(s)</small>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
