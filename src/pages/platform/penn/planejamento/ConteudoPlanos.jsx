// Desenho do conteúdo dos rascunhos dos planos em cascata (plano_geral, plano_setor e acao), registrado em CONTEUDO
// de Rascunho.jsx. Os nomes (objetivo, meta, responsável) vêm do servidor, não da IA.
import { Pill, LEVEL_TONE } from '../ui.jsx';

const NIVEL = { critico: 'Crítico', importante: 'Importante', rotina: 'Rotina' };
export const fmtData = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

// Uma ação em 5W2H.
export function Acao5w2h({ a, mostrarObjetivo = false }) {
  return (
    <li className="plj-acao">
      <div className="plj-acao-topo">
        <strong>{a.what}</strong>
        <Pill tone={LEVEL_TONE[a.level] || 'neutral'}>{NIVEL[a.level] || a.level}</Pill>
      </div>
      <dl className="plj-5w2h">
        <dt>Por quê</dt>
        <dd>{a.why}</dd>
        <dt>Quem</dt>
        <dd>{a.responsavelNome || '—'}</dd>
        <dt>Quando</dt>
        <dd>{fmtData(a.dueDate)}</dd>
        <dt>Onde</dt>
        <dd>{a.where || '—'}</dd>
        <dt>Como</dt>
        <dd>{a.how || '—'}</dd>
        <dt>Quanto</dt>
        <dd>{a.howMuch || '—'}</dd>
        {mostrarObjetivo && a.objetivoTitulo && (
          <>
            <dt>Objetivo</dt>
            <dd>{a.objetivoTitulo}</dd>
          </>
        )}
        {a.metaTitulo && (
          <>
            <dt>Meta</dt>
            <dd>{a.metaTitulo}</dd>
          </>
        )}
      </dl>
    </li>
  );
}

export function PlanoGeral({ c }) {
  const porObjetivo = [];
  for (const a of c.acoes || []) {
    let g = porObjetivo.find((x) => x.id === a.objetivoId);
    if (!g) porObjetivo.push((g = { id: a.objetivoId, titulo: a.objetivoTitulo, acoes: [] }));
    g.acoes.push(a);
  }
  return (
    <div className="plj-conteudo">
      <p className="plj-resumo">{c.resumo}</p>
      {c.prioridades?.length > 0 && (
        <section className="plj-prioridades">
          <h3>Prioridades</h3>
          <ol>
            {c.prioridades.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ol>
        </section>
      )}
      {porObjetivo.map((g) => (
        <section key={g.id} className="plj-plano-obj">
          <h3>{g.titulo || `Objetivo nº ${g.id}`}</h3>
          <ul className="plj-acoes">
            {g.acoes.map((a, i) => (
              <Acao5w2h key={i} a={a} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function PlanoSetor({ c }) {
  return (
    <div className="plj-conteudo">
      <p className="plj-resumo">{c.resumo}</p>
      {(c.objetivos || []).map((o, i) => (
        <section key={i} className="plj-plano-obj">
          <h3>{o.title}</h3>
          <p className="muted plj-vinculo">
            Ligado ao objetivo da empresa: <strong>{o.parentTitulo || `nº ${o.parentId}`}</strong> · {fmtData(o.start)} a {fmtData(o.end)}
          </p>
          <p>{o.why}</p>
          {o.metas?.length > 0 && (
            <ul className="plj-metas">
              {o.metas.map((m, j) => (
                <li key={j}>
                  {m.title}
                  <small className="muted">{m.kind === 'indicador' ? ` · indicador ${m.kpiId}, alvo ${Number(m.target).toLocaleString('pt-BR')}` : ' · medida pelas tarefas'}</small>
                </li>
              ))}
            </ul>
          )}
          <ul className="plj-acoes">
            {(o.acoes || []).map((a, k) => (
              <Acao5w2h key={k} a={a} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function AcaoAvulsa({ c }) {
  return (
    <div className="plj-conteudo">
      {c.origem?.rotulo && <p className="muted plj-vinculo">Origem: {c.origem.rotulo}</p>}
      <ul className="plj-acoes">
        <Acao5w2h a={c} mostrarObjetivo />
      </ul>
    </div>
  );
}
