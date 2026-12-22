// Diagnóstico Consultivo: 7 etapas para achar as dores da operação e apresentar cada uma com a solução.
// Etapas 1 a 4 em qualquer ordem (reunião, coleta, reunião em pé, entrevistas SPIN por setor); a 5 cruza as
// respostas com o Banco de Críticas da EC11; a 6 é a Matriz de Dores revisada pelo dono; a 7, a proposta.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { PageHead, ErrorState, LoadingRows } from '../common.jsx';
import { Pill } from './ui.jsx';
import '../metodo/metodo.css';

const GERENTES = { financeiro: 'Gerente Financeiro', comercial: 'Gerente Comercial', marketing: 'Gerente de Marketing', dono: 'Dono' };
const ST_DOR = { pendente: ['Para revisar', 'warn'], confirmada: ['Confirmada', 'ok'], descartada: ['Descartada', 'neutral'] };

export default function Consultivo({ notify }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [etapa, setEtapa] = useState(1);
  const load = useCallback(async () => {
    setError('');
    try {
      setD(await api('/consultivo'));
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!d) return <LoadingRows rows={5} />;
  const props = { d, notify, reload: load, ir: setEtapa };
  return (
    <>
      <PageHead title="Diagnóstico Consultivo" lede="A EC11 não vem elogiar: vem achar onde a empresa perde dinheiro e mostrar como resolver. Sete etapas; cada dor aparece com a frase de onde saiu, e só entra no plano o que você confirmar." />
      <section className="panel">
        <p style={{ margin: '0 0 10px' }}>
          <b>{d.concluidas} de 7 etapas</b>
        </p>
        <ol className="penn-dx-caps cons-etapas">
          {d.etapas.map((e) => (
            <li key={e.n}>
              <button className={`penn-dx-cap ${e.feita ? 's-confirmado' : ''} ${e.n === etapa ? 'sel' : ''}`} disabled={!e.aberta} onClick={() => setEtapa(e.n)} title={e.aberta ? e.texto : 'Conclua as etapas anteriores'}>
                <span>{e.n}</span>
                <small>{e.titulo}</small>
              </button>
            </li>
          ))}
        </ol>
        <p className="muted small" style={{ margin: '10px 0 0' }}>
          {d.etapas[etapa - 1].texto}
        </p>
      </section>
      {etapa === 1 && <Reuniao {...props} />}
      {etapa === 2 && <Coleta {...props} />}
      {etapa === 3 && <EmPe {...props} />}
      {etapa === 4 && <Entrevistas {...props} />}
      {etapa === 5 && <Criticas {...props} />}
      {etapa === 6 && <Matriz {...props} />}
      {etapa === 7 && <Proposta {...props} />}
    </>
  );
}

function useSalvar(notify, reload) {
  const [busy, setBusy] = useState(false);
  const salvar = async (path, body, msg, method = 'PUT') => {
    setBusy(true);
    try {
      const r = await api(path, { method, body });
      if (msg) notify(msg);
      await reload();
      return r;
    } catch (err) {
      notify(err.message, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  };
  return [busy, salvar];
}

function Campo({ id, label, value, onChange, rows = 3, ajuda }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {ajuda && <p className="muted small" style={{ margin: '0 0 4px' }}>{ajuda}</p>}
      <textarea id={id} className="input" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

function Reuniao({ d, notify, reload, ir }) {
  const [r, setR] = useState({ objetivo: '', dores: '', expectativa: '', participantes: '', ...d.reuniao });
  const [busy, salvar] = useSalvar(notify, reload);
  const set = (k) => (v) => setR((x) => ({ ...x, [k]: v }));
  return (
    <section className="panel penn-dx">
      <h2 style={{ margin: 0 }}>1. Reunião com o dono</h2>
      <Campo id="cr-obj" label="Qual é o objetivo da empresa para os próximos 12 meses?" value={r.objetivo} onChange={set('objetivo')} />
      <Campo id="cr-dor" label="Quais dores você enxerga hoje? Conte com exemplos." value={r.dores} onChange={set('dores')} rows={4} ajuda="Fale do jeito que fala com um sócio. Número aproximado ajuda: quanto, com que frequência." />
      <Campo id="cr-exp" label="O que você espera deste diagnóstico?" value={r.expectativa} onChange={set('expectativa')} rows={2} />
      <Campo id="cr-par" label="Quem participou da conversa?" value={r.participantes} onChange={set('participantes')} rows={1} />
      <div className="penn-dx-nav">
        <button className="btn btn-primary" disabled={busy} onClick={async () => (await salvar('/consultivo/reuniao', r, 'Reunião salva.')) && ir(2)}>
          Salvar e seguir
        </button>
      </div>
    </section>
  );
}

function Coleta({ d, notify, reload, ir }) {
  const [notas, setNotas] = useState(d.coleta.notas || '');
  const [busy, salvar] = useSalvar(notify, reload);
  return (
    <section className="panel penn-dx">
      <h2 style={{ margin: 0 }}>2. Coleta de dados</h2>
      <p>
        {d.coleta.cargasAprovadas > 0 ? (
          <>
            A Fundação já tem <b>{d.coleta.cargasAprovadas}</b> carga(s) aprovada(s), a última de <b>{d.coleta.ultimoPeriodo}</b>. Esses números entram no diagnóstico com a fonte.
          </>
        ) : (
          <>
            Ainda não há números aprovados na Fundação. Sem eles, as dores ficam sem valor em reais. <Link to="/app/fundacao">Trazer dados para a Fundação</Link>.
          </>
        )}
      </p>
      <Campo id="cc-notas" label="Que documentos e relatórios foram reunidos?" value={notas} onChange={setNotas} ajuda="Ex.: extratos dos últimos 3 meses, relatório de vendas do ERP, planilha de custos." />
      <div className="penn-dx-nav">
        <button className="btn btn-secondary" disabled={busy} onClick={() => salvar('/consultivo/coleta', { concluida: false, notas }, 'Notas salvas.')}>
          Salvar
        </button>
        <button className="btn btn-primary" disabled={busy} onClick={async () => (await salvar('/consultivo/coleta', { concluida: true, notas }, 'Coleta concluída.')) && ir(3)}>
          Marcar como feita
        </button>
      </div>
    </section>
  );
}

function EmPe({ d, notify, reload, ir }) {
  const [notas, setNotas] = useState(d.emPe?.notas || '');
  const [motivo, setMotivo] = useState(d.emPe?.motivo || '');
  const [busy, salvar] = useSalvar(notify, reload);
  return (
    <section className="panel penn-dx">
      <h2 style={{ margin: 0 }}>3. Reunião em pé</h2>
      <p className="muted">Quinze minutos com a equipe, de pé, para ouvir quem faz o dia a dia: o que atrapalha, o que se repete, o que ninguém resolve.</p>
      <Campo id="ce-notas" label="O que a equipe disse?" value={notas} onChange={setNotas} rows={5} />
      <div className="penn-dx-nav">
        <button className="btn btn-primary" disabled={busy || notas.trim().length < 5} onClick={async () => (await salvar('/consultivo/em-pe', { notas }, 'Reunião em pé salva.')) && ir(4)}>
          Salvar e seguir
        </button>
      </div>
      <details>
        <summary className="muted">Não vai haver reunião em pé</summary>
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          <Campo id="ce-mot" label="Por quê?" value={motivo} onChange={setMotivo} rows={1} />
          <button className="btn btn-ghost" disabled={busy || motivo.trim().length < 5} onClick={async () => (await salvar('/consultivo/em-pe', { pulada: true, motivo }, 'Etapa registrada sem reunião.')) && ir(4)}>
            Seguir sem a reunião
          </button>
        </div>
      </details>
    </section>
  );
}

function Entrevistas({ d, notify, reload, ir }) {
  const [sel, setSel] = useState(d.setores.find((s) => s.mvp && !s.feito)?.id || 'executivo');
  const s = d.setores.find((x) => x.id === sel);
  const faltam = d.setores.filter((x) => x.mvp && !x.feito).map((x) => x.titulo);
  return (
    <section className="panel penn-dx">
      <h2 style={{ margin: 0 }}>4. Entrevistas investigativas</h2>
      <p className="muted">
        Uma entrevista por setor, em quatro blocos: situação, desafios, implicações e visão de solução. Executivo, Financeiro, Comercial e Marketing são obrigatórios; os outros setores, se fizerem sentido para a empresa.
        {faltam.length ? ` Faltam: ${faltam.join(', ')}.` : ' Os obrigatórios estão feitos.'}
      </p>
      <div className="cons-setores">
        {d.setores.map((x) => (
          <button key={x.id} className={`chip ${x.id === sel ? 'chip-on' : ''}`} onClick={() => setSel(x.id)} aria-pressed={x.id === sel}>
            {x.feito ? '✓ ' : ''}
            {x.titulo}
            {x.mvp ? '' : ' (opcional)'}
          </button>
        ))}
      </div>
      <Entrevista key={s.id} s={s} blocos={d.blocos} notify={notify} reload={reload} onFim={() => (faltam.length <= 1 && !s.feito ? ir(5) : null)} />
    </section>
  );
}

function Entrevista({ s, blocos, notify, reload, onFim }) {
  const [entrevistado, setEntrevistado] = useState(s.entrevistado);
  const [resp, setResp] = useState(s.respostas);
  const [busy, salvar] = useSalvar(notify, reload);
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="field">
        <label htmlFor={`ent-${s.id}`}>Quem respondeu pelo setor {s.titulo}?</label>
        <input id={`ent-${s.id}`} className="input" value={entrevistado} onChange={(e) => setEntrevistado(e.target.value)} maxLength={120} />
      </div>
      {blocos.map((b) => {
        const qs = s.perguntas.filter((q) => q.bloco === b.id);
        if (!qs.length) return null;
        return (
          <fieldset key={b.id} className="cons-bloco">
            <legend>{b.titulo}</legend>
            {qs.map((q) => (
              <Campo key={q.chave} id={`q-${s.id}-${q.chave}`} label={q.texto} value={resp[q.chave] || ''} onChange={(v) => setResp((r) => ({ ...r, [q.chave]: v }))} rows={2} />
            ))}
          </fieldset>
        );
      })}
      <div className="penn-dx-nav">
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={async () => {
            const r = await salvar(`/consultivo/setores/${s.id}`, { entrevistado, respostas: resp }, `Entrevista de ${s.titulo} salva.`);
            if (r && !r.feito) notify('Para contar como feita, responda ao menos metade das perguntas, com desafios ou implicações.', 'error');
            if (r?.feito) onFim();
          }}
        >
          Salvar entrevista
        </button>
      </div>
    </div>
  );
}

function Criticas({ d, notify, reload, ir }) {
  const [busy, salvar] = useSalvar(notify, reload);
  const doBanco = d.dores.filter((x) => x.origem === 'banco');
  return (
    <section className="panel penn-dx">
      <h2 style={{ margin: 0 }}>5. Críticas à operação</h2>
      <p className="muted">O PENN cruza o que foi dito nas entrevistas com o Banco de Críticas da EC11. Uma dor só aparece se tiver âncora numa resposta, e vem com a frase de onde saiu. Dor que você já revisou não é trocada quando o cruzamento é refeito.</p>
      <div>
        <button
          className="btn btn-primary"
          disabled={busy}
          onClick={async () => {
            const r = await salvar('/consultivo/criticas', {}, null, 'POST');
            if (r) notify(r.dores ? `${r.dores} dor(es) encontrada(s) para revisar.` : 'Nenhuma crítica do banco bateu com as respostas. Acrescente dores na Matriz, se quiser.');
          }}
        >
          {busy ? 'Cruzando…' : doBanco.length ? 'Cruzar de novo' : 'Cruzar com o Banco de Críticas'}
        </button>
      </div>
      {doBanco.length > 0 && (
        <ul className="cons-dores">
          {doBanco.map((x) => (
            <li key={x.id}>
              <b>{x.dor}</b> <Pill tone={ST_DOR[x.status][1]}>{ST_DOR[x.status][0]}</Pill>
              {x.ancora && (
                <p className="muted small">
                  “{x.ancora.trecho}” · {x.ancora.sobre}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {d.dores.length > 0 && (
        <div className="penn-dx-nav">
          <button className="btn btn-secondary" onClick={() => ir(6)}>
            Revisar na Matriz de Dores
          </button>
        </div>
      )}
    </section>
  );
}

function Matriz({ d, notify, reload, ir }) {
  const [novo, setNovo] = useState(false);
  const pend = d.dores.filter((x) => x.status === 'pendente').length;
  return (
    <section className="panel penn-dx">
      <h2 style={{ margin: 0 }}>6. Matriz de Dores</h2>
      <p className="muted">
        Revise item a item: ajuste a implicação, a urgência (1 a 5) e a solução, e confirme ou descarte. {pend ? `Faltam ${pend} para revisar.` : 'Todas revisadas.'}
        {!d.podeRevisar && ' Só o dono confirma ou descarta.'}
      </p>
      {d.dores.map((x) => (
        <DorItem key={`${x.id}-${x.status}`} dor={x} setores={d.setores} podeRevisar={d.podeRevisar} notify={notify} reload={reload} />
      ))}
      {novo ? (
        <DorItem dor={{ setor: 'executivo', dor: '', implicacao: '', urgencia: 3, solucao: '', gerente: 'dono', responsavel: '', prazo: null, status: 'pendente' }} setores={d.setores} novo notify={notify} reload={reload} onFim={() => setNovo(false)} />
      ) : (
        <div>
          <button className="btn btn-ghost" onClick={() => setNovo(true)}>
            Acrescentar uma dor
          </button>
        </div>
      )}
      {d.etapas[6].aberta && (
        <div className="penn-dx-nav">
          <button className="btn btn-primary" onClick={() => ir(7)}>
            Ver a proposta
          </button>
        </div>
      )}
    </section>
  );
}

function DorItem({ dor, setores, podeRevisar, novo, notify, reload, onFim }) {
  const [f, setF] = useState(dor);
  const [busy, salvar] = useSalvar(notify, reload);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const [st, tom] = ST_DOR[dor.status];
  const corpo = { setor: f.setor, dor: f.dor, implicacao: f.implicacao, urgencia: Number(f.urgencia), solucao: f.solucao, gerente: f.gerente, responsavel: f.responsavel, prazo: f.prazo || null };
  const id = dor.id || 'novo';
  return (
    <article className={`cons-dor s-${dor.status}`}>
      <div className="penn-dx-cab">
        {!novo && <Pill tone={tom}>{st}</Pill>}
        {dor.codigo && <span className="muted small">Crítica {dor.codigo}</span>}
      </div>
      {dor.ancora && (
        <p className="muted small" style={{ margin: 0 }}>
          De onde saiu: “{dor.ancora.trecho}” ({dor.ancora.sobre})
        </p>
      )}
      <div className="cons-grade">
        <div className="field cons-larga">
          <label htmlFor={`d-dor-${id}`}>Dor</label>
          <input id={`d-dor-${id}`} className="input" value={f.dor} onChange={set('dor')} maxLength={600} />
        </div>
        <div className="field cons-larga">
          <label htmlFor={`d-imp-${id}`}>Implicação financeira</label>
          <input id={`d-imp-${id}`} className="input" value={f.implicacao} onChange={set('implicacao')} maxLength={1000} placeholder="Quanto isso custa ou deixa de entrar? Diga a fonte do valor." />
        </div>
        <div className="field cons-larga">
          <label htmlFor={`d-sol-${id}`}>Solução</label>
          <input id={`d-sol-${id}`} className="input" value={f.solucao} onChange={set('solucao')} maxLength={1000} />
        </div>
        <div className="field">
          <label htmlFor={`d-set-${id}`}>Setor</label>
          <select id={`d-set-${id}`} className="input" value={f.setor} onChange={set('setor')}>
            {setores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.titulo}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`d-urg-${id}`}>Urgência</label>
          <select id={`d-urg-${id}`} className="input" value={f.urgencia} onChange={set('urgencia')}>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n}
                {n === 5 ? ' (máxima)' : n === 1 ? ' (mínima)' : ''}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`d-ger-${id}`}>Quem toca</label>
          <select id={`d-ger-${id}`} className="input" value={f.gerente} onChange={set('gerente')}>
            {Object.entries(GERENTES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`d-res-${id}`}>Responsável</label>
          <input id={`d-res-${id}`} className="input" value={f.responsavel} onChange={set('responsavel')} maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor={`d-pra-${id}`}>Prazo</label>
          <input id={`d-pra-${id}`} type="date" className="input" value={f.prazo || ''} onChange={set('prazo')} />
        </div>
      </div>
      <div className="critica-acoes">
        {novo ? (
          <>
            <button className="btn btn-primary btn-sm" disabled={busy || f.dor.trim().length < 5} onClick={async () => (await salvar('/consultivo/dores', corpo, 'Dor acrescentada.', 'POST')) && onFim()}>
              Acrescentar
            </button>
            <button className="btn btn-ghost btn-sm" onClick={onFim}>
              Cancelar
            </button>
          </>
        ) : (
          <>
            <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => salvar(`/consultivo/dores/${dor.id}`, corpo, 'Dor salva.')}>
              Salvar
            </button>
            {podeRevisar && dor.status !== 'confirmada' && (
              <button
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={async () => {
                  if (await salvar(`/consultivo/dores/${dor.id}`, corpo, null)) await salvar(`/consultivo/dores/${dor.id}/revisar`, { status: 'confirmada' }, 'Dor confirmada.', 'POST');
                }}
              >
                Confirmar
              </button>
            )}
            {podeRevisar && dor.status !== 'descartada' && (
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => salvar(`/consultivo/dores/${dor.id}/revisar`, { status: 'descartada' }, 'Dor descartada.', 'POST')}>
                Descartar
              </button>
            )}
            {podeRevisar && dor.status !== 'pendente' && (
              <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => salvar(`/consultivo/dores/${dor.id}/revisar`, { status: 'pendente' }, 'Dor voltou para revisão.', 'POST')}>
                Voltar para revisão
              </button>
            )}
          </>
        )}
      </div>
    </article>
  );
}

function Proposta({ notify }) {
  const [p, setP] = useState(null);
  useEffect(() => {
    api('/consultivo/proposta')
      .then(setP)
      .catch((err) => notify(err.message, 'error'));
  }, [notify]);
  if (!p) return <LoadingRows rows={3} />;
  function baixar() {
    const url = URL.createObjectURL(new Blob([p.markdown], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'diagnostico-consultivo.md';
    a.click();
    URL.revokeObjectURL(url);
  }
  return (
    <section className="panel penn-dx">
      <h2 style={{ margin: 0 }}>7. Proposta e plano de ação</h2>
      {p.falta && <p className="form-alert">{p.falta}</p>}
      <pre className="doc-preview">{p.markdown}</pre>
      <div className="penn-dx-nav">
        <button className="btn btn-primary" onClick={baixar}>
          Baixar (.md)
        </button>
      </div>
    </section>
  );
}
