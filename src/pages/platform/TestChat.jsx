import { useEffect, useRef, useState } from 'react';
import FormattedText from '../../components/FormattedText.jsx';
import ChatComposer from '../../components/ChatComposer.jsx';
import AgentAvatar from '../../components/AgentAvatar.jsx';
import { Link, useSearchParams } from 'react-router-dom';
import { api, DEMO } from '../../api.js';
import { IconChat, IconSend, IconPenn } from '../../components/Icons.jsx';
import { PageHead, EmptyState, LoadingRows, RUN_STATUS } from './common.jsx';
import { ehTransversal } from '../../../shared/gestores.js';
import { areasDoAgente } from '../../../shared/catalogoAreas.js';
import { ehDono, ehProprietario, ATUA } from './perfil.js';

export default function TestChat({ user, agents, areaAcesso, openCreate, refreshSummary, reloadAgents, notify, fixedAgent, title = 'Chat', lede, side, hideHead = false }) {
  const [params, setParams] = useSearchParams();
  const proprietario = ehProprietario(user);
  const pedido = Number(params.get('agente')) || null;
  // No Chat do PENN, a conversa é sempre com o interlocutor (fixedAgent).
  if (fixedAgent) agents = [fixedAgent];
  else if (agents && !proprietario) {
    // Agentes transversais (Secretária, Processos, Compliance, Comunicação) trabalham por trás: só os proprietários
    // da EC11 (que os treinam) conversam com eles; nem por link direto (?agente=) os demais os abrem.
    // Quem não é dono vê só o PENN e os gestores das áreas em que atua (nível de /api/areas).
    const dono = ehDono(user);
    const atuaNa = (a) => areasDoAgente(a).some((id) => ATUA.includes(areaAcesso?.[id]));
    agents = agents.filter((a) => a.area === 'Interlocutor' || (!ehTransversal(a) && (dono || atuaNa(a))));
  }
  // Sem gestor escolhido (ou fora do alcance da pessoa), a conversa abre com o PENN, o interlocutor único.
  const interlocutor = agents?.find((a) => a.area === 'Interlocutor');
  const escolhido = agents?.find((a) => a.id === pedido);
  const agentId = fixedAgent?.id || escolhido?.id || interlocutor?.id || agents?.[0]?.id || null;
  const agent = agents?.find((a) => a.id === agentId);
  // Link para um gestor fora do alcance da pessoa: avisa e segue com o PENN (espera o nível das áreas chegar).
  const foraDoAlcance = Boolean(!fixedAgent && pedido && agents && !escolhido && (proprietario || ehDono(user) || areaAcesso));
  const [menuDe, setMenuDe] = useState(null); // gestor com o menu "⋯" aberto (só proprietários)
  // Treinar gestor (instruções, skills) é só dos proprietários da EC11.
  const podeTreinar = proprietario;
  const [conversationId, setConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(false);
  const freshRef = useRef(false); // true depois de "Nova conversa": a próxima mensagem abre outra conversa
  const endRef = useRef(null);
  const ensured = useRef(false);

  // O PENN (interlocutor) existe em toda empresa: se ainda não foi criado, cria na primeira visita ao Chat.
  useEffect(() => {
    if (fixedAgent || !agents || interlocutor || ensured.current) return;
    ensured.current = true;
    api('/penn/agent', { method: 'POST' })
      .then(() => reloadAgents?.())
      .catch(() => {});
  }, [agents, interlocutor, fixedAgent, reloadAgents]);

  // Reabre a última conversa com o agente (a conversa fica salva ao sair da tela).
  useEffect(() => {
    let alive = true;
    setConversationId(null);
    setMessages([]);
    setError('');
    freshRef.current = false;
    if (!agentId) return;
    // "Nova conversa" (vindo de Conversas): começa do zero em vez de reabrir a última.
    if (params.get('nova') === '1') {
      freshRef.current = true;
      return;
    }
    setLoadingHistory(true);
    api(`/agents/${agentId}/chat`)
      .then((res) => {
        if (!alive) return;
        setConversationId(res.conversationId);
        setMessages(res.messages || []);
      })
      .catch(() => {})
      .finally(() => alive && setLoadingHistory(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId, params.get('nova')]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [messages, sending]);

  // Envia texto e anexos. Devolve false se falhar (a caixa mantém os arquivos para tentar de novo).
  async function send(text, attachments = [], files = []) {
    if (sending) return false;
    setDraft('');
    setError('');
    const names = files.map((f) => f.name);
    setMessages((m) => [...m, { role: 'user', text: text || '', files: names }]);
    setSending(true);
    try {
      const res = await api(`/agents/${agentId}/chat`, {
        method: 'POST',
        body: { message: text, attachments, conversationId, newConversation: freshRef.current },
      });
      freshRef.current = false;
      setConversationId(res.conversationId);
      setMessages((m) => [...m, { role: 'agent', text: res.reply, actions: res.actions }]);
      if (res.actions?.length) refreshSummary();
      return true;
    } catch (err) {
      setError(err.message);
      setMessages((m) => m.slice(0, -1));
      setDraft(text);
      return false;
    } finally {
      setSending(false);
    }
  }


  if (!agents) return <LoadingRows rows={3} />;
  if (!agents.length)
    return (
      <>
        <PageHead title={title} lede="Converse com um gestor como se fosse alguém da equipe." />
        <section className="panel">
          <EmptyState icon={<IconChat />} title={openCreate ? 'Crie um gestor para conversar' : 'Nenhum gestor liberado ainda'} text={openCreate ? 'O chat mostra as respostas e as ações que o gestor propõe.' : 'A EC11 libera os gestores da sua empresa.'}>
            {openCreate && (
              <button className="btn btn-primary" onClick={openCreate}>
                Criar gestor
              </button>
            )}
          </EmptyState>
        </section>
      </>
    );

  const suggestions = fixedAgent
    ? ehDono(user)
      ? ['Como está a minha semana? O que espera a minha decisão?', 'Combine com o Rafael a renegociação do fornecedor de hortifruti até sexta.', 'Nunca dê desconto acima de 10% sem falar comigo.']
      : ['O que eu tenho para hoje?', 'Quais tarefas minhas estão atrasadas?', 'Me ajude a organizar a minha semana.']
    : [
    'Como fechou o financeiro do mês passado?',
    'Quais tarefas da equipe estão vencidas?',
    'Crie uma tarefa para conferir o caixa até sexta.',
  ];

  return (
    <>
      {!hideHead && <PageHead title={title} lede={lede || 'As ações que pedem aprovação vão para a fila de aprovações, como aconteceria de verdade.'} />}

      {foraDoAlcance && (
        <div className="alert alert-info chat-aviso" role="status">
          Esse gestor não está disponível para o seu perfil. A conversa segue com o PENN, que encaminha o assunto para a área certa.
        </div>
      )}
      <div className={`chat-layout ${fixedAgent ? (side ? 'chat-layout-penn' : 'chat-layout-solo') : ''}`}>
      {!fixedAgent && (
      <nav className="chat-agents" aria-label="Agentes">
        <span className="chat-agents-title">Gestores</span>
        <ul>
          {agents.map((a) => (
            <li key={a.id} className={podeTreinar ? `chat-agent-row ${menuDe === a.id ? 'is-open' : ''}` : undefined}>
              <button
                type="button"
                className={`chat-agent-item ${a.id === agentId ? 'is-active' : ''}`}
                aria-current={a.id === agentId ? 'true' : undefined}
                onClick={() => setParams({ agente: String(a.id) })}
              >
                <Avatar a={a} size={36} />
                <span>
                  <strong>{a.name}</strong>
                  <span className="muted">{a.area}</span>
                </span>
              </button>
              {podeTreinar && (
                <span className="chat-agent-more">
                  <button
                    type="button"
                    className="chat-agent-dots"
                    aria-label={`Mais opções de ${a.name}`}
                    aria-expanded={menuDe === a.id}
                    onClick={() => setMenuDe((m) => (m === a.id ? null : a.id))}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <circle cx="5" cy="12" r="1.8" />
                      <circle cx="12" cy="12" r="1.8" />
                      <circle cx="19" cy="12" r="1.8" />
                    </svg>
                  </button>
                  {menuDe === a.id && (
                    <span className="chat-agent-menu" role="menu">
                      <Link role="menuitem" to={`/app/agentes/${a.id}`} onClick={() => setMenuDe(null)}>
                        Treinar: instruções e skills
                      </Link>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuDe(null);
                          setParams({ agente: String(a.id), nova: '1' });
                        }}
                      >
                        Nova conversa
                      </button>
                    </span>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
        {openCreate && (
          <button type="button" className="btn btn-ghost btn-sm chat-agents-new" onClick={openCreate}>
            + Novo gestor
          </button>
        )}
      </nav>
      )}

      <section className="chat-panel" aria-label={`Conversa com ${agent?.name}`}>
        <div className="chat-panel-head">
          <div className="chat-agent">
            <Avatar a={agent} size={40} />
            <div>
              <strong>{agent?.name}</strong>
              <span className="muted">{agent?.area}</span>
            </div>
          </div>
          <div className="chat-panel-links">
            {!fixedAgent && podeTreinar && (
              <Link to={`/app/agentes/${agentId}`} className="link">
                Treinar gestor
              </Link>
            )}
            {messages.length > 0 && (
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  freshRef.current = true;
                  setConversationId(null);
                  setMessages([]);
                }}
              >
                Nova conversa
              </button>
            )}
          </div>
        </div>

        <div className="chat-log" aria-live="polite">
          {loadingHistory && messages.length === 0 && <p className="muted chat-loading">Carregando a conversa…</p>}
          {!loadingHistory && messages.length === 0 && (
            <div className="chat-empty">
              <p>Comece com um pedido real do dia a dia. Por exemplo:</p>
              <ul>
                {suggestions.map((s) => (
                  <li key={s}>
                    <button type="button" className="suggestion" onClick={() => setDraft(s)}>
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
              {DEMO && <p className="hint">Na demonstração, as respostas são simuladas sem chamar o modelo de IA.</p>}
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`msg msg-${m.role}`}>
              {m.role === 'agent' ? <FormattedText text={m.text} /> : m.text && <p>{m.text}</p>}
              {m.files?.length > 0 && <p className="msg-files">📎 {m.files.join(', ')}</p>}
              {m.actions?.map((a) => {
                const st = RUN_STATUS[a.status];
                return (
                  <div key={a.id} className="msg-action">
                    <span className={`pill ${st.cls}`}>{st.label}</span>
                    <span>
                      {a.label}
                      {a.input?.to ? ` para ${a.input.to}` : ''}
                    </span>
                    {a.status === 'pendente' && (
                      <Link to="/app/aprovacoes" className="link">
                        Revisar
                      </Link>
                    )}
                    {a.link && (
                      <Link to={a.link} className="link">
                        Abrir
                      </Link>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
          {sending && (
            <div className="msg msg-agent msg-typing" aria-label="O agente está respondendo">
              <span />
              <span />
              <span />
            </div>
          )}
          <div ref={endRef} />
        </div>

        {error && (
          <div className="alert alert-error chat-error" role="alert">
            {error}
          </div>
        )}

        <ChatComposer
          id="chat-input"
          value={draft}
          onChange={setDraft}
          onSend={send}
          sending={sending}
          notify={notify}
          placeholder={fixedAgent ? 'Escreva para o PENN' : 'Escreva uma mensagem'}
        />
        {/* Transparência no uso de IA (item 30 da auditoria): quem conversa sabe que fala com uma IA. */}
        <p className="aviso-ia">
          Você está conversando com uma inteligência artificial (Claude, da Anthropic). Pode errar: confira antes de decidir. Números vêm das fontes indicadas, não da IA.{' '}
          <a href="/transparencia-ia" target="_blank" rel="noopener noreferrer">
            Saiba mais
          </a>
        </p>
      </section>
      {side}
      </div>
    </>
  );
}

// O PENN (interlocutor) tem o próprio ícone; os gestores seguem com o retrato ou o ícone da área.
function Avatar({ a, size }) {
  if (a?.area === 'Interlocutor')
    return (
      <span className="gestor-icon is-dark penn-avatar" style={{ width: size, height: size }} aria-hidden="true">
        <IconPenn size={Math.round(size * 0.55)} />
      </span>
    );
  return <AgentAvatar avatar={a?.avatar} name={a?.name} area={a?.area} gestor={a?.gestor} size={size} />;
}
