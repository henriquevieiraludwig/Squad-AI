// Marca PENN App (empresa mãe: EC11 Inteligência Estratégica).
// Logotipo: o P apoiado no fio de ouro. Sem mascotes nem rostos: cada gestor é um ícone e um nome.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';

export const PENN = { name: 'PENN App', parent: 'EC11', parentFull: 'EC11 Inteligência Estratégica' };

// Símbolo: haste e bojo do P em tinta, com o fio de ouro embaixo.
export function PennSymbol({ size = 28, ink = 'currentColor', title }) {
  return (
    <svg width={size * 0.8} height={size} viewBox="0 0 32 40" role={title ? 'img' : undefined} aria-hidden={title ? undefined : 'true'} aria-label={title}>
      <rect x="0" y="0" width="9" height="28" style={{ fill: ink }} />
      <path d="M12 0h7.5a10.5 10.5 0 0 1 0 21H12z" style={{ fill: ink }} />
      <rect x="12" y="7" width="7" height="7" rx="3.5" style={{ fill: 'var(--penn-paper, #fff)' }} />
      <rect x="0" y="33" width="32" height="7" fill="#C89B2C" />
    </svg>
  );
}

// Nome completo: "PENN" em peso 700 e "App" em peso leve, sempre juntos.
export function PennLogo({ size = 28, to, onDark = false, className = '' }) {
  const ink = onDark ? '#FFFFFF' : 'var(--ink, #0B0F14)';
  const body = (
    <>
      <PennSymbol size={size} ink={ink} />
      <span className="penn-wordmark" style={{ fontSize: size * 0.72, color: ink }}>
        <strong>PENN</strong> <span style={{ color: onDark ? '#A9B0BA' : 'var(--ink-faint, #5C6572)' }}>App</span>
      </span>
    </>
  );
  if (to)
    return (
      <Link to={to} className={`penn-logo ${className}`} aria-label="PENN App, página inicial">
        {body}
      </Link>
    );
  return <span className={`penn-logo ${className}`}>{body}</span>;
}

// Assinatura da empresa mãe (em texto até o logotipo oficial da EC11 ser enviado).
export function Ec11Signature({ onDark = false }) {
  return (
    <span className="ec11-sign" style={{ color: onDark ? '#A9B0BA' : 'var(--ink-faint, #5C6572)' }}>
      Uma solução <strong style={{ color: onDark ? '#FFFFFF' : 'var(--ink, #0B0F14)' }}>EC11</strong> Inteligência Estratégica
    </span>
  );
}

export function ContactForm({ interest = 'PENN App', cta = 'Quero conversar' }) {
  const [v, setV] = useState({ name: '', email: '', company: '', message: '' });
  const [state, setState] = useState({ busy: false, done: false, error: '' });
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  async function submit(e) {
    e.preventDefault();
    setState({ busy: true, done: false, error: '' });
    try {
      await api('/contact', { method: 'POST', body: { ...v, interest } });
      setState({ busy: false, done: true, error: '' });
    } catch (err) {
      setState({ busy: false, done: false, error: err.message });
    }
  }
  if (state.done) {
    return (
      <div className="pform-done" role="status">
        <PennSymbol size={28} ink="#0B0F14" />
        <p>
          <strong>Recebemos o seu contato.</strong> A equipe da EC11 responde no seu e-mail em até um dia útil.
        </p>
      </div>
    );
  }
  return (
    <form className="pform" onSubmit={submit} noValidate>
      {state.error && (
        <p className="pform-error" role="alert">
          {state.error}
        </p>
      )}
      <div className="pform-row">
        <label>
          <span>Nome</span>
          <input value={v.name} onChange={set('name')} autoComplete="name" required />
        </label>
        <label>
          <span>E-mail de trabalho</span>
          <input type="email" value={v.email} onChange={set('email')} autoComplete="email" required />
        </label>
      </div>
      <label>
        <span>Empresa</span>
        <input value={v.company} onChange={set('company')} autoComplete="organization" />
      </label>
      <label>
        <span>Qual é a maior dor da gestão hoje?</span>
        <textarea rows={3} value={v.message} onChange={set('message')} placeholder="Ex.: não sei se estou lucrando; as tarefas não fecham; a compra sobra ou falta…" />
      </label>
      <button className="pbtn pbtn-ink" type="submit" disabled={state.busy}>
        {state.busy ? 'Enviando…' : cta}
      </button>
    </form>
  );
}
