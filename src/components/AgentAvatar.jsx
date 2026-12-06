import { useState } from 'react';
import GestorIcon from './GestorIcon.jsx';
import { gestorIdOf } from '../../shared/gestores.js';

// Os gestores prontos da EC11 têm retrato (public/gestores). O PENN e os demais seguem como ícone e nome.
const FOTOS = {
  secretaria: '/gestores/secretaria.jpg',
  comercial: '/gestores/comercial.jpg',
  financeiro: '/gestores/financeiro.jpg',
  projetos: '/gestores/projetos.jpg',
};

export default function AgentAvatar({ name = '', area, gestor, size = 40 }) {
  const id = gestor || gestorIdOf({ name, area }) || 'generico';
  const [falhou, setFalhou] = useState(false);
  const foto = FOTOS[id];
  if (foto && !falhou) {
    return <img className="agent-photo" src={foto} alt="" width={size} height={size} style={{ width: size, height: size }} onError={() => setFalhou(true)} />;
  }
  return <GestorIcon gestor={id} size={size} />;
}
