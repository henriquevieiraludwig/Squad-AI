// Painel financeiro (Onda 3): leitura do mês a partir das cargas aprovadas, com as fórmulas oficiais.
// Todo número mostra fonte, período, filtro e porta de origem; sem fonte aprovada, não aparece número (RN-01, RN-14).
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { EmptyState, ErrorState, LoadingRows, PageHead, formatDate } from '../common.jsx';
import { SourceTag } from './ui.jsx';
import Select from '../../../components/Select.jsx';

const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const PORTA_KIND = { api: 'nativo', planilha: 'importado', pdf: 'extraido' };
const mesLabel = (p) => {
  const [y, m] = p.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

const CARDS = [
  ['faturamento', 'Faturamento'],
  ['margemContribuicao', 'Margem de contribuição'],
  ['pontoEquilibrio', 'Ponto de equilíbrio'],
  ['resultado', 'Resultado'],
  ['cmv', 'CMV'],
  ['custoFixo', 'Custo fixo'],
];

function Origem({ origem }) {
  if (!origem) return null;
  const c = origem.cargas?.[0];
  const detail = [c?.arquivo, c?.aprovadaEm && `carga aprovada em ${formatDate(c.aprovadaEm)}`, `período ${origem.periodo}`, origem.filtro].filter(Boolean).join(' · ');
  return <SourceTag kind={PORTA_KIND[origem.porta] || 'importado'} detail={detail} />;
}

export default function Financeiro({ embedded = false, podeAgir = true }) {
  const [periods, setPeriods] = useState(null);
  const [period, setPeriod] = useState('');
  const [d, setD] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/finance/periods')
      .then((r) => {
        setPeriods(r.periods);
        setPeriod(r.periods[0] || new Date().toISOString().slice(0, 7));
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!period) return;
    setD(null);
    api(`/finance/kpis?period=${period}`)
      .then(setD)
      .catch((e) => setError(e.message));
  }, [period]);

  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />;
  if (!periods || !d) return <LoadingRows rows={4} />;

  return (
    <>
      <PageHead title={embedded ? 'Indicadores do mês' : 'Painel financeiro'} lede={embedded ? 'Calculados pelas fórmulas oficiais a partir das cargas aprovadas.' : 'Faturamento, margem, ponto de equilíbrio e resultado do mês, calculados pelas fórmulas oficiais a partir das cargas aprovadas.'}>
        {periods.length > 1 && (
          <label className="field fin-period">
            <span className="field-label">Mês</span>
            <Select className="input" value={period} onChange={(e) => setPeriod(e.target.value)}>
              {periods.map((p) => (
                <option key={p} value={p}>
                  {mesLabel(p)}
                </option>
              ))}
            </Select>
          </label>
        )}
      </PageHead>

      {d.status !== 'ok' ? (
        <EmptyState title={d.status === 'sem_fonte' ? 'Sem fonte de dados aprovada' : `Sem carga aprovada em ${mesLabel(period)}`} text={d.avisos?.[0]}>
          {podeAgir && (
            <Link to="/app/fundacao" className="btn btn-primary">
              Ir para a Fundação
            </Link>
          )}
        </EmptyState>
      ) : (
        <>
          <p className="fin-origin">
            <Origem origem={d.origem} />
          </p>
          <ul className="pkpis fin-kpis">
            {CARDS.filter(([k]) => d.kpis[k]).map(([k, label]) => {
              const x = d.kpis[k];
              const tone = k === 'resultado' ? (x.valor >= 0 ? 'tone-ok' : 'tone-danger') : '';
              return (
                <li key={k} className={tone}>
                  <span>{label}</span>
                  <strong>{brl(x.valor)}</strong>
                  {x.percentual !== undefined && <small className="muted">{x.percentual.toLocaleString('pt-BR')}% do faturamento</small>}
                  <small className="fin-formula">{x.formula}</small>
                </li>
              );
            })}
          </ul>

          {d.kpis.margemContribuicao?.reservas?.length > 0 && (
            <p className="fin-note">
              Sem lançamento de {d.kpis.margemContribuicao.reservas.map((r) => `${r.item} (reserva de ${r.percentual}%: ${brl(r.valor)})`).join(' e ')}: a margem usa a reserva oficial, registrada na origem do número.
            </p>
          )}
          {d.avisos.map((a) => (
            <p key={a} className="fin-note fin-warn">
              {a}
            </p>
          ))}

          {d.dre.length > 0 && (
            <section className="panel">
              <div className="panel-head">
                <h2>DRE de {mesLabel(period)}</h2>
              </div>
              <div className="ptable-wrap">
                <table className="ptable fin-dre">
                  <tbody>
                    {d.dre.map((l) => (
                      <tr key={l.linha} className={l.total ? 'is-total' : ''}>
                        <td>
                          {l.linha}
                          {l.reserva && <span className="muted"> · reserva oficial</span>}
                        </td>
                        <td className="num">{brl(l.valor)}</td>
                        <td className="num muted">{d.categorias.faturamento ? `${((l.valor / d.categorias.faturamento) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}
