import { Link } from 'react-router-dom';
import { useBrand } from '../brand.jsx';
import { PennSymbol, PennLogo } from './Penn.jsx';

// Assinatura no rodapé. Na plataforma: "Uma solução EC11". Nos parceiros, só se eles quiserem mostrar.
export function Endorsement({ onDark = false }) {
  const brand = useBrand();
  const soft = onDark ? 'var(--on-dark-soft)' : 'var(--ink-faint)';
  const strong = onDark ? 'var(--on-dark)' : 'var(--ink)';
  if (!brand.isPlatform) {
    if (!brand.showPoweredBy) return null;
    return (
      <span className="endorse" style={{ color: soft }}>
        tecnologia
        <PennSymbol size={16} ink={strong} />
        <strong style={{ color: strong }}>PENN App</strong>
      </span>
    );
  }
  return (
    <span className="endorse" style={{ color: soft }}>
      Uma solução <strong style={{ color: strong, fontWeight: 700 }}>EC11</strong>
    </span>
  );
}

// Monograma para parceiros sem logotipo: inicial da marca sobre a cor de ação.
function Monogram({ name, size = 30 }) {
  return (
    <span className="logo-mono" style={{ width: size, height: size }} aria-hidden="true">
      {name.trim()[0]?.toUpperCase()}
    </span>
  );
}

export function BrandMark({ size = 30 }) {
  const brand = useBrand();
  if (brand.logo) return <img src={brand.logo} alt="" className="logo-img" style={{ height: size, maxWidth: size * 4 }} />;
  if (brand.isPlatform) return <PennSymbol size={size} ink="var(--ink)" />;
  return <Monogram name={brand.name} size={size} />;
}

export default function Logo({ to = '/', onDark = false }) {
  const brand = useBrand();
  if (brand.isPlatform && !brand.logo) return <PennLogo to={to} onDark={onDark} size={26} />;
  // Logotipo enviado pelo parceiro costuma já trazer o nome; nesse caso não repetimos.
  const showName = !brand.logo;
  return (
    <Link to={to} className="logo" aria-label={`${brand.name}, página inicial`} style={{ color: onDark ? 'var(--on-dark)' : 'var(--ink)' }}>
      <BrandMark />
      {showName && <span>{brand.name}</span>}
    </Link>
  );
}
