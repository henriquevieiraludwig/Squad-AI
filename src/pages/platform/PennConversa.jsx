// PENN, o interlocutor de IA: a um clique para todo perfil (item do menu logo depois de Início e da barra do celular).
// Não confundir com Empresa > Diretrizes (PENN informal), que é outra coisa.
import TestChat from './TestChat.jsx';
import { ehDono } from './perfil.js';

export default function PennConversa(shared) {
  const penn = (shared.agents || []).find((a) => a.area === 'Interlocutor');
  const lede = ehDono(shared.user)
    ? 'O PENN conversa sobre a empresa toda e encaminha cada assunto para a área certa. Nenhum número sai sem fonte.'
    : 'Pergunte e combine com o PENN o que é do seu trabalho. Ele encaminha cada assunto para a área certa. Nenhum número sai sem fonte.';
  return <TestChat {...shared} fixedAgent={penn || undefined} title="PENN" lede={lede} />;
}
