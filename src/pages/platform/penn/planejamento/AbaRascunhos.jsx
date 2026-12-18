// Aba Rascunhos da IA: tudo o que a IA propôs, em aberto primeiro. Nada aqui vale antes da aprovação do dono.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../api.js';
import { EmptyState, ErrorState, FilterChips, LoadingRows } from '../../common.jsx';
import Rascunho from './Rascunho.jsx';

const FILTROS = [
  { value: 'rascunho', label: 'Em aberto' },
  { value: 'aprovado', label: 'Aprovados' },
  { value: 'recusado', label: 'Recusados' },
  { value: '', label: 'Todos' },
];

export default function AbaRascunhos({ estado, reload: reloadEstado, notify }) {
  const [status, setStatus] = useState('rascunho');
  const [lista, setLista] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    setErr('');
    const r = await api(`/drafts${status ? `?status=${status}` : ''}`);
    setLista(r.drafts);
  }, [status]);
  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [load]);
  const mudou = async () => {
    await load();
    await reloadEstado();
  };
  if (err) return <ErrorState message={err} onRetry={() => load().catch((e) => setErr(e.message))} />;
  return (
    <>
      <FilterChips options={FILTROS} value={status} onChange={setStatus} label="Situação" />
      {!lista ? (
        <LoadingRows rows={3} />
      ) : lista.length === 0 ? (
        <EmptyState title="Nada por aqui" text={status === 'rascunho' ? 'Nenhuma proposta da IA esperando decisão.' : 'Nenhum rascunho nesta situação.'} />
      ) : (
        lista.map((d) => <Rascunho key={d.id} draft={d} podeDecidir={estado.podeDecidir} onChange={mudou} notify={notify} />)
      )}
    </>
  );
}
