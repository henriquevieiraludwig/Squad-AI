// Cabeçalho, faixa de chamada e rodapé comuns às páginas do site do PENN App (design "PENN App · Site").
import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { PennLogo } from '../../components/Penn.jsx';
import { api } from '../../api.js';
import { abrirPreferenciasCookies } from '../../components/Cookies.jsx';
import './site.css';

const NAV = [
  ['Gestores', '/gestores'],
  ['Como funciona', '/como-funciona'],
  ['Segurança', '/seguranca'],
  ['Dúvidas', '/duvidas'],
];

// Chamada principal do site: o Pré-Diagnóstico de três telas (formulário da EC11), que termina na escolha entre PENN, Consultivo e conversa.
export const PRE_DIAGNOSTICO = '/pre-diagnostico';
export const CONTATO = '/contato';
export const VER_APP = '/#dia-a-dia';

// Título da aba e rolagem: topo ao trocar de página, ou até a seção da âncora ("/#dia-a-dia").
export function useSitePage(title) {
  const { hash, pathname } = useLocation();
  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
      return;
    }
    const el = document.getElementById(hash.slice(1));
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [hash, pathname]);
}

export function SiteHeader() {
  return (
    <header className="ss-header a-in">
      <div className="ss-wrap ss-header-inner">
        <PennLogo to="/" size={28} />
        <nav aria-label="Páginas" className="ss-nav">
          {NAV.map(([label, to]) => (
            <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'on' : '')}>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="ss-actions">
          <Link to="/entrar" className="ss-link-quiet">
            Entrar
          </Link>
          <Link to={PRE_DIAGNOSTICO} className="ss-btn ss-btn-ink ss-btn-sm btn">
            Diagnóstico grátis
          </Link>
        </div>
      </div>
    </header>
  );
}

export function SiteCta() {
  return (
    <section className="ss-cta">
      <div className="ss-wrap ss-cta-inner rv">
        <h2>Descubra o que a sua gestão ainda não está vendo.</h2>
        <p>Responda três telas e receba as dores confirmadas da sua empresa, de graça.</p>
        <Link to={PRE_DIAGNOSTICO} className="ss-btn ss-btn-gold btn">
          Fazer o pré-diagnóstico grátis
        </Link>
      </div>
    </section>
  );
}

// Identificação do fornecedor no rodapé (CDC e Decreto 7.962/2013): vem das variáveis LEGAL_* do servidor.
function useFornecedorRodape() {
  const [f, setF] = useState(null);
  useEffect(() => {
    api('/legal')
      .then((r) => setF(r.fornecedor))
      .catch(() => setF(null));
  }, []);
  return f;
}

export function SiteFooter() {
  const f = useFornecedorRodape();
  return (
    <footer className="ss-footer">
      <div className="ss-wrap ss-footer-inner">
        <div className="ss-footer-top">
          <div className="ss-footer-brand">
            <PennLogo size={28} onDark />
            <span>Gestores de IA para a sua empresa.</span>
          </div>
          <div className="ss-footer-cols">
            <div>
              <span>Produto</span>
              <Link to="/gestores">Gestores</Link>
              <Link to="/como-funciona">Como funciona</Link>
              <Link to={VER_APP}>Demonstração</Link>
            </div>
            <div>
              <span>Ajuda</span>
              <Link to="/duvidas">Dúvidas</Link>
              <Link to="/seguranca">Segurança</Link>
              <Link to={CONTATO}>Fale com a EC11</Link>
            </div>
            <div>
              <span>Empresa</span>
              <Link to={CONTATO}>Contato</Link>
              <Link to="/entrar">Entrar</Link>
            </div>
            <div>
              <span>Transparência</span>
              <Link to="/termos">Termos de uso</Link>
              <Link to="/privacidade">Privacidade</Link>
              <Link to="/cookies">Cookies</Link>
              <button type="button" className="ss-footer-link" onClick={abrirPreferenciasCookies}>
                Preferências de cookies
              </button>
              <Link to="/transparencia-ia">Uso de IA</Link>
              <Link to="/suboperadores">Suboperadores</Link>
              <Link to="/cancelamento">Cancelamento</Link>
            </div>
          </div>
        </div>
        <span className="ss-footer-legal">
          © {new Date().getFullYear()} PENN App · {f?.razaoSocial || f?.nomeFantasia || 'EC11 Inteligência Estratégica'} · CNPJ {f?.cnpj || 'a informar'}
          {f?.endereco ? ` · ${f.endereco}` : ''}
          {f?.email ? ` · ${f.email}` : ''} · Telas e exemplos ilustrativos, com dados fictícios.
        </span>
      </div>
    </footer>
  );
}

// Moldura comum das páginas do site.
export function SitePage({ title, children, cta = true }) {
  useSitePage(title);
  return (
    <div className="ss-site">
      <a href="#conteudo" className="skip-link">
        Pular para o conteúdo
      </a>
      <SiteHeader />
      <main id="conteudo">{children}</main>
      {cta && <SiteCta />}
      <SiteFooter />
    </div>
  );
}

// Abertura escura das páginas internas.
export function SiteHero({ eyebrow, title, lede, children }) {
  return (
    <section className="ss-hero">
      <div className="ss-wrap ss-hero-inner">
        <span className="ss-eyebrow-gold a-up">{eyebrow}</span>
        <h1 className="a-up d1">{title}</h1>
        {lede && <p className="a-up d2">{lede}</p>}
        {children}
      </div>
    </section>
  );
}

export function Marquee({ items }) {
  const row = [...items, ...items];
  return (
    <div className="ss-marquee" aria-hidden="true">
      <div className="marq">
        {row.map((t, i) => (
          <span key={i}>
            {t}
            <i>•</i>
          </span>
        ))}
      </div>
    </div>
  );
}

export function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

// Ícones de traço (mesmo desenho do design) usados nas páginas do site.
const PATHS = {
  checklist: 'M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17M10 6h11M10 12h11M10 18h11',
  user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  clip: 'm21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48',
  trend: 'M22 7l-8.5 8.5-5-5L2 17M16 7h6v6',
  chat: 'M7.9 20A9 9 0 1 0 4 16.1L2 22z',
  flag: 'M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.33 2q2 0 3.67-1.33a1 1 0 0 1 1 .83V14a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528',
  calendar: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 16l2 2 4-4',
  scale: 'M16 16l3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1zM2 16l3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1zM7 21h10M12 3v18M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2',
  check: 'M20 6 9 17l-5-5',
  sparkle: 'M9.94 14.06 8 20l-1.94-5.94L0 12l6.06-1.94L8 4l1.94 6.06L16 12zM19 3v4M21 5h-4',
  plus: 'M12 5v14M5 12h14',
  left: 'm15 18-6-6 6-6',
  right: 'm9 18 6-6-6-6',
};

export function Ico({ name, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
