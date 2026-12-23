// Diagnóstico Consultivo: 7 etapas para achar as dores da operação e apresentar cada uma com a solução.
// Etapas 1 a 4 em qualquer ordem (reunião, coleta, reunião em pé, entrevistas SPIN por setor); a 5 cruza as
// respostas com o Banco de Críticas da EC11; a 6 é a Matriz de Dores revisada pelo dono; a 7, a proposta.
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { PageHead, ErrorState, LoadingRows } from '../common.jsx';
import { Pill } from './ui.jsx';
import { sinaisNoTexto } from '../../../../domain/consultivo.js';
import '../metodo/metodo.css';

// Endereço do diagnóstico: o da própria empresa, ou o do cliente quando o consultor da EC11 conduz.
const Base = createContext('/consultivo');
const rota = (base, path) => path.replace(/^\/consultivo/, base);

const GERENTES = { financeiro: 'Gerente Financeiro', comercial: 'Gerente Comercial', marketing: 'Gerente de Marketing', dono: 'Dono' };
const ST_DOR = { pendente: ['Para revisar', 'warn'], confirmada: ['Confirmada', 'ok'], descartada: ['Descartada', 'neutral'] };

export default function Consultivo({ notify, base = '/consultivo', titulo }) {
  return (
    <Base.Provider value={base}>
      <ConsultivoTela notify={notify} titulo={titulo} />
    </Base.Provider>
  );
}

