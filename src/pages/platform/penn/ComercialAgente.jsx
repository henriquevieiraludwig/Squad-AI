// Gestor Comercial IA (fase 4): assistente de configuração do agente. Em cinco passos a empresa descreve o negócio,
// o cliente ideal, a qualificação, o tom, o horário, quando passar para uma pessoa e a agenda. Isso preenche as
// variáveis do prompt versionado da EC11 (o prompt em si não aparece aqui). As regras fixas do agente são do código.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../api.js';
import { PageHead, ErrorState, LoadingRows } from '../common.jsx';
import { Pill } from './ui.jsx';
import { ETAPAS } from '../../../../shared/comercial.js';

// Etapas em que a empresa pode deixar o agente enviar sozinho (as demais sempre passam por aprovação).
const ETAPAS_AUTO = ['novo', 'em_qualificacao', 'qualificado'];
import './penn.css';
import './comercial.css';

const PASSOS = [
  { id: 'negocio', titulo: 'Negócio', lede: 'O que a empresa faz e para quem. O agente usa isso para se apresentar e entender se o lead combina.' },
  { id: 'qualificacao', titulo: 'Qualificação', lede: 'As perguntas que o agente faz, uma por vez e nesta ordem, e quando o lead conta como qualificado.' },
  { id: 'tom', titulo: 'Tom e horário', lede: 'Como o agente escreve e quando a equipe atende. Fora do horário ele continua a conversa e diz quando uma pessoa pode atender.' },
  { id: 'handoff', titulo: 'Passar para uma pessoa', lede: 'Quem é avisado quando o agente passa a conversa para a equipe, e casos próprios da empresa além das regras fixas.' },
  { id: 'agenda', titulo: 'Agenda e limites', lede: 'Onde as reuniões são marcadas e os limites de cada conversa.' },
];

// Regras fixas (do prompt e do código): mostradas para a empresa saber o que já está garantido.
const REGRAS_FIXAS = [
  'Pedido para falar com uma pessoa',
  'Pergunta de preço, desconto, prazo ou condição de contrato',
  'Reclamação ou irritação',
  'Pergunta sem resposta na base de conhecimento',
  'Pouca confiança na resposta, falha ou demora do modelo',
];

const vazio = { empresaDescricao: '', perfilClienteIdeal: '', perguntas: [], criterios: '', tomDeVoz: '', regrasExtras: '', regrasHandoff: '', assinaturaEmail: '', horario: { dias: [], inicio: '', fim: '', fuso: 'America/Sao_Paulo' }, limites: {}, agenda: {}, automatico: { etapas: [], maxPorConversaDia: 6 }, followup: { ativo: false, etapas: ['novo', 'em_qualificacao', 'qualificado'], passos: [] }, handoffNotificar: [] };
const NOME_FUSO = { America_Sao_Paulo: 'Brasília', America_Noronha: 'Fernando de Noronha' };

