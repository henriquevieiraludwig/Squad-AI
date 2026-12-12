// Minha conta: verificação em duas etapas (RNF-04) e privacidade (LGPD).
import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../../../api.js';
import { can, useAuth } from '../../../auth.jsx';
import { PageHead, formatDate } from '../common.jsx';
import { Pill } from './ui.jsx';
import Select from '../../../components/Select.jsx';
import { TEMAS, useTema } from '../../../theme.js';

const baixar = (nome, dados) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const TIPO = { exportacao: 'Exportação', exclusao_empresa: 'Exclusão da empresa', anonimizacao: 'Anonimização de pessoa' };
const SITUACAO = { pendente: ['warn', 'Em andamento'], concluida: ['ok', 'Concluído'], cancelada: ['neutral', 'Cancelado'] };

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

      {admin && reqs.length > 0 && (
        <>
          <h3 className="psection-title">Pedidos</h3>
          <ul className="plist">
            {reqs.map((r) => (
              <li key={r.id} className="prow">
                <div>
                  <strong>{TIPO[r.kind]}</strong>
                  <span className="muted">
                    {formatDate(r.createdAt)}
                    {r.status === 'pendente' && r.dueAt ? ` · prazo ${formatDate(r.dueAt)}` : ''}
                  </span>
                </div>
                <Pill tone={SITUACAO[r.status][0]}>{SITUACAO[r.status][1]}</Pill>
              </li>
            ))}
          </ul>
        </>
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

export default function Conta({ notify }) {
  const { user, refresh } = useAuth();
  if (!user) return null;
  return (
    <>
      <PageHead title="Minha conta" lede={`${user.name} · ${user.email} · ${user.roleLabel}`} />
      <Aparencia />
      <DuasEtapas user={user} notify={notify} refresh={refresh} />
      <Privacidade user={user} notify={notify} />
    </>
  );
}
