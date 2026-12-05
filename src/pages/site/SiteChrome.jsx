// Cabeçalho, faixa de chamada e rodapé do site do PENN App (design "PENN App · Site").
import { useEffect } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { PennLogo } from '../../components/Penn.jsx';
import './site.css';

const NAV = [
  ['Gestores', '/#gestores'],
  ['Como funciona', '/#prova'],
  ['Segurança', '/seguranca'],
  ['Dúvidas', '/#duvidas'],
];

// Links com âncora ("/#gestores"): rola até a seção depois da navegação.
export function useHashScroll() {
  const { hash, pathname } = useLocation();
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
  const { pathname, hash } = useLocation();
  const current = (to) => (to.includes('#') ? pathname === '/' && hash === to.slice(1) : pathname === to);
  return (
    <header className="ss-header a-in">
      <div className="ss-wrap ss-header-inner">
        <PennLogo to="/" size={28} />
        <nav aria-label="Páginas" className="ss-nav">
          {NAV.map(([label, to]) => (
            <NavLink key={to} to={to} className={() => (current(to) ? 'on' : '')} aria-current={current(to) ? 'page' : undefined}>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="ss-actions">
          <Link to="/entrar" className="ss-link-quiet">
            Entrar
          </Link>
          <Link to="/criar-conta" className="ss-btn ss-btn-ink ss-btn-sm btn">
            Começar grátis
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
        <p>Conte a maior dor da gestão hoje. A EC11 responde com o caminho para colocar o PENN para trabalhar.</p>
        <Link to="/#contato" className="ss-btn ss-btn-gold btn">
          Falar com a EC11
        </Link>
      </div>
    </section>
  );
}

export function SiteFooter() {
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
              <Link to="/#gestores">Gestores</Link>
              <Link to="/#prova">Como funciona</Link>
              <Link to="/entrar">Entrar</Link>
            </div>
            <div>
              <span>Ajuda</span>
              <Link to="/#duvidas">Dúvidas</Link>
              <Link to="/seguranca">Segurança</Link>
            </div>
            <div>
              <span>Empresa</span>
              <Link to="/#contato">Contato</Link>
              <Link to="/criar-conta">Criar conta</Link>
            </div>
          </div>
        </div>
        <span className="ss-footer-legal">
          © {new Date().getFullYear()} PENN App · uma solução EC11 Inteligência Estratégica · Telas e exemplos ilustrativos, com dados fictícios.
        </span>
      </div>
    </footer>
  );
}
