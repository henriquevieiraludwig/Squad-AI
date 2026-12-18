// Aba Estratégia: a IA propõe o planejamento (missão, visão, objetivos e metas) a partir do diagnóstico aprovado.
// Os objetivos oficiais (aprovados ou criados à mão) aparecem embaixo, iguais aos da Sala do Dono.
import { useState } from 'react';
import { api } from '../../../../api.js';
import { EmptyState } from '../../common.jsx';
import Rascunho from './Rascunho.jsx';
import { Estrategia } from '../Organizacao.jsx';

export default function AbaEstrategia({ estado, abertos, reload, notify }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const { podeDecidir } = estado;
  const pendente = abertos.find((d) => d.kind === 'planejamento');
  const gerar = async () => {
    setBusy(true);
    setErr('');
    try {
      await api('/planejamento/estrategia/gerar', { method: 'POST' });
      notify?.('A IA propôs o planejamento. Revise e decida.');
      await reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {!estado.diagnostico ? (
        <EmptyState title="Comece pelo diagnóstico" text="O planejamento estratégico nasce do diagnóstico aprovado pelo dono. Responda o questionário na aba Diagnóstico." />
      ) : (
        podeDecidir && (
          <div className="org-toolbar">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={gerar}>
              {busy ? 'A IA está escrevendo…' : pendente || estado.planejamento ? 'Pedir nova proposta à IA' : 'Propor planejamento com a IA'}
            </button>
          </div>
        )
      )}
      {err && (
        <p className="form-error" role="alert">
          {err}
        </p>
      )}
      {pendente && <Rascunho draft={pendente} podeDecidir={podeDecidir} onChange={reload} notify={notify} />}
      {estado.planejamento && <Rascunho draft={estado.planejamento} podeDecidir={false} onChange={reload} />}
      <section className="panel">
        <div className="panel-head">
          <h2>Objetivos oficiais da empresa</h2>
        </div>
        {/* key: recarrega os objetivos oficiais quando um planejamento é aprovado */}
        <Estrategia key={estado.planejamento?.id || 0} embedded notify={notify} />
      </section>
    </>
  );
}
