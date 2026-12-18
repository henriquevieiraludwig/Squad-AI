// Planejamento Estratégico com a IA (dono + PENN): Diagnóstico · Estratégia · Plano geral · Setores · Rascunhos da IA.
// As abas são as do menu (src/pages/platform/menu.js); cada uma é um componente em ./planejamento/.
// Princípio: tudo o que a IA propõe nasce rascunho e só vale depois do "Aprovar" do dono (regra no servidor).
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../../../api.js';
import { ErrorState, LoadingRows, PageHead } from '../common.jsx';
import AbaDiagnostico from './planejamento/AbaDiagnostico.jsx';
import AbaEstrategia from './planejamento/AbaEstrategia.jsx';
import AbaRascunhos from './planejamento/AbaRascunhos.jsx';
import { AbaPlanoGeral, AbaSetores } from './planejamento/AbasPlanos.jsx';
import './planejamento/planejamento.css';

// Para acrescentar ou trocar uma aba: um componente com as props { estado, abertos, reload, notify, aba }.
export const ABAS = {
  diagnostico: { titulo: 'Diagnóstico', lede: 'Responda o questionário guiado. Com as respostas e os dados do sistema, a IA propõe o diagnóstico da empresa, e você decide.', Comp: AbaDiagnostico },
  estrategia: { titulo: 'Estratégia', lede: 'Missão, visão, objetivos e metas propostos pela IA a partir do diagnóstico aprovado. Só viram oficiais com a sua aprovação.', Comp: AbaEstrategia },
  'plano-geral': { titulo: 'Plano geral', lede: 'O plano de ação do dono, com a visão global da empresa: ações em 5W2H para cada objetivo. A IA propõe; vale com a sua aprovação.', Comp: AbaPlanoGeral },
  setores: { titulo: 'Planos dos setores', lede: 'Os planos de cada setor, ligados ao plano geral e aos objetivos da empresa. A IA propõe; vale com a sua aprovação.', Comp: AbaSetores },
  rascunhos: { titulo: 'Rascunhos da IA', lede: 'Tudo o que a IA propôs. Nada vale antes da aprovação do dono; a recusa pede o motivo, que volta para a IA.', Comp: AbaRascunhos },
};

export default function Planejamento({ notify }) {
  const { aba: param } = useParams();
  const aba = ABAS[param] ? param : 'diagnostico';
  const [estado, setEstado] = useState(null);
  const [abertos, setAbertos] = useState([]);
  const [err, setErr] = useState('');
  const reload = useCallback(async () => {
    const [e, d] = await Promise.all([api('/planejamento'), api('/drafts?status=rascunho')]);
    setEstado(e);
    setAbertos(d.drafts);
  }, []);
  useEffect(() => {
    reload().catch((e) => setErr(e.message));
  }, [reload]);

  const { titulo, lede, Comp } = ABAS[aba];
  const total = Object.values(estado?.rascunhosAbertos || {}).reduce((a, b) => a + b, 0);
  return (
    <>
      <PageHead title={`Planejamento · ${titulo}`} lede={lede}>
        {total > 0 && <span className="plj-contador">{total} rascunho(s) da IA aguardando decisão</span>}
      </PageHead>
      {err ? <ErrorState message={err} onRetry={() => reload().catch((e) => setErr(e.message))} /> : !estado ? <LoadingRows rows={4} /> : <Comp key={aba} aba={aba} estado={estado} abertos={abertos} reload={reload} notify={notify} />}
    </>
  );
}
