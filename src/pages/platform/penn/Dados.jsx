// Fundação, trava 1: fonte de dados, cargas auditadas, pendências (RN-08) e de-para do plano de contas.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { can } from '../../../auth.jsx';
import { formatDate } from '../common.jsx';
import { Pill } from './ui.jsx';
import Select from '../../../components/Select.jsx';

const brl = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const LOAD_TONE = { pendente: 'warn', aprovada: 'ok', recusada: 'danger' };
const KIND_LABEL = { total: 'Total', centros: 'Centros de custo', periodo: 'Fora do período', de_para: 'Conta sem de-para', diferenca: 'Mudou desde a carga anterior' };
const mesAnterior = () => {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
};

function baixarModelo(modelo) {
  const head = modelo.colunas.map((c) => c.label).join(';');
  const ex = modelo.colunas.map((c) => c.exemplo).join(';');
  const blob = new Blob([`﻿${head}\n${ex}\n`], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'modelo-lancamentos-penn.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function Dados({ user, notify, onChange, podeAgir = true }) {
  const [model, setModel] = useState(null);
  const [sources, setSources] = useState([]);
  const [loads, setLoads] = useState([]);
  const [pending, setPending] = useState([]);
  const [map, setMap] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [form, setForm] = useState({ period: mesAnterior(), total: '', file: null, content: '' });
  // Enviar e aprovar: capacidade da matriz e agir na área Financeiro (a API confere de novo).
  const admin = can(user, 'dados') && podeAgir;
  const approver = can(user, 'aprovar') && podeAgir;

  const load = useCallback(async () => {
    const [m, s, p, am] = await Promise.all([api('/data-model'), api('/data-sources'), api('/data-pending'), api('/account-map')]);
    setModel(m);
    setSources(s.sources);
    setPending(p.pending);
    setMap(am.map.length ? am.map : [{ account: '', category: 'faturamento', label: '' }]);
    const all = await Promise.all(s.sources.map((x) => api(`/data-sources/${x.id}/loads`)));
    setLoads(all.flatMap((r) => r.loads).sort((a, b) => b.id - a.id));
    onChange?.();
  }, [onChange]);

  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [load]);

  const run = async (fn, ok) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
      if (ok) notify?.(ok);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const source = sources.find((s) => s.port === 'planilha');
  const fonteDe = (l) => sources.find((s) => s.id === l.sourceId);
  const onFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => setForm((x) => ({ ...x, file: f.name, content: String(r.result || '') }));
    r.readAsText(f, 'utf-8');
  };

  if (!model) return <p className="muted">{err || 'Carregando os dados…'}</p>;

  return (
    <div className="pdados">
      {err && (
        <p className="form-error" role="alert">
          {err}
        </p>
      )}

      <section className="panel">
        <div className="panel-head">
          <h2>Fonte de dados</h2>
          {source ? <Pill tone={source.status === 'aprovada' ? 'ok' : 'warn'}>{source.status === 'aprovada' ? 'Aprovada' : 'Falta aprovar'}</Pill> : <Pill tone="gold">Não cadastrada</Pill>}
        </div>
        <p className="muted">
          Duas entradas: a planilha padronizada (dado importado) e o ERP conectado (dado nativo, abaixo). O PDF chega com o serviço de leitura escolhido (T-003).
        </p>
        <div className="pdados-actions">
          {!source && admin && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => api('/data-sources', { method: 'POST', body: { name: 'Planilha padronizada', port: 'planilha', system: 'Planilha' } }), 'Fonte cadastrada.')}>
              Usar planilha padronizada
            </button>
          )}
          {source && source.status !== 'aprovada' && admin && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => api(`/data-sources/${source.id}/approve`, { method: 'POST' }), 'Fonte aprovada.')}>
              Aprovar a fonte
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => baixarModelo(model.modelo)}>
            Baixar o modelo de planilha
          </button>
        </div>
        <details className="pdados-dict">
          <summary>Colunas do modelo</summary>
          <ul>
            {model.modelo.colunas.map((c) => (
              <li key={c.id}>
                <code>{c.label}</code> {c.obrigatoria ? '' : '(opcional) '}· {c.texto} Ex.: {c.exemplo}
              </li>
            ))}
          </ul>
        </details>
      </section>

      <ErpPanel model={model} sources={sources} admin={admin} approver={approver} busy={busy} run={run} notify={notify} />

      <section className="panel">
        <div className="panel-head">
          <h2>De-para do plano de contas</h2>
          <Pill tone={map.some((x) => x.account) ? 'ok' : 'gold'}>{map.filter((x) => x.account).length} conta(s)</Pill>
        </div>
        <p className="muted">Cada conta da planilha aponta para uma categoria das fórmulas. Conta fora do de-para vira pendência na carga.</p>
        <div className="pdepara">
          {map.map((row, i) => (
            <div key={i} className="pdepara-row">
              <input className="input" aria-label={`Conta ${i + 1}`} placeholder="Conta (ex.: 3.1.01)" value={row.account} disabled={!admin} onChange={(e) => setMap((m) => m.map((x, j) => (j === i ? { ...x, account: e.target.value } : x)))} />
              <Select className="input" aria-label={`Categoria da conta ${i + 1}`} value={row.category} disabled={!admin} onChange={(e) => setMap((m) => m.map((x, j) => (j === i ? { ...x, category: e.target.value } : x)))}>
                {Object.entries(model.categorias).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
              {admin && (
                <button type="button" className="btn btn-ghost btn-sm" aria-label={`Tirar a conta ${i + 1}`} onClick={() => setMap((m) => m.filter((_, j) => j !== i))}>
                  Tirar
                </button>
              )}
            </div>
          ))}
        </div>
        {admin && (
          <div className="pdados-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setMap((m) => [...m, { account: '', category: 'faturamento', label: '' }])}>
              Adicionar conta
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(() => api('/account-map', { method: 'PUT', body: { map: map.filter((x) => x.account.trim()) } }), 'De-para salvo.')}>
              Salvar de-para
            </button>
          </div>
        )}
      </section>

      {source && admin && (
        <section className="panel">
          <div className="panel-head">
            <h2>Enviar carga</h2>
          </div>
          <p className="muted">A auditoria confere o período e o total. O que não bate vira pendência e o valor anterior continua valendo até a sua decisão (RN-08).</p>
          <form
            className="pcarga"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                const r = await api(`/data-sources/${source.id}/loads`, { method: 'POST', body: { period: form.period, fileName: form.file, content: form.content, declaredTotal: form.total } });
                setForm((x) => ({ ...x, file: null, content: '', total: '' }));
                notify?.(r.pending ? `Carga recebida com ${r.pending} pendência(s) para decidir.` : 'Carga recebida e auditada sem pendências. Falta aprovar.');
              });
            }}
          >
            <label className="field">
              <span className="field-label">Mês da carga</span>
              <input className="input" type="month" required value={form.period} onChange={(e) => setForm((x) => ({ ...x, period: e.target.value }))} />
            </label>
            <label className="field">
              <span className="field-label">Total da planilha (R$)</span>
              <input className="input" inputMode="decimal" required placeholder="ex.: 48.250,00" value={form.total} onChange={(e) => setForm((x) => ({ ...x, total: e.target.value }))} />
            </label>
            <label className="field">
              <span className="field-label">Arquivo (.csv)</span>
              <input className="input" type="file" accept=".csv,text/csv" required onChange={onFile} />
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy || !form.content}>
              Enviar para auditoria
            </button>
          </form>
        </section>
      )}

      {pending.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2>Pendências</h2>
            <Pill tone="warn">{pending.length} aberta(s)</Pill>
          </div>
          <ul className="plist">
            {pending.map((p) => (
              <li key={p.id} className="prow">
                <div>
                  <strong>{KIND_LABEL[p.kind] || p.kind}</strong>
                  <span className="muted">
                    {p.text} · {p.fileName}, {p.period}
                  </span>
                </div>
                {approver && (
                  <div className="pdados-actions">
                    {p.kind === 'diferenca' && (
                      <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => run(() => api(`/data-pending/${p.id}/decide`, { method: 'POST', body: { decision: 'manter' } }), 'Valor anterior mantido.')}>
                        Manter {brl(p.previousValue)}
                      </button>
                    )}
                    <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => run(() => api(`/data-pending/${p.id}/decide`, { method: 'POST', body: { decision: 'aceitar' } }), 'Pendência decidida.')}>
                      {p.kind === 'diferenca' ? `Aceitar ${brl(p.newValue)}` : p.kind === 'de_para' ? 'Já está no de-para' : 'Ciente, seguir'}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {loads.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2>Cargas</h2>
          </div>
          <div className="ptable-wrap">
            <table className="ptable">
              <thead>
                <tr>
                  <th>Mês</th>
                  <th>Arquivo</th>
                  <th className="num">Total informado</th>
                  <th className="num">Soma auditada</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {loads.map((l) => (
                  <tr key={l.id}>
                    <td>{l.period}</td>
                    <td>
                      {l.fileName}
                      <span className="muted"> · {formatDate(l.createdAt)}</span>
                      {l.rowErrors?.length > 0 && <span className="muted"> · {l.rowErrors.length} linha(s) ignorada(s)</span>}
                    </td>
                    <td className="num">{brl(l.declaredTotal)}</td>
                    <td className="num">{brl(l.computedTotal)}</td>
                    <td>
                      <Pill tone={LOAD_TONE[l.status]}>{l.status === 'pendente' && l.pendingOpen ? `${l.pendingOpen} pendência(s)` : l.status}</Pill>
                    </td>
                    <td>
                      {l.status === 'pendente' && approver && (
                        <div className="pdados-actions">
                          <button type="button" className="btn btn-primary btn-sm" disabled={busy || l.pendingOpen > 0 || fonteDe(l)?.status !== 'aprovada'} title={fonteDe(l)?.status !== 'aprovada' ? 'Aprove a fonte antes' : l.pendingOpen ? 'Decida as pendências antes' : ''} onClick={() => run(() => api(`/data-loads/${l.id}/approve`, { method: 'POST' }), 'Carga aprovada. O painel financeiro já usa estes números.')}>
                            Aprovar
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busy}
                            onClick={() => {
                              const reason = window.prompt('Motivo da recusa');
                              if (reason) run(() => api(`/data-loads/${l.id}/reject`, { method: 'POST', body: { reason } }), 'Carga recusada.');
                            }}
                          >
                            Recusar
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

const AJUDA_ERP = {
  vhsys: 'No VHSYS, instale o aplicativo "Integração via API" e gere ali o access token e o secret access token (um par por empresa).',
  omie: 'No Omie, crie uma integração em Meus aplicativos (com grupo de acesso só de leitura do financeiro). O token e o refresh token aparecem uma vez: cole aqui junto com o código do aplicativo (app_hash). O PENN renova o token sozinho.',
};

// Porta "dado nativo": ERP da empresa. Os tokens vão direto para o cofre (criptografados) e nunca voltam à tela.
function ErpPanel({ model, sources, admin, approver, busy, run, notify }) {
  const erps = model.erps || {};
  const regimes = model.regimes || {};
  const fonte = sources.find((s) => s.port === 'api' && s.connected);
  const [erp, setErp] = useState('vhsys');
  const [cred, setCred] = useState({ accessToken: '', secretToken: '', regime: 'competencia' });
  const [period, setPeriod] = useState(mesAnterior());
  // Contas que a leitura trouxe sem de-para: a pessoa escolhe a categoria de cada uma antes de aprovar.
  const [faltaDePara, setFaltaDePara] = useState(null);
  const [escolhas, setEscolhas] = useState({});
  const def = erps[erp];
  const categorias = model.categorias || {};

  // Botão "Ler e aprovar": aprova a fonte, lê o mês e aprova a leitura; para quando falta decisão da pessoa.
  const carregar = (dePara = []) =>
    run(async () => {
      const r = await api(`/data-sources/${fonte.id}/carregar`, { method: 'POST', body: { period, dePara } });
      if (r.status === 'aprovada') {
        setFaltaDePara(null);
        setEscolhas({});
        notify?.(`Leitura de ${r.period} aprovada: ${r.entries} lançamento(s). O Início já mostra os números.`);
      } else if (r.status === 'falta_de_para') {
        setFaltaDePara({ period: r.period, contas: r.semDePara });
        notify?.(`${r.semDePara.length} conta(s) do ${fonte.system} sem de-para. Escolha a categoria de cada uma e confirme.`);
      } else {
        setFaltaDePara(null);
        notify?.(`A leitura de ${r.period} mudou desde a última aprovada. Decida as pendências abaixo e aprove a carga.`);
      }
    });

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>ERP (dado nativo)</h2>
        {fonte ? <Pill tone={fonte.status === 'aprovada' ? 'ok' : 'warn'}>{`${fonte.system} · ${fonte.status === 'aprovada' ? 'aprovado' : 'falta aprovar'}`}</Pill> : <Pill tone="gold">Não conectado</Pill>}
      </div>
      {fonte ? (
        <>
          <p className="muted">
            {fonte.system} conectado · regime {String(fonte.regimeLabel || '').toLowerCase()}
            {fonte.lastSyncAt ? ` · última leitura em ${formatDate(fonte.lastSyncAt)}` : ' · ainda sem leitura'}. A leitura do mês vira uma carga e passa pela mesma auditoria da planilha.
          </p>
          {admin && (
            <div className="pdados-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm(`Desconectar o ${fonte.system}? Os tokens são apagados. O histórico de leituras fica guardado, mas os números do financeiro deixam de sair até você reconectar e aprovar a fonte.`)) return;
                  run(() => api(`/data-sources/${fonte.id}/desconectar`, { method: 'POST' }), `${fonte.system} desconectado.`);
                }}
              >
                Desconectar o {fonte.system}
              </button>
            </div>
          )}
          {admin && (
            <form
              className="pcarga"
              onSubmit={(e) => {
                e.preventDefault();
                if (approver) return carregar();
                run(async () => {
                  const r = await api(`/data-sources/${fonte.id}/sync`, { method: 'POST', body: { period } });
                  notify?.(r.pending ? `${r.titulos} título(s) lidos do ${fonte.system}, com ${r.pending} pendência(s) para decidir.` : `${r.titulos} título(s) lidos do ${fonte.system}, sem pendências. Falta aprovar.`);
                });
              }}
            >
              <label className="field">
                <span className="field-label">Mês</span>
                <input
                  className="input"
                  type="month"
                  required
                  value={period}
                  onChange={(e) => {
                    setPeriod(e.target.value);
                    setFaltaDePara(null);
                  }}
                />
              </label>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {approver ? `Ler e aprovar o mês do ${fonte.system}` : `Ler o mês do ${fonte.system}`}
              </button>
              {fonte.status !== 'aprovada' && !approver && (
                <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => run(() => api(`/data-sources/${fonte.id}/approve`, { method: 'POST' }), 'Fonte aprovada.')}>
                  Aprovar a fonte
                </button>
              )}
            </form>
          )}
          {faltaDePara && (
            <form
              className="pdepara-erp"
              onSubmit={(e) => {
                e.preventDefault();
                carregar(faltaDePara.contas.map((c) => ({ account: c.conta, category: escolhas[c.conta] })));
              }}
            >
              <p className="muted">
                Estas contas do {fonte.system} ainda não apontam para nenhuma categoria. Escolha a de cada uma: é isso que diz se o valor entra no faturamento, no CMV ou no custo fixo.
              </p>
              <ul>
                {faltaDePara.contas.map((c) => (
                  <li key={c.conta}>
                    <span>
                      {c.conta} <small className="muted">{brl(c.valor)} em {faltaDePara.period}</small>
                    </span>
                    <Select className="input" required aria-label={`Categoria de ${c.conta}`} value={escolhas[c.conta] || ''} onChange={(e) => setEscolhas((x) => ({ ...x, [c.conta]: e.target.value }))}>
                      <option value="" disabled>
                        Escolha a categoria
                      </option>
                      {Object.entries(categorias).map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </li>
                ))}
              </ul>
              <button type="submit" className="btn btn-primary" disabled={busy || faltaDePara.contas.some((c) => !escolhas[c.conta])}>
                Salvar o de-para e aprovar
              </button>
            </form>
          )}
        </>
      ) : (
        <>
          <p className="muted">Conecte o ERP da empresa para ler contas a receber e a pagar direto da origem. Os tokens ficam guardados criptografados e não aparecem de novo.</p>
          <div className="pdados-actions" role="radiogroup" aria-label="ERP">
            {Object.entries(erps).map(([id, e]) => (
              <button key={id} type="button" role="radio" aria-checked={erp === id} className={`btn btn-sm ${erp === id ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setErp(id)}>
                {e.label}
                {!e.pronto ? ' (em breve)' : ''}
              </button>
            ))}
          </div>
          {def && !def.pronto && <p className="muted">{def.motivo}</p>}
          {def?.pronto && admin && (
            <form
              className="pcarga"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  await api('/data-sources', { method: 'POST', body: { name: def.label, port: 'api', erp, ...cred } });
                  setCred((c) => ({ ...c, accessToken: '', secretToken: '' }));
                }, `${def.label} conectado. Leia o primeiro mês.`);
              }}
            >
              {def.campos.map((c) => (
                <label key={c.id} className="field">
                  <span className="field-label">{c.label}</span>
                  <input className="input" type={c.secreto === false ? 'text' : 'password'} autoComplete="off" required value={cred[c.id] || ''} onChange={(e) => setCred((x) => ({ ...x, [c.id]: e.target.value }))} />
                </label>
              ))}
              <label className="field">
                <span className="field-label">Regime</span>
                <Select className="input" value={cred.regime} onChange={(e) => setCred((x) => ({ ...x, regime: e.target.value }))}>
                  {Object.entries(regimes).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </Select>
              </label>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Testar e conectar
              </button>
            </form>
          )}
          {def?.pronto && AJUDA_ERP[erp] && <p className="muted">{AJUDA_ERP[erp]}</p>}
        </>
      )}
    </section>
  );
}
