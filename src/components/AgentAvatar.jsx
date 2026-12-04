import GestorIcon from './GestorIcon.jsx';
import { gestorIdOf } from '../../shared/gestores.js';

// PENN App: sem mascotes nem rostos. Cada gestor é um ícone (pela área) e um nome.
// Mantém a mesma assinatura do antigo avatar para não mexer em todas as telas.
export default function AgentAvatar({ name = '', area, gestor, size = 40 }) {
  const id = gestor || gestorIdOf({ name, area }) || 'generico';
  return <GestorIcon gestor={id} size={size} />;
}
