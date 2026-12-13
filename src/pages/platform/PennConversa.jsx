// PENN, o interlocutor de IA: a um clique para todo perfil (item do menu logo depois de Início e da barra do celular).
// Não confundir com Empresa > Diretrizes (PENN informal), que é outra coisa.
// Nunca cai em outro gestor: sem o PENN criado ainda, cria (POST /penn/agent) e mostra "sendo preparado".
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import TestChat from './TestChat.jsx';
import { PageHead, EmptyState, LoadingRows } from './common.jsx';
import { IconPenn } from '../../components/Icons.jsx';
import { ehDono } from './perfil.js';

export default function PennConversa(shared) {
  const { agents, reloadAgents, user } = shared;
  const penn = (agents || []).find((a) => a.area === 'Interlocutor');
  const [preparando, setPreparando] = useState(false);
  const [falhou, setFalhou] = useState('');
  const tentou = useRef(false);

  const preparar = async () => {
    setPreparando(true);
    setFalhou('');
    try {
      await api('/penn/agent', { method: 'POST' });
      await reloadAgents?.();
    } catch (e) {
      setFalhou(e.message || 'Não foi possível preparar o PENN agora.');
    } finally {
      setPreparando(false);
    }
  };

  useEffect(() => {
    if (!agents || penn || tentou.current) return;
    tentou.current = true;
    preparar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agents, penn]);

  const lede = ehDono(user)
    ? 'O PENN conversa sobre a empresa toda e encaminha cada assunto para a área certa. Nenhum número sai sem fonte.'
    : 'Pergunte e combine com o PENN o que é do seu trabalho. Ele encaminha cada assunto para a área certa. Nenhum número sai sem fonte.';

  if (!agents) return <LoadingRows rows={3} />;
  if (!penn)
    return (
      <>
        <PageHead title="PENN" lede={lede} />
        <section className="panel">
          <EmptyState icon={<IconPenn />} title="PENN está sendo preparado" text={falhou || 'Em alguns instantes a conversa fica pronta.'}>
            <button type="button" className="btn btn-secondary" onClick={preparar} disabled={preparando}>
              {preparando ? 'Preparando…' : 'Tentar de novo'}
            </button>
          </EmptyState>
        </section>
      </>
    );
  return <TestChat {...shared} fixedAgent={penn} title="PENN" lede={lede} />;
}
