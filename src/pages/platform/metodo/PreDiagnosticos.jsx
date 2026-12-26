// Pré-diagnósticos recebidos pelo site (só proprietários da EC11): respostas, pontos cegos, escolha e conversão.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { PageHead, ErrorState, LoadingRows, EmptyState, formatDate } from '../common.jsx';
import { Pill } from '../penn/ui.jsx';
import './metodo.css';

const NOME = { penn: 'PENN', consultivo: 'Diagnóstico Consultivo', conversa: 'Conversa de 30 minutos' };
const ROTA = { sem_clareza: 'Sem clareza da dor', sem_urgencia: 'Dor sem urgência', erp_primeiro: 'Dado sem ERP: ERP primeiro', assinatura: 'Dado com ERP: assinatura', dor_ampla: 'Dor ampla', agente_area: 'Dor de uma área', oferta_do_mes: 'Já recebeu oferta no mês' };
const GRAV = { alta: 'danger', media: 'warn', baixa: 'neutral' };
// WhatsApp guardado só com dígitos: (11) 98888-7777.
const fone = (t) => {
  const d = String(t || '').replace(/\D/g, '');
  return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : t;
};
const AREA = { financeiro: 'Financeiro', comercial: 'Comercial', marketing: 'Marketing', estrategia: 'Planejamento Estratégico' };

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
      <PageHead title="Pré-diagnósticos" lede="Quem respondeu o pré-diagnóstico no site (as três telas do formulário da EC11), as dores que o motor confirmou e o que a pessoa escolheu. As dores saem do Banco de Críticas." />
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
      {d.conferencia?.length > 0 && (
        <section className="panel">
          <h3>Conferência</h3>
          <p className="muted">Complementos que não casaram exatos com uma empresa (aproximada, ambígua, pendente ou repetida). Confira os dois nomes lado a lado.</p>
          <ul className="criticas-lista">
            {d.conferencia.map((c) => (
              <li key={c.id} className="critica-linha">
                <span className="critica-cod">{formatDate(c.criadoEm)}</span>
                <span className="critica-txt">
                  <b>
                    {AREA[c.area] || c.area} · {c.respondente}
                  </b>
                  <small>
                    Declarado: “{c.empresaDeclarada}”{c.empresa ? ` · ligado a: “${c.empresa}”` : ' · sem empresa ligada'}
                    {c.nota ? ` · ${c.nota}` : ''}
                  </small>
                </span>
                <span className="critica-tags">
                  <Pill tone="warn">{c.situacao}</Pill>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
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
                      {[x.perfil, x.telefone && `WhatsApp ${fone(x.telefone)}`, x.email].filter(Boolean).join(' · ')}
                    </small>
                  </span>
                  <span className="critica-tags">
                    <Pill>Recomendado: {NOME[x.recomendado]}</Pill>
                    {x.resultado?.rota && <Pill>{ROTA[x.resultado.rota] || x.resultado.rota}</Pill>}
                    {x.escolha ? <Pill tone="ok">Escolheu {NOME[x.escolha]}</Pill> : <Pill tone="warn">Sem escolha</Pill>}
                    {x.cliente && <Pill tone="ok">Conta: {x.cliente}</Pill>}
                    {x.resultado?.area && <Pill>Trava: {AREA[x.resultado.area] || x.resultado.area}</Pill>}
                    {x.resultado?.divergencia && <Pill tone="warn">Divergência</Pill>}
                    {x.resultado?.faltaUmPasso && <Pill tone="warn">Complemento pendente</Pill>}
                    {x.resultado?.relatorio > 1 && <Pill tone="ok">{x.resultado.relatorio}ª versão</Pill>}
                  </span>
                </button>
                {aberto === x.id && (
                  <div className="critica-detalhe">
                    <div>
                      <h4>Dores confirmadas</h4>
                      {x.resultado.pontos.length === 0 && <p>Nenhum com âncora nas respostas.</p>}
                      {x.resultado.pontos.map((p) => (
                        <p key={p.codigo}>
                          <Pill tone={GRAV[p.gravidade]}>{p.gravidade}</Pill> {p.achado && <Pill tone="ok">Achado</Pill>} <b>{p.codigo}</b> {p.critica}
                          <br />
                          <small className="muted">
                            Âncora ({p.ancora.sobre}): “{p.ancora.trecho}”
                            {p.notas ? ` · Dinheiro ${p.notas.dinheiro}, Tempo ${p.notas.tempo}, Alcance ${p.notas.alcance} = ${p.notas.soma}` : ''}
                            {p.proximaPergunta ? ` · Próxima pergunta: ${p.proximaPergunta}` : ''}
                          </small>
                        </p>
                      ))}
                    </div>
                    <div>
                      <h4>Por que recomendou</h4>
                      <p>{x.resultado.motivo}</p>
                      {x.resultado.divergencia && (
                        <p className="muted">
                          Área marcada: {AREA[x.resultado.areaDeclarada]} · dor declarada: {AREA[x.resultado.areaDaDor]} · área que trava (do achado): {AREA[x.resultado.area]}
                        </p>
                      )}
                    </div>
                    <div>
                      <h4>Respostas</h4>
                      {(x.legiveis || []).map((l, i) => (
                        <p key={i}>
                          <b>{l.rotulo}</b>
                          <br />
                          {l.texto}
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
