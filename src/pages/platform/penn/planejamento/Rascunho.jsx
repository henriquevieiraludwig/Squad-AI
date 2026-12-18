// Cartão de um rascunho da IA: conteúdo, selo de situação e, para o dono, Aprovar / Recusar (com motivo) /
// Pedir ajuste. O conteúdo de cada tipo vem de CONTEUDO (a Frente dos planos registra plano_geral, plano_setor e
// acao no mesmo objeto). Nada aqui decide regra: o servidor confere quem aprova.
import { useState } from 'react';
import { api } from '../../../../api.js';
import { formatDate } from '../../common.jsx';
import { Pill } from '../ui.jsx';
import { SECOES_DIAGNOSTICO } from '../../../../../domain/diagnostico.js';
import { PlanoGeral, PlanoSetor, AcaoAvulsa } from './ConteudoPlanos.jsx';

const SELO = {
  rascunho: { tone: 'warn', label: 'Rascunho da IA · aguarda sua aprovação' },
  aprovado: { tone: 'ok', label: 'Aprovado' },
  recusado: { tone: 'danger', label: 'Recusado' },
  substituido: { tone: 'neutral', label: 'Substituído por versão nova' },
};

export function Selo({ status }) {
  const s = SELO[status] || SELO.rascunho;
  return <Pill tone={s.tone}>{s.label}</Pill>;
}

const fmtData = (d) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtNum = (n) => Number(n).toLocaleString('pt-BR');

export function Diagnostico({ c }) {
  return (
    <div className="plj-conteudo">
      <p className="plj-resumo">{c.resumo}</p>
      <div className="plj-grade">
        {SECOES_DIAGNOSTICO.filter(([k]) => c[k]?.length).map(([k, label]) => (
          <section key={k}>
            <h3>{label}</h3>
            <ul>
              {c[k].map((x, i) => (
                <li key={i}>{x}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

export function Planejamento({ c }) {
  return (
    <div className="plj-conteudo">
      <dl className="plj-mv">
        <dt>Missão</dt>
        <dd>{c.missao}</dd>
        <dt>Visão</dt>
        <dd>{c.visao}</dd>
        {c.valores?.length > 0 && (
          <>
            <dt>Valores</dt>
            <dd>{c.valores.join(' · ')}</dd>
          </>
        )}
      </dl>
      <ol className="plj-objetivos">
        {(c.objetivos || []).map((o, i) => (
          <li key={i}>
            <strong>{o.title}</strong>
            <span className="muted">
              {fmtData(o.start)} a {fmtData(o.end)}
            </span>
            <p>{o.why}</p>
            {o.metas?.length > 0 && (
              <ul>
                {o.metas.map((m, j) => (
                  <li key={j}>
                    {m.title}
                    <small className="muted">
                      {m.kind === 'indicador' ? ` · indicador ${m.kpiId} (${m.kpiArea}), alvo ${fmtNum(m.target)}, ${m.direction === 'descer' ? 'reduzir' : 'aumentar'}` : ' · medida pelas tarefas do plano'}
                    </small>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

// Conteúdo por tipo. Tipos sem desenho próprio caem no Generico.
export const CONTEUDO = { diagnostico: Diagnostico, planejamento: Planejamento, plano_geral: PlanoGeral, plano_setor: PlanoSetor, acao: AcaoAvulsa };

function Generico({ c }) {
  return <pre className="plj-json">{JSON.stringify(c, null, 2)}</pre>;
}

// O que a aprovação muda além de criar o novo (o dono lê antes de aprovar).
const AVISO_APROVAR = {
  planejamento: 'Ao aprovar, este planejamento substitui o vigente: os objetivos da empresa criados pelo planejamento anterior são encerrados (ficam como cancelados, nada é apagado). Objetivos de setor e tarefas ligados a eles continuam e devem ser revistos nos planos dos setores.',
};

export default function Rascunho({ draft, podeDecidir, onChange, notify, compacto = false }) {
  const [modo, setModo] = useState(null); // 'recusar' | 'ajustar'
  const [texto, setTexto] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const Conteudo = CONTEUDO[draft.kind] || Generico;
  const aberto = draft.status === 'rascunho';

  const run = async (path, body, ok) => {
    setBusy(true);
    setErr('');
    try {
      await api(`/drafts/${draft.id}/${path}`, { method: 'POST', body });
      notify?.(ok);
      setModo(null);
      setTexto('');
      await onChange?.();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className={`panel plj-rascunho plj-st-${draft.status}`}>
      <div className="panel-head">
        <h2>
          {draft.title}
          <small className="muted"> · versão {draft.version}</small>
        </h2>
        <Selo status={draft.status} />
      </div>
      <p className="muted plj-meta">
        {draft.kindLabel} · proposto em {formatDate(draft.createdAt, true)}
        {draft.origin === 'conselho' && ' · veio de um conselho'}
        {draft.request && ` · ajuste pedido: "${draft.request}"`}
        {draft.decidedAt && ` · decidido em ${formatDate(draft.decidedAt, true)}`}
      </p>
      {draft.status === 'recusado' && draft.reason && <p className="plj-motivo">Motivo da recusa: {draft.reason}</p>}
      {draft.oculto ? <p className="plj-aviso">{draft.avisoOculto}</p> : !compacto && <Conteudo c={draft.content || {}} />}
      {err && (
        <p className="form-error" role="alert">
          {err}
        </p>
      )}
      {aberto && podeDecidir && (
        <>
          {AVISO_APROVAR[draft.kind] && <p className="plj-aviso">{AVISO_APROVAR[draft.kind]}</p>}
          {modo && (
            <label className="field">
              <span className="field-label">{modo === 'recusar' ? 'Por que recusa? (volta para a IA)' : 'O que a IA deve ajustar?'}</span>
              <textarea className="input" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} />
            </label>
          )}
          <div className="pdados-actions">
            {modo ? (
              <>
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => (setModo(null), setTexto(''))}>
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || !texto.trim()}
                  onClick={() => (modo === 'recusar' ? run('reject', { reason: texto }, 'Rascunho recusado. O motivo volta para a IA.') : run('adjust', { pedido: texto }, 'A IA gerou uma versão nova.'))}
                >
                  {busy && modo === 'ajustar' ? 'A IA está ajustando…' : modo === 'recusar' ? 'Recusar' : 'Pedir ajuste'}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setModo('recusar')}>
                  Recusar
                </button>
                {draft.aceitaAjuste && (
                  <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setModo('ajustar')}>
                    Pedir ajuste
                  </button>
                )}
                {draft.oculto ? (
                  // Ninguém aprova o que não vê: a matriz da EC11 vale também para o dono.
                  <p className="plj-aviso">Este rascunho tem números do financeiro, e o seu perfil não tem acesso ao financeiro (a EC11 define isso). Peça à EC11 para liberar.</p>
                ) : (
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run('approve', {}, 'Aprovado. Agora vale como oficial.')}>
                    Aprovar
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}
      {aberto && !podeDecidir && <p className="muted">Só o dono aprova, recusa ou pede ajuste.</p>}
    </article>
  );
}
