import Logo from './Logo.jsx';
import { useBrand } from '../brand.jsx';
import '../pages/auth.css';

// Tela de entrada (design "PENN App · Login"): formulário na área clara, painel escuro ao lado
// com a frase e três cartões de exemplo. Outras telas de conta trocam o título e o texto do painel.
const CARDS = [
  ['check', 'gold', '5 aprovações esperando', 'Pagamentos, despesas e posts'],
  ['trend', 'green', 'Caixa no ritmo', 'Acima do mínimo da semana'],
  ['calendar', 'gray', 'Sua lista de hoje', '3 tarefas, 1 crítica'],
];

const ICON = {
  check: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM9 12l2 2 4-4',
  trend: 'M22 7l-8.5 8.5-5-5L2 17M16 7h6v6',
  calendar: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 16l2 2 4-4',
};

export default function AuthLayout({ children, title = 'Bom te ver de novo.', lede = 'Seus gestores já prepararam o dia. Entre para ver o que espera a sua decisão.', aside }) {
  const brand = useBrand();
  return (
    <div className="auth">
      <main className="auth-main">
        <div className="auth-top">
          <Logo />
        </div>
        <div className="auth-card">{children}</div>
      </main>
      <aside className="auth-aside" aria-label={`Sobre o ${brand.name}`}>
        <div className="auth-panel">
          <span className="auth-eyebrow">Gestão executada</span>
          <h2 className="auth-title">{title}</h2>
          {aside ? <div className="auth-lede">{aside}</div> : <p className="auth-lede">{lede}</p>}
          <div className="auth-cards" aria-label="Exemplos fictícios">
            {CARDS.map(([icon, tone, t, s], i) => (
              <div key={t} className={`auth-cardlet auth-cardlet-${i}`}>
                <span className={`auth-cardlet-icon tone-${tone}`}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d={ICON[icon]} />
                  </svg>
                </span>
                <span>
                  <b>{t}</b>
                  <small>{s}</small>
                </span>
              </div>
            ))}
            <small className="auth-cards-note">Exemplos fictícios</small>
          </div>
        </div>
      </aside>
    </div>
  );
}
