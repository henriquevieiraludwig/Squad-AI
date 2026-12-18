// Aba Diagnóstico: o dono responde o questionário guiado; a IA propõe o diagnóstico (rascunho) e o dono decide.
import { useEffect, useState } from 'react';
import { api } from '../../../../api.js';
import { formatDate } from '../../common.jsx';
import Rascunho from './Rascunho.jsx';

export default function AbaDiagnostico({ estado, abertos, reload, notify }) {
  const { questionario, podeDecidir } = estado;
  const [resp, setResp] = useState(estado.respostas || {});
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => setResp(estado.respostas || {}), [estado.respostas]);

  const salvar = async () => api('/planejamento/diagnostico/respostas', { method: 'PUT', body: { respostas: resp } });
  const run = async (tipo, fn, ok) => {
    setBusy(tipo);
    setErr('');
    try {
      await fn();
      notify?.(ok);
      await reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy('');
    }
  };
  const pendente = abertos.find((d) => d.kind === 'diagnostico');

  return (
    <>
      {pendente && <Rascunho draft={pendente} podeDecidir={podeDecidir} onChange={reload} notify={notify} />}
      {estado.diagnostico && <Rascunho draft={estado.diagnostico} podeDecidir={false} onChange={reload} />}

      <section className="panel">
        <div className="panel-head">
          <h2>Questionário guiado</h2>
          {estado.respostasSalvasEm && <small className="muted">Salvo em {formatDate(estado.respostasSalvasEm, true)}</small>}
        </div>
        {questionario.provisorio && <p className="plj-aviso">{questionario.aviso}</p>}
        {estado.avisoOculto && <p className="plj-aviso">{estado.avisoOculto}</p>}
        {questionario.blocos.map((b) => (
          <fieldset key={b.id} className="plj-bloco" disabled={!podeDecidir}>
            <legend>{b.titulo}</legend>
            {b.perguntas.map((p) => (
              <label key={p.id} className="field">
                <span className="field-label">
                  {p.texto}
                  {p.obrigatoria ? '' : ' (opcional)'}
                </span>
                <textarea className="input" rows={2} value={resp[p.id] || ''} onChange={(e) => setResp({ ...resp, [p.id]: e.target.value })} />
              </label>
            ))}
          </fieldset>
        ))}
        {err && (
          <p className="form-error" role="alert">
            {err}
          </p>
        )}
        {podeDecidir ? (
          <div className="pdados-actions">
            <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => run('salvar', salvar, 'Respostas salvas.')}>
              Salvar respostas
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={Boolean(busy)}
              onClick={() =>
                run(
                  'gerar',
                  async () => {
                    await salvar();
                    await api('/planejamento/diagnostico/gerar', { method: 'POST' });
                  },
                  'A IA propôs o diagnóstico. Revise e decida.',
                )
              }
            >
              {busy === 'gerar' ? 'A IA está escrevendo…' : pendente || estado.diagnostico ? 'Pedir novo diagnóstico à IA' : 'Gerar diagnóstico com a IA'}
            </button>
          </div>
        ) : (
          <p className="muted">O dono responde o questionário e decide o diagnóstico com a IA.</p>
        )}
      </section>
    </>
  );
}
