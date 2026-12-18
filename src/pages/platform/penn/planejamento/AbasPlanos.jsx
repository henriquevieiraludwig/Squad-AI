// Abas Plano geral e Setores: o plano oficial vigente (objetivos, metas e ações com a situação das tarefas) e o
// rascunho em aberto da IA, que só vale com o "Aprovar" do dono. Pedir proposta: só o dono (o servidor confere).
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../../api.js';
import { EmptyState, ErrorState, LoadingRows } from '../../common.jsx';
import { Pill } from '../ui.jsx';
import Rascunho from './Rascunho.jsx';
import { fmtData } from './ConteudoPlanos.jsx';

function usePlanos(reloadEstado) {
  const [planos, setPlanos] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    setErr('');
    setPlanos(await api('/planos'));
  }, []);
  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [load]);
  const mudou = async () => {
    await load();
    await reloadEstado?.();
  };
  return { planos, err, setErr, load, mudou };
}

function useGerar(path, ok, notify, depois) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const gerar = async () => {
    setBusy(true);
    setErr('');
    try {
      await api(path, { method: 'POST' });
      notify?.(ok);
      await depois();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, err, gerar };
}

const tomTarefa = (a) => (a.state === 6 ? 'ok' : a.atrasada ? 'danger' : 'neutral');

