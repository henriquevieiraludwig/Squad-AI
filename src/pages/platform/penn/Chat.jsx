// Chat: um só interlocutor. Os especialistas respondem por meio do PENN.
import { useEffect, useState } from 'react';
import { api } from '../../../api.js';
import TestChat from '../TestChat.jsx';
import GestorIcon from '../../../components/GestorIcon.jsx';
import { gestorIdOf } from '../../../../shared/gestores.js';
import { ErrorState, LoadingRows } from '../common.jsx';
import { AutonomyLevel } from './ui.jsx';

export default function Chat(props) {
  const [agent, setAgent] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api('/penn/agent', { method: 'POST' })
      .then((r) => setAgent(r.agent))
      .catch((e) => setError(e.message));
  }, []);
  if (error) return <ErrorState message={error} />;
  if (!agent) return <LoadingRows rows={3} />;
  const specialists = (props.agents || []).filter((a) => a.id !== agent.id);
  return (
    <TestChat
      {...props}
      fixedAgent={agent}
      title="Chat"
      lede="Um só interlocutor. Os especialistas respondem por meio dele."
      side={
        <aside className="pchat-side">
          <section className="panel">
            <h2>Quem o PENN consulta</h2>
            {specialists.length === 0 ? (
              <p className="muted">Nenhum gestor especialista ativo ainda. Um administrador ativa os gestores em Administração.</p>
            ) : (
              <ul className="plist">
                {specialists.map((a) => (
                  <li key={a.id} className="prow">
                    <GestorIcon gestor={gestorIdOf(a) || 'generico'} size={30} />
                    <div>
                      <strong>{a.name}</strong>
                      <span className="muted">{a.area}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="panel">
            <h2>O que posso fazer sozinho</h2>
            <p className="muted">Encaminhar aos gestores e consolidar as respostas. Tarefas, lembretes e mudanças na agenda só depois que você aprovar. Divergência entre áreas nunca é escondida.</p>
            <AutonomyLevel level={2} />
          </section>
        </aside>
      }
    />
  );
}
