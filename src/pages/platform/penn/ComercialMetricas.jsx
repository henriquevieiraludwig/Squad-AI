// Gestor Comercial IA, fase 5.3: painel do Comercial. Funil, conversas, trabalho do agente e custo por conversa, no
// período e canal escolhidos. Cada bloco mostra a fonte; nenhum número é calculado na tela (vem do servidor, que usa
// domain/metricasComercial.js). Custo e exportação só aparecem para quem configura o Comercial.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { PageHead, FilterChips, ErrorState, LoadingRows, fmtNumber } from '../common.jsx';
import { SourceTag } from './ui.jsx';
import './penn.css';
import './comercial.css';

const CANAIS = [
  { value: '', label: 'Todos os canais' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'E-mail' },
];
const pct = (v) => (v === null || v === undefined ? 'sem base' : `${String(v).replace('.', ',')}%`);
const usd = (v) => (v === null || v === undefined ? 'sem base' : `US$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`);
const minutos = (v) => {
  if (v === null || v === undefined) return 'sem base';
  if (v < 60) return `${Math.round(v)} min`;
  const h = v / 60;
  return h < 48 ? `${h.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} h` : `${(h / 24).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dias`;
};
const dataBr = (iso) => iso.split('-').reverse().join('/');

function Bloco({ titulo, fonte, children }) {
  return (
    <section className="com-met-bloco" aria-label={titulo}>
      <h2>{titulo}</h2>
      {children}
      <p className="com-met-fonte">{fonte}</p>
    </section>
  );
}

function Numero({ rotulo, valor, detalhe }) {
  return (
    <div className="com-met-num">
      <span>{rotulo}</span>
      <strong>{valor}</strong>
      {detalhe && <small>{detalhe}</small>}
    </div>
  );
}

