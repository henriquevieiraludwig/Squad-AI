// Três conselhos (Governança):
// - Fiscal: mês fechado, números com origem, consolidação (comparação, desvios contra as metas, alertas);
// - Consultivo Menor: mensal, análise SWOT obrigatória para fechar a ata;
// - Consultivo Maior: trimestral, análise PESTAL obrigatória (SWOT opcional).
// Decisões viram tarefas (RN-06); nos Consultivos, as marcadas viram objetivos da empresa. Recomendações da IA nascem
// rascunho: só o dono aceita (vira decisão na ata) ou recusa com motivo. O dono também pode levar a recomendação
// para o plano de ação: vira rascunho de ação na fila do Planejamento e só vale quando ele aprovar lá.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { EmptyState, ErrorState, LoadingRows, PageHead, formatDate } from '../common.jsx';
import { Pill } from './ui.jsx';
import { SWOT, PESTEL, tipoConselho, mesEmBrasilia, mesFechadoEmBrasilia, diaEmBrasilia, levadaAtiva } from '../../../../domain/conselho.js';
import Select from '../../../components/Select.jsx';
import { can } from '../../../auth.jsx';

const TIPO = {
  fiscal: { label: 'Conselho Fiscal', aba: 'Conselho Fiscal', to: '/app/conselho', periodo: 'mes', lede: 'No início de cada mês, o fechamento do mês anterior: resultados com origem, desvios contra as metas, alertas e as decisões, que viram tarefas com responsável.', vazio: 'O Conselho do mês que acabou abre sozinho no início do mês. Você também pode abrir um mês fechado aqui. Os números vêm das cargas aprovadas na Fundação.' },
  consultivo_menor: { label: 'Conselho Consultivo Menor', aba: 'Consultivo Menor', to: '/app/conselho-menor', periodo: 'mes', lede: 'Todo mês, o acompanhamento tático de curto prazo com a análise SWOT atualizada. A ata só fecha com a SWOT completa.', vazio: 'O Consultivo Menor do mês abre sozinho no início do mês. Registre a SWOT, a discussão e as decisões.' },
  consultivo_maior: { label: 'Conselho Consultivo Maior', aba: 'Consultivo Maior', to: '/app/conselho-consultivo', periodo: 'trimestre', lede: 'A cada trimestre, a visão estratégica e macroambiental com a análise PESTAL atualizada. A ata só fecha com a PESTAL completa; decisões podem virar objetivos da empresa.', vazio: 'O Consultivo Maior do trimestre abre sozinho no início do trimestre. Registre a PESTAL, a discussão e as decisões.' },
};

