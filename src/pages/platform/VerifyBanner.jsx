// Avisos da conta (confirmar e-mail, ativar duas etapas). Só aparecem no Início e podem ser fechados:
// não atrapalham o dia a dia nas outras telas. Fechar vale para este navegador.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api.js';

const chave = (userId, tipo) => `penn-aviso-fechado:${userId}:${tipo}`;
const fechado = (userId, tipo) => {
  try {
    return localStorage.getItem(chave(userId, tipo)) === '1';
  } catch {
    return false;
  }
};
const fechar = (userId, tipo) => {
  try {
    localStorage.setItem(chave(userId, tipo), '1');
  } catch {
    /* sem armazenamento: o aviso some só até recarregar */
  }
};

function Aviso({ children, onClose }) {
  return (
    <div className="alert alert-info verify-banner" role="status">
      {children}
      <button type="button" className="aviso-fechar" onClick={onClose} aria-label="Fechar aviso">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}

export default function AvisosConta({ user, notify }) {
  const [escondidos, setEscondidos] = useState(() => ({ email: fechado(user.id, 'email'), duasEtapas: fechado(user.id, '2fa') }));
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  // Termos ou política em versão nova (ou conta criada antes do aceite registrado): pede o aceite. Não se fecha.
  const [termos, setTermos] = useState([]);
  useEffect(() => {
    api('/legal/pendentes').then((r) => setTermos(r.pendentes || [])).catch(() => {});
  }, []);
  async function aceitar() {
    try {
      const r = await api('/legal/aceitar', { method: 'POST', body: { documentos: termos.map((t) => t.id) } });
      setTermos(r.pendentes || []);
      notify('Aceite registrado. Obrigado.');
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function resend() {
    setBusy(true);
    try {
      await api('/auth/resend-verification', { method: 'POST' });
      setSent(true);
      notify('Enviamos um novo link de confirmação.');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const verEmail = !user.emailVerified && !escondidos.email;
  const ver2fa = user.twoFactor?.required && !user.twoFactor.enabled && !escondidos.duasEtapas;
  if (!verEmail && !ver2fa && !termos.length) return null;

  return (
    <div className="avisos-conta">
      {termos.length > 0 && (
        <div className="alert alert-info verify-banner" role="status">
          <span>
            Atualizamos {termos.map((t, i) => (
              <span key={t.id}>
                {i > 0 && ' e '}
                <a href={t.rota} target="_blank" rel="noopener noreferrer">{t.titulo.toLowerCase()}</a>
              </span>
            ))}
            . Leia e confirme para continuar usando o sistema.
          </span>
          <button className="btn btn-secondary btn-sm" onClick={aceitar}>
            Li e aceito
          </button>
        </div>
      )}
      {verEmail && (
        <Aviso
          onClose={() => {
            fechar(user.id, 'email');
            setEscondidos((e) => ({ ...e, email: true }));
          }}
        >
          <span>
            Confirme o e-mail <strong>{user.email}</strong> para receber avisos de aprovação e poder recuperar a senha.
          </span>
          {!sent && (
            <button className="btn btn-secondary btn-sm" onClick={resend} disabled={busy}>
              {busy && <span className="spinner" aria-hidden="true" />}
              Reenviar link
            </button>
          )}
        </Aviso>
      )}
      {ver2fa && (
        <Aviso
          onClose={() => {
            fechar(user.id, '2fa');
            setEscondidos((e) => ({ ...e, duasEtapas: true }));
          }}
        >
          <span>Proteja a conta da empresa: ative a verificação em duas etapas.</span>
          <Link to="/app/conta" className="btn btn-secondary btn-sm">
            Ativar
          </Link>
        </Aviso>
      )}
    </div>
  );
}
