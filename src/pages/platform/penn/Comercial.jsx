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
const STATUS_SAIDA = { enviada: ['ok', 'Enviada'], pendente: ['neutral', 'Enviando'], falhou: ['danger', 'Não entregue'], bloqueada: ['warn', 'Não enviada'] };
const FILTROS = [
  { value: 'abertas', label: 'Abertas' },
  { value: 'naoLidas', label: 'Não lidas' },
  { value: 'minhas', label: 'Minhas' },
  { value: 'ninguem', label: 'Sem responsável' },
  { value: 'encerradas', label: 'Encerradas' },
];
const hora = (v) => (v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

function query(filtro, canal, busca) {
  const p = new URLSearchParams();
  if (filtro === 'naoLidas') p.set('naoLidas', '1');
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
      </div>

      {contato.optOut && <div className="alert alert-warn">Este contato pediu para não receber mensagens ({formatDate(contato.optOutEm, true)}). Nada é enviado a ele.</div>}
      {c.canal === 'whatsapp' && janela && !contato.optOut && (
        <p className={`com-janela ${janela.aberta ? 'is-ok' : 'is-fechada'}`}>
          {janela.aberta ? `Janela do WhatsApp aberta até ${hora(janela.fechaEm)}: pode responder com texto.` : 'Janela de 24 horas fechada: só um modelo aprovado pela Meta pode ser enviado.'}
        </p>
      )}

      <ol className="com-msgs" aria-label="Mensagens">
        {d.mensagens.map((m) => (
          <li key={m.id} className={`com-msg ${m.direcao === 'entrada' ? 'is-entrada' : 'is-saida'}`}>
            <div className="com-bolha">
              {m.conteudoOculto && <p className="com-oculto">Este e-mail tinha texto escondido, que foi removido.</p>}
              <p>{m.texto}</p>
            </div>
            <span className="com-msg-meta">
              {m.direcao === 'entrada' ? 'Contato' : m.autor === 'agente' ? 'Agente' : nomeDe[m.autorUserId] || 'Equipe'} · {hora(m.em)}
              {m.direcao === 'saida' && STATUS_SAIDA[m.status] && (
                <>
                  {' '}
                  · <Pill tone={STATUS_SAIDA[m.status][0]}>{STATUS_SAIDA[m.status][1]}</Pill>
                </>
              )}
            </span>
            {m.direcao === 'saida' && m.motivo && <span className="com-motivo">{m.motivo}</span>}
          </li>
        ))}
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
  { id: 'automatico', label: 'Automático', texto: 'O agente responde sozinho dentro dos limites, por etapa do lead. Chega na fase 5.' },
];

export function ComercialConfig({ user, notify }) {
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const r = await api('/comercial/config');
      setD(r);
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
