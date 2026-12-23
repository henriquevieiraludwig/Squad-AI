// Ficha do pré-diagnóstico presencial (equipe da EC11): os sete momentos da visita, os caminhos apresentados ao cliente
// com vantagem e desvantagem, e a saída decidida antes de sair. A discordância e a saída são obrigatórias para fechar.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { PageHead, ErrorState, LoadingRows, EmptyState, formatDate } from '../common.jsx';
import { Pill } from '../penn/ui.jsx';
import './metodo.css';

const VAZIA_OPCAO = { nome: '', como: '', vantagem: '', desvantagem: '', recomendada: false };
const VAZIO_FORN = { quem: '', oque: '', quando: '' };

export default function FichasPresenciais({ notify }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [aberta, setAberta] = useState(null);
  const [lead, setLead] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setError('');
    try {
      setD(await api('/metodo/fichas-presenciais'));
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function nova() {
    setBusy(true);
    try {
      const r = await api('/metodo/fichas-presenciais', { method: 'POST', body: { preDiagnosticoId: lead ? Number(lead) : null } });
      await load();
      setAberta(r.ficha.id);
      setLead('');
    } catch (err) {
      notify(err.message, 'error');
    }
    setBusy(false);
  }

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!d) return <LoadingRows rows={4} />;
  const ficha = d.fichas.find((f) => f.id === aberta);
  if (ficha) return <Editor key={ficha.id} ficha={ficha} d={d} notify={notify} reload={load} voltar={() => setAberta(null)} />;

  return (
    <>
      <PageHead
        title="Fichas presenciais"
        lede="O pré-diagnóstico na casa do cliente: pesquisa antes de sair, o que se viu e ouviu, onde o consultor discorda e o próximo passo, decidido antes de sair."
      />
      <section className="panel metodo-ficha-nova">
        <div className="field">
          <label htmlFor="fp-lead">Veio de um pré-diagnóstico do site? (opcional)</label>
          <select id="fp-lead" className="input" value={lead} onChange={(e) => setLead(e.target.value)}>
            <option value="">Não, ficha em branco</option>
            {d.leads.map((l) => (
              <option key={l.id} value={l.id}>
                {l.empresa} · {l.nome} · {formatDate(l.criadoEm)}
              </option>
            ))}
          </select>
        </div>
        <button className="btn btn-primary" disabled={busy} onClick={nova}>
          Nova ficha
        </button>
      </section>
      {d.fichas.length === 0 ? (
        <EmptyState title="Nenhuma ficha ainda" text="Abra uma ficha antes da visita e preencha a pesquisa do que dá para saber sem perguntar." />
      ) : (
        <section className="panel">
          <ul className="metodo-lista">
            {d.fichas.map((f) => (
              <li key={f.id}>
                <button className="metodo-linha" onClick={() => setAberta(f.id)}>
                  <b>{f.dados.empresa || 'Sem nome da empresa'}</b>
                  <span className="muted small">
                    {f.consultor || 'Consultor'} · atualizada em {formatDate(f.atualizadoEm, true)}
                  </span>
                  <span>
                    {f.status === 'fechada' ? (
                      <Pill tone="ok">Fechada · {d.saidas[f.dados.saida]}</Pill>
                    ) : (
                      <Pill tone="warn">{f.faltas.length ? `Rascunho · faltam ${f.faltas.length}` : 'Pronta para fechar'}</Pill>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Editor({ ficha, d, notify, reload, voltar }) {
  const [f, setF] = useState(ficha.dados);
  const [busy, setBusy] = useState(false);
  const [sujo, setSujo] = useState(false);
  const [texto, setTexto] = useState('');
  const fechada = ficha.status === 'fechada';
  const podeEditar = !fechada && (ficha.consultorId === d.euId || d.proprietario);
  const set = (k, v) => {
    setF((x) => ({ ...x, [k]: v }));
    setSujo(true);
  };
  const setItem = (lista, i, k, v) => set(lista, f[lista].map((x, j) => (j === i ? { ...x, [k]: v } : k === 'recomendada' && v ? { ...x, recomendada: false } : x)));

  async function enviar(fn, msg) {
    setBusy(true);
    try {
      await fn();
      if (msg) notify(msg);
      setSujo(false);
      await reload();
    } catch (err) {
      notify(err.message, 'error');
    }
    setBusy(false);
  }
  const salvar = () => api(`/metodo/fichas-presenciais/${ficha.id}`, { method: 'PUT', body: { dados: f } });

  return (
    <>
      <PageHead title={f.empresa || 'Ficha presencial'} lede={`Consultor: ${ficha.consultor || '—'}. ${fechada ? `Fechada em ${formatDate(ficha.fechadaEm, true)}.` : 'Rascunho: salva quando você quiser; fecha quando a discordância e a saída estiverem escritas.'}`}>
        <button className="btn btn-ghost" onClick={voltar}>
          Voltar às fichas
        </button>
      </PageHead>

      {!fechada && ficha.faltas.length > 0 && !sujo && (
        <div className="form-alert" role="status">
          <b>Para fechar, falta:</b>
          <ul style={{ margin: '6px 0 0' }}>
            {ficha.faltas.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </div>
      )}

      <fieldset disabled={!podeEditar || busy} className="metodo-ficha">
        {d.momentos.map((m) => (
          <section key={m.id} className="panel metodo-ficha-momento">
            <h2>{m.titulo}</h2>
            <p className="muted">{m.faz}</p>
            {m.campos?.map((c) => (
              <div key={c.id} className="field">
                <label htmlFor={`fp-${c.id}`}>{c.label}</label>
                {c.longo ? (
                  <textarea id={`fp-${c.id}`} className="input" rows={3} maxLength={c.max} value={f[c.id] || ''} onChange={(e) => set(c.id, e.target.value)} />
                ) : (
                  <input id={`fp-${c.id}`} className="input" type={c.tipo === 'data' ? 'date' : 'text'} maxLength={c.max} value={f[c.id] || ''} onChange={(e) => set(c.id, e.target.value)} />
                )}
                {c.dica && <small className="hint">{c.dica}</small>}
              </div>
            ))}

            {m.id === 'discordancia' && (
              <div className="metodo-ficha-opcoes">
                <h3>Os caminhos apresentados ao cliente</h3>
                <p className="muted small">Sem impor a sua visão e sem só obedecer ao pedido: cada caminho com a vantagem e a desvantagem declaradas, inclusive a do que você recomenda. A decisão é de quem assina.</p>
                {f.opcoes.map((o, i) => (
                  <div key={i} className="metodo-ficha-item">
                    <div className="field">
                      <label htmlFor={`op-n-${i}`}>Caminho</label>
                      <input id={`op-n-${i}`} className="input" value={o.nome} maxLength={160} onChange={(e) => setItem('opcoes', i, 'nome', e.target.value)} />
                    </div>
                    <div className="field">
                      <label htmlFor={`op-c-${i}`}>Como funciona</label>
                      <input id={`op-c-${i}`} className="input" value={o.como} maxLength={800} onChange={(e) => setItem('opcoes', i, 'como', e.target.value)} />
                    </div>
                    <div className="field">
                      <label htmlFor={`op-v-${i}`}>Vantagem declarada</label>
                      <textarea id={`op-v-${i}`} className="input" rows={2} value={o.vantagem} maxLength={800} onChange={(e) => setItem('opcoes', i, 'vantagem', e.target.value)} />
                    </div>
                    <div className="field">
                      <label htmlFor={`op-d-${i}`}>Desvantagem declarada</label>
                      <textarea id={`op-d-${i}`} className="input" rows={2} value={o.desvantagem} maxLength={800} onChange={(e) => setItem('opcoes', i, 'desvantagem', e.target.value)} />
                    </div>
                    <div className="metodo-ficha-acoes">
                      <label className="metodo-check">
                        <input type="checkbox" checked={o.recomendada} onChange={(e) => setItem('opcoes', i, 'recomendada', e.target.checked)} />
                        <span>É a que o consultor recomenda</span>
                      </label>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('opcoes', f.opcoes.filter((_, j) => j !== i))}>
                        Tirar
                      </button>
                    </div>
                  </div>
                ))}
                {f.opcoes.length < 5 && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => set('opcoes', [...f.opcoes, { ...VAZIA_OPCAO }])}>
                    Acrescentar caminho
                  </button>
                )}
              </div>
            )}

            {m.lista === 'fornecedores' && (
              <>
                {f.fornecedores.map((x, i) => (
                  <div key={i} className="metodo-ficha-item metodo-ficha-forn">
                    <div className="field">
                      <label htmlFor={`fo-q-${i}`}>Quem informou</label>
                      <input id={`fo-q-${i}`} className="input" value={x.quem} maxLength={160} onChange={(e) => setItem('fornecedores', i, 'quem', e.target.value)} />
                    </div>
                    <div className="field">
                      <label htmlFor={`fo-o-${i}`}>O que informou</label>
                      <input id={`fo-o-${i}`} className="input" value={x.oque} maxLength={800} onChange={(e) => setItem('fornecedores', i, 'oque', e.target.value)} />
                    </div>
                    <div className="field">
                      <label htmlFor={`fo-d-${i}`}>Quando</label>
                      <input id={`fo-d-${i}`} type="date" className="input" value={x.quando} onChange={(e) => setItem('fornecedores', i, 'quando', e.target.value)} />
                    </div>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('fornecedores', f.fornecedores.filter((_, j) => j !== i))}>
                      Tirar
                    </button>
                  </div>
                ))}
                {f.fornecedores.length < 10 && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => set('fornecedores', [...f.fornecedores, { ...VAZIO_FORN }])}>
                    Acrescentar informação
                  </button>
                )}
              </>
            )}

            {m.id === 'saida' && (
              <div className="field">
                <span className="label">Formato de saída (nunca fica vazio)</span>
                <div className="metodo-ficha-saidas" role="radiogroup" aria-label="Formato de saída">
                  {Object.entries(d.saidas).map(([v, t]) => (
                    <label key={v} className="metodo-check">
                      <input type="radio" name="fp-saida" checked={f.saida === v} onChange={() => set('saida', v)} />
                      <span>{t}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </section>
        ))}
      </fieldset>

      <section className="panel metodo-ficha-rodape">
        {podeEditar && (
          <>
            <button className="btn btn-secondary" disabled={busy || !sujo} onClick={() => enviar(salvar, 'Ficha salva.')}>
              Salvar rascunho
            </button>
            <button
              className="btn btn-primary"
              disabled={busy}
              onClick={() =>
                enviar(async () => {
                  if (sujo) await salvar();
                  await api(`/metodo/fichas-presenciais/${ficha.id}/fechar`, { method: 'POST' });
                }, 'Ficha fechada.')
              }
            >
              Fechar a ficha
            </button>
          </>
        )}
        {!fechada && !podeEditar && <p className="muted">Só quem escreveu a ficha, ou um proprietário da EC11, edita.</p>}
        {fechada && d.proprietario && (
          <button className="btn btn-ghost" disabled={busy} onClick={() => enviar(() => api(`/metodo/fichas-presenciais/${ficha.id}/reabrir`, { method: 'POST' }), 'Ficha reaberta.')}>
            Reabrir para editar
          </button>
        )}
        <button
          className="btn btn-ghost"
          disabled={busy}
          onClick={async () => {
            try {
              setTexto((await api(`/metodo/fichas-presenciais/${ficha.id}/texto`)).markdown);
            } catch (err) {
              notify(err.message, 'error');
            }
          }}
        >
          Ver a ficha em texto
        </button>
      </section>
      {texto && (
        <section className="panel">
          <h2>A ficha em texto</h2>
          <textarea className="input metodo-ficha-texto" readOnly rows={18} value={texto} aria-label="A ficha em texto" />
        </section>
      )}
    </>
  );
}
