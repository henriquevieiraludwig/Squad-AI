// Console da plataforma (EC11): pedidos de titulares recebidos pelo site, exclusões de empresa a executar e
// pedidos de cancelamento. Cada resposta fica registrada (e na auditoria).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api.js';
import { PEDIDOS_TITULAR } from '../../../shared/legal.js';
import { PageHead, ErrorState, LoadingRows } from '../platform/common.jsx';

const data = (v) => (v ? new Date(v).toLocaleDateString('pt-BR') : '');

function Resposta({ rotulo, onSend, extra }) {
  const [txt, setTxt] = useState('');
  return (
    <div className="pconta-linha">
      <input className="input" aria-label={rotulo} placeholder={rotulo} value={txt} onChange={(e) => setTxt(e.target.value)} />
      <button className="btn btn-secondary btn-sm" disabled={!txt.trim()} onClick={() => onSend(txt, 'concluida')}>
        Concluir
      </button>
      {extra && (
        <button className="btn btn-ghost btn-sm" disabled={!txt.trim()} onClick={() => onSend(txt, 'recusada')}>
          Recusar com motivo
        </button>
      )}
    </div>
  );
}

export default function PrivacidadeConsole({ notify }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState('');
  const [confirmar, setConfirmar] = useState({});
  const load = useCallback(() => api('/platform/privacidade').then(setD).catch((e) => setErro(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);
  const call = async (fn, ok) => {
    try {
      await fn();
      notify(ok);
      await load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };
  if (erro) return <ErrorState message={erro} onRetry={load} />;
  if (!d) return <LoadingRows rows={3} />;
  const pendentes = d.pedidos.filter((p) => p.status === 'pendente');
  return (
    <>
      <PageHead title="Privacidade e cancelamentos" lede="Pedidos de titulares pelo site, exclusões de empresa a executar e pedidos de cancelamento. Prazo dos titulares: 15 dias." />

      <section className="panel">
        <div className="panel-head">
          <h2>Exclusões de empresa ({d.exclusoes.length})</h2>
        </div>
        {d.exclusoes.length === 0 && <p className="muted">Nenhum pedido aberto.</p>}
        <ul className="plist">
          {d.exclusoes.map((e) => (
            <li key={e.id} className="prow prow-col">
              <div>
                <strong>{e.empresa}</strong>
                <span className="muted">
                  Pedido em {data(e.em)} · prazo {data(e.prazo)}
                  {e.motivo ? ` · "${e.motivo}"` : ''}
                </span>
              </div>
              <p className="muted">Apaga a empresa e tudo o que é dela. A trilha de auditoria fica. Não tem volta.</p>
              <div className="pconta-linha">
                <input className="input" aria-label="Confirmação" placeholder="Digite EXCLUIR" value={confirmar[e.id] || ''} onChange={(ev) => setConfirmar({ ...confirmar, [e.id]: ev.target.value })} />
                <button
                  className="btn btn-primary btn-sm"
                  disabled={confirmar[e.id] !== 'EXCLUIR'}
                  onClick={() => call(() => api(`/platform/exclusoes/${e.id}/executar`, { method: 'POST', body: { confirm: 'EXCLUIR' } }), `Dados de ${e.empresa} excluídos.`)}
                >
                  Executar exclusão
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Cancelamentos ({d.cancelamentos.length})</h2>
        </div>
        {d.cancelamentos.length === 0 && <p className="muted">Nenhum pedido aberto.</p>}
        <ul className="plist">
          {d.cancelamentos.map((c) => (
            <li key={c.id} className="prow prow-col">
              <div>
                <strong>{c.empresa}</strong>
                <span className="muted">
                  Pedido nº {c.id} em {data(c.em)}
                  {c.motivo ? ` · "${c.motivo}"` : ''}
                </span>
              </div>
              <Resposta rotulo="O que foi feito (encerramento, reembolso)" onSend={(txt) => call(() => api(`/platform/cancelamentos/${c.id}/concluir`, { method: 'POST', body: { response: txt } }), 'Cancelamento concluído.')} />
            </li>
          ))}
        </ul>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Pedidos de titulares pelo site ({pendentes.length} abertos)</h2>
        </div>
        {d.pedidos.length === 0 && <p className="muted">Nenhum pedido.</p>}
        <ul className="plist">
          {d.pedidos.map((p) => (
            <li key={p.id} className="prow prow-col">
              <div>
                <strong>
                  nº {p.id} · {PEDIDOS_TITULAR[p.tipo] || p.tipo}
                </strong>
                <span className="muted">
                  {p.nome} · {p.email} · {data(p.em)}
                  {p.status === 'pendente' ? ` · prazo ${data(p.prazo)}` : ` · ${p.status === 'concluida' ? 'concluído' : 'recusado'} em ${data(p.concluidoEm)}`}
                </span>
              </div>
              {p.detalhe && <p className="muted">"{p.detalhe}"</p>}
              {p.resposta && <p>Resposta: {p.resposta}</p>}
              {p.status === 'pendente' && (
                <Resposta
                  extra
                  rotulo="Resposta dada à pessoa"
                  onSend={(txt, status) => call(() => api(`/platform/privacidade/${p.id}/responder`, { method: 'POST', body: { response: txt, status } }), 'Pedido respondido.')}
                />
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
