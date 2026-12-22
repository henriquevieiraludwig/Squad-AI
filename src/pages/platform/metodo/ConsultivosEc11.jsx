// Console da EC11: os clientes com o Diagnóstico Consultivo. O consultor abre o de quem liberou a condução.
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../../../api.js';
import { PageHead, ErrorState, LoadingRows, EmptyState, formatDate } from '../common.jsx';
import { Pill } from '../penn/ui.jsx';
import Consultivo from '../penn/Consultivo.jsx';
import './metodo.css';

export default function ConsultivosEc11({ notify }) {
  const { orgId } = useParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      setD(await api('/metodo/consultivos'));
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!d) return <LoadingRows rows={4} />;
  if (orgId) {
    const c = d.clientes.find((x) => String(x.id) === orgId);
    return (
      <>
        <p>
          <Link to="/app/metodo/consultivos">Voltar aos clientes</Link>
        </p>
        <Consultivo notify={notify} base={`/metodo/consultivos/${orgId}`} titulo={`Diagnóstico Consultivo · ${c?.nome || 'cliente'}`} />
      </>
    );
  }
  return (
    <>
      <PageHead title="Consultivos" lede="Os clientes que assinaram o Diagnóstico Consultivo. Você conduz o de quem liberou a EC11; o dono do cliente confirma cada dor." />
      {d.clientes.length === 0 ? (
        <EmptyState title="Nenhum cliente com o Consultivo" text="Defina a assinatura do cliente em Clientes." />
      ) : (
        <section className="panel">
          <ul className="proc-lista">
            {d.clientes.map((c) => (
              <li key={c.id}>
                {c.liberado ? (
                  <Link className="critica-linha" to={`/app/metodo/consultivos/${c.id}`}>
                    <span className="critica-txt">
                      <b>{c.nome}</b>
                      <small>
                        {c.confirmadas} dor(es) confirmada(s), {c.pendentes} para revisar{c.atualizadoEm ? ` · mexido em ${formatDate(c.atualizadoEm)}` : ''}
                      </small>
                    </span>
                    <span className="critica-tags">
                      <Pill tone="ok">Liberado</Pill>
                    </span>
                  </Link>
                ) : (
                  <div className="critica-linha">
                    <span className="critica-txt">
                      <b>{c.nome}</b>
                      <small>O dono ainda não liberou a EC11 para conduzir (em Planejamento &gt; Diagnóstico Consultivo).</small>
                    </span>
                    <span className="critica-tags">
                      <Pill>Aguardando o dono</Pill>
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
