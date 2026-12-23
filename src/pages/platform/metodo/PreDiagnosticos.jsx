// Pré-diagnósticos recebidos pelo site (só proprietários da EC11): respostas, pontos cegos, escolha e conversão.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { PageHead, ErrorState, LoadingRows, EmptyState, formatDate } from '../common.jsx';
import { Pill } from '../penn/ui.jsx';
import './metodo.css';

const NOME = { penn: 'PENN', consultivo: 'Diagnóstico Consultivo', conversa: 'Conversa de 30 minutos' };
const ROTA = { sem_clareza: 'Sem clareza da dor', sem_urgencia: 'Dor sem urgência', erp_primeiro: 'Dado sem ERP: ERP primeiro', assinatura: 'Dado com ERP: assinatura', dor_ampla: 'Dor ampla', agente_area: 'Dor de uma área', oferta_do_mes: 'Já recebeu oferta no mês' };
const GRAV = { alta: 'danger', media: 'warn', baixa: 'neutral' };
const ROTULO = {
  setor: 'Setor',
  funcionarios: 'Pessoas',
  faturamento: 'Faturamento',
  p2: 'Controle dos números',
  p3: 'Dores',
  p4: 'Custo da dor',
  p5: 'Se nada mudar',
  p6: 'Se resolver',
  p7: 'Quem cuida da gestão',
};

export default function PreDiagnosticos() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [aberto, setAberto] = useState(null);
  const load = useCallback(async () => {
    setError('');
    try {
      setD(await api('/metodo/pre-diagnosticos'));
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!d) return <LoadingRows rows={4} />;
  const m = d.metricas;
  const pct = (n) => (m.total ? `${Math.round((n / m.total) * 100)}%` : '0%');
  return (
    <>
      <PageHead title="Pré-diagnósticos" lede="Quem respondeu as 7 perguntas no site, os pontos cegos que o motor apontou e o que a pessoa escolheu. Os pontos cegos saem do Banco de Críticas." />
      <section className="panel metodo-metricas">
        {[
          ['Respondidos', m.total, ''],
          ['Escolheram o PENN', m.escolheuPenn, pct(m.escolheuPenn)],
          ['Escolheram o Consultivo', m.escolheuConsultivo, pct(m.escolheuConsultivo)],
          ['Pediram a conversa', m.escolheuConversa || 0, pct(m.escolheuConversa || 0)],
          ['Sem escolha', m.semEscolha, pct(m.semEscolha)],
          ['Criaram a conta', m.contas, pct(m.contas)],
        ].map(([l, v, p]) => (
          <div key={l}>
            <b>{v}</b>
            <span>
              {l}
              {p ? ` · ${p}` : ''}
            </span>
          </div>
        ))}
      </section>
      {d.lista.length === 0 ? (
        <section className="panel">
          <EmptyState title="Nenhum pré-diagnóstico ainda" text="Quando alguém responder no site (/pre-diagnostico), aparece aqui." />
        </section>
      ) : (
        <section className="panel">
          <ul className="criticas-lista">
            {d.lista.map((x) => (
              <li key={x.id}>
                <button className="critica-linha" onClick={() => setAberto(aberto === x.id ? null : x.id)} aria-expanded={aberto === x.id}>
                  <span className="critica-cod">{formatDate(x.criadoEm)}</span>
                  <span className="critica-txt">
                    <b>
                      {x.empresa} · {x.nome}
                    </b>
                    <small>
                      {x.respostas.setor} · {x.respostas.funcionarios} · {x.email}
                      {x.telefone ? ` · ${x.telefone}` : ''}
                    </small>
                  </span>
                  <span className="critica-tags">
                    <Pill>Recomendado: {NOME[x.recomendado]}</Pill>
                    {x.resultado?.rota && <Pill>{ROTA[x.resultado.rota] || x.resultado.rota}</Pill>}
                    {x.escolha ? <Pill tone="ok">Escolheu {NOME[x.escolha]}</Pill> : <Pill tone="warn">Sem escolha</Pill>}
                    {x.cliente && <Pill tone="ok">Conta: {x.cliente}</Pill>}
                  </span>
                </button>
                {aberto === x.id && (
                  <div className="critica-detalhe">
                    <div>
                      <h4>Pontos cegos</h4>
                      {x.resultado.pontos.length === 0 && <p>Nenhum com âncora nas respostas.</p>}
                      {x.resultado.pontos.map((p) => (
                        <p key={p.codigo}>
                          <Pill tone={GRAV[p.gravidade]}>{p.gravidade}</Pill> <b>{p.codigo}</b> {p.critica}
                          <br />
                          <small className="muted">
                            Âncora ({p.ancora.sobre}): “{p.ancora.trecho}”{p.proximaPergunta ? ` · Próxima pergunta: ${p.proximaPergunta}` : ''}
                          </small>
                        </p>
                      ))}
                    </div>
                    <div>
                      <h4>Por que recomendou</h4>
                      <p>{x.resultado.motivo}</p>
                    </div>
                    <div>
                      <h4>Respostas</h4>
                      {Object.entries(ROTULO)
                        .filter(([k]) => x.respostas[k])
                        .map(([k, l]) => (
                          <p key={k}>
                            <b>{l}:</b> {x.respostas[k]}
                          </p>
                        ))}
                    </div>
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
