// Trilha de auditoria (somente leitura): quem fez o quê, quando, antes e depois. O banco não deixa alterar.
import { useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { ErrorState, LoadingRows, formatDate } from '../common.jsx';
import { Pill } from './ui.jsx';

const LABEL = {
  tarefa_criada: 'Criou tarefa',
  tarefa_proposta: 'Propôs tarefa',
  tarefa_agendada: 'Aprovou e agendou tarefa',
  tarefa_confirmada: 'Confirmou tarefa',
  tarefa_validada: 'Validou evidência',
  tarefa_ajuste_pedido: 'Pediu ajuste na evidência',
  diretriz_criada: 'Criou diretriz',
  diretriz_editada: 'Editou diretriz',
  diretriz_revogada: 'Revogou diretriz',
  penn_fragmento: 'Acrescentou ao PENN',
  mapa_responsaveis_alterado: 'Alterou mapa de responsáveis',
  aprovacao_aprovada: 'Aprovou ação',
  aprovacao_recusada: 'Recusou ação',
  acao_preparada: 'Preparou ação para aprovação',
  acao_executada: 'Executou ação',
  interlocutor_criado: 'Criou o interlocutor PENN',
};

export default function Auditoria() {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api('/audit')
      .then((r) => setRows(r.entries))
      .catch((e) => setError(e.message));
  }, []);
  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <h1>Auditoria</h1>
          <p>Registro imutável de quem fez o quê e quando. Ninguém altera nem apaga, nem pela plataforma nem pelo banco.</p>
        </div>
      </div>
      {error && <ErrorState message={error} />}
      {!rows && !error && <LoadingRows rows={6} />}
      {rows && (
        <section className="panel ptable-wrap">
          <table className="ptable">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Quem</th>
                <th>O quê</th>
                <th>Detalhe</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="tabular">{formatDate(r.at, true)}</td>
                  <td>
                    <Pill tone={r.actorType === 'agente' ? 'gold' : 'neutral'}>{r.actorType === 'agente' ? 'Gestor de IA' : r.actorType === 'sistema' ? 'Sistema' : r.actorLabel || 'Pessoa'}</Pill>
                  </td>
                  <td>{LABEL[r.action] || r.action}</td>
                  <td className="muted paudit-detail">{summarize(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="muted" style={{ padding: 16 }}>Nada registrado ainda.</p>}
        </section>
      )}
    </>
  );
}

function summarize(r) {
  const a = r.after || {};
  return a.what || a.text || a.motivo || a.acao || (a.state ? `Etapa ${a.state}` : '') || `${r.entity} ${r.entityId || ''}`;
}
