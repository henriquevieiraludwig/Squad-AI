import { useMemo, useState } from 'react';
import { PageHead, SearchInput, FilterChips } from './common.jsx';
import { ehProprietario } from './perfil.js';
import AgentList from './AgentList.jsx';
import ImportarSkills from './ImportarSkills.jsx';

export default function Agents({ user, agents, areas, loadError, reloadAgents, openCreate, notify }) {
  const [query, setQuery] = useState('');
  const [importar, setImportar] = useState(false);
  const [area, setArea] = useState('todas');

  const filtered = useMemo(() => {
    if (!agents) return null;
    const q = query.trim().toLowerCase();
    return agents.filter(
      (a) => (area === 'todas' || a.area === area) && (!q || `${a.name} ${a.area} ${a.roleDescription}`.toLowerCase().includes(q)),
    );
  }, [agents, query, area]);

  // Criar e treinar gestores é só dos proprietários da EC11.
  const proprietario = ehProprietario(user);
  const usedAreas = areas.filter((a) => agents?.some((x) => x.area === a));

  return (
    <>
      <PageHead
        title="Gestores"
        lede={proprietario ? 'Estúdio EC11: crie e treine os gestores. O que você muda aqui vale para todos os clientes que têm o gestor.' : 'Gestores de IA liberados pela EC11 para a sua empresa.'}
      >
        {proprietario && (
          <button className="btn btn-secondary" onClick={() => setImportar(true)}>
            Importar skills (.docx)
          </button>
        )}
        {proprietario && openCreate && (
          <button className="btn btn-primary" onClick={openCreate}>
            Criar agente
          </button>
        )}
      </PageHead>

      {agents?.length > 0 && (
        <div className="toolbar">
          <SearchInput id="agent-search" label="Buscar agentes" value={query} onChange={setQuery} placeholder="Buscar por nome, área ou função" />
          <FilterChips
            label="Filtrar por área"
            value={area}
            onChange={setArea}
            options={[
              { value: 'todas', label: 'Todas', count: agents.length },
              ...usedAreas.map((a) => ({ value: a, label: a, count: agents.filter((x) => x.area === a).length })),
            ]}
          />
        </div>
      )}

      <section className="panel">
        <AgentList
          agents={filtered}
          loadError={loadError}
          reload={reloadAgents}
          openCreate={proprietario ? openCreate : null}
          emptyFiltered={agents?.length > 0}
        />
      </section>
      {importar && (
        <ImportarSkills
          onClose={() => setImportar(false)}
          onDone={(r) => {
            setImportar(false);
            notify?.(`Skills importadas: ${r.criadas} nova(s), ${r.atualizadas} atualizada(s).`);
            reloadAgents?.();
          }}
        />
      )}
    </>
  );
}
