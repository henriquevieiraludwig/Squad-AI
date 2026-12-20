// Gestor Comercial IA (fase 2): caixa de WhatsApp e e-mail dos interessados e configuração do módulo.
// Modo sombra: o Comercial recebe e registra; a equipe responde. Com aprovação (fase 4): o agente prepara e uma pessoa aprova.
// As regras de envio (opt-out, janela de 24h, modelos, limite por hora) são do servidor: a tela só mostra o motivo.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../../api.js';
import { can } from '../../../auth.jsx';
import { ETAPAS } from '../../../../shared/comercial.js';
import { PageHead, SearchInput, FilterChips, EmptyState, ErrorState, LoadingRows, formatDate } from '../common.jsx';
import { Pill } from './ui.jsx';
import './comercial.css';

const CANAL = { whatsapp: 'WhatsApp', email: 'E-mail' };
const ESTADO = { aberta: 'Aberta', com_pessoa: 'Com uma pessoa', encerrada: 'Encerrada' };
const STATUS_SAIDA = { enviada: ['ok', 'Enviada'], pendente: ['neutral', 'Enviando'], falhou: ['danger', 'Não entregue'], bloqueada: ['warn', 'Não enviada'], descartada: ['neutral', 'Descartada'] };
const ACAO_AGENTE = { responder: 'Responde', perguntar: 'Pergunta', agendar: 'Marca reunião', handoff: 'Passa para a equipe', encerrar: 'Encerra', aguardar: 'Aguarda' };
const horarioReuniao = (iso) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const FILTROS = [
  { value: 'abertas', label: 'Abertas' },
  { value: 'aprovar', label: 'Para aprovar' },
  { value: 'naoLidas', label: 'Não lidas' },
  { value: 'minhas', label: 'Minhas' },
  { value: 'ninguem', label: 'Sem responsável' },
  { value: 'encerradas', label: 'Encerradas' },
];
const hora = (v) => (v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

function query(filtro, canal, busca) {
  const p = new URLSearchParams();
  if (filtro === 'naoLidas') p.set('naoLidas', '1');
  if (filtro === 'aprovar') p.set('rascunhos', '1');
  if (filtro === 'minhas') p.set('responsavel', 'eu');
  if (filtro === 'ninguem') p.set('responsavel', 'ninguem');
  if (filtro === 'encerradas') p.set('estado', 'encerrada');
  if (canal) p.set('canal', canal);
  if (busca.trim()) p.set('busca', busca.trim());
  return p.toString();
}

export default function ComercialCaixa({ user, notify }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [lista, setLista] = useState(null);
  const [equipe, setEquipe] = useState([]);
  const [erro, setErro] = useState('');
  const [filtro, setFiltro] = useState('abertas');
  const [canal, setCanal] = useState('');
  const [busca, setBusca] = useState('');
  const [modo, setModo] = useState(null);

  const carregar = useCallback(async () => {
    try {
      const r = await api(`/comercial/conversas?${query(filtro, canal, busca)}`);
      setLista(r.conversas);
      setEquipe(r.equipe);
      setErro('');
    } catch (err) {
      setErro(err.message);
    }
  }, [filtro, canal, busca]);

  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 15000);
    return () => clearInterval(t);
  }, [carregar]);
  useEffect(() => {
    api('/comercial/config')
      .then((r) => setModo(r.config.modo))
      .catch(() => {});
  }, []);

  const nomeDe = useMemo(() => Object.fromEntries(equipe.map((p) => [p.id, p.nome])), [equipe]);

  return (
    <div className="com">
      <PageHead title="Caixa do Comercial" lede="Conversas de WhatsApp e e-mail com interessados. Cada mensagem fica registrada uma vez, com o canal e a hora.">
        {modo === 'sombra' && <Pill tone="warn">Modo sombra: o agente ainda não responde</Pill>}
        {modo === 'automatico' && <Pill tone="ok">Modo automático: o agente envia sozinho nas etapas escolhidas</Pill>}
      </PageHead>
      {erro && <ErrorState message={erro} onRetry={carregar} />}
      <div className={`com-grid ${id ? 'tem-conversa' : ''}`}>
        <aside className="com-lista panel" aria-label="Conversas">
          <SearchInput id="com-busca" label="Buscar conversa" value={busca} onChange={setBusca} placeholder="Nome, telefone, e-mail ou assunto" />
          <FilterChips label="Filtrar conversas" options={FILTROS} value={filtro} onChange={setFiltro} />
          <label className="com-canal">
            <span>Canal</span>
            <select className="input" id="com-canal" value={canal} onChange={(e) => setCanal(e.target.value)}>
              <option value="">Todos</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="email">E-mail</option>
            </select>
          </label>
          {!lista ? (
            <LoadingRows rows={4} />
          ) : !lista.length ? (
            <p className="muted com-vazio">Nenhuma conversa aqui. Quando alguém escrever para o WhatsApp ou o e-mail do Comercial, aparece nesta lista.</p>
          ) : (
            <ul className="com-itens">
              {lista.map((c) => (
                <li key={c.id}>
                  <button type="button" className={`com-item ${String(c.id) === id ? 'is-active' : ''}`} onClick={() => navigate(`/app/comercial/c/${c.id}`)}>
                    <span className="com-item-top">
                      <b>{c.contato.nome || c.contato.endereco}</b>
                      {c.naoLidas > 0 && <span className="com-badge tabular" aria-label={`${c.naoLidas} não lidas`}>{c.naoLidas}</span>}
                    </span>
                    <span className="com-item-prev">{c.ultimo ? `${c.ultimo.direcao === 'saida' ? 'Você: ' : ''}${c.ultimo.texto}` : c.assunto}</span>
                    <span className="com-item-meta">
                      {CANAL[c.canal]} · {ETAPAS.find((e) => e.id === c.lead?.etapa)?.label || 'Sem lead'} · {c.responsavelId ? nomeDe[c.responsavelId] || 'Equipe' : 'Sem responsável'} · {hora(c.ultimaMensagemEm)}
                    </span>
                    {c.contato.optOut && <span className="com-item-flag">Pediu para não receber</span>}
                    {c.rascunhos > 0 && <span className="com-item-flag is-aprovar">{c.rascunhos === 1 ? '1 resposta para aprovar' : `${c.rascunhos} respostas para aprovar`}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <section className="com-detalhe">
          {id ? (
            <Conversa key={id} id={id} user={user} notify={notify} onMudou={carregar} />
          ) : (
            <div className="panel com-placeholder">
              <EmptyState title="Escolha uma conversa" text="O histórico, a etapa do lead e as notas da equipe aparecem aqui." />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Conversa({ id, user, notify, onMudou }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState('');
  const [texto, setTexto] = useState('');
  const [modelo, setModelo] = useState('');
  const [params, setParams] = useState([]);
  const [nota, setNota] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setD(await api(`/comercial/conversas/${id}`));
      setErro('');
    } catch (err) {
      setErro(err.message);
    }
  }, [id]);
  useEffect(() => {
    carregar();
    const t = setInterval(carregar, 15000);
    return () => clearInterval(t);
  }, [carregar]);

  if (erro) return <ErrorState message={erro} onRetry={carregar} />;
  if (!d) return <LoadingRows rows={5} />;

  const { conversa: c, contato, lead, janela, podeOperar } = d;
  const encerrada = c.estado === 'encerrada';
  const fechada = c.canal === 'whatsapp' && janela && !janela.aberta;
  const mod = d.modelos.find((m) => m.nome === modelo);
  const pode = podeOperar && !encerrada && !contato.optOut;
  const nomeDe = Object.fromEntries(d.equipe.map((p) => [p.id, p.nome]));

  async function acao(fn, ok) {
    setOcupado(true);
    try {
      await fn();
      if (ok) notify?.(ok);
      await carregar();
      onMudou?.();
    } catch (err) {
      notify?.(err.message, 'error');
    } finally {
      setOcupado(false);
    }
  }
  const patch = (body, ok) => acao(() => api(`/comercial/conversas/${id}`, { method: 'PATCH', body }), ok);

  async function enviar(e) {
    e.preventDefault();
    const body = fechada ? { template: { nome: modelo, parametros: params } } : { texto };
    setOcupado(true);
    try {
      await api(`/comercial/conversas/${id}/mensagens`, { method: 'POST', body });
      setTexto('');
      setParams([]);
      notify?.('Mensagem enviada.');
    } catch (err) {
      notify?.(err.message, 'error');
    } finally {
      setOcupado(false);
      await carregar();
      onMudou?.();
    }
  }

  return (
    <div className="panel com-conv">
      <Link to="/app/comercial" className="com-voltar">← Todas as conversas</Link>
      <header className="com-conv-head">
        <div>
          <h2>{contato.nome || contato.endereco}</h2>
          <p className="muted">
            {CANAL[c.canal]} · {contato.endereco}
            {c.assunto ? ` · ${c.assunto}` : ''}
          </p>
        </div>
        <div className="com-conv-acoes">
          <Pill tone={encerrada ? 'neutral' : c.estado === 'com_pessoa' ? 'ok' : 'warn'}>{ESTADO[c.estado]}</Pill>
          {podeOperar && !encerrada && c.estado !== 'com_pessoa' && (
            <button type="button" className="btn btn-primary btn-sm" disabled={ocupado} onClick={() => patch({ estado: 'com_pessoa', responsavelId: user.id }, 'Você assumiu a conversa.')}>
              Assumir
            </button>
          )}
          {podeOperar && d.modo !== 'sombra' && !encerrada && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-pressed={c.agentePausado}
              disabled={ocupado}
              onClick={() => patch({ agentePausado: !c.agentePausado }, c.agentePausado ? 'O agente voltou a preparar respostas nesta conversa.' : 'Agente pausado nesta conversa.')}
            >
              {c.agentePausado ? 'Retomar agente' : 'Pausar agente'}
            </button>
          )}
          {podeOperar && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado} onClick={() => patch({ estado: encerrada ? 'aberta' : 'encerrada' }, encerrada ? 'Conversa reaberta.' : 'Conversa encerrada.')}>
              {encerrada ? 'Reabrir' : 'Encerrar'}
            </button>
          )}
        </div>
      </header>

      <div className="com-campos">
        <label>
          <span>Etapa do lead</span>
          <select
            className="input"
            id="com-etapa"
            value={lead?.etapa || ''}
            disabled={!podeOperar || !lead || ocupado}
            onChange={(e) => acao(() => api(`/comercial/leads/${lead.id}`, { method: 'PATCH', body: { etapa: e.target.value } }), 'Etapa atualizada.')}
          >
            {ETAPAS.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Responsável</span>
          <select className="input" id="com-resp" value={c.responsavelId || ''} disabled={!podeOperar || ocupado} onChange={(e) => patch({ responsavelId: e.target.value ? Number(e.target.value) : null }, 'Responsável atualizado.')}>
            <option value="">Ninguém</option>
            {d.equipe.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </label>
        {podeOperar && !contato.optOut && (
          <button
            type="button"
            className="btn btn-ghost btn-sm com-optout"
            disabled={ocupado}
            onClick={() => window.confirm('Registrar que este contato não quer mais receber mensagens? Nada mais será enviado a ele.') && acao(() => api(`/comercial/contatos/${contato.id}/opt-out`, { method: 'POST', body: { origem: 'registrado pela equipe' } }), 'Opt-out registrado.')}
          >
            Registrar opt-out
          </button>
        )}
        {can(user, 'leads_configurar') && !contato.anonimizado && (
          <>
            <a className="btn btn-ghost btn-sm" href={`/api/comercial/contatos/${contato.id}/exportar`} download>
              Exportar dados do contato
            </a>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={ocupado}
              onClick={() => {
                if (!window.confirm('Excluir os dados deste contato? Nome, telefone ou e-mail, qualificação e o conteúdo das mensagens e notas são apagados. Não tem volta.')) return;
                const motivo = window.prompt('Motivo (fica na auditoria):', 'pedido do titular');
                if (motivo === null) return;
                acao(() => api(`/comercial/contatos/${contato.id}/anonimizar`, { method: 'POST', body: { confirmar: true, motivo } }), 'Dados do contato excluídos.');
              }}
            >
              Excluir dados do contato
            </button>
          </>
        )}
      </div>
      {contato.anonimizado && <div className="alert alert-warn">Os dados deste contato foram excluídos. Ficaram só as contagens.</div>}

      {contato.optOut && <div className="alert alert-warn">Este contato pediu para não receber mensagens ({formatDate(contato.optOutEm, true)}). Nada é enviado a ele.</div>}
      {c.handoff && c.estado === 'com_pessoa' && (
        <section className="com-handoff" aria-label="Passado para a equipe">
          <div>
            <b>O agente passou esta conversa para a equipe</b>
            <span className="muted"> · {hora(c.handoff.em)} · {c.handoff.origem === 'sistema' ? 'por falha ou resposta barrada' : 'pelo agente'}</span>
          </div>
          <p>Motivo: {c.handoff.motivo}</p>
          {c.handoff.resumo && <p className="com-handoff-resumo">{c.handoff.resumo}</p>}
          <div className="com-handoff-acoes">
            {c.handoff.execucaoId && <RegistroBotao id={c.handoff.execucaoId} />}
            {podeOperar && (
              <button type="button" className="btn btn-secondary btn-sm" disabled={ocupado} onClick={() => patch({ estado: 'aberta' }, 'Conversa devolvida ao agente.')}>
                Devolver ao agente
              </button>
            )}
          </div>
        </section>
      )}
      {c.agentePausado && !encerrada && <p className="com-janela is-fechada">Agente pausado nesta conversa: ele não prepara respostas até alguém retomar.</p>}
      {c.canal === 'whatsapp' && janela && !contato.optOut && (
        <p className={`com-janela ${janela.aberta ? 'is-ok' : 'is-fechada'}`}>
          {janela.aberta ? `Janela do WhatsApp aberta até ${hora(janela.fechaEm)}: pode responder com texto.` : 'Janela de 24 horas fechada: só um modelo aprovado pela Meta pode ser enviado.'}
        </p>
      )}

      <ol className="com-msgs" aria-label="Mensagens">
        {d.mensagens.map((m) =>
          m.status === 'rascunho' ? (
            <Rascunho key={m.id} m={m} conversaId={id} podeOperar={podeOperar} bloqueado={ocupado} acao={acao} />
          ) : (
          <li key={m.id} className={`com-msg ${m.direcao === 'entrada' ? 'is-entrada' : 'is-saida'} ${m.status === 'descartada' ? 'is-descartada' : ''}`}>
            <div className="com-bolha">
              {m.conteudoOculto && <p className="com-oculto">Este e-mail tinha texto escondido, que foi removido.</p>}
              <p>{m.texto}</p>
            </div>
            <span className="com-msg-meta">
              {m.direcao === 'entrada' ? 'Contato' : m.autor === 'agente' ? (m.agente?.automatico ? 'Agente (automático)' : m.agente?.aprovadoPor ? `Agente, aprovado por ${nomeDe[m.agente.aprovadoPor] || 'equipe'}` : 'Agente') : nomeDe[m.autorUserId] || 'Equipe'} · {hora(m.em)}
              {m.direcao === 'saida' && STATUS_SAIDA[m.status] && (
                <>
                  {' '}
                  · <Pill tone={STATUS_SAIDA[m.status][0]}>{STATUS_SAIDA[m.status][1]}</Pill>
                </>
              )}
            </span>
            {m.direcao === 'saida' && m.motivo && <span className="com-motivo">{m.status === 'descartada' ? `Rascunho descartado: ${m.motivo}` : m.motivo}</span>}
            {m.agente?.execucaoId && <RegistroBotao id={m.agente.execucaoId} />}
          </li>
          ),
        )}
      </ol>

      {podeOperar && (
        <form className="com-composer" onSubmit={enviar}>
          {fechada ? (
            d.modelos.length ? (
              <>
                <label>
                  <span>Modelo aprovado</span>
                  <select
                    className="input"
                    id="com-modelo"
                    value={modelo}
                    disabled={!pode}
                    onChange={(e) => {
                      setModelo(e.target.value);
                      setParams(Array(d.modelos.find((m) => m.nome === e.target.value)?.variaveis || 0).fill(''));
                    }}
                  >
                    <option value="">Escolha</option>
                    {d.modelos.map((m) => (
                      <option key={m.nome} value={m.nome}>
                        {m.nome}
                        {m.descricao ? ` · ${m.descricao}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {params.map((p, i) => (
                  <label key={i}>
                    <span>Variável {i + 1}</span>
                    <input className="input" id={`com-var-${i}`} value={p} disabled={!pode} onChange={(e) => setParams(params.map((x, j) => (j === i ? e.target.value : x)))} />
                  </label>
                ))}
                <button className="btn btn-primary" disabled={!pode || ocupado || !mod || params.some((p) => !p.trim())}>
                  Enviar modelo
                </button>
              </>
            ) : (
              <p className="muted">Nenhum modelo aprovado cadastrado. Quem configura o Comercial cadastra em Comercial IA &gt; Configurar.</p>
            )
          ) : (
            <>
              <label className="visually-hidden" htmlFor="com-texto">
                Resposta
              </label>
              <textarea className="input" id="com-texto" rows={3} value={texto} disabled={!pode} placeholder={encerrada ? 'Conversa encerrada. Reabra para responder.' : 'Escreva a resposta'} onChange={(e) => setTexto(e.target.value)} />
              <button className="btn btn-primary" disabled={!pode || ocupado || !texto.trim()}>
                Enviar
              </button>
            </>
          )}
        </form>
      )}

      <section className="com-notas" aria-label="Notas da equipe">
        <h3>Notas da equipe</h3>
        <p className="muted">Só a equipe vê. Nunca vão para o contato.</p>
        {d.notas.length ? (
          <ul>
            {d.notas.map((n) => (
              <li key={n.id}>
                <p>{n.texto}</p>
                <span className="muted">
                  {nomeDe[n.autorId] || 'Equipe'} · {hora(n.em)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nenhuma nota ainda.</p>
        )}
        {podeOperar && (
          <form
            className="com-nota-form"
            onSubmit={(e) => {
              e.preventDefault();
              acao(() => api(`/comercial/conversas/${id}/notas`, { method: 'POST', body: { texto: nota } }), 'Nota salva.').then(() => setNota(''));
            }}
          >
            <label className="visually-hidden" htmlFor="com-nota">
              Nova nota
            </label>
            <input className="input" id="com-nota" value={nota} placeholder="Nova nota" onChange={(e) => setNota(e.target.value)} />
            <button className="btn btn-secondary btn-sm" disabled={ocupado || !nota.trim()}>
              Salvar nota
            </button>
          </form>
        )}
      </section>
    </div>
  );
}

const MODOS = [
  { id: 'sombra', label: 'Sombra', texto: 'Recebe e registra; a equipe responde. O agente não envia nada.' },
  { id: 'aprovacao', label: 'Com aprovação', texto: 'O agente prepara cada resposta e uma pessoa aprova antes de sair. Exige o agente configurado (aba Agente).' },
  { id: 'automatico', label: 'Automático', texto: 'O agente envia sozinho nas etapas escolhidas (aba Agente), dentro dos limites. Reunião e resposta duvidosa continuam esperando aprovação. Exige a avaliação com o modelo real aprovada.' },
];

// Resposta preparada pelo agente (modo com aprovação). Nada sai sem uma pessoa aprovar; quem aprova pode editar.
// Rascunho que marca reunião: ao aprovar, o servidor confere a agenda de novo e cria o evento antes de enviar.
function Rascunho({ m, conversaId, podeOperar, bloqueado, acao }) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(m.texto);
  const a = m.agente || {};
  const base = `/comercial/conversas/${conversaId}/rascunhos/${m.id}`;
  const aprovar = () =>
    acao(() => api(`${base}/aprovar`, { method: 'POST', body: editando ? { texto } : {} }), a.agendamento ? 'Reunião criada na agenda e mensagem enviada.' : a.followup ? 'Lembrete aprovado e enviado.' : 'Resposta aprovada e enviada.');
  const descartar = () => {
    const motivo = window.prompt('Por que descartar? (opcional, fica no registro)', '');
    if (motivo === null) return;
    acao(() => api(`${base}/descartar`, { method: 'POST', body: { motivo } }), 'Rascunho descartado.');
  };
  return (
    <li className="com-msg is-saida is-rascunho">
      <div className="com-rascunho">
        <div className="com-rascunho-topo">
          <b>Rascunho do agente</b>
          {a.acao && <Pill tone="neutral">{ACAO_AGENTE[a.acao] || a.acao}</Pill>}
          {a.revisao && <Pill tone="warn">Revisar com atenção</Pill>}
          {a.confirmaOptOut && <Pill tone="warn">Confirma o opt-out</Pill>}
          {a.followup && <Pill tone="neutral">Follow-up {a.followup.passo} de {a.followup.de}</Pill>}
          {a.modelo && <Pill tone="neutral">Modelo da Meta</Pill>}
        </div>
        {editando ? (
          <label className="com-rascunho-edit">
            <span className="visually-hidden">Texto da resposta</span>
            <textarea className="input" rows={4} value={texto} onChange={(e) => setTexto(e.target.value)} />
          </label>
        ) : (
          <p>{m.texto}</p>
        )}
        <p className="com-rascunho-info">
          {a.followup ? 'Lembrete escrito pela empresa na configuração do agente' : a.fontes?.length ? `Fontes da base: ${a.fontes.length}` : 'Sem fonte da base'}
          {a.modelo && ' · Janela de 24 horas fechada: sai o modelo aprovado, sem edição'}
          {a.agendamento?.horario && ` · Reunião: ${horarioReuniao(a.agendamento.horario)}`}
          {a.revisao && ' · O agente pediu revisão (mensagem suspeita ou fora do roteiro)'}
          {a.motivoAprovacao && ` · Não saiu sozinho: ${a.motivoAprovacao}`}
        </p>
        {podeOperar && (
          <div className="com-rascunho-acoes">
            <button type="button" className="btn btn-primary btn-sm" disabled={bloqueado || (editando && !texto.trim())} onClick={aprovar}>
              {editando ? 'Aprovar edição e enviar' : a.agendamento ? 'Aprovar, marcar e enviar' : 'Aprovar e enviar'}
            </button>
            {!a.modelo && (
              <button type="button" className="btn btn-secondary btn-sm" disabled={bloqueado} onClick={() => { setEditando(!editando); setTexto(m.texto); }}>
                {editando ? 'Cancelar edição' : 'Editar'}
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" disabled={bloqueado} onClick={descartar}>
              Descartar
            </button>
          </div>
        )}
      </div>
      <span className="com-msg-meta">
        Agente · {hora(m.em)} · <Pill tone="warn">Aguardando aprovação</Pill>
      </span>
      {a.execucaoId && <RegistroBotao id={a.execucaoId} />}
    </li>
  );
}

// Registro completo de uma resposta do agente: versão do prompt, modelo, ferramentas, validação, custo.
function RegistroBotao({ id }) {
  const [aberto, setAberto] = useState(false);
  const [e, setE] = useState(null);
  const [erro, setErro] = useState('');
  async function abrir() {
    setAberto(!aberto);
    if (e || aberto) return;
    try {
      setE((await api(`/comercial/execucoes/${id}`)).execucao);
    } catch (err) {
      setErro(err.message);
    }
  }
  return (
    <div className="com-registro">
      <button type="button" className="btn btn-ghost btn-sm com-registro-btn" aria-expanded={aberto} onClick={abrir}>
        {aberto ? 'Fechar registro do agente' : 'Ver registro do agente'}
      </button>
      {aberto &&
        (erro ? (
          <p className="com-motivo">{erro}</p>
        ) : !e ? (
          <p className="muted">Carregando…</p>
        ) : (
          <dl className="com-registro-dl">
            <dt>Decisão</dt>
            <dd>{e.decisao}{e.motivo ? ` · ${e.motivo}` : ''}</dd>
            <dt>Prompt</dt>
            <dd>{e.prompt.versao} ({String(e.prompt.sha || '').slice(0, 8)})</dd>
            <dt>Modelo</dt>
            <dd>{e.modelo || 'sem chamada'}</dd>
            <dt>Passos e tempo</dt>
            <dd className="tabular">{e.passos} · {(e.duracaoMs / 1000).toFixed(1)} s</dd>
            <dt>Custo</dt>
            <dd className="tabular">US$ {e.custoUsd.toFixed(4)} · {e.uso?.entrada ?? 0} tokens de entrada, {e.uso?.saida ?? 0} de saída</dd>
            <dt>Ferramentas</dt>
            <dd>
              {e.chamadas?.length ? (
                <ul>
                  {e.chamadas.map((c, i) => (
                    <li key={i}>
                      <code>{c.ferramenta}</code> {c.ok ? '' : <Pill tone="danger">recusada</Pill>} {c.erro ? `· ${c.erro}` : ''}
                    </li>
                  ))}
                </ul>
              ) : (
                'nenhuma'
              )}
            </dd>
            <dt>Validação</dt>
            <dd>{e.falha ? `Falha: ${e.falha.detalhe}` : e.validacao?.ok ? 'Aprovada pelo validador' : (e.validacao?.violacoes || []).map((v) => v.detalhe).join(' ') || '—'}</dd>
            {e.bruto && (
              <>
                <dt>Saída do modelo</dt>
                <dd><pre className="com-registro-pre">{e.bruto}</pre></dd>
              </>
            )}
          </dl>
        ))}
    </div>
  );
}

export function ComercialConfig({ user, notify }) {
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const [consumo, setConsumo] = useState(null);
  const carregar = useCallback(async () => {
    try {
      const r = await api('/comercial/config');
      setD(r);
      api('/comercial/consumo').then(setConsumo).catch(() => setConsumo(null));
      setF({ ...r.config, templates: r.config.templates.map((t) => ({ ...t })) });
      setErro('');
    } catch (err) {
      setErro(err.message);
    }
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  if (erro) return <ErrorState message={erro} onRetry={carregar} />;
  if (!d || !f) return <LoadingRows rows={5} />;
  const podeConfigurar = can(user, 'leads_configurar');
  const { canais } = d;
  const set = (k, v) => setF({ ...f, [k]: v });
  const setTpl = (i, k, v) => set('templates', f.templates.map((t, j) => (j === i ? { ...t, [k]: v } : t)));

  async function salvar(e) {
    e.preventDefault();
    setSalvando(true);
    try {
      await api('/comercial/config', {
        method: 'PUT',
        body: {
          modo: f.modo,
          whatsappAtivo: f.whatsappAtivo,
          emailProvedor: f.emailProvedor || null,
          emailAtivo: f.emailAtivo,
          limiteEnviosHora: Number(f.limiteEnviosHora),
          retencaoDias: f.retencaoDias === '' || f.retencaoDias === null ? null : Number(f.retencaoDias),
          templates: f.templates.map((t) => ({ ...t, variaveis: Number(t.variaveis) })),
        },
      });
      notify?.('Configuração salva.');
      await carregar();
    } catch (err) {
      notify?.(err.message, 'error');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="com">
      <PageHead title="Configurar o Comercial" lede="Canais, modo de trabalho, modelos de mensagem do WhatsApp e limite de envios. Cada mudança fica na auditoria." />
      <form className="com-config" onSubmit={salvar}>
        <fieldset className="panel" disabled={!podeConfigurar}>
          <legend>Modo de trabalho</legend>
          {d.avaliacao && (
            <p className={`com-janela ${d.avaliacao.ok ? 'is-ok' : 'is-fechada'}`}>
              {d.avaliacao.ok
                ? `Avaliação com o modelo real aprovada (prompt ${d.avaliacao.versao}, ${d.avaliacao.modelo}, ${formatDate(d.avaliacao.em, true)}).`
                : `Modo automático bloqueado: ${d.avaliacao.motivo}`}
            </p>
          )}
          {MODOS.map((m) => {
            const liberado = d.modosLiberados.includes(m.id);
            return (
              <label key={m.id} className={`com-modo ${liberado ? '' : 'is-off'}`}>
                <input type="radio" name="com-modo" id={`com-modo-${m.id}`} value={m.id} checked={f.modo === m.id} disabled={!liberado} onChange={() => set('modo', m.id)} />
                <span>
                  <b>{m.label}</b>
                  <span className="muted">{m.texto}</span>
                </span>
              </label>
            );
          })}
        </fieldset>

        <fieldset className="panel" disabled={!podeConfigurar}>
          <legend>Canais</legend>
          <div className="com-canal-linha">
            <label className="com-switch">
              <input type="checkbox" id="com-wa" checked={f.whatsappAtivo} disabled={!canais.whatsapp.conectado || !canais.whatsapp.assinatura} onChange={(e) => set('whatsappAtivo', e.target.checked)} />
              <span>
                <b>WhatsApp da empresa</b>
                <span className="muted">
                  {!canais.whatsapp.conectado
                    ? 'Não conectado. Conecte em Configurações > Integrações > WhatsApp Business.'
                    : !canais.whatsapp.assinatura
                      ? `${canais.whatsapp.conta}: falta a chave secreta do app na conexão. Sem ela, mensagens forjadas não podem ser recusadas.`
                      : `${canais.whatsapp.conta}. Com o Comercial ligado, as mensagens deste número vêm para esta caixa, e não para o agente escolhido no cartão do WhatsApp em Integrações.`}
                </span>
              </span>
            </label>
          </div>
          <div className="com-canal-linha">
            <label>
              <span>Caixa de e-mail</span>
              <select className="input" id="com-email-prov" value={f.emailProvedor || ''} onChange={(e) => set('emailProvedor', e.target.value || null)}>
                <option value="">Nenhuma</option>
                <option value="microsoft">Microsoft 365{canais.microsoft.conta ? ` (${canais.microsoft.conta})` : ''}</option>
                <option value="google" disabled>
                  Gmail (indisponível)
                </option>
              </select>
            </label>
            <label className="com-switch">
              <input type="checkbox" id="com-email" checked={f.emailAtivo} disabled={f.emailProvedor !== 'microsoft' || !canais.microsoft.conectado} onChange={(e) => set('emailAtivo', e.target.checked)} />
              <span>
                <b>Receber e-mails no Comercial</b>
                <span className="muted">{canais.microsoft.conectado ? 'Lê a caixa de entrada a cada 2 minutos, a partir de quando for ligado.' : 'Conecte o Microsoft 365 da empresa em Integrações.'}</span>
              </span>
            </label>
            <p className="muted com-nota-gmail">{canais.google.motivo}</p>
          </div>
          <label className="com-limite">
            <span>Limite de envios por hora (empresa toda)</span>
            <input className="input" id="com-limite" type="number" min="1" max="500" value={f.limiteEnviosHora} onChange={(e) => set('limiteEnviosHora', e.target.value)} />
          </label>
        </fieldset>

        <fieldset className="panel" disabled={!podeConfigurar}>
          <legend>Modelos de mensagem do WhatsApp</legend>
          <p className="muted">Fora da janela de 24 horas, a Meta só entrega modelos aprovados. Cadastre aqui os que já foram aprovados no painel da Meta, com o mesmo nome e o número de variáveis.</p>
          <div className="scroll">
            <table className="data-table com-tpl">
              <thead>
                <tr>
                  <th scope="col">Nome na Meta</th>
                  <th scope="col">Idioma</th>
                  <th scope="col">Variáveis</th>
                  <th scope="col">Situação</th>
                  <th scope="col">Para que serve</th>
                  <th scope="col">
                    <span className="visually-hidden">Remover</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {f.templates.map((t, i) => (
                  <tr key={i}>
                    <td>
                      <input className="input" id={`tpl-nome-${i}`} aria-label="Nome na Meta" value={t.nome} onChange={(e) => setTpl(i, 'nome', e.target.value.toLowerCase())} placeholder="ex.: retomada_contato" />
                    </td>
                    <td>
                      <input className="input" id={`tpl-idioma-${i}`} aria-label="Idioma" value={t.idioma || 'pt_BR'} onChange={(e) => setTpl(i, 'idioma', e.target.value)} />
                    </td>
                    <td>
                      <input className="input" id={`tpl-var-${i}`} aria-label="Variáveis" type="number" min="0" max="10" value={t.variaveis} onChange={(e) => setTpl(i, 'variaveis', e.target.value)} />
                    </td>
                    <td>
                      <select className="input" id={`tpl-status-${i}`} aria-label="Situação" value={t.status || 'APPROVED'} onChange={(e) => setTpl(i, 'status', e.target.value)}>
                        <option value="APPROVED">Aprovado</option>
                        <option value="PENDING">Em análise</option>
                        <option value="REJECTED">Recusado</option>
                      </select>
                    </td>
                    <td>
                      <input className="input" id={`tpl-desc-${i}`} aria-label="Para que serve" value={t.descricao || ''} onChange={(e) => setTpl(i, 'descricao', e.target.value)} />
                    </td>
                    <td>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('templates', f.templates.filter((_, j) => j !== i))}>
                        Remover
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => set('templates', [...f.templates, { nome: '', idioma: 'pt_BR', variaveis: 0, status: 'APPROVED', descricao: '' }])}>
            Adicionar modelo
          </button>
        </fieldset>

        <fieldset className="panel" disabled={!podeConfigurar}>
          <legend>Privacidade dos contatos</legend>
          <label className="com-limite">
            <span>Excluir os dados de contatos sem atividade há</span>
            <select className="input" id="com-retencao" value={f.retencaoDias ?? ''} onChange={(e) => set('retencaoDias', e.target.value)}>
              <option value="">Não excluir (enquanto o contrato durar)</option>
              {[90, 180, 365, 730, 1825].map((dd) => (
                <option key={dd} value={dd}>
                  {dd < 365 ? `${dd} dias` : `${dd / 365} ${dd === 365 ? 'ano' : 'anos'}`}
                </option>
              ))}
            </select>
          </label>
          <p className="muted">
            A exclusão roda uma vez por dia e apaga nome, telefone ou e-mail, qualificação e o conteúdo das conversas; ficam só as contagens. O prazo certo para a sua
            empresa é decisão com o seu jurídico. Pedidos de um contato (ver ou excluir os dados) ficam na conversa, para quem configura o Comercial.
          </p>
        </fieldset>

        {consumo && (
          <section className="panel com-consumo" aria-label="Consumo do plano">
            <h2>Consumo do plano neste mês</h2>
            {[
              ['Respostas do agente', consumo.respostasDoAgente],
              ['Mensagens enviadas pelo agente', consumo.mensagensDoAgente],
            ].map(([rot, c]) => (
              <div key={rot} className="com-consumo-linha">
                <span>{rot}</span>
                <span className="com-met-funil-barra" aria-hidden="true">
                  <span className={`is-${c.estado}`} style={{ width: `${Math.min(100, c.percentual ?? 0)}%` }} />
                </span>
                <strong>
                  {c.usado.toLocaleString('pt-BR')} {c.limite === null ? '(sem limite)' : `de ${c.limite.toLocaleString('pt-BR')}`}
                </strong>
                {c.estado === 'esgotado' && <Pill tone="danger">Esgotado</Pill>}
                {c.estado === 'perto' && <Pill tone="warn">Perto do limite</Pill>}
              </div>
            ))}
            <p className="muted">
              Ao esgotar as respostas, as conversas novas vão para a equipe sem chamar o agente; ao esgotar as mensagens, os rascunhos do agente não saem, mas a equipe continua
              respondendo. Também neste mês: {consumo.mensagensEnviadas.toLocaleString('pt-BR')} mensagens enviadas no total e US$ {consumo.custoModeloUsd.toLocaleString('pt-BR', { maximumFractionDigits: 4 })} de custo do modelo. Para ampliar, fale com a EC11.
            </p>
            <p className="com-met-fonte">{consumo.fonte}</p>
          </section>
        )}

        {podeConfigurar && (
          <div className="com-salvar">
            <button className="btn btn-primary" disabled={salvando}>
              {salvando ? 'Salvando...' : 'Salvar configuração'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