// Objetivos oficiais (aprovados ou criados à mão), com metas e as ações que viraram tarefa.
function ObjetivosOficiais({ objetivos, vazio, mostrarPai = false }) {
  if (!objetivos.length) return <p className="muted">{vazio}</p>;
  return (
    <ol className="plj-objetivos">
      {objetivos.map((o) => (
        <li key={o.id}>
          <strong>{o.title}</strong>
          <span className="muted">
            {fmtData(o.start)} a {fmtData(o.end)}
          </span>
          {mostrarPai &&
            (o.paiEncerrado ? (
              <p className="plj-vinculo plj-encerrado">
                Objetivo da empresa encerrado{o.parentTitulo ? ` (${o.parentTitulo})` : ''}: reveja este objetivo do setor.
              </p>
            ) : (
              <p className="plj-vinculo muted">
                Ligado ao objetivo da empresa: <strong>{o.parentTitulo || '—'}</strong>
              </p>
            ))}
          {o.metas.length > 0 && (
            <ul className="plj-metas">
              {o.metas.map((m) => (
                <li key={m.id}>
                  {m.title}
                  <small className="muted">{m.kind === 'indicador' ? ` · indicador ${m.kpiId}${m.alvoOculto ? ' (alvo visível só para o Financeiro)' : m.target !== null && m.target !== undefined ? `, alvo ${Number(m.target).toLocaleString('pt-BR')}` : ''}` : ' · medida pelas tarefas'}</small>
                </li>
              ))}
            </ul>
          )}
          {o.acoes.length > 0 ? (
            <ul className="plj-tarefas">
              {o.acoes.map((a) => (
                <li key={a.id}>
                  <span>{a.what}</span>
                  <small className="muted">
                    {a.responsavel} · {fmtData(a.dueDate)}
                  </small>
                  <Pill tone={tomTarefa(a)}>{a.atrasada ? `${a.estado} · atrasada` : a.estado}</Pill>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Sem ações no plano ainda.</p>
          )}
        </li>
      ))}
    </ol>
  );
}

const Erro = ({ msg }) =>
  msg ? (
    <p className="form-error" role="alert">
      {msg}
    </p>
  ) : null;

export function AbaPlanoGeral({ reload, notify }) {
  const { planos, err, setErr, load, mudou } = usePlanos(reload);
  const g = useGerar('/planos/geral/gerar', 'A IA propôs o plano geral. Revise e decida.', notify, mudou);
  if (err) return <ErrorState message={err} onRetry={() => load().catch((e) => setErr(e.message))} />;
  if (!planos) return <LoadingRows rows={4} />;
  const { geral, podeDecidir } = planos;
  if (!geral.objetivos.length) {
    return (
      <EmptyState title="Primeiro a estratégia" text="O plano geral nasce dos objetivos da empresa aprovados. Aprove o planejamento na aba Estratégia.">
        <Link className="btn btn-secondary" to="/app/planejamento/estrategia">
          Ir para a Estratégia
        </Link>
      </EmptyState>
    );
  }
  return (
    <>
      {podeDecidir && (
        <div className="org-toolbar">
          <button type="button" className="btn btn-primary" disabled={g.busy} onClick={g.gerar}>
            {g.busy ? 'A IA está escrevendo…' : geral.aberto || geral.aprovado ? 'Pedir nova proposta à IA' : 'Propor plano geral com a IA'}
          </button>
        </div>
      )}
      <Erro msg={g.err} />
      {geral.aberto && <Rascunho draft={geral.aberto} podeDecidir={podeDecidir} onChange={mudou} notify={notify} />}
      <section className="panel">
        <div className="panel-head">
          <h2>Plano geral oficial</h2>
          {geral.aprovado && <small className="muted">{geral.vigente ? `Última aprovação: versão ${geral.aprovado.version}` : 'O plano aprovado é de um planejamento já substituído: peça nova proposta.'}</small>}
        </div>
        <ObjetivosOficiais objetivos={geral.objetivos} vazio="Nenhum objetivo da empresa ativo." />
      </section>
    </>
  );
}

function Setor({ s, podeDecidir, notify, mudou, geralAprovado }) {
  const g = useGerar(`/planos/setores/${s.id}/gerar`, `A IA propôs o plano de ${s.label}. Revise e decida.`, notify, mudou);
  return (
    <section className="panel plj-setor">
      <div className="panel-head">
        <h2>{s.label}</h2>
        <span className="muted">{s.responsavel ? `Responsável: ${s.responsavel}` : 'Sem responsável nomeado'}</span>
      </div>
      {podeDecidir && geralAprovado && (
        <div className="org-toolbar">
          <button type="button" className="btn btn-secondary btn-sm" disabled={g.busy} onClick={g.gerar}>
            {g.busy ? 'A IA está escrevendo…' : s.aberto || s.aprovado ? 'Pedir nova proposta à IA' : 'Propor plano do setor com a IA'}
          </button>
        </div>
      )}
      <Erro msg={g.err} />
      {s.aberto && <Rascunho draft={s.aberto} podeDecidir={podeDecidir} onChange={mudou} notify={notify} />}
      <h3 className="plj-sub">Plano oficial do setor</h3>
      <ObjetivosOficiais objetivos={s.objetivos} mostrarPai vazio="Este setor ainda não tem objetivos aprovados." />
    </section>
  );
}

export function AbaSetores({ reload, notify }) {
  const { planos, err, setErr, load, mudou } = usePlanos(reload);
  if (err) return <ErrorState message={err} onRetry={() => load().catch((e) => setErr(e.message))} />;
  if (!planos) return <LoadingRows rows={4} />;
  const geralAprovado = Boolean(planos.geral.vigente);
  if (!planos.setores.length) return <EmptyState title="Nenhum setor ativo" text="Ative as áreas da empresa em Sala do Dono · Departamentos." />;
  return (
    <>
      {!geralAprovado && (
        <p className="plj-aviso">
          {planos.geral.aprovado ? 'O plano geral aprovado é de um planejamento já substituído. Aprove um plano geral novo, na aba Plano geral, para propor os planos dos setores.' : 'Os planos dos setores nascem do plano geral aprovado. Aprove o plano geral primeiro, na aba Plano geral.'}
        </p>
      )}
      {planos.avisoOculto && <p className="muted">{planos.avisoOculto}</p>}
      {planos.setores.map((s) => (
        <Setor key={s.id} s={s} podeDecidir={planos.podeDecidir} notify={notify} mudou={mudou} geralAprovado={geralAprovado} />
      ))}
    </>
  );
}