function ConsultivoTela({ notify, titulo }) {
  const base = useContext(Base);
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [etapa, setEtapa] = useState(1);
  const load = useCallback(async () => {
    setError('');
    try {
      setD(await api(base));
    } catch (err) {
      setError(err.message);
    }
  }, [base]);
  useEffect(() => {
    load();
  }, [load]);
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!d) return <LoadingRows rows={5} />;
  const props = { d, notify, reload: load, ir: setEtapa };
  return (
    <>
      <PageHead title={titulo || 'Diagnóstico Consultivo'} lede="A EC11 não vem elogiar: vem achar onde a empresa perde dinheiro e mostrar como resolver. Sete etapas; cada dor aparece com a frase de onde saiu, e só entra no plano o que você confirmar." />
      <Conducao d={d} notify={notify} reload={load} />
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

// Quem conduz: o consultor da EC11 conduz depois que o dono libera; o dono pode tirar a qualquer hora.
function Conducao({ d, notify, reload }) {
  const [busy, setBusy] = useState(false);
  const c = d.consultor || {};
  if (c.conduzindo) {
    return (
      <p className="panel" style={{ borderLeft: "3px solid var(--accent)" }}>
        Você está conduzindo o diagnóstico na conta do cliente, como consultor da EC11. Tudo fica no registro de auditoria dele. Confirmar ou descartar cada dor é com o dono da empresa.
      </p>
    );
  }
  async function alternar() {
    setBusy(true);
    try {
      await api('/consultivo/consultor', { method: 'POST', body: { liberar: !c.liberado } });
      notify(c.liberado ? 'A EC11 não conduz mais o diagnóstico.' : 'Pronto: o consultor da EC11 pode conduzir o diagnóstico com você.');
      await reload();
    } catch (err) {
      notify(err.message, 'error');
    }
    setBusy(false);
  }
  return (
    <section className="panel penn-dx-cab" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
      <span>{c.liberado ? 'O consultor da EC11 conduz este diagnóstico com você. Você continua vendo tudo e é quem confirma cada dor.' : 'O consultor da EC11 conduz as entrevistas e monta a Matriz de Dores com você. Para isso, libere o acesso dele a este diagnóstico.'}</span>
      {d.podeRevisar && (
        <button className={c.liberado ? 'btn btn-ghost' : 'btn btn-primary'} disabled={busy} onClick={alternar}>
          {c.liberado ? 'Tirar o acesso da EC11' : 'Liberar a EC11 para conduzir'}
        </button>
      )}
    </section>
  );
}

function useSalvar(notify, reload) {
  const base = useContext(Base);
  const [busy, setBusy] = useState(false);
  const salvar = async (path, body, msg, method = 'PUT') => {
    setBusy(true);
    try {
      const r = await api(rota(base, path), { method, body });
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
      <Campo id="cc-notas" label="Que documentos e relatórios foram reunidos?" value={notas} onChange={setNotas} ajuda="Balancetes, DRE, fluxo de caixa, vendas, mix de clientes e de produtos. Peça os dados mais recentes e, se der, os últimos 12 meses." />
      <Indicadores d={d} notify={notify} reload={reload} />
      <Pedido d={d} notify={notify} reload={reload} />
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

// Lista de indicadores a pedir: é ela que transforma a dor em reais. "A empresa não mede" vai para o relatório.
function Indicadores({ d, notify, reload }) {
  const [k, setK] = useState(d.kpis || {});
  const [busy, salvar] = useSalvar(notify, reload);
  const set = (id, status) => setK((x) => ({ ...x, [id]: { ...(x[id] || {}), status } }));
  return (
    <fieldset className="cons-bloco">
      <legend>Indicadores a pedir</legend>
      <p className="muted small" style={{ margin: 0 }}>Marque o que chegou. Se a empresa não mede, isso já é um achado e entra no relatório.</p>
      {d.metodo.kpis.map((g) => (
        <div key={g.area} style={{ display: 'grid', gap: 6 }}>
          <b className="small">{g.titulo}</b>
          {g.itens.map((i) => (
            <div key={i.id} className="cons-kpi">
              <span>{i.titulo}</span>
              <select className="input" aria-label={i.titulo} value={k[i.id]?.status || ''} onChange={(e) => set(i.id, e.target.value)}>
                <option value="">Não pedido</option>
                {Object.entries(d.metodo.kpiStatus).map(([v, t]) => (
                  <option key={v} value={v}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      ))}
      <div>
        <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => salvar('/consultivo/kpis', { kpis: Object.fromEntries(Object.entries(k).filter(([, v]) => v.status)) }, 'Indicadores salvos.')}>
          Salvar indicadores
        </button>
      </div>
    </fieldset>
  );
}

// Regra de ouro: todo pedido sai na hora, para a pessoa, com prazo combinado. Vira tarefa no ToDo dela.
function Pedido({ d, notify, reload }) {
  const [f, setF] = useState({ texto: '', responsavelId: '', prazo: '' });
  const [busy, salvar] = useSalvar(notify, reload);
  return (
    <fieldset className="cons-bloco">
      <legend>Pedir um dado, com prazo</legend>
      <p className="muted small" style={{ margin: 0 }}>O pedido vira tarefa no ToDo da pessoa, com lembrete e escalonamento ao dono se atrasar.</p>
      <div className="cons-grade">
        <div className="field cons-larga">
          <label htmlFor="ped-txt">O que está sendo pedido</label>
          <input id="ped-txt" className="input" value={f.texto} onChange={(e) => setF({ ...f, texto: e.target.value })} maxLength={300} placeholder="Ex.: DRE dos últimos 12 meses" />
        </div>
        <div className="field">
          <label htmlFor="ped-quem">Quem envia</label>
          <select id="ped-quem" className="input" value={f.responsavelId} onChange={(e) => setF({ ...f, responsavelId: e.target.value })}>
            <option value="">Escolha na equipe</option>
            {(d.equipe || []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ped-prazo">Prazo combinado</label>
          <input id="ped-prazo" type="date" className="input" value={f.prazo} onChange={(e) => setF({ ...f, prazo: e.target.value })} />
        </div>
      </div>
      <div>
        <button
          className="btn btn-secondary btn-sm"
          disabled={busy || f.texto.trim().length < 5 || !f.responsavelId || !f.prazo}
          onClick={async () => (await salvar('/consultivo/pedidos', { ...f, responsavelId: Number(f.responsavelId) }, 'Pedido enviado: virou tarefa no ToDo.', 'POST')) && setF({ texto: '', responsavelId: '', prazo: '' })}
        >
          Enviar pedido
        </button>
      </div>
    </fieldset>
  );
}

function EmPe({ d, notify, reload, ir }) {
  const [notas, setNotas] = useState(d.emPe?.notas || '');
  const [motivo, setMotivo] = useState(d.emPe?.motivo || '');
  const [busy, salvar] = useSalvar(notify, reload);
  return (
    <section className="panel penn-dx">
      <h2 style={{ margin: 0 }}>3. Reunião em pé</h2>
      <p className="muted">De 5 a 15 minutos, de pé, com o dono presente e os líderes que serão entrevistados. O dono avisa a equipe antes. Comunique a contratação, o método e o contrato de confiança:</p>
      <blockquote className="cons-contrato">{d.metodo.contrato}</blockquote>
      <Campo id="ce-notas" label="Como foi? Quem participou e o que a equipe disse?" value={notas} onChange={setNotas} rows={5} />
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
        O roteiro é guia, não formulário. Ouça a resposta até o fim, registre a frase literal, peça o exemplo da última vez e quantifique na hora; só depois volte ao roteiro. Quando a pessoa começar a se defender, pare de insistir. Executivo, Financeiro, Comercial e Marketing são obrigatórios; os outros setores, se fizerem sentido para a empresa.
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
              <div key={q.chave} style={{ display: 'grid', gap: 4 }}>
                <Campo id={`q-${s.id}-${q.chave}`} label={q.texto} value={resp[q.chave] || ''} onChange={(v) => setResp((r) => ({ ...r, [q.chave]: v }))} rows={2} />
                {sinaisNoTexto(resp[q.chave]).map((x) => (
                  <span key={x.sinal} className="cons-sinal">
                    <b>{x.sinal}:</b> {x.dica}
                  </span>
                ))}
              </div>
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
        Dor por dor, nunca a matriz inteira de uma vez: ajuste a implicação (com a base do número), a urgência, o impacto e o esforço, e peça ao dono que concorde ou corrija. Fale do processo, não da pessoa. A crítica do banco sem evidência é hipótese e não pode ser confirmada. {pend ? `Faltam ${pend} para revisar.` : 'Todas revisadas.'}
        {!d.podeRevisar && ' Só o dono confirma ou descarta.'}
      </p>
      {d.dores.map((x) => (
        <DorItem key={`${x.id}-${x.status}`} dor={x} setores={d.setores} equipe={d.equipe || []} podeRevisar={d.podeRevisar} notify={notify} reload={reload} />
      ))}
      {novo ? (
        <DorItem dor={{ setor: 'executivo', dor: '', implicacao: '', urgencia: 3, solucao: '', gerente: 'dono', responsavel: '', responsavelId: null, prazo: null, status: 'pendente' }} setores={d.setores} equipe={d.equipe || []} novo notify={notify} reload={reload} onFim={() => setNovo(false)} />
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

function DorItem({ dor, setores, equipe, podeRevisar, novo, notify, reload, onFim }) {
  const [f, setF] = useState(dor);
  const [busy, salvar] = useSalvar(notify, reload);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const [st, tom] = ST_DOR[dor.status];
  const corpo = { setor: f.setor, dor: f.dor, implicacao: f.implicacao, urgencia: Number(f.urgencia), solucao: f.solucao, gerente: f.gerente, responsavelId: f.responsavelId ? Number(f.responsavelId) : null, prazo: f.prazo || null, impacto: f.impacto || 'medio', esforco: f.esforco || 'medio', evidencia: f.evidencia || '' };
  const [motivo, setMotivo] = useState('');
  const achado = Boolean(dor.ancora || (f.evidencia || '').trim().length >= 5);
  const id = dor.id || 'novo';
  return (
    <article className={`cons-dor s-${dor.status}`}>
      <div className="penn-dx-cab">
        {!novo && <Pill tone={tom}>{st}</Pill>}
        {dor.codigo && <span className="muted small">Crítica {dor.codigo}</span>}
        {!novo && <Pill tone={achado ? 'ok' : 'warn'}>{achado ? 'Achado' : 'Hipótese'}</Pill>}
        {dor.tarefaId && <Pill tone="ok">No ToDo</Pill>}
      </div>
      {dor.ancora && (
        <p className="muted small" style={{ margin: 0 }}>
          De onde saiu: “{dor.ancora.trecho}” ({dor.ancora.sobre})
        </p>
      )}
      {dor.status === 'descartada' && dor.discordancia && (
        <p className="muted small" style={{ margin: 0 }}>
          Discordância registrada: {dor.discordancia}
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
          <select id={`d-res-${id}`} className="input" value={f.responsavelId || ''} onChange={set('responsavelId')}>
            <option value="">{f.responsavel && !f.responsavelId ? `${f.responsavel} (fora da equipe)` : 'Escolha na equipe'}</option>
            {equipe.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`d-imp2-${id}`}>Impacto</label>
          <select id={`d-imp2-${id}`} className="input" value={f.impacto || 'medio'} onChange={set('impacto')}>
            <option value="alto">Alto</option>
            <option value="medio">Médio</option>
            <option value="baixo">Baixo</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor={`d-esf-${id}`}>Esforço</label>
          <select id={`d-esf-${id}`} className="input" value={f.esforco || 'medio'} onChange={set('esforco')}>
            <option value="alto">Alto</option>
            <option value="medio">Médio</option>
            <option value="baixo">Baixo</option>
          </select>
        </div>
        {!dor.ancora && (
          <div className="field cons-larga">
            <label htmlFor={`d-evi-${id}`}>Evidência</label>
            <input id={`d-evi-${id}`} className="input" value={f.evidencia || ''} onChange={set('evidencia')} maxLength={600} placeholder="O dado do ERP, o relatório ou o documento que confirma. Sem isso, a dor é hipótese." />
          </div>
        )}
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
                disabled={busy || !achado}
                title={achado ? undefined : 'Escreva a evidência antes de confirmar'}
                onClick={async () => {
                  if (await salvar(`/consultivo/dores/${dor.id}`, corpo, null)) await salvar(`/consultivo/dores/${dor.id}/revisar`, { status: 'confirmada' }, 'Dor confirmada.', 'POST');
                }}
              >
                Confirmar
              </button>
            )}
            {podeRevisar && dor.status !== 'descartada' && (
              <>
                <input className="input" style={{ maxWidth: 260 }} aria-label="Por que o dono discorda" placeholder="Por que discorda? (fica registrado)" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={600} />
                <button className="btn btn-ghost btn-sm" disabled={busy || motivo.trim().length < 5} onClick={() => salvar(`/consultivo/dores/${dor.id}/revisar`, { status: 'descartada', motivo }, 'Discordância registrada.', 'POST')}>
                  Descartar
                </button>
              </>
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

function Proposta({ d, notify, reload }) {
  const base = useContext(Base);
  const [p, setP] = useState(null);
  const [versao, setVersao] = useState(0);
  const [busy, setBusy] = useState(false);
  const [faltam, setFaltam] = useState([]);
  const semTarefa = d.dores.filter((x) => x.status === 'confirmada' && !x.tarefaId).length;
  async function levar() {
    setBusy(true);
    try {
      const r = await api(`${base}/tarefas`, { method: 'POST', body: {} });
      setFaltam(r.faltam);
      notify(r.criadas ? `${r.criadas} tarefa(s) criada(s) no ToDo.` : 'Nenhuma tarefa criada: veja o que falta.', r.criadas ? undefined : 'error');
      await reload();
    } catch (err) {
      notify(err.message, 'error');
    }
    setBusy(false);
  }
  useEffect(() => {
    api(`${base}/proposta`)
      .then(setP)
      .catch((err) => notify(err.message, 'error'));
  }, [base, notify, versao]);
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
      <Pilares d={d} notify={notify} reload={async () => (await reload(), setVersao((v) => v + 1))} />
      <Honorarios d={d} notify={notify} reload={async () => (await reload(), setVersao((v) => v + 1))} />
      {p.falta && <p className="form-alert">{p.falta}</p>}
      <pre className="doc-preview">{p.markdown}</pre>
      <div className="penn-dx-nav">
        <button className="btn btn-secondary" onClick={baixar}>
          Baixar (.md)
        </button>
        {d.podeRevisar && semTarefa > 0 && (
          <button className="btn btn-primary" disabled={busy} onClick={levar}>
            Levar {semTarefa} dor(es) confirmada(s) ao ToDo
          </button>
        )}
      </div>
      {d.podeRevisar && semTarefa === 0 && d.dores.some((x) => x.tarefaId) && <p className="muted small">Todas as dores confirmadas já estão no ToDo, com o responsável e o prazo de cada uma.</p>}
      {faltam.length > 0 && (
        <ul className="form-alert">
          {faltam.map((x) => (
            <li key={x.id}>
              {x.dor}: {x.motivo}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Os cinco pilares da excelência em gestão (1 a 5) e o parecer resumido.
function Pilares({ d, notify, reload }) {
  const [p, setP] = useState(() => Object.fromEntries(d.metodo.pilares.map((x) => [x.id, { nota: d.pilares?.[x.id]?.nota || '', achado: d.pilares?.[x.id]?.achado || '' }])));
  const [parecer, setParecer] = useState(d.parecer || '');
  const [busy, salvar] = useSalvar(notify, reload);
  const set = (id, k, v) => setP((x) => ({ ...x, [id]: { ...x[id], [k]: v } }));
  return (
    <fieldset className="cons-bloco">
      <legend>Excelência em gestão: os cinco pilares</legend>
      {d.metodo.pilares.map((x) => (
        <div key={x.id} className="cons-grade">
          <div className="field">
            <label htmlFor={`pil-${x.id}`}>{x.titulo} (1 a 5)</label>
            <select id={`pil-${x.id}`} className="input" value={p[x.id].nota} onChange={(e) => set(x.id, 'nota', Number(e.target.value) || '')}>
              <option value="">—</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <div className="field cons-larga">
            <label htmlFor={`pila-${x.id}`}>{x.pergunta} O que encontramos?</label>
            <input id={`pila-${x.id}`} className="input" value={p[x.id].achado} onChange={(e) => set(x.id, 'achado', e.target.value)} maxLength={800} />
          </div>
        </div>
      ))}
      <Campo id="pil-parecer" label="Parecer resumido: o potencial, o que precisa ser dito e as frentes de ação" value={parecer} onChange={setParecer} rows={4} />
      <div>
        <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => salvar('/consultivo/pilares', { pilares: p, parecer }, 'Pilares e parecer salvos.')}>
          Salvar pilares e parecer
        </button>
      </div>
    </fieldset>
  );
}

// Proposta: prazo, investimento, pagamento, despesas, carga horária, facilitador e validade.
function Honorarios({ d, notify, reload }) {
  const [h, setH] = useState(d.honorarios || {});
  const [busy, salvar] = useSalvar(notify, reload);
  const campo = (k, label, ph) => (
    <div className="field">
      <label htmlFor={`hon-${k}`}>{label}</label>
      <input id={`hon-${k}`} className="input" value={h[k] ?? ''} onChange={(e) => setH({ ...h, [k]: e.target.value })} placeholder={ph} />
    </div>
  );
  return (
    <fieldset className="cons-bloco">
      <legend>Proposta</legend>
      <div className="cons-grade">
        {campo('prazo', 'Prazo do projeto', 'Ex.: 4 semanas')}
        {campo('investimento', 'Investimento', 'Valor definido pela EC11')}
        {campo('pagamento', 'Forma de pagamento')}
        {campo('despesas', 'Despesas', 'Ex.: deslocamento e refeição')}
        {campo('cargaHoraria', 'Carga horária')}
        {campo('facilitador', 'Facilitador na empresa', 'Quem ajuda a reunir as informações')}
        {campo('validadeDias', 'Validade (dias)')}
      </div>
      <div>
        <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => salvar('/consultivo/honorarios', { ...h, validadeDias: Number(h.validadeDias) || 30 }, 'Proposta salva.')}>
          Salvar proposta
        </button>
      </div>
    </fieldset>
  );
}
