// Assinatura da empresa: plano, teste grátis e pagamento no Stripe (o cartão é digitado na página do Stripe).
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../../api.js';
import { useAuth } from '../../../auth.jsx';
import { PageHead, ErrorState, LoadingRows, formatDate } from '../common.jsx';
import { Pill } from '../penn/ui.jsx';

const STATUS = {
  trialing: ['Em teste grátis', 'ok'],
  active: ['Ativa', 'ok'],
  past_due: ['Pagamento atrasado', 'warn'],
  unpaid: ['Sem pagamento', 'danger'],
  canceled: ['Cancelada', 'danger'],
  incomplete: ['Pagamento não concluído', 'warn'],
  incomplete_expired: ['Pagamento não concluído', 'danger'],
  paused: ['Pausada', 'warn'],
  pendente: ['Falta colocar o cartão', 'warn'],
};

export default function Assinatura({ notify }) {
  const { refresh } = useAuth();
  const [params] = useSearchParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const voltouOk = params.get('ok') === '1';

  const load = useCallback(async () => {
    setError('');
    try {
      setD(await api('/assinatura'));
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  // Voltando do Stripe: o webhook confirma em segundos; confere algumas vezes e libera o app.
  useEffect(() => {
    if (!voltouOk || !d || ['trialing', 'active'].includes(d.status)) return undefined;
    const t = setTimeout(async () => {
      await load();
      await refresh?.();
    }, 3000);
    return () => clearTimeout(t);
  }, [voltouOk, d, load, refresh]);

  async function ir(caminho, body) {
    setBusy(caminho);
    try {
      const { url } = await api(caminho, { method: 'POST', body });
      window.location.assign(url);
    } catch (err) {
      notify(err.message, 'error');
      setBusy('');
    }
  }

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!d) return <LoadingRows rows={3} />;
  const plano = d.opcoes.find((o) => o.id === d.plano);
  const [rotulo, tom] = STATUS[d.status] || ['Sem assinatura', 'neutral'];
  const liberada = ['trialing', 'active'].includes(d.status);

  return (
    <>
      <PageHead title="Assinatura" lede={plano ? `${plano.nome}: ${plano.resumo}` : 'Escolha como a sua empresa vai usar o PENN.'} />
      {voltouOk && !liberada && (
        <div className="form-alert" role="status">
          Recebemos você de volta do pagamento. Estamos confirmando com o Stripe…
        </div>
      )}
      {params.get('cancelado') === '1' && !liberada && (
        <div className="form-alert" role="status">
          O pagamento não foi concluído. Você pode tentar de novo quando quiser.
        </div>
      )}
      <section className="panel" style={{ display: 'grid', gap: 12 }}>
        <p>
          Situação: <Pill tone={tom}>{rotulo}</Pill>
          {d.status === 'trialing' && d.testeAte && <> · teste até {formatDate(d.testeAte)}, depois a cobrança começa no cartão cadastrado</>}
        </p>
        {d.temPortal && d.podeMexer && (
          <div>
            <button className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => ir('/assinatura/portal')}>
              Gerenciar assinatura (cartão, faturas, cancelar)
            </button>
          </div>
        )}
        {!d.podeMexer && !liberada && <p className="muted">Só o dono da empresa ativa a assinatura. Avise o dono.</p>}
      </section>

      {!liberada && d.podeMexer && (
        <section className="panel">
          <h2>{d.plano ? 'Ativar a assinatura' : 'Escolha o plano'}</h2>
          <div
            className="assinatura-planos"
            style={{
              display: 'grid',
              gap: 16,
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            }}
          >
            {d.opcoes
              .filter((o) => !d.plano || o.id === d.plano || !d.exigida)
              .map((o) => (
                <article key={o.id} className="panel" style={{ display: 'grid', gap: 10, margin: 0 }}>
                  <h3 style={{ margin: 0 }}>{o.nome}</h3>
                  <p style={{ margin: 0 }}>{o.resumo}</p>
                  <ul style={{ margin: 0, paddingLeft: 18 }}>
                    {o.itens.map((i) => (
                      <li key={i}>{i}</li>
                    ))}
                  </ul>
                  {o.diasDeTeste > 0 && <p className="muted">{o.diasDeTeste} dias grátis. O cartão é pedido agora e a cobrança só começa depois do teste; cancele antes e não paga nada.</p>}
                  {o.disponivel ? (
                    <button className="btn btn-primary" disabled={Boolean(busy)} onClick={() => ir('/assinatura/checkout', { plano: o.id })}>
                      {busy ? 'Abrindo o pagamento…' : o.diasDeTeste > 0 ? `Colocar o cartão e começar os ${o.diasDeTeste} dias` : 'Assinar'}
                    </button>
                  ) : (
                    <p className="muted">A assinatura online deste plano ainda não foi ligada. A EC11 entra em contato.</p>
                  )}
                </article>
              ))}
          </div>
        </section>
      )}
    </>
  );
}