const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (n) => `${n > 0 ? '+' : ''}${Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const KPI_LABEL = { faturamento: 'Faturamento', margemContribuicao: 'Margem de contribuição', pontoEquilibrio: 'Ponto de equilíbrio', resultado: 'Resultado', cmv: 'CMV', custoFixo: 'Custo fixo' };
// Mês corrente e mês fechado no fuso de Brasília (mesmo helper do servidor e da demonstração).
const mesDeHoje = () => mesEmBrasilia();
const mesAnterior = () => mesFechadoEmBrasilia();
const diaHoje = () => diaEmBrasilia();
const trimestreDe = (mes) => ({ ano: Number(mes.slice(0, 4)), t: Math.floor((Number(mes.slice(5, 7)) - 1) / 3) + 1 });
const mesDoTrimestre = ({ ano, t }) => `${ano}-${String((t - 1) * 3 + 1).padStart(2, '0')}`;
const SELO_IA = 'Rascunho da IA · aguarda sua aprovação';
const novaDecisao = () => ({ what: '', why: '', responsibleId: '', dueDate: '', level: 'importante', where: '', how: '', howMuch: '', virarObjetivo: false });

function Analise({ kind, value, onChange, fechada }) {
  const bloco = (titulo, chave, campos, nota) => (
    <section className="panel">
      <div className="panel-head">
        <h2>{titulo}</h2>
        {nota && <span className="muted">{nota}</span>}
      </div>
      <div className="pswot">
        {campos.map(([k, label]) => (
          <label key={k} className="field">
            <span className="field-label">{label}</span>
            {fechada ? (
              <p className="pswot-text">{value?.[chave]?.[k] || '—'}</p>
            ) : (
              <textarea className="input" rows={3} value={value?.[chave]?.[k] || ''} onChange={(e) => onChange({ ...value, [chave]: { ...(value?.[chave] || {}), [k]: e.target.value } })} />
            )}
          </label>
        ))}
      </div>
    </section>
  );
  if (kind === 'consultivo_menor') return bloco('Análise SWOT', 'swot', SWOT, 'Obrigatória para fechar a ata. Se um item não se aplica, escreva "não se aplica".');
  return (
    <>
      {bloco('Análise PESTAL', 'pestel', PESTEL, 'Obrigatória para fechar a ata. Se um item não se aplica, escreva "não se aplica".')}
      {bloco('Análise SWOT', 'swot', SWOT, 'Opcional no Consultivo Maior.')}
    </>
  );
}

const TOM_DESVIO = { ok: 'No alvo', warn: 'Até 10% fora', danger: 'Mais de 10% fora' };

function Consolidacao({ numbers, levados = {}, podeLevar = false, people = [], busy = false, onLevar }) {
  const [levando, setLevando] = useState(null);
  const con = numbers?.consolidacao;
  if (!numbers || numbers.status !== 'ok' || con?.status !== 'ok') return null;
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>Resultados de {con.mes} contra o mês anterior</h2>
        </div>
        <div className="ptable-wrap">
          <table className="ptable">
            <thead>
              <tr>
                <th>Indicador</th>
                <th>{con.mes}</th>
                <th>Mês anterior</th>
                <th>Variação</th>
              </tr>
            </thead>
            <tbody>
              {con.resultados.map((r) => (
                <tr key={r.id}>
                  <td>{r.label}</td>
                  <td>{brl(r.valor)}</td>
                  <td>{r.anterior === null ? '—' : `${brl(r.anterior)} (${r.mesAnterior})`}</td>
                  <td>{r.variacao === null ? '—' : <Pill tone={r.piorou ? (Math.abs(r.variacao) > 10 ? 'danger' : 'warn') : 'ok'}>{pct(r.variacao)}</Pill>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Desvios contra as metas</h2>
          <Link to="/app/sala/estrategia" className="btn btn-ghost btn-sm">
            Ver as metas
          </Link>
        </div>
        {con.desvios.length === 0 ? (
          <p className="muted">Nenhuma meta do Financeiro medida por indicador. Cadastre metas na Estratégia para o Conselho comparar.</p>
        ) : (
          <ul className="pkpis">
            {con.desvios.map((d) => (
              <li key={d.metaId} className={`tone-${d.tom}`}>
                <span>{d.titulo}</span>
                <strong>{brl(d.valor)}</strong>
                <small className="muted">
                  Alvo {brl(d.alvo)} · {TOM_DESVIO[d.tom]}
                </small>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Alertas</h2>
        </div>
        {con.alertas.length === 0 ? (
          <p className="muted">Nenhum alerta no mês.</p>
        ) : (
          <ul className="pconselho-alertas">
            {con.alertas.map((a, i) => {
              const apontamento = a.chave && a.tom !== 'neutral';
              const marca = apontamento ? levados[a.chave] : null;
              return (
                <li key={a.chave || i} className={`palert palert-${a.tom === 'danger' ? 'danger' : a.tom === 'warn' ? 'warn' : 'info'}`}>
                  <div className="papont">
                    <span>{a.texto}</span>
                    {marca && <MarcaLevada marca={marca} />}
                    {apontamento && podeLevar && !levadaAtiva(marca) && levando !== a.chave && (
                      <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setLevando(a.chave)}>
                        Levar para o plano
                      </button>
                    )}
                  </div>
                  {levando === a.chave && <LevarAoPlano inicial={{ what: '', why: a.texto }} porqueFixo people={people} busy={busy} onCancelar={() => setLevando(null)} onLevar={(corpo) => onLevar(a.chave, corpo).then((e) => (e ? e : (setLevando(null), null)))} />}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}

const RASCUNHOS = '/app/planejamento/rascunhos';

// Estado de um item levado ao plano, lido da fila: aguardando, aprovado (com a tarefa) ou recusado (com o motivo).
function MarcaLevada({ marca }) {
  const e = marca?.estado || {};
  const texto = e.status === 'aprovado' ? `Aprovada na fila · virou tarefa${e.tarefa ? ` nº ${e.tarefa}` : ''}.` : e.status === 'recusado' ? `Recusada na fila: ${e.motivo || 'sem motivo'}. Pode ser levada de novo.` : 'No plano como rascunho · aguarda sua aprovação.';
  return (
    <span className="muted">
      {texto} {e.status !== 'aprovado' && e.status !== 'recusado' && <Link to={RASCUNHOS}>Ver na fila</Link>}
    </span>
  );
}

// 5W2H que o dono completa para o item virar ação no plano (rascunho). Recomendação: o quê e o porquê vêm dela.
// Apontamento: o porquê é o alerta do sistema (não muda) e o quê é do dono. O que o dono escreve é texto dele.
// onLevar(corpo) devolve a mensagem de erro (ou null): o erro aparece aqui, junto do formulário.
function LevarAoPlano({ inicial, porqueFixo = false, people, busy, onLevar, onCancelar }) {
  const [f, setF] = useState({ what: inicial.what || '', why: inicial.why || '', where: '', how: '', howMuch: '', dueDate: '', responsibleId: '', level: 'importante', objectiveId: '', goalId: '' });
  const [objetivos, setObjetivos] = useState(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    api('/estrategia')
      .then((r) => setObjetivos((r.objetivos || []).filter((o) => o.status === 'ativo')))
      .catch(() => setObjetivos([]));
  }, []);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const obj = (objetivos || []).find((o) => o.id === Number(f.objectiveId));
  const metas = obj?.metas || [];
  const completo = f.what.trim() && f.why.trim() && f.where.trim() && f.how.trim() && f.dueDate && f.responsibleId;
  const enviar = async () => {
    setErro('');
    const e = await onLevar({ ...f, responsibleId: Number(f.responsibleId), objectiveId: Number(f.objectiveId) || null, goalId: Number(f.goalId) || null });
    if (e) setErro(e);
  };
  return (
    <fieldset className="pdecisao plevar">
      <legend>Levar para o plano · 5W2H</legend>
      <label className="field">
        <span className="field-label">O que fazer</span>
        <input className="input" value={f.what} onChange={(e) => set({ what: e.target.value })} />
      </label>
      <label className="field">
        <span className="field-label">Por quê{porqueFixo ? ' (do alerta)' : ''}</span>
        <input className="input" value={f.why} readOnly={porqueFixo} onChange={(e) => set({ why: e.target.value })} />
      </label>
      <label className="field">
        <span className="field-label">Onde</span>
        <input className="input" value={f.where} onChange={(e) => set({ where: e.target.value })} />
      </label>
      <label className="field">
        <span className="field-label">Como</span>
        <input className="input" value={f.how} onChange={(e) => set({ how: e.target.value })} />
      </label>
      <label className="field">
        <span className="field-label">Quanto (opcional)</span>
        <input className="input" value={f.howMuch} onChange={(e) => set({ howMuch: e.target.value })} />
      </label>
      <label className="field">
        <span className="field-label">Prazo{obj?.end ? ` (até ${obj.end})` : ''}</span>
        <input className="input" type="date" min={diaHoje()} max={obj?.end || undefined} value={f.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
      </label>
      <label className="field">
        <span className="field-label">Responsável</span>
        <Select className="input" value={f.responsibleId} onChange={(e) => set({ responsibleId: e.target.value })}>
          <option value="">Escolha</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </label>
      <label className="field">
        <span className="field-label">Nível</span>
        <Select className="input" value={f.level} onChange={(e) => set({ level: e.target.value })}>
          <option value="critico">Crítico</option>
          <option value="importante">Importante</option>
          <option value="rotina">Rotina</option>
        </Select>
      </label>
      <label className="field">
        <span className="field-label">Objetivo (opcional)</span>
        <Select className="input" value={f.objectiveId} disabled={!objetivos} onChange={(e) => set({ objectiveId: e.target.value, goalId: '' })}>
          <option value="">{objetivos ? 'Sem vínculo' : 'Carregando…'}</option>
          {(objetivos || []).map((o) => (
            <option key={o.id} value={o.id}>
              {o.areaLabel ? `${o.areaLabel}: ` : ''}
              {o.title}
            </option>
          ))}
        </Select>
      </label>
      {metas.length > 0 && (
        <label className="field">
          <span className="field-label">Meta (opcional)</span>
          <Select className="input" value={f.goalId} onChange={(e) => set({ goalId: e.target.value })}>
            <option value="">Sem meta</option>
            {metas.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </Select>
        </label>
      )}
      <p className="muted">Vai para a fila do Planejamento como rascunho. A tarefa só nasce quando você aprovar lá.</p>
      {erro && (
        <p className="form-error" role="alert">
          {erro}
        </p>
      )}
      <div className="pdados-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancelar}>
          Cancelar
        </button>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || !completo} onClick={enviar}>
          Levar para o plano
        </button>
      </div>
    </fieldset>
  );
}

function Recomendacoes({ c, dono, podeLevar, people, fechada, busy, onPedir, onDecidir, onLevar }) {
  const [levando, setLevando] = useState(null);
  const [recusando, setRecusando] = useState(null);
  const [motivo, setMotivo] = useState('');
  const lista = c.recommendations || [];
  // Fiscal sem acesso ao financeiro (a matriz da EC11 vale também para o dono): nada a pedir nem decidir às cegas.
  const semNumeros = c.kind === 'fiscal' && c.numbers?.status === 'sem_acesso';
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Recomendações da IA</h2>
        {dono && !fechada && !semNumeros && (
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={onPedir}>
            {lista.some((r) => r.status === 'rascunho' && !r.levadaAoPlano) ? 'Pedir de novo ao PENN' : 'Pedir recomendações ao PENN'}
          </button>
        )}
      </div>
      {dono && semNumeros && <p className="muted">As recomendações do Fiscal têm números do financeiro, e o seu perfil não tem acesso ao financeiro (a EC11 define isso). Peça à EC11 para liberar.</p>}
      {lista.length === 0 ? (
        <p className="muted">
          {fechada ? 'Nenhuma recomendação da IA neste conselho.' : c.kind === 'fiscal' ? 'O PENN lê os resultados, os desvios e os alertas do mês e propõe recomendações. Elas chegam como rascunho para o dono decidir.' : 'O PENN lê a análise e a discussão e propõe recomendações. Elas chegam como rascunho para o dono decidir.'}
        </p>
      ) : (
        <ul className="plist">
          {lista.map((r) => (
            <li key={r.id} className="prow pconselho-rec">
              <div>
                <strong>{r.texto}</strong>
                <span className="muted">{r.porque}</span>
                {r.status === 'recusada' && <span className="muted">Recusada: {r.motivo}</span>}
                {r.levadaAoPlano && <MarcaLevada marca={r.levadaAoPlano} />}
                {levando === r.id && <LevarAoPlano inicial={{ what: r.texto, why: r.porque }} people={people} busy={busy} onCancelar={() => setLevando(null)} onLevar={(corpo) => onLevar(r.id, corpo).then((e) => (e ? e : (setLevando(null), null)))} />}
                {recusando === r.id && (
                  <label className="field">
                    <span className="field-label">Por que recusar?</span>
                    <input className="input" value={motivo} onChange={(e) => setMotivo(e.target.value)} autoFocus />
                  </label>
                )}
              </div>
              {levadaAtiva(r.levadaAoPlano) ? <Pill tone="neutral">Levada para o plano</Pill> : r.status === 'rascunho' ? <Pill tone="gold">{SELO_IA}</Pill> : <Pill tone={r.status === 'aceita' ? 'ok' : 'neutral'}>{r.status === 'aceita' ? 'Aceita pelo dono · virou decisão' : 'Recusada pelo dono'}</Pill>}
              {dono && !fechada && r.status === 'rascunho' && !levadaAtiva(r.levadaAoPlano) && levando !== r.id && (
                <div className="pdados-actions">
                  {recusando === r.id ? (
                    <>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => (setRecusando(null), setMotivo(''))}>
                        Cancelar
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" disabled={busy || !motivo.trim()} onClick={() => onDecidir(r.id, false, motivo).then((ok) => ok && (setRecusando(null), setMotivo('')))}>
                        Recusar
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => (setRecusando(r.id), setMotivo(''))}>
                        Recusar
                      </button>
                      <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => onDecidir(r.id, true)}>
                        Aceitar
                      </button>
                    </>
                  )}
                </div>
              )}
              {podeLevar && r.status === 'rascunho' && !levadaAtiva(r.levadaAoPlano) && levando !== r.id && recusando !== r.id && (
                <div className="pdados-actions">
                  <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => (setLevando(r.id), setRecusando(null))}>
                    Levar para o plano
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {!dono && lista.some((r) => r.status === 'rascunho') && <p className="muted">Só o dono aceita ou recusa as recomendações da IA.</p>}
    </section>
  );
}

function Numeros({ numbers }) {
  if (!numbers || numbers.status !== 'ok') {
    return (
      <p className="muted">
        {numbers?.avisos?.[0] || 'Sem números do mês.'} <Link to="/app/fundacao">Ver a Fundação</Link>
      </p>
    );
  }
  const c = numbers.origem?.cargas?.[0];
  return (
    <>
      <ul className="pkpis fin-kpis">
        {Object.entries(numbers.kpis).map(([k, v]) => (
          <li key={k}>
            <span>{KPI_LABEL[k] || k}</span>
            <strong>{brl(v.valor)}</strong>
            <small className="fin-formula">{v.formula}</small>
          </li>
        ))}
      </ul>
      <p className="muted">
        Dado importado · {c?.arquivo} · período {numbers.periodo}
      </p>
    </>
  );
}

function Editor({ id, people, notify, onBack, kind, user }) {
  const tipo = TIPO[kind];
  const dono = user?.role === 'owner';
  const podeLevar = dono && can(user, 'planejamento');
  const [c, setC] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ata, setAta] = useState('');

  const load = useCallback(async () => {
    const r = await api(`/councils/${id}`);
    setC({ ...r.council, participantsText: r.council.participants.join(', '), decisions: r.council.decisions.length ? r.council.decisions : [novaDecisao()] });
    if (r.council.status === 'fechada') setAta((await api(`/councils/${id}/minutes`)).text);
  }, [id]);
  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [load]);

  if (!c) return err ? <ErrorState message={err} /> : <LoadingRows rows={4} />;
  const fechada = c.status === 'fechada';
  const setDec = (i, patch) => setC((x) => ({ ...x, decisions: x.decisions.map((d, j) => (j === i ? { ...d, ...patch } : d)) }));
  const body = () => ({ participants: c.participantsText.split(',').map((s) => s.trim()).filter(Boolean), agenda: c.agenda, notes: c.notes, decisions: c.decisions, analysis: c.analysis });
  const salvar = async () => api(`/councils/${id}`, { method: 'PUT', body: body() });
  const run = async (fn, ok) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
      if (ok) notify?.(ok);
      await load();
      return true;
    } catch (e) {
      setErr(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  // Salva o rascunho antes, para a decisão da IA não apagar o que a pessoa escreveu.
  const pedir = () =>
    run(async () => {
      await salvar();
      const r = await api(`/councils/${id}/recommendations`, { method: 'POST' });
      if (r.barradas) notify?.(`${r.barradas} recomendação(ões) descartada(s): traziam número sem origem nos dados (RN-01).`);
    }, 'Recomendações recebidas como rascunho.');
  const decidir = (rid, aceitar, motivo = '') =>
    run(async () => {
      await salvar();
      await api(`/councils/${id}/recommendations/${rid}/decide`, { method: 'POST', body: { aceitar, motivo } });
    }, aceitar ? 'Recomendação aceita: entrou nas decisões. Complete responsável e prazo.' : 'Recomendação recusada.');

  // Levar para o plano: o erro volta para o formulário (aparece junto dele), não no topo da página.
  const levarPara = async (url, corpo) => {
    setBusy(true);
    try {
      if (!fechada) await salvar();
      await api(url, { method: 'POST', body: corpo });
      notify?.('No plano como rascunho. Aprove na fila do Planejamento para virar tarefa.');
      await load();
      return null;
    } catch (e) {
      return e.message;
    } finally {
      setBusy(false);
    }
  };
  const levar = (rid, corpo) => levarPara(`/councils/${id}/recommendations/${rid}/levar-ao-plano`, corpo);
  const levarApontamento = (chave, corpo) => levarPara(`/councils/${id}/apontamentos/levar-ao-plano`, { ...corpo, chave });

  return (
    <>
      <PageHead back={{ onClick: onBack, to: tipo.to, label: tipo.label }} title={`${tipo.label} · ${c.periodLabel || c.month}`} lede={fechada ? `Ata fechada em ${formatDate(c.closedAt)}. As decisões viraram tarefas.` : kind !== 'fiscal' ? 'Registre a análise, a discussão e as decisões. Cada decisão vira tarefa; marque as que viram objetivo da empresa.' : 'Revise os números do mês fechado, registre a discussão e as decisões. Cada decisão vira tarefa com responsável e prazo.'}>
        <Pill tone={fechada ? 'ok' : 'warn'}>{fechada ? 'Ata fechada' : 'Em andamento'}</Pill>
      </PageHead>
      {err && (
        <p className="form-error" role="alert">
          {err}
        </p>
      )}
      {kind !== 'fiscal' ? (
        <Analise kind={kind} value={c.analysis} fechada={fechada} onChange={(analysis) => setC({ ...c, analysis })} />
      ) : (
        <>
          <section className="panel">
            <div className="panel-head">
              <h2>Números de {c.month}</h2>
            </div>
            <Numeros numbers={c.numbers} />
          </section>
          <Consolidacao numbers={c.numbers} levados={c.apontamentosLevados || {}} podeLevar={podeLevar} people={people} busy={busy} onLevar={levarApontamento} />
        </>
      )}
      <Recomendacoes c={c} dono={dono} podeLevar={podeLevar} people={people} fechada={fechada} busy={busy} onPedir={pedir} onDecidir={decidir} onLevar={levar} />

      {fechada ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Ata</h2>
            <Link to="/app/plano" className="btn btn-secondary btn-sm">
              Ver as tarefas
            </Link>
          </div>
          <pre className="pata">{ata}</pre>
        </section>
      ) : (
        <>
          <section className="panel pconselho-form">
            <label className="field">
              <span className="field-label">Participantes (separe por vírgula)</span>
              <input className="input" value={c.participantsText} onChange={(e) => setC({ ...c, participantsText: e.target.value })} />
            </label>
            <label className="field">
              <span className="field-label">Pauta</span>
              <textarea className="input" rows={2} value={c.agenda} onChange={(e) => setC({ ...c, agenda: e.target.value })} />
            </label>
            <label className="field">
              <span className="field-label">Discussão</span>
              <textarea className="input" rows={4} value={c.notes} onChange={(e) => setC({ ...c, notes: e.target.value })} />
            </label>
          </section>
          <section className="panel">
            <div className="panel-head">
              <h2>Decisões</h2>
            </div>
            {c.decisions.map((d, i) => (
              <fieldset key={i} className="pdecisao">
                <legend>Decisão {i + 1}</legend>
                <label className="field">
                  <span className="field-label">O que fazer</span>
                  <input className="input" value={d.what} onChange={(e) => setDec(i, { what: e.target.value })} />
                </label>
                <label className="field">
                  <span className="field-label">Por quê</span>
                  <input className="input" value={d.why} onChange={(e) => setDec(i, { why: e.target.value })} />
                </label>
                <label className="field">
                  <span className="field-label">Responsável</span>
                  <Select className="input" value={d.responsibleId || ''} onChange={(e) => setDec(i, { responsibleId: Number(e.target.value) || '' })}>
                    <option value="">Escolha</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="field">
                  <span className="field-label">Prazo</span>
                  <input className="input" type="date" value={d.dueDate || ''} onChange={(e) => setDec(i, { dueDate: e.target.value })} />
                </label>
                <label className="field">
                  <span className="field-label">Nível</span>
                  <Select className="input" value={d.level} onChange={(e) => setDec(i, { level: e.target.value })}>
                    <option value="critico">Crítico</option>
                    <option value="importante">Importante</option>
                    <option value="rotina">Rotina</option>
                  </Select>
                </label>
                <label className="field">
                  <span className="field-label">Como (opcional)</span>
                  <input className="input" value={d.how} onChange={(e) => setDec(i, { how: e.target.value })} />
                </label>
                {d.recomendacaoId && <Pill tone="info">Veio de recomendação da IA aceita pelo dono</Pill>}
                {kind !== 'fiscal' && (
                  <label className="check-line">
                    <input type="checkbox" checked={Boolean(d.virarObjetivo)} onChange={(e) => setDec(i, { virarObjetivo: e.target.checked })} />
                    <span>Vira objetivo da empresa no planejamento estratégico (período até o prazo)</span>
                  </label>
                )}
                {c.decisions.length > 1 && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setC({ ...c, decisions: c.decisions.filter((_, j) => j !== i) })}>
                    Tirar decisão
                  </button>
                )}
              </fieldset>
            ))}
            <div className="pdados-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setC({ ...c, decisions: [...c.decisions, novaDecisao()] })}>
                Adicionar decisão
              </button>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(salvar, 'Rascunho salvo.')}>
                Salvar rascunho
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await salvar();
                    await api(`/councils/${id}/close`, { method: 'POST' });
                  }, 'Ata fechada. As decisões já estão no plano de ação.')
                }
              >
                Fechar a ata
              </button>
            </div>
          </section>
        </>
      )}
    </>
  );
}

function SeletorPeriodo({ tipo, month, setMonth }) {
  if (tipo.periodo !== 'trimestre') return <input className="input" type="month" aria-label="Mês do Conselho" value={month} onChange={(e) => setMonth(e.target.value)} />;
  const q = trimestreDe(month);
  const anos = [q.ano - 1, q.ano, q.ano + 1];
  return (
    <>
      <Select className="input" aria-label="Trimestre" value={q.t} onChange={(e) => setMonth(mesDoTrimestre({ ...q, t: Number(e.target.value) }))}>
        {[1, 2, 3, 4].map((t) => (
          <option key={t} value={t}>
            {t}º trimestre
          </option>
        ))}
      </Select>
      <Select className="input" aria-label="Ano" value={q.ano} onChange={(e) => setMonth(mesDoTrimestre({ ...q, ano: Number(e.target.value) }))}>
        {anos.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </Select>
    </>
  );
}

export default function Conselho({ notify, user, kind: kindProp = 'fiscal' }) {
  const kind = tipoConselho(kindProp);
  const tipo = TIPO[kind];
  const [list, setList] = useState(null);
  const [people, setPeople] = useState([]);
  const [open, setOpen] = useState(null);
  const [month, setMonth] = useState(kind === 'fiscal' ? mesAnterior() : kind === 'consultivo_maior' ? mesDoTrimestre(trimestreDe(mesDeHoje())) : mesDeHoje());
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const [c, p] = await Promise.all([api(`/councils?kind=${kind}`), api('/people')]);
    setList(c.councils);
    setPeople(p.people);
  }, [kind]);
  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [load]);

  if (open) return <Editor id={open} kind={kind} user={user} people={people} notify={notify} onBack={() => (setOpen(null), load())} />;
  if (!list) return err ? <ErrorState message={err} /> : <LoadingRows rows={3} />;

  const abrir = async () => {
    setErr('');
    try {
      const r = await api('/councils', { method: 'POST', body: { month, kind } });
      setOpen(r.council.id);
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <>
      <PageHead title={tipo.label} lede={tipo.lede}>
        <div className="pconselho-new">
          <SeletorPeriodo tipo={tipo} month={month} setMonth={setMonth} />
          <button type="button" className="btn btn-primary" onClick={abrir}>
            Abrir {tipo.aba}
          </button>
        </div>
      </PageHead>
      {err && (
        <p className="form-error" role="alert">
          {err}
        </p>
      )}
      {list.length === 0 ? (
        <EmptyState title={`Nenhum ${tipo.label} ainda`} text={tipo.vazio} />
      ) : (
        <section className="panel">
          <ul className="plist">
            {list.map((c) => {
              const rascunhos = (c.recommendations || []).filter((r) => r.status === 'rascunho' && !r.levadaAoPlano).length;
              return (
                <li key={c.id} className="prow">
                  <div>
                    <strong>
                      {tipo.label} · {c.periodLabel || c.month}
                    </strong>
                    <span className="muted">
                      {c.participants.length ? c.participants.join(', ') : 'Aberto pelo PENN · registre os participantes'} · {c.decisions.length} decisão(ões)
                      {rascunhos ? ` · ${rascunhos} recomendação(ões) da IA para decidir` : ''}
                    </span>
                  </div>
                  <Pill tone={c.status === 'fechada' ? 'ok' : 'warn'}>{c.status === 'fechada' ? 'Ata fechada' : 'Em andamento'}</Pill>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpen(c.id)}>
                    Abrir
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