export default function ComercialMetricas() {
  const [filtro, setFiltro] = useState({ de: '', ate: '', canal: '' });
  const [m, setM] = useState(null);
  const [erro, setErro] = useState(null);
  const consulta = new URLSearchParams(Object.entries(filtro).filter(([, v]) => v)).toString();

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      setM(await api(`/comercial/metricas${consulta ? `?${consulta}` : ''}`));
    } catch (err) {
      setErro(err.message);
    }
  }, [consulta]);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const mudar = (k, v) => setFiltro((x) => ({ ...x, [k]: v }));
  const periodo = m ? { de: filtro.de || m.periodo.de, ate: filtro.ate || m.periodo.ate } : null;
  const exportar = (tipo) => `/api/comercial/exportar?${new URLSearchParams({ tipo, ...(periodo || {}), ...(filtro.canal ? { canal: filtro.canal } : {}) })}`;

  return (
    <div className="page">
      <PageHead title="Métricas do Comercial" lede="Funil, conversas, trabalho do agente e custo por conversa no período. Cada número diz de onde vem." />
      <div className="com-met-filtros">
        <label className="field">
          <span className="label">De</span>
          <input type="date" className="input" value={filtro.de || m?.periodo?.de || ''} onChange={(e) => mudar('de', e.target.value)} />
        </label>
        <label className="field">
          <span className="label">Até</span>
          <input type="date" className="input" value={filtro.ate || m?.periodo?.ate || ''} onChange={(e) => mudar('ate', e.target.value)} />
        </label>
        <FilterChips label="Canal" options={CANAIS} value={filtro.canal} onChange={(v) => mudar('canal', v)} />
      </div>

      {erro && <ErrorState message={erro} onRetry={carregar} />}
      {!m && !erro && <LoadingRows rows={4} />}
      {m && (
        <>
          <div className="com-met-origem">
            <SourceTag kind={m.origem} detail={`Registrado pelo PENN · ${dataBr(m.periodo.de)} a ${dataBr(m.periodo.ate)} (${m.periodo.dias} dias, horário de Brasília) · ${CANAIS.find((c) => c.value === (m.filtro.canal === 'todos' ? '' : m.filtro.canal))?.label}`} />
          </div>

          <Bloco titulo="Funil" fonte={m.funil.fonte}>
            <ol className="com-met-funil">
              {m.funil.degraus.map((d) => (
                <li key={d.id}>
                  <span className="com-met-funil-rot">{d.rotulo}</span>
                  <span className="com-met-funil-barra" aria-hidden="true">
                    <span style={{ width: `${d.taxa ?? 0}%` }} />
                  </span>
                  <strong>{fmtNumber(d.valor)}</strong>
                  <small>{pct(d.taxa)}</small>
                </li>
              ))}
            </ol>
            <div className="com-met-nums">
              <Numero rotulo="Reuniões criadas na agenda" valor={fmtNumber(m.funil.reunioesCriadas)} detalhe={`Conversão em reunião: ${pct(m.funil.conversaoReuniao)}`} />
              {m.funil.saidas.map((s) => (
                <Numero key={s.id} rotulo={s.rotulo} valor={fmtNumber(s.valor)} detalhe={pct(s.taxa)} />
              ))}
            </div>
          </Bloco>

          <Bloco titulo="Conversas" fonte={`${m.conversas.fonte} ${m.primeiraResposta.fonte}`}>
            <div className="com-met-nums">
              <Numero rotulo="Conversas novas" valor={fmtNumber(m.conversas.novas)} detalhe={`${fmtNumber(m.conversas.abertas)} abertas · ${fmtNumber(m.conversas.com_pessoa)} com uma pessoa · ${fmtNumber(m.conversas.encerradas)} encerradas`} />
              <Numero rotulo="Primeira resposta (mediana)" valor={minutos(m.primeiraResposta.medianaMinutos)} detalhe={`${fmtNumber(m.primeiraResposta.conversas)} conversas com resposta`} />
              <Numero rotulo="Passaram para uma pessoa" valor={fmtNumber(m.handoffs.total)} detalhe={`${pct(m.handoffs.taxa)} das conversas novas`} />
              <Numero rotulo="Pediram para não receber" valor={fmtNumber(m.optOuts.total)} />
            </div>
          </Bloco>

          <Bloco titulo="Mensagens e agente" fonte={m.mensagens.fonte}>
            <div className="com-met-nums">
              <Numero rotulo="Recebidas" valor={fmtNumber(m.mensagens.recebidas)} />
              <Numero rotulo="Enviadas" valor={fmtNumber(m.mensagens.enviadas)} detalhe={`${fmtNumber(m.mensagens.da_equipe)} da equipe · ${fmtNumber(m.mensagens.agente_aprovado)} do agente aprovadas · ${fmtNumber(m.mensagens.agente_automatico)} automáticas`} />
              <Numero rotulo="Aprovadas sem edição" valor={pct(m.mensagens.aprovacaoSemEdicao)} detalhe={`${fmtNumber(m.mensagens.agente_editado)} editadas · ${fmtNumber(m.mensagens.rascunhos_descartados)} descartadas`} />
              <Numero rotulo="Follow-ups enviados" valor={fmtNumber(m.mensagens.followups)} />
              <Numero rotulo="Bloqueadas pelas regras" valor={fmtNumber(m.mensagens.bloqueadas)} detalhe={`${fmtNumber(m.mensagens.falharam)} falharam no provedor`} />
            </div>
          </Bloco>

          {m.custo && (
            <Bloco titulo="Custo do agente" fonte={m.custo.fonte}>
              <div className="com-met-nums">
                <Numero rotulo="Custo do modelo" valor={usd(m.custo.modeloUsd)} detalhe={`${fmtNumber(m.custo.execucoes)} execuções`} />
                <Numero rotulo="Por conversa atendida" valor={usd(m.custo.porConversaUsd)} detalhe={`${fmtNumber(m.custo.conversas)} conversas`} />
                <Numero rotulo="Por resposta enviada" valor={usd(m.custo.porRespostaUsd)} />
                <Numero rotulo="Mensagens e modelos enviados" valor={fmtNumber((m.custo.envios.mensagem_enviada || 0) + (m.custo.envios.modelo_enviado || 0))} detalhe={`${fmtNumber(m.custo.envios.modelo_enviado || 0)} modelos da Meta`} />
              </div>
              {m.custo.maisCaras.length > 0 && (
                <div className="ptable-wrap">
                  <table className="ptable">
                    <caption className="visually-hidden">Conversas com maior custo do agente no período</caption>
                    <thead>
                      <tr>
                        <th scope="col">Conversa</th>
                        <th scope="col">Canal</th>
                        <th scope="col" className="num">Execuções</th>
                        <th scope="col" className="num">Custo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {m.custo.maisCaras.map((c) => (
                        <tr key={c.conversaId}>
                          <td>
                            <Link to={`/app/comercial/c/${c.conversaId}`}>{c.contato}</Link>
                          </td>
                          <td>{c.canal === 'email' ? 'E-mail' : 'WhatsApp'}</td>
                          <td className="num">{fmtNumber(c.execucoes)}</td>
                          <td className="num">{usd(c.custoUsd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Bloco>
          )}

          {m.podeExportar && (
            <section className="com-met-bloco" aria-label="Exportar">
              <h2>Exportar (CSV)</h2>
              <p className="muted">Planilha do período e do canal escolhidos, separada por ponto e vírgula. Tem dados pessoais dos contatos: cada exportação fica na auditoria.</p>
              <div className="com-kb-acoes">
                <a className="btn btn-secondary btn-sm" href={exportar('leads')} download>
                  Leads e qualificação
                </a>
                <a className="btn btn-secondary btn-sm" href={exportar('conversas')} download>
                  Conversas e custo
                </a>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
