import Logo, { Endorsement } from './Logo.jsx';
import { useBrand } from '../brand.jsx';
import '../pages/auth.css';

// Formulário compacto em área clara, arte em painel escuro ao lado.
export default function AuthLayout({ children, aside }) {
  const brand = useBrand();
  return (
    <div className="auth">
      <main className="auth-main">
        <div className="auth-top">
          <Logo />
        </div>
        <div className="auth-card">{children}</div>
        <div className="auth-foot">
          <Endorsement />
        </div>
      </main>
      <aside className="auth-aside" aria-label={`Sobre o ${brand.name}`}>
        <div className="auth-art">
          <div className="auth-morning" aria-label="Exemplo: lista da manhã">
            <strong>Bom dia, Ana.</strong>
            <span>
              <b>Hoje</b> 1. Revisar preço de 4 itens
            </span>
            <span>
              <b>Atrasadas</b> Nenhuma
            </span>
            <span>
              <b>Aguardando validação</b> 1. Extrato conciliado
            </span>
            <span>
              <b>Próximos dias</b> Conselho Fiscal, 10/12
            </span>
            <small>Dados de exemplo</small>
          </div>
        </div>
        <div className="auth-aside-body">{aside}</div>
      </aside>
    </div>
  );
}
