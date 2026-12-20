// Minha conta: verificação em duas etapas (RNF-04) e privacidade (LGPD).
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../../../api.js';
import { can, useAuth } from '../../../auth.jsx';
import { PageHead, formatDate } from '../common.jsx';
import { Pill } from './ui.jsx';
import Select from '../../../components/Select.jsx';
import { TEMAS, useTema } from '../../../theme.js';
import PasswordField from '../../../components/PasswordField.jsx';
import { PEDIDOS_TITULAR } from '../../../../shared/legal.js';
import { useSearchParams } from 'react-router-dom';
import { DEMO } from '../../../api.js';
import { TokenDialog } from '../Integrations.jsx';

const baixar = (nome, dados) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const TIPO = { exportacao: 'Exportação', exclusao_empresa: 'Exclusão da empresa', anonimizacao: 'Anonimização de pessoa', ...PEDIDOS_TITULAR };
const SITUACAO = { pendente: ['warn', 'Em andamento'], concluida: ['ok', 'Concluído'], cancelada: ['neutral', 'Cancelado'], desistiu: ['neutral', 'Você desistiu'] };

function DuasEtapas({ user, notify, refresh }) {
  const [setup, setSetup] = useState(null);
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const on = user.twoFactor?.enabled;

  const run = async (fn) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const comecar = () =>
    run(async () => {
      const r = await api('/auth/2fa/setup', { method: 'POST' });
      setSetup(r);
      setQr(await QRCode.toDataURL(r.otpauth, { margin: 1, width: 192 }));
    });
  const ativar = (e) => {
    e.preventDefault();
    run(async () => {
      await api('/auth/2fa/enable', { method: 'POST', body: { code } });
      setSetup(null);
      setCode('');
      await refresh();
      notify('Verificação em duas etapas ativada.');
    });
  };
  const desativar = (e) => {
    e.preventDefault();
    run(async () => {
      await api('/auth/2fa/disable', { method: 'POST', body: { code, password } });
      setOff(false);
      setCode('');
      setPassword('');
      await refresh();
      notify('Verificação em duas etapas desativada.');
    });
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Verificação em duas etapas</h2>
        <Pill tone={on ? 'ok' : user.twoFactor?.required ? 'warn' : 'neutral'}>{on ? 'Ativa' : 'Desativada'}</Pill>
      </div>
      <p className="muted">
        Além da senha, o login pede um código de 6 dígitos do aplicativo autenticador do seu celular (Google Authenticator, Microsoft Authenticator ou similar).
        {user.twoFactor?.required && !on && ' Obrigatória para dono e administradores.'}
      </p>
      {!on && !setup && (
        <button className="btn btn-primary" onClick={comecar} disabled={busy}>
          Ativar agora
        </button>
      )}
      {setup && (
        <form className="pconta-2fa" onSubmit={ativar}>
          {qr && <img src={qr} width={192} height={192} alt="Código QR para o aplicativo autenticador" className="pconta-qr" />}
          <div className="pconta-2fa-passos">
            <p>
              <strong>1.</strong> No aplicativo, toque em adicionar conta e leia o código QR. Sem câmera? Digite a chave:
            </p>
            <code className="pconta-chave">{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
            <label className="field">
              <span className="field-label">
                <strong>2.</strong> Digite o código que aparece no aplicativo
              </span>
              <input className="input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="000000" />
            </label>
            <div className="pactions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSetup(null)}>
                Cancelar
              </button>
              <button className="btn btn-primary btn-sm" disabled={busy || code.length !== 6}>
                Confirmar e ativar
              </button>
            </div>
          </div>
        </form>
      )}
      {on && !off && (
        <button className="btn btn-secondary btn-sm" onClick={() => setOff(true)}>
          Desativar
        </button>
      )}
      {on && off && (
        <form className="pconta-off" onSubmit={desativar}>
          <input className="input" type="password" autoComplete="current-password" aria-label="Sua senha" placeholder="Sua senha" value={password} onChange={(e) => setPassword(e.target.value)} />
          <input className="input" inputMode="numeric" maxLength={6} aria-label="Código do aplicativo" placeholder="Código do aplicativo" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <div className="pactions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOff(false)}>
              Cancelar
            </button>
            <button className="btn btn-primary btn-sm" disabled={busy || !password || code.length !== 6}>
              Desativar
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function Privacidade({ user, notify }) {
  const admin = can(user, 'auditoria');
  const equipe = can(user, 'equipe');
  const [reqs, setReqs] = useState([]);
  const [people, setPeople] = useState([]);
  const [anon, setAnon] = useState({ id: '', confirm: '' });
  const [del, setDel] = useState(null);
  const load = useCallback(async () => {
    if (!admin) return;
    const [r, p] = await Promise.all([api('/lgpd/requests'), equipe ? api('/people') : { people: [] }]);
    setReqs(r.requests);
    setPeople(p.people.filter((x) => x.id !== user.id && x.role !== 'owner' && x.name !== 'Pessoa removida'));
  }, [admin, equipe, user.id]);
  useEffect(() => {
    load().catch((e) => notify(e.message, 'error'));
  }, [load, notify]);

  const call = async (fn, ok) => {
    try {
      await fn();
      if (ok) notify(ok);
      await load();
    } catch (e) {
      notify(e.message, 'error');
    }
  };
  const aberto = reqs.find((r) => r.kind === 'exclusao_empresa' && r.status === 'pendente');

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Privacidade e dados (LGPD)</h2>
      </div>
      <p className="muted">Senhas, chaves das integrações e o segredo do autenticador nunca saem nas exportações.</p>
      <ul className="plist">
        <li className="prow">
          <div>
            <strong>Meus dados</strong>
            <span className="muted">Seu cadastro, suas tarefas, diretrizes e o que você fez no sistema.</span>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={() => call(async () => baixar('meus-dados-penn.json', await api('/lgpd/me')))}>
            Baixar
          </button>
        </li>
        {admin && (
          <li className="prow">
            <div>
              <strong>Dados da empresa</strong>
              <span className="muted">Tudo o que a empresa tem no PENN App, em um arquivo JSON.</span>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => call(async () => baixar('dados-da-empresa-penn.json', await api('/lgpd/export')))}>
              Baixar
            </button>
          </li>
        )}
      </ul>

      {equipe && people.length > 0 && (
        <form
          className="pconta-acao"
          onSubmit={(e) => {
            e.preventDefault();
            call(() => api(`/lgpd/anonymize/${anon.id}`, { method: 'POST', body: { confirm: anon.confirm } }), 'Pessoa anonimizada.').then(() => setAnon({ id: '', confirm: '' }));
          }}
        >
          <h3 className="psection-title">Anonimizar quem saiu da empresa</h3>
          <p className="muted">Nome e e-mail somem e o acesso cai. As tarefas e a auditoria ficam, sem identificar a pessoa. Não tem volta.</p>
          <div className="pconta-linha">
            <Select className="input" aria-label="Pessoa" value={anon.id} onChange={(e) => setAnon({ ...anon, id: e.target.value })}>
              <option value="">Escolha a pessoa</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <input className="input" aria-label="Confirmação" placeholder="Digite ANONIMIZAR" value={anon.confirm} onChange={(e) => setAnon({ ...anon, confirm: e.target.value })} />
            <button className="btn btn-secondary btn-sm" disabled={!anon.id || anon.confirm !== 'ANONIMIZAR'}>
              Anonimizar
            </button>
          </div>
        </form>
      )}

      {user.role === 'owner' && (
        <div className="pconta-acao">
          <h3 className="psection-title">Excluir a conta da empresa</h3>
          {aberto ? (
            <div className="pconta-linha">
              <p>
                Pedido de exclusão em andamento. A EC11 conclui até <strong>{formatDate(aberto.dueAt)}</strong>. O registro de auditoria é guardado pelo prazo legal.
              </p>
              <button className="btn btn-ghost btn-sm" onClick={() => call(() => api(`/lgpd/deletion/${aberto.id}/cancel`, { method: 'POST' }), 'Pedido cancelado.')}>
                Cancelar pedido
              </button>
            </div>
          ) : del === null ? (
            <>
              <p className="muted">Apaga os dados da empresa em até 15 dias. Baixe os dados antes, se quiser guardar.</p>
              <button className="btn btn-ghost btn-sm" onClick={() => setDel({ reason: '', confirm: '' })}>
                Pedir exclusão
              </button>
            </>
          ) : (
            <form
              className="pconta-off"
              onSubmit={(e) => {
                e.preventDefault();
                call(() => api('/lgpd/deletion', { method: 'POST', body: del }), 'Pedido de exclusão registrado.').then(() => setDel(null));
              }}
            >
              <input className="input" aria-label="Motivo" placeholder="Motivo (opcional)" value={del.reason} onChange={(e) => setDel({ ...del, reason: e.target.value })} />
              <input className="input" aria-label="Confirmação" placeholder="Digite EXCLUIR" value={del.confirm} onChange={(e) => setDel({ ...del, confirm: e.target.value })} />
              <div className="pactions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDel(null)}>
                  Cancelar
                </button>
                <button className="btn btn-primary btn-sm" disabled={del.confirm !== 'EXCLUIR'}>
                  Confirmar pedido
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      <MeusPedidos notify={notify} />

      {admin && reqs.length > 0 && (
        <>
          <h3 className="psection-title">Pedidos da empresa</h3>
          <ul className="plist">
            {reqs.map((r) => (
              <li key={r.id} className="prow prow-col">
                <div className="pconta-linha" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <strong>{TIPO[r.kind] || r.kind}</strong>
                    <span className="muted">
                      {r.subjectName ? `${r.subjectName} · ` : ''}
                      {formatDate(r.createdAt)}
                      {r.status === 'pendente' && r.dueAt ? ` · prazo ${formatDate(r.dueAt)}` : ''}
                    </span>
                  </div>
                  <Pill tone={(SITUACAO[r.status] || SITUACAO.pendente)[0]}>{(SITUACAO[r.status] || SITUACAO.pendente)[1]}</Pill>
                </div>
                {r.detail && <p className="muted">"{r.detail}"</p>}
                {r.response && <p>Resposta: {r.response}</p>}
                {r.status === 'pendente' && PEDIDOS_TITULAR[r.kind] && <Responder id={r.id} onDone={load} notify={notify} />}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

// Resposta do dono a um pedido de titular da equipe.
function Responder({ id, onDone, notify }) {
  const [txt, setTxt] = useState('');
  const [busy, setBusy] = useState(false);
  async function enviar(status) {
    setBusy(true);
    try {
      await api(`/lgpd/requests/${id}/responder`, { method: 'POST', body: { response: txt, status } });
      notify(status === 'cancelada' ? 'Pedido recusado e respondido.' : 'Pedido respondido.');
      await onDone();
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="pconta-linha">
      <input className="input" aria-label="Resposta à pessoa" placeholder="Resposta à pessoa (o que foi feito)" value={txt} onChange={(e) => setTxt(e.target.value)} />
      <button className="btn btn-secondary btn-sm" disabled={busy || !txt.trim()} onClick={() => enviar('concluida')}>
        Concluir
      </button>
      <button className="btn btn-ghost btn-sm" disabled={busy || !txt.trim()} onClick={() => enviar('cancelada')}>
        Recusar com motivo
      </button>
    </div>
  );
}

// Pedidos da própria pessoa sobre os próprios dados (LGPD, art. 18). Vão para o dono da empresa, que responde.
function MeusPedidos({ notify }) {
  const [lista, setLista] = useState([]);
  const [novo, setNovo] = useState({ kind: '', detail: '' });
  const [aberto, setAberto] = useState(false);
  const load = useCallback(() => api('/lgpd/titular').then((r) => setLista(r.requests)), []);
  useEffect(() => {
    load().catch(() => {});
  }, [load]);
  async function enviar(e) {
    e.preventDefault();
    try {
      await api('/lgpd/titular', { method: 'POST', body: novo });
      notify('Pedido registrado. A empresa responde em até 15 dias.');
      setNovo({ kind: '', detail: '' });
      setAberto(false);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    }
  }
  return (
    <div className="pconta-acao">
      <h3 className="psection-title">Pedidos sobre os meus dados</h3>
      <p className="muted">Corrigir, acessar, saber com quem são compartilhados e os outros direitos da LGPD. Vai para o responsável pelos dados na sua empresa.</p>
      {aberto ? (
        <form className="pconta-off" onSubmit={enviar}>
          <Select className="input" aria-label="Tipo de pedido" value={novo.kind} onChange={(e) => setNovo({ ...novo, kind: e.target.value })} placeholder="O que você quer">
            {Object.entries(PEDIDOS_TITULAR).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
          <input className="input" aria-label="Detalhes" placeholder="Detalhes (opcional)" value={novo.detail} onChange={(e) => setNovo({ ...novo, detail: e.target.value })} />
          <div className="pactions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAberto(false)}>
              Cancelar
            </button>
            <button className="btn btn-primary btn-sm" disabled={!novo.kind}>
              Enviar pedido
            </button>
          </div>
        </form>
      ) : (
        <button className="btn btn-secondary btn-sm" onClick={() => setAberto(true)}>
          Fazer um pedido
        </button>
      )}
      {lista.length > 0 && (
        <ul className="plist">
          {lista.map((r) => (
            <li key={r.id} className="prow">
              <div>
                <strong>{TIPO[r.kind]}</strong>
                <span className="muted">
                  {formatDate(r.createdAt)}
                  {r.status === 'pendente' ? ` · prazo ${formatDate(r.dueAt)}` : ''}
                  {r.response ? ` · Resposta: ${r.response}` : ''}
                </span>
              </div>
              <Pill tone={(SITUACAO[r.status] || SITUACAO.pendente)[0]}>{(SITUACAO[r.status] || SITUACAO.pendente)[1]}</Pill>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Troca de senha com a sessão aberta: as outras sessões caem.
function TrocarSenha({ user, notify }) {
  const [v, setV] = useState({ current: '', password: '', code: '' });
  const [fields, setFields] = useState({});
  const [busy, setBusy] = useState(false);
  async function enviar(e) {
    e.preventDefault();
    setBusy(true);
    setFields({});
    try {
      await api('/auth/password', { method: 'POST', body: v });
      notify('Senha trocada. As outras sessões foram encerradas.');
      setV({ current: '', password: '', code: '' });
    } catch (err) {
      setFields(err.fields || {});
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Senha</h2>
      </div>
      <form className="pconta-off" onSubmit={enviar} style={{ maxWidth: 420 }}>
        <PasswordField id="senha-atual" label="Senha atual" value={v.current} onChange={(x) => setV({ ...v, current: x })} error={fields.current} autoComplete="current-password" />
        <PasswordField id="senha-nova" label="Nova senha" value={v.password} onChange={(x) => setV({ ...v, password: x })} error={fields.password} hint="De 8 a 128 caracteres." autoComplete="new-password" />
        {user.twoFactor?.enabled && (
          <div className="field">
            <label htmlFor="senha-codigo">Código do autenticador</label>
            <input id="senha-codigo" className="input" inputMode="numeric" autoComplete="one-time-code" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value })} />
          </div>
        )}
        <div className="pactions">
          <button className="btn btn-primary btn-sm" disabled={busy || !v.current || !v.password}>
            Trocar senha
          </button>
        </div>
      </form>
      <p className="hint">Ao trocar, você continua conectado aqui e as outras sessões (outros navegadores e celulares) são encerradas.</p>
    </section>
  );
}

// Assinatura: cancelar é tão simples quanto contratar. Um clique, motivo opcional, sem ligação obrigatória.
function Assinatura({ user, notify }) {
  const [pedido, setPedido] = useState(undefined);
  const [form, setForm] = useState(null);
  useEffect(() => {
    if (user.role !== 'owner') return;
    api('/conta/cancelamento')
      .then((r) => setPedido(r.pedido))
      .catch(() => setPedido(null));
  }, [user.role]);
  if (user.role !== 'owner' || pedido === undefined) return null;
  const call = async (fn, ok) => {
    try {
      const r = await fn();
      setPedido(r.pedido);
      setForm(null);
      notify(ok);
    } catch (e) {
      notify(e.message, 'error');
    }
  };
  const aberto = pedido?.status === 'pendente';
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Assinatura</h2>
      </div>
      {aberto ? (
        <div className="pconta-linha">
          <p>
            Pedido de cancelamento nº {pedido.id} registrado em {formatDate(pedido.em)}. A EC11 conclui e registra a resposta aqui.
          </p>
          <button className="btn btn-ghost btn-sm" onClick={() => call(() => api(`/conta/cancelamento/${pedido.id}/desistir`, { method: 'POST' }), 'Você desistiu do cancelamento.')}>
            Desistir do cancelamento
          </button>
        </div>
      ) : form === null ? (
        <>
          {pedido?.status === 'concluida' && <p>Cancelamento concluído em {formatDate(pedido.concluidoEm)}. {pedido.resposta}</p>}
          <p className="muted">
            Cancelar não apaga os dados: para isso, use "Excluir a conta da empresa" em Privacidade. Condições de reembolso em <a href="/cancelamento">Cancelamento e reembolso</a>.
          </p>
          <button className="btn btn-secondary btn-sm" onClick={() => setForm({ reason: '' })}>
            Pedir cancelamento
          </button>
        </>
      ) : (
        <form
          className="pconta-off"
          onSubmit={(e) => {
            e.preventDefault();
            call(() => api('/conta/cancelamento', { method: 'POST', body: form }), 'Pedido de cancelamento registrado.');
          }}
        >
          <input className="input" aria-label="Motivo" placeholder="Motivo (opcional)" value={form.reason} onChange={(e) => setForm({ reason: e.target.value })} />
          <div className="pactions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm(null)}>
              Voltar
            </button>
            <button className="btn btn-primary btn-sm">Confirmar cancelamento</button>
          </div>
        </form>
      )}
    </section>
  );
}

// Aparência: claro, escuro ou igual ao sistema (vale neste navegador).
function Aparencia() {
  const { tema, setTema } = useTema();
  return (
    <section className="panel" aria-labelledby="aparencia-title">
      <div className="panel-head">
        <h2 id="aparencia-title">Aparência</h2>
      </div>
      <div className="segmented" role="radiogroup" aria-label="Tema">
        {TEMAS.map((t) => (
          <label key={t.id} className={tema === t.id ? 'is-on' : ''}>
            <input type="radio" name="tema" value={t.id} checked={tema === t.id} onChange={() => setTema(t.id)} />
            {t.label}
          </label>
        ))}
      </div>
      <p className="hint">Vale neste navegador. "Igual ao sistema" acompanha o modo claro ou escuro do computador ou do celular.</p>
    </section>
  );
}

// Minhas conexões (integrações por pessoa): WhatsApp, Google Workspace e Microsoft 365 da própria pessoa, e o vínculo
// do Telegram dela com o bot da empresa. As ações que os gestores fazem a pedido desta pessoa saem destas contas.
function Conexoes({ notify }) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState('');
  const [busy, setBusy] = useState('');
  const [token, setToken] = useState(null);
  const [codigo, setCodigo] = useState(null);
  const [params, setParams] = useSearchParams();
  const carregar = useCallback(
    () =>
      api('/conexoes')
        .then(setD)
        .catch((e) => setErro(e.message)),
    [],
  );
  useEffect(() => {
    carregar();
  }, [carregar]);
  // Retorno do login externo: ?aba=conexoes&conectado=google ou &erro=...
  useEffect(() => {
    if (params.get('aba') !== 'conexoes') return;
    if (params.get('conectado')) notify('Conta conectada. As ações que os gestores fizerem a seu pedido saem dela.');
    if (params.get('erro')) notify(params.get('erro'), 'error');
    document.getElementById('conexoes')?.scrollIntoView();
    setParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function conectar(p) {
    if (p.auth === 'token') return setToken(p);
    setBusy(p.id);
    try {
      const r = await api(`/conexoes/${p.id}/oauth`, { method: 'POST' });
      window.location.assign(r.url);
    } catch (e) {
      notify(e.message, 'error');
      setBusy('');
    }
  }
  async function desconectar(url, nome) {
    if (!window.confirm(`Desconectar ${nome}? Os gestores deixam de agir por essa conta a seu pedido.`)) return;
    setBusy(url);
    try {
      await api(url, { method: 'DELETE' });
      notify(`${nome} desconectado.`);
      setCodigo(null);
      await carregar();
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  }
  async function gerarCodigo() {
    setBusy('telegram');
    try {
      setCodigo(await api('/conexoes/telegram/codigo', { method: 'POST' }));
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  }
  if (DEMO) return null;
  return (
    <section className="panel" id="conexoes">
      <div className="panel-head">
        <h2>Conexões</h2>
      </div>
      <p className="muted">Conecte as suas contas. Quando você pede algo a um gestor (mandar um e-mail, marcar na agenda, enviar uma mensagem), a ação sai da sua conta e passa pela aprovação de sempre. Ninguém da empresa vê a sua senha nem as suas mensagens; quem administra vê só que a conexão existe e pode revogá-la.</p>
      {erro ? (
        <p className="field-error">{erro}</p>
      ) : !d ? (
        <p className="muted">Carregando…</p>
      ) : (
        <ul className="plist">
          {d.providers.map((p) => (
            <li key={p.id} className="prow">
              <div>
                <strong>{p.name}</strong>
                <span className="muted">{p.connected ? `Conectado${p.accountLabel ? ` como ${p.accountLabel}` : ''}${p.connectedAt ? ` · desde ${formatDate(p.connectedAt)}` : ''}` : p.comingSoon ? 'Em breve' : !p.platformReady ? 'Ainda não disponível nesta plataforma' : 'Não conectado'}</span>
              </div>
              {p.connected ? (
                <button type="button" className="btn btn-secondary btn-sm" disabled={busy === `/conexoes/${p.id}`} onClick={() => desconectar(`/conexoes/${p.id}`, p.name)}>
                  Desconectar
                </button>
              ) : (
                !p.comingSoon &&
                p.platformReady && (
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy === p.id} onClick={() => conectar(p)}>
                    Conectar
                  </button>
                )
              )}
            </li>
          ))}
          <li className="prow">
            <div>
              <strong>Telegram</strong>
              <span className="muted">
                {d.telegram.vinculado
                  ? `Vinculado ao bot da empresa (${d.telegram.botDaEmpresa})${d.telegram.vinculadoEm ? ` · desde ${formatDate(d.telegram.vinculadoEm)}` : ''}`
                  : d.telegram.botDaEmpresa
                    ? `Converse com os gestores pelo bot da empresa (${d.telegram.botDaEmpresa}).`
                    : 'A empresa ainda não conectou o bot do Telegram.'}
              </span>
            </div>
            {d.telegram.vinculado ? (
              <button type="button" className="btn btn-secondary btn-sm" disabled={busy === '/conexoes/telegram'} onClick={() => desconectar('/conexoes/telegram', 'o Telegram')}>
                Desvincular
              </button>
            ) : (
              d.telegram.botDaEmpresa && (
                <button type="button" className="btn btn-primary btn-sm" disabled={busy === 'telegram'} onClick={gerarCodigo}>
                  Vincular
                </button>
              )
            )}
          </li>
        </ul>
      )}
      {codigo && (
        <div className="alert alert-info" role="status" style={{ marginTop: 12 }}>
          <span>
            {codigo.link ? (
              <>
                <a href={codigo.link} target="_blank" rel="noreferrer">
                  Abrir o bot no Telegram
                </a>{' '}
                e toque em Começar. Ou envie ao bot:{' '}
              </>
            ) : (
              'Envie ao bot da empresa: '
            )}
            <code>{codigo.comando}</code>. Vale por {codigo.validoMinutos} minutos e só uma vez. Depois, recarregue esta página.
          </span>
        </div>
      )}
      {token && (
        <TokenDialog
          provider={token}
          endpoint={`/conexoes/${token.id}`}
          onClose={() => setToken(null)}
          onConnected={async (r) => {
            setToken(null);
            notify(`${token.name} conectado como ${r.accountLabel}.${r.warning ? ` ${r.warning}` : ''}`);
            await carregar();
          }}
        />
      )}
    </section>
  );
}

export default function Conta({ notify }) {
  const { user, refresh } = useAuth();
  if (!user) return null;
  return (
    <>
      <PageHead title="Minha conta" lede={`${user.name} · ${user.email} · ${user.roleLabel}`} />
      <Aparencia />
      <TrocarSenha user={user} notify={notify} />
      <DuasEtapas user={user} notify={notify} refresh={refresh} />
      <Conexoes notify={notify} />
      <Privacidade user={user} notify={notify} />
      <Assinatura user={user} notify={notify} />
      <p className="hint">
        <a href="/termos">Termos de uso</a> · <a href="/privacidade">Privacidade</a> · <a href="/cookies">Cookies</a> · <a href="/transparencia-ia">Uso de IA</a>
      </p>
    </>
  );
}
