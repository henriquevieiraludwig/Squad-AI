// Pré-diagnósticos recebidos pelo site (só proprietários da EC11): respostas, pontos cegos, escolha e conversão.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api.js';
import { PageHead, ErrorState, LoadingRows, EmptyState, formatDate } from '../common.jsx';
import { Pill } from '../penn/ui.jsx';
import RelatorioCliente from '../../site/RelatorioCliente.jsx';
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
  // Relatório aberto por cima da lista: { id, tipo: 'cliente' | 'consultor', doc }.
  const [doc, setDoc] = useState(null);
  const [apr, setApr] = useState(null);
  async function abrirRelatorio(id, tipo) {
    try {
      const r = await api(`/metodo/pre-diagnosticos/${id}/relatorio${tipo === 'consultor' ? '?tipo=consultor' : ''}`);
      setDoc({ id, tipo, doc: r.documento });
    } catch (err) {
      setError(err.message);
    }
  }
  const load = useCallback(async () => {
    setError('');
    try {
      const [lista, aprendizado] = await Promise.all([api('/metodo/pre-diagnosticos'), api('/metodo/aprendizado')]);
      setD(lista);
      setApr(aprendizado);
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!d) return <LoadingRows rows={4} />;
  if (doc)
    return (
      <div className="metodo-relatorio">
        <button className="btn" onClick={() => setDoc(null)}>
          ← Voltar aos pré-diagnósticos
        </button>
        <RelatorioCliente doc={doc.doc} texto="Relatório do cliente: o mesmo que ele recebeu ao terminar." />
      </div>
    );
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
                    <div className="metodo-relatorios">
                      <button className="btn" onClick={() => abrirRelatorio(x.id, 'consultor')}>
                        Relatório do consultor (8 páginas)
                      </button>
                      <button className="btn" onClick={() => abrirRelatorio(x.id, 'cliente')}>
                        Relatório do cliente (6 páginas)
                      </button>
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
      {apr && <Aprendizado dados={apr} onSalvo={load} />}
    </>
  );
}

// Linha de aprendizado de cada pré-diagnóstico (sem dado pessoal) e o que o histórico do ramo sugere.
function Aprendizado({ dados, onSalvo }) {
  const [erro, setErro] = useState('');
  async function salvar(id, campos) {
    setErro('');
    try {
      await api(`/metodo/aprendizado/${id}`, { method: 'PATCH', body: campos });
      onSalvo();
    } catch (err) {
      setErro(err.message);
    }
  }
  const sinais = dados.historico.filter((h) => h.subirPrioridade.length || h.perguntaFixa.length || h.objecoes.length);
  return (
    <section className="panel">
      <h3>Linha de aprendizado</h3>
      <p className="muted">
        Uma linha por pré-diagnóstico, gravada sozinha. Sem nome, empresa, contato, valor em reais ou texto livre do cliente. Depois da degustação, preencha a ação executada e o resultado dos 7 dias.
      </p>
      {erro && (
        <div className="form-alert" role="alert">
          {erro}
        </div>
      )}
      {sinais.map((h) => (
        <p key={h.ramo} className="metodo-sinal">
          <b>{h.ramo}</b> ({h.total} linhas)
          {h.subirPrioridade.length > 0 && ` · subir a prioridade da pergunta: ${h.subirPrioridade.join(', ')} (8 de 10 recentes)`}
          {h.perguntaFixa.length > 0 && ` · propor pergunta fixa: ${h.perguntaFixa.join(', ')} (mais de 80% do ramo)`}
          {h.objecoes.length > 0 && ` · objeção recorrente para o script de atendimento ativo: ${h.objecoes.map((o) => `${o.objecao} (${o.vezes})`).join(', ')}`}
        </p>
      ))}
      {dados.linhas.length === 0 ? (
        <p className="muted">Nenhuma linha ainda.</p>
      ) : (
        <div className="metodo-tabela-rolagem">
          <table className="metodo-tabela">
            <thead>
              <tr>
                {['id_insight', 'ramo', 'faturamento', 'área declarada', 'dor (padrão)', 'confirmadas', 'não confirmadas', 'objeção', 'ação executada', 'resultado 7 dias', 'o que o diagnóstico errou', 'data'].map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dados.linhas.map((l) => (
                <tr key={l.id}>
                  <td>{l.idInsight}</td>
                  <td>{l.ramo}</td>
                  <td>{l.faturamentoFaixa}</td>
                  <td>{l.areaDeclarada}</td>
                  <td>{l.dorDeclaradaPadrao}</td>
                  <td>{l.criticasConfirmadas || '—'}</td>
                  <td>{l.criticasNaoConfirmadas || '—'}</td>
                  <td>{l.objecaoRecorrente || '—'}</td>
                  <td>
                    <input aria-label={`Ação executada em ${l.idInsight}`} defaultValue={l.acaoExecutada} onBlur={(e) => e.target.value !== l.acaoExecutada && salvar(l.id, { acaoExecutada: e.target.value })} />
                  </td>
                  <td>
                    <select aria-label={`Resultado dos 7 dias em ${l.idInsight}`} value={l.resultado7Dias} onChange={(e) => salvar(l.id, { resultado7Dias: e.target.value })}>
                      {dados.resultados.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input aria-label={`O que o diagnóstico errou em ${l.idInsight}`} defaultValue={l.oQueODiagnosticoErrou} onBlur={(e) => e.target.value !== l.oQueODiagnosticoErrou && salvar(l.id, { oQueODiagnosticoErrou: e.target.value })} />
                  </td>
                  <td>{l.data.split('-').reverse().join('/')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
