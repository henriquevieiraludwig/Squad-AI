import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api.js';
import { IconShield, IconHistory } from '../../components/Icons.jsx';
import { PageHead, SearchInput, FilterChips, EmptyState, ErrorState, LoadingRows, InputDetails, RUN_STATUS, CHANNEL_LABEL, formatDate } from './common.jsx';

export default function Approvals({ notify, refreshSummary, summary }) {
  const [tab, setTab] = useState('pendente');
  const [runs, setRuns] = useState(null);
  const [canDecide, setCanDecide] = useState(false);
  const [error, setError] = useState('');
  const [deciding, setDeciding] = useState(null);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('todas');
  const [picked, setPicked] = useState([]); // aprovação em lote
  const [reasons, setReasons] = useState({}); // motivo da recusa por pedido (obrigatório)

  const load = useCallback(async () => {
    setError('');
    setRuns(null);
    try {
      const data = await api(`/approvals?status=${tab === 'pendente' ? 'pendente' : 'todas'}`);
      setRuns(data.runs);
      setCanDecide(data.canDecide);
    } catch (err) {
      setError(err.message);
    }
  }, [tab]);

  useEffect(() => {
    load();
  }, [load]);

  async function decide(run, approve) {
    const note = (reasons[run.id] || '').trim();
    if (!approve && !note) {
      notify('Escreva o motivo da recusa. O agente aprende com ele.', 'error');
      return;
    }
    setDeciding(`${run.id}-${approve}`);
    try {
      const out = await api(`/approvals/${run.id}`, { method: 'POST', body: { approve, note } });
      setRuns((list) => list.filter((r) => r.id !== run.id));
      refreshSummary();
      if (out.status === 'executada') notify(`${run.label}: aprovado e executado.`);
      else if (out.status === 'recusada') notify(`${run.label}: recusado. O agente vai avisar quem pediu.`);
      else notify(`${run.label}: aprovado, mas a execução falhou. ${out.result?.erro || ''}`, 'error');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setDeciding(null);
    }
  }

  async function approvePicked() {
    setDeciding('batch');
    try {
      const out = await api('/approvals/batch', { method: 'POST', body: { ids: picked } });
      const ok = out.results.filter((r) => r.status === 'executada').length;
      const failed = out.results.length - ok;
      notify(`${ok} aprovado(s) e executado(s).${failed ? ` ${failed} com falha: veja o histórico.` : ''}`, failed ? 'error' : 'success');
      setPicked([]);
      refreshSummary();
      load();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setDeciding(null);
    }
  }

  const history = useMemo(() => {
    if (!runs || tab === 'pendente') return runs;
    const q = query.trim().toLowerCase();
    return runs.filter(
      (r) => r.status !== 'pendente' && (status === 'todas' || r.status === status) && (!q || `${r.label} ${r.agentName} ${r.contact}`.toLowerCase().includes(q)),
    );
  }, [runs, tab, query, status]);

  return (
    <>
      <PageHead title="Fila de aprovações" lede={`${runs && tab === 'pendente' ? `${runs.length} itens · ` : ''}nada sai sem a sua decisão`}>
        {canDecide && tab === 'pendente' && runs?.length > 0 && (
          <button className="btn btn-primary" onClick={approvePicked} disabled={!picked.length || Boolean(deciding)}>
            {deciding === 'batch' && <span className="spinner" aria-hidden="true" />}
            Aprovar selecionados ({picked.length})
          </button>
        )}
      </PageHead>

      <div className="toolbar">
        <FilterChips
          label="Ver"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'pendente', label: 'Pendentes', count: summary?.pending },
            { value: 'historico', label: 'Histórico' },
          ]}
        />
      </div>

      {tab === 'historico' && (
        <div className="toolbar">
          <SearchInput id="history-search" label="Buscar no histórico" value={query} onChange={setQuery} placeholder="Buscar por ação, agente ou contato" />
          <FilterChips
            label="Filtrar por resultado"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'todas', label: 'Todas' },
              { value: 'executada', label: 'Executadas' },
              { value: 'recusada', label: 'Recusadas' },
              { value: 'erro', label: 'Com falha' },
            ]}
          />
        </div>
      )}

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !runs ? (
        <LoadingRows rows={3} />
      ) : tab === 'pendente' ? (
        runs.length === 0 ? (
          <section className="panel">
            <EmptyState
              icon={<IconShield />}
              title="Nada esperando aprovação"
              text="Quando um agente preparar uma ação que precisa de confirmação, ela aparece aqui."
            />
          </section>
        ) : (
          <ul className="approval-list">
            {runs.map((r) => (
              <li key={r.id} className="approval">
                <div className="approval-head">
                  {canDecide && (
                    <input
                      type="checkbox"
                      className="approval-check"
                      aria-label={`Selecionar ${r.label}`}
                      checked={picked.includes(r.id)}
                      onChange={(e) => setPicked((l) => (e.target.checked ? [...l, r.id] : l.filter((x) => x !== r.id)))}
                    />
                  )}
                  <div className="approval-title">
                    <h3>{r.label}</h3>
                    <p className="muted">
                      Pedido #{r.id} de {r.agentName || 'agente removido'}
                      {r.channel && `, em ${CHANNEL_LABEL[r.channel] || r.channel}${r.contact ? ` com ${r.contact}` : ''}`}, {formatDate(r.requestedAt, true)}
                    </p>
                  </div>
                  <span className="ppill ppill-gold">Aguarda sua decisão</span>
                </div>
                <InputDetails input={r.input} />
                {!canDecide ? (
                  <p className="muted">Só aprovadores e administradores podem decidir este pedido.</p>
                ) : (
                <div className="approval-actions">
                  <input
                    className="input approval-reason"
                    value={reasons[r.id] || ''}
                    onChange={(e) => setReasons((x) => ({ ...x, [r.id]: e.target.value }))}
                    placeholder="Motivo da recusa (obrigatório ao recusar). Ex.: centro de custo errado"
                    aria-label="Motivo da recusa"
                  />
                  <button className="btn btn-ghost" onClick={() => decide(r, false)} disabled={Boolean(deciding)}>
                    {deciding === `${r.id}-false` && <span className="spinner" aria-hidden="true" />}
                    Recusar
                  </button>
                  <button className="btn btn-primary" onClick={() => decide(r, true)} disabled={Boolean(deciding)}>
                    {deciding === `${r.id}-true` && <span className="spinner" aria-hidden="true" />}
                    Aprovar
                  </button>
                </div>
                )}
              </li>
            ))}
          </ul>
        )
      ) : history.length === 0 ? (
        <section className="panel">
          <EmptyState
            icon={<IconHistory />}
            title={runs.length ? 'Nenhuma ação encontrada' : 'Nenhuma ação executada ainda'}
            text={runs.length ? 'Ajuste a busca ou o filtro.' : 'As ações dos agentes, automáticas ou aprovadas, aparecem aqui.'}
          />
        </section>
      ) : (
        <section className="panel panel-flush">
          <ul className="history">
            {history.map((r) => {
              const st = RUN_STATUS[r.status];
              return (
                <li key={r.id}>
                  <details>
                    <summary>
                      <span className={`pill ${st.cls}`}>{st.label}</span>
                      <strong>{r.label}</strong>
                      <span className="muted">{r.agentName}</span>
                      <span className="muted tabular history-date">{formatDate(r.decidedAt || r.requestedAt, true)}</span>
                    </summary>
                    <div className="history-body">
                      <InputDetails input={r.input} />
                      <p className="muted">
                        {r.decidedBy ? `Decidido por ${r.decidedBy}.` : 'Executada automaticamente.'}
                        {r.result?.erro && ` Erro: ${r.result.erro}`}
                      </p>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}
