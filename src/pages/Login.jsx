import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import AuthLayout from '../components/AuthLayout.jsx';
import PasswordField from '../components/PasswordField.jsx';
import { useAuth, homeFor } from '../auth.jsx';
import { useBrand } from '../brand.jsx';

export default function Login() {
  const { login } = useAuth();
  const brand = useBrand();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Endereço de acesso da empresa (/acesso/<slug>): a tela mostra o nome dela.
  const { slug } = useParams();
  const [org, setOrg] = useState(null);
  const [orgError, setOrgError] = useState('');

  useEffect(() => {
    if (!slug) return;
    api(`/access/${slug}`)
      .then((r) => setOrg(r.org))
      .catch((err) => setOrgError(err.message));
  }, [slug]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await login(email, password, slug, remember, needsCode ? code : undefined);
      const from = location.state?.from;
      const home = homeFor(user);
      navigate(from && from.startsWith(home) ? from : home, { replace: true });
    } catch (err) {
      if (err.data?.needsCode && !needsCode) {
        setNeedsCode(true);
        setError('');
      } else setError(err.message);
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
      <h1>{org ? `Entrar na ${org.name}` : 'Entrar'}</h1>
      <p className="auth-sub">{org ? `Área de gestão da ${org.name}, no ${brand.name}.` : 'Use o e-mail cadastrado pela sua empresa.'}</p>
      {orgError && (
        <div className="form-alert" role="alert">
          {orgError}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="auth-form">
        {error && (
          <div className="form-alert" role="alert">
            {error}
          </div>
        )}
        <div className="field">
          <label htmlFor="email">E-mail</label>
          <input
            id="email"
            className="input"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="voce@empresa.com.br"
            required
            autoFocus
          />
        </div>
        <PasswordField
          id="password"
          label="Senha"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          placeholder="Sua senha"
          icon
          labelAside={
            <Link to="/esqueci-senha" className="auth-forgot-link">
              Esqueci minha senha
            </Link>
          }
        />
        {needsCode && (
          <div className="field">
            <label htmlFor="code">Código de verificação</label>
            <input
              id="code"
              className="input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="6 dígitos do aplicativo autenticador"
              autoFocus
            />
          </div>
        )}
        <label className="auth-check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Manter conectado neste aparelho
        </label>
        <button className="btn btn-primary btn-block auth-submit" type="submit" disabled={submitting}>
          {submitting ? <span className="spinner" aria-hidden="true" /> : null}
          {submitting ? 'Entrando…' : 'Entrar'}
        </button>
      </form>

      {brand.isPlatform && (
        <div className="auth-new">
          <p>Ainda não usa o PENN? O acesso é criado pela EC11.</p>
          <Link to="/contato" className="auth-new-link">
            Falar com a EC11
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </Link>
        </div>
      )}
    </AuthLayout>
  );
}