function Campo({ id, label, hint, children }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

export default function ComercialAgente({ notify }) {
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const [erro, setErro] = useState('');
  const [passo, setPasso] = useState(0);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const r = await api('/comercial/agente');
      setD(r);
      setF({ ...vazio, ...r.config, horario: { ...vazio.horario, ...r.config.horario, inicio: r.config.horario.inicio || '', fim: r.config.horario.fim || '' } });
      setErro('');
    } catch (err) {
      setErro(err.message);
    }
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  if (erro) return <ErrorState message={erro} onRetry={carregar} />;
  if (!d || !f) return <LoadingRows rows={6} />;
  const pode = d.podeEditar;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setSub = (k, sub, v) => setF((x) => ({ ...x, [k]: { ...x[k], [sub]: v } }));
  const setPergunta = (i, k, v) => set('perguntas', f.perguntas.map((p, j) => (j === i ? { ...p, [k]: v } : p)));
  const mover = (i, dir) => {
    const p = [...f.perguntas];
    [p[i], p[i + dir]] = [p[i + dir], p[i]];
    set('perguntas', p);
  };
  const atual = PASSOS[passo];

  async function salvar(avancar) {
    setSalvando(true);
    try {
      const r = await api('/comercial/agente', {
        method: 'PUT',
        body: {
          ...f,
          horario: { ...f.horario, inicio: f.horario.inicio || null, fim: f.horario.fim || null },
          perguntas: f.perguntas.filter((p) => p.pergunta.trim()),
        },
      });
      setD((x) => ({ ...x, ...r }));
      setF((x) => ({ ...x, perguntas: r.config.perguntas, limites: r.config.limites, agenda: r.config.agenda, automatico: r.config.automatico, followup: r.config.followup }));
      notify?.(r.faltando.length ? `Salvo. Ainda falta: ${r.faltando.join(', ')}.` : 'Configuração do agente salva.');
      if (avancar && passo < PASSOS.length - 1) setPasso(passo + 1);
    } catch (err) {
      notify?.(err.message, 'error');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="com">
      <PageHead title="Agente comercial" lede="Configure como o agente atende os leads da empresa. Ele só responde depois de configurado, e no modo com aprovação cada envio passa por uma pessoa." />

      <section className={`panel com-ag-status ${d.faltando.length ? 'is-falta' : 'is-ok'}`} aria-live="polite">
        {d.faltando.length ? (
          <p>
            <Pill tone="warn">Incompleto</Pill> Falta: {d.faltando.join(', ')}. Enquanto faltar algo, o Comercial fica em modo sombra.
          </p>
        ) : (
          <p>
            <Pill tone="ok">Pronto</Pill> O agente pode trabalhar no modo com aprovação. Modo atual: <b>{d.modo === 'sombra' ? 'sombra' : d.modo === 'aprovacao' ? 'com aprovação' : 'automático'}</b>.{' '}
            {d.modo === 'sombra' && <Link to="/app/comercial/configurar">Ligar em Configurar</Link>}
          </p>
        )}
        <span className="muted com-ag-versao">Instruções do agente: versão {d.prompt.versao.replace('agente.', '')}, da EC11</span>
      </section>

      <div className="com-ag">
        <nav className="com-ag-passos" aria-label="Passos da configuração">
          <ol>
            {PASSOS.map((p, i) => (
              <li key={p.id}>
                <button type="button" className={i === passo ? 'is-atual' : ''} aria-current={i === passo ? 'step' : undefined} onClick={() => setPasso(i)}>
                  <span className="com-ag-n">{i + 1}</span>
                  {p.titulo}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <form
          className="panel com-kb-form com-ag-form"
          onSubmit={(e) => {
            e.preventDefault();
            salvar(true);
          }}
        >
          <fieldset disabled={!pode || salvando}>
            <h2>
              {passo + 1}. {atual.titulo}
            </h2>
            <p className="muted">{atual.lede}</p>

            {atual.id === 'negocio' && (
              <>
                <Campo id="ag-desc" label="O que a empresa faz" hint="Produtos ou serviços, onde atende e o que a diferencia. Sem preços: preço só sai da base de conhecimento, e o agente passa para uma pessoa.">
                  <textarea id="ag-desc" className="input" rows={4} maxLength={1500} value={f.empresaDescricao} onChange={(e) => set('empresaDescricao', e.target.value)} />
                </Campo>
                <Campo id="ag-icp" label="Perfil de cliente ideal" hint="Porte, segmento, região, cargo de quem decide.">
                  <textarea id="ag-icp" className="input" rows={3} maxLength={1500} value={f.perfilClienteIdeal} onChange={(e) => set('perfilClienteIdeal', e.target.value)} />
                </Campo>
              </>
            )}

            {atual.id === 'qualificacao' && (
              <>
                <div className="com-ag-perguntas">
                  {f.perguntas.map((p, i) => (
                    <div key={i} className="com-ag-pergunta">
                      <span className="com-ag-n">{i + 1}</span>
                      <input className="input" aria-label={`Pergunta ${i + 1}`} placeholder="Ex.: Quantas pessoas da equipe usariam?" maxLength={300} value={p.pergunta} onChange={(e) => setPergunta(i, 'pergunta', e.target.value)} />
                      <input className="input com-ag-campo" aria-label={`Campo da pergunta ${i + 1}`} placeholder="campo (opcional)" maxLength={40} value={p.campo || ''} onChange={(e) => setPergunta(i, 'campo', e.target.value)} />
                      <span className="com-ag-mover">
                        <button type="button" className="btn btn-ghost btn-sm" disabled={i === 0} onClick={() => mover(i, -1)} aria-label="Subir">
                          ↑
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" disabled={i === f.perguntas.length - 1} onClick={() => mover(i, 1)} aria-label="Descer">
                          ↓
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('perguntas', f.perguntas.filter((_, j) => j !== i))}>
                          Remover
                        </button>
                      </span>
                    </div>
                  ))}
                  {f.perguntas.length < d.opcoes.maxPerguntas && (
                    <button type="button" className="btn btn-sm" onClick={() => set('perguntas', [...f.perguntas, { pergunta: '', campo: '' }])}>
                      Incluir pergunta
                    </button>
                  )}
                  <p className="hint muted">O campo é o nome com que a resposta fica guardada no lead. Se ficar em branco, é criado a partir da pergunta.</p>
                </div>
                <Campo id="ag-crit" label="Quando o lead está qualificado" hint="Ex.: equipe de 5 pessoas ou mais e objetivo definido. Qualificado, o agente oferece horários de reunião.">
                  <textarea id="ag-crit" className="input" rows={3} maxLength={1000} value={f.criterios} onChange={(e) => set('criterios', e.target.value)} />
                </Campo>
              </>
            )}

            {atual.id === 'tom' && (
              <>
                <Campo id="ag-tom" label="Tom de voz" hint="Ex.: cordial e direto, tratando por você, sem emojis.">
                  <textarea id="ag-tom" className="input" rows={2} maxLength={500} value={f.tomDeVoz} onChange={(e) => set('tomDeVoz', e.target.value)} />
                </Campo>
                <fieldset className="com-ag-horario">
                  <legend className="label">Horário de atendimento da equipe</legend>
                  <div className="com-ag-dias">
                    {d.opcoes.dias.map((nome, i) => (
                      <label key={nome} className="com-ag-dia">
                        <input type="checkbox" checked={f.horario.dias.includes(i)} onChange={(e) => setSub('horario', 'dias', e.target.checked ? [...f.horario.dias, i] : f.horario.dias.filter((x) => x !== i))} />
                        {nome.slice(0, 3)}
                      </label>
                    ))}
                  </div>
                  <div className="com-ag-linha">
                    <Campo id="ag-ini" label="Das">
                      <input id="ag-ini" type="time" className="input" value={f.horario.inicio} onChange={(e) => setSub('horario', 'inicio', e.target.value)} />
                    </Campo>
                    <Campo id="ag-fim" label="Às">
                      <input id="ag-fim" type="time" className="input" value={f.horario.fim} onChange={(e) => setSub('horario', 'fim', e.target.value)} />
                    </Campo>
                    <Campo id="ag-fuso" label="Fuso">
                      <select id="ag-fuso" className="input" value={f.horario.fuso} onChange={(e) => setSub('horario', 'fuso', e.target.value)}>
                        {d.opcoes.fusos.map((z) => (
                          <option key={z} value={z}>
                            {NOME_FUSO[z.replace('/', '_')] || z.replace('America/', '').replace('_', ' ')}
                          </option>
                        ))}
                      </select>
                    </Campo>
                  </div>
                  <span className="hint">Hoje: {d.horarioTexto}</span>
                </fieldset>
                <Campo id="ag-ass" label="Assinatura do e-mail" hint="Usada nas respostas por e-mail.">
                  <input id="ag-ass" className="input" maxLength={300} value={f.assinaturaEmail} onChange={(e) => set('assinaturaEmail', e.target.value)} />
                </Campo>
              </>
            )}

            {atual.id === 'handoff' && (
              <>
                <div className="com-ag-fixas">
                  <span className="label">O agente sempre passa para uma pessoa em caso de</span>
                  <ul>
                    {REGRAS_FIXAS.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                  <span className="hint muted">Essas regras são fixas e aplicadas pelo sistema. Depois do handoff o agente não responde mais na conversa.</span>
                </div>
                <Campo id="ag-hand" label="Casos próprios da empresa (opcional)" hint="Ex.: pedido de visita técnica; lead que já é cliente.">
                  <textarea id="ag-hand" className="input" rows={2} maxLength={1000} value={f.regrasHandoff} onChange={(e) => set('regrasHandoff', e.target.value)} />
                </Campo>
                <fieldset className="com-ag-avisar">
                  <legend className="label">Quem é avisado por e-mail</legend>
                  <span className="hint">Sem ninguém marcado, avisa o responsável da conversa ou, sem responsável, o dono e os superiores.</span>
                  <div className="com-ag-equipe">
                    {d.equipe.map((u) => (
                      <label key={u.id} className="com-ag-dia">
                        <input type="checkbox" checked={f.handoffNotificar.includes(u.id)} onChange={(e) => set('handoffNotificar', e.target.checked ? [...f.handoffNotificar, u.id] : f.handoffNotificar.filter((x) => x !== u.id))} />
                        {u.nome}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Campo id="ag-extra" label="Regras extras do negócio (opcional)" hint="Ex.: não atendemos pessoa física. Regras de comportamento do agente não podem ser mudadas aqui.">
                  <textarea id="ag-extra" className="input" rows={3} maxLength={1500} value={f.regrasExtras} onChange={(e) => set('regrasExtras', e.target.value)} />
                </Campo>
              </>
            )}

            {atual.id === 'agenda' && (
              <>
                <Campo id="ag-agenda" label="Agenda da empresa" hint="A conta da empresa conectada em Configurações > Integrações. Sem agenda, o agente passa para uma pessoa marcar.">
                  <select id="ag-agenda" className="input" value={f.agenda.provedor || ''} onChange={(e) => setSub('agenda', 'provedor', e.target.value || null)}>
                    <option value="">Sem agenda conectada</option>
                    <option value="microsoft">Microsoft 365 (Outlook)</option>
                    <option value="google">Google Agenda</option>
                  </select>
                </Campo>
                <div className="com-ag-linha">
                  <Campo id="ag-dur" label="Duração da reunião (min)">
                    <input id="ag-dur" type="number" min={15} max={120} step={5} className="input" value={f.agenda.reuniaoMinutos ?? 30} onChange={(e) => setSub('agenda', 'reuniaoMinutos', e.target.value)} />
                  </Campo>
                  <Campo id="ag-ant" label="Antecedência mínima (h)">
                    <input id="ag-ant" type="number" min={1} max={72} className="input" value={f.agenda.antecedenciaHoras ?? 2} onChange={(e) => setSub('agenda', 'antecedenciaHoras', e.target.value)} />
                  </Campo>
                </div>
                <div className="com-ag-linha">
                  <Campo id="ag-passos" label="Passos por mensagem" hint="Consultas que o agente faz antes de responder. Passou disso, vai para uma pessoa.">
                    <input id="ag-passos" type="number" min={2} max={10} className="input" value={f.limites.passosMax ?? 6} onChange={(e) => setSub('limites', 'passosMax', e.target.value)} />
                  </Campo>
                  <Campo id="ag-custo" label="Custo máximo por conversa (US$)" hint="Custo do modelo somado na conversa. Passou disso, vai para uma pessoa.">
                    <input id="ag-custo" type="number" min={0.05} max={5} step={0.05} className="input" value={f.limites.custoMaxConversaUsd ?? 0.5} onChange={(e) => setSub('limites', 'custoMaxConversaUsd', e.target.value)} />
                  </Campo>
                </div>
                <fieldset className="com-ag-auto">
                  <legend>Modo automático (limites escritos)</legend>
                  <p className="muted">
                    Só vale quando o modo de trabalho for Automático. Nas etapas marcadas o agente envia sozinho; o resto espera aprovação. Mesmo no automático,
                    reunião, resposta com pedido de revisão e resposta sem confiança alta passam por uma pessoa.
                  </p>
                  <div className="com-ag-etapas">
                    {ETAPAS.filter((e) => ETAPAS_AUTO.includes(e.id)).map((e) => (
                      <label key={e.id} className="com-switch">
                        <input
                          type="checkbox"
                          id={`ag-auto-${e.id}`}
                          checked={(f.automatico?.etapas || []).includes(e.id)}
                          onChange={(ev) => setSub('automatico', 'etapas', ev.target.checked ? [...(f.automatico?.etapas || []), e.id] : (f.automatico?.etapas || []).filter((x) => x !== e.id))}
                        />
                        <span>{e.label}</span>
                      </label>
                    ))}
                  </div>
                  <Campo id="ag-auto-max" label="Envios automáticos por conversa em 24 horas" hint="Passou disso, as respostas da conversa voltam para aprovação.">
                    <input id="ag-auto-max" type="number" min={1} max={30} className="input" value={f.automatico?.maxPorConversaDia ?? 6} onChange={(e) => setSub('automatico', 'maxPorConversaDia', e.target.value)} />
                  </Campo>
                </fieldset>
                <fieldset className="com-ag-auto">
                  <legend>Follow-up com cadência</legend>
                  <p className="muted">
                    Até 3 lembretes escritos por vocês, cada um algumas horas depois da última mensagem enviada sem resposta. Param quando o lead responde,
                    pede para não receber, vai para uma pessoa ou sai das etapas marcadas. Só saem no horário de atendimento. No WhatsApp, passadas 24 horas
                    da última mensagem do lead, só sai o modelo aprovado pela Meta escolhido no lembrete. No modo com aprovação, cada lembrete vira rascunho.
                  </p>
                  <label className="com-switch">
                    <input type="checkbox" id="ag-fu-ativo" checked={Boolean(f.followup?.ativo)} onChange={(e) => setSub('followup', 'ativo', e.target.checked)} />
                    <span>Ligar follow-up</span>
                  </label>
                  <div className="com-ag-etapas">
                    {ETAPAS.filter((e) => ETAPAS_AUTO.includes(e.id)).map((e) => (
                      <label key={e.id} className="com-switch">
                        <input
                          type="checkbox"
                          id={`ag-fu-${e.id}`}
                          checked={(f.followup?.etapas || []).includes(e.id)}
                          onChange={(ev) => setSub('followup', 'etapas', ev.target.checked ? [...(f.followup?.etapas || []), e.id] : (f.followup?.etapas || []).filter((x) => x !== e.id))}
                        />
                        <span>{e.label}</span>
                      </label>
                    ))}
                  </div>
                  {(f.followup?.passos || []).map((p, i) => {
                    const mudar = (k, v) => setSub('followup', 'passos', f.followup.passos.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
                    return (
                      <div key={i} className="com-ag-fu-passo">
                        <Campo id={`ag-fu-h-${i}`} label={`Lembrete ${i + 1}: horas sem resposta`} hint="De 4 a 336 horas (14 dias).">
                          <input id={`ag-fu-h-${i}`} type="number" min={4} max={336} className="input" value={p.horas ?? 24} onChange={(e) => mudar('horas', e.target.value)} />
                        </Campo>
                        <Campo id={`ag-fu-t-${i}`} label="Texto do lembrete" hint="Até 1.000 caracteres. Sai como está; o agente não reescreve.">
                          <textarea id={`ag-fu-t-${i}`} className="input" rows={2} maxLength={1000} value={p.texto || ''} onChange={(e) => mudar('texto', e.target.value)} />
                        </Campo>
                        <Campo id={`ag-fu-m-${i}`} label="Modelo da Meta (janela fechada)" hint="Sem modelo, o lembrete não sai depois das 24 horas.">
                          <select id={`ag-fu-m-${i}`} className="input" value={p.template || ''} onChange={(e) => mudar('template', e.target.value || null)}>
                            <option value="">Sem modelo</option>
                            {(d?.opcoes?.modelos || []).filter((m) => m.variaveis <= 1).map((m) => (
                              <option key={m.nome} value={m.nome}>
                                {m.nome}
                                {m.variaveis ? ' (nome do contato)' : ''}
                                {m.status && m.status !== 'APPROVED' ? ' (aguardando a Meta)' : ''}
                              </option>
                            ))}
                          </select>
                        </Campo>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSub('followup', 'passos', f.followup.passos.filter((_, j) => j !== i))}>
                          Remover lembrete
                        </button>
                      </div>
                    );
                  })}
                  {(f.followup?.passos || []).length < 3 && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSub('followup', 'passos', [...(f.followup?.passos || []), { horas: 24, texto: '', template: null }])}>
                      Adicionar lembrete
                    </button>
                  )}
                </fieldset>
              </>
            )}

            <div className="com-kb-acoes">
              {passo > 0 && (
                <button type="button" className="btn btn-ghost" onClick={() => setPasso(passo - 1)}>
                  Voltar
                </button>
              )}
              <button type="button" className="btn" onClick={() => salvar(false)}>
                Salvar
              </button>
              {passo < PASSOS.length - 1 && (
                <button type="submit" className="btn btn-primary">
                  Salvar e continuar
                </button>
              )}
            </div>
          </fieldset>
          {!pode && <p className="muted">Só quem configura o Comercial pode mudar estas informações.</p>}
        </form>
      </div>
    </div>
  );
}
