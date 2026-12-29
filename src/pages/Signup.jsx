import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import AuthLayout from '../components/AuthLayout.jsx';
import PasswordField from '../components/PasswordField.jsx';
import AceiteTermos from '../components/AceiteTermos.jsx';
import { useAuth } from '../auth.jsx';
import { useBrand } from '../brand.jsx';
import { api } from '../api.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validate(v) {
  const f = {};
  if (!v.name.trim()) f.name = 'Informe seu nome.';
  if (!v.company.trim()) f.company = 'Informe o nome da empresa.';
  if (!EMAIL_RE.test(v.email.trim())) f.email = 'Use um e-mail válido, como voce@empresa.com.';
  if (v.password.length < 8) f.password = 'A senha precisa ter pelo menos 8 caracteres.';
  if (!v.acceptTerms) f.acceptTerms = 'Para criar a conta, leia e aceite os termos de uso e a política de privacidade.';
  return f;
}

export default function Signup() {
  const { signup } = useAuth();
  const brand = useBrand();
  const navigate = useNavigate();
  // Vindo do pré-diagnóstico do site: o token liga o lead à conta e o plano escolhido segue para a assinatura.
  const [params] = useSearchParams();
  const vindo = useLocation().state || {};
  const preDiagnostico = params.get('pd') || '';
  const plano = ['penn', 'consultivo'].includes(params.get('plano')) ? params.get('plano') : '';
  const [values, setValues] = useState({ name: vindo.nome || '', company: vindo.empresa || '', email: vindo.email || '', password: '', acceptTerms: false });
  const [fields, setFields] = useState({});
  // Vindo do site oficial (outro endereço), o estado da navegação não vem: o token preenche o cadastro.
  useEffect(() => {
    if (!preDiagnostico || vindo.email) return;
    api(`/pre-diagnostico/${encodeURIComponent(preDiagnostico)}/cadastro`)
      .then(({ cadastro }) => setValues((v) => ({ ...v, name: v.name || cadastro.nome || '', company: v.company || cadastro.empresa || '', email: v.email || cadastro.email || '' })))
      .catch(() => {});
  }, [preDiagnostico]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const set = (key) => (val) => {
    setValues((v) => ({ ...v, [key]: val }));
    if (fields[key]) setFields((f) => ({ ...f, [key]: undefined }));
  };

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const local = validate(values);
    setFields(local);
    if (Object.keys(local).length) {
      document.getElementById(Object.keys(local)[0])?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await signup({ ...values, ...(preDiagnostico ? { preDiagnostico } : {}), ...(plano ? { plano } : {}) });
      navigate(plano ? `/app/conta/assinatura?plano=${plano}` : '/app', { replace: true, state: { welcome: true } });
    } catch (err) {
      setError(err.message);
      setFields(err.fields || {});
      setSubmitting(false);
    }
  }

  const textField = (id, label, props = {}) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input"
        value={values[id]}
        onChange={(e) => set(id)(e.target.value)}
        aria-invalid={fields[id] ? 'true' : undefined}
        aria-describedby={fields[id] ? `${id}-error` : undefined}
        required
        {...props}
      />
      {fields[id] && (
        <span id={`${id}-error`} className="field-error">
          {fields[id]}
        </span>
      )}
    </div>
  );

  if (!brand.allowSignup) {
    return (
      <AuthLayout aside={<p className="auth-quote">O acesso ao {brand.name} é feito por convite.</p>}>
        <h1>Cadastro por convite</h1>
        <p className="auth-sub">
          Peça para o administrador da sua empresa enviar um convite para o seu e-mail. Já tem acesso? <Link to="/entrar">Entrar</Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      aside={
        <>
          <p className="auth-quote">Do primeiro processo ao primeiro agente em uma tarde.</p>
          <ol className="auth-steps">
            <li>Crie a conta da empresa</li>
            <li>Conecte o Microsoft 365 ou o Google Workspace</li>
            <li>Crie o agente e defina o que precisa de aprovação</li>
          </ol>
        </>
      }
    >
      <h1>Criar conta da empresa</h1>
      <p className="auth-sub">
        Já tem conta? <Link to="/entrar">Entrar</Link>
      </p>

      <form onSubmit={handleSubmit} noValidate className="auth-form">
        {error && (
          <div className="form-alert" role="alert">
            {error}
          </div>
        )}
        <div className="field-row">
          {textField('name', 'Seu nome', { autoComplete: 'name', autoFocus: true })}
          {textField('company', 'Empresa', { autoComplete: 'organization' })}
        </div>
        {textField('email', 'E-mail de trabalho', {
          type: 'email',
          autoComplete: 'email',
          inputMode: 'email',
          placeholder: 'voce@empresa.com',
        })}
        <PasswordField
          id="password"
          label="Senha"
          value={values.password}
          onChange={set('password')}
          error={fields.password}
          hint="Pelo menos 8 caracteres."
          autoComplete="new-password"
        />
        <AceiteTermos
          brand={brand}
          checked={values.acceptTerms}
          onChange={(v) => {
            setValues((x) => ({ ...x, acceptTerms: v }));
            if (fields.acceptTerms) setFields((f) => ({ ...f, acceptTerms: undefined }));
          }}
          error={fields.acceptTerms}
        />
        <button className="btn btn-primary btn-block" type="submit" disabled={submitting}>
          {submitting ? <span className="spinner" aria-hidden="true" /> : null}
          {submitting ? 'Criando conta…' : 'Criar conta'}
        </button>
      </form>
    </AuthLayout>
  );
}
