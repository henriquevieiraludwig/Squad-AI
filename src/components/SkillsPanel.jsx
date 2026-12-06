// Skills do gestor (só no estúdio da EC11). O gestor vê o nome e a descrição; as instruções entram quando ele
// pede a skill. Cada edição sobe a versão, e todos os clientes que têm o gestor passam a usar a versão nova.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { formatDate } from '../pages/platform/common.jsx';

const VAZIA = { name: '', description: '', instructions: '' };

export default function SkillsPanel({ agentId, notify }) {
  const [skills, setSkills] = useState(null);
  const [form, setForm] = useState(null); // { id?, name, description, instructions }
  const [fields, setFields] = useState({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setSkills((await api(`/agents/${agentId}/skills`)).skills);
    } catch (e) {
      notify(e.message, 'error');
    }
  }, [agentId, notify]);
  useEffect(() => {
    load();
  }, [load]);

  const salvar = async (e) => {
    e.preventDefault();
    setBusy(true);
    setFields({});
    try {
      const body = { name: form.name, description: form.description, instructions: form.instructions };
      if (form.id) await api(`/agents/${agentId}/skills/${form.id}`, { method: 'PUT', body });
      else await api(`/agents/${agentId}/skills`, { method: 'POST', body });
      notify(form.id ? 'Skill atualizada. Os clientes já usam a versão nova.' : 'Skill criada.');
      setForm(null);
      await load();
    } catch (err) {
      setFields(err.fields || {});
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const call = async (fn, ok) => {
    try {
      await fn();
      notify(ok);
      await load();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <section className="panel" aria-labelledby="skills-title">
      <div className="panel-head">
        <div>
          <h2 id="skills-title">Skills</h2>
          <p className="panel-sub">Instruções que o gestor carrega quando o trabalho pede. Vale para todos os clientes que têm este gestor.</p>
        </div>
        {!form && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setForm({ ...VAZIA })}>
            Nova skill
          </button>
        )}
      </div>

      {form && (
        <form className="pskill-form" onSubmit={salvar}>
          <label className="field">
            <span className="field-label">Nome</span>
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Análise de margem" />
            {fields.name && <span className="field-error">{fields.name}</span>}
          </label>
          <label className="field">
            <span className="field-label">Quando usar</span>
            <input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Ex.: Quando pedirem para entender por que a margem caiu." />
            {fields.description && <span className="field-error">{fields.description}</span>}
          </label>
          <label className="field">
            <span className="field-label">Instruções</span>
            <textarea className="input" rows={8} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} placeholder="Passo a passo, regras, de onde vêm os números e o formato da resposta." />
            {fields.instructions && <span className="field-error">{fields.instructions}</span>}
          </label>
          <div className="pactions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => (setForm(null), setFields({}))}>
              Cancelar
            </button>
            <button className="btn btn-primary btn-sm" disabled={busy}>
              {form.id ? 'Salvar nova versão' : 'Criar skill'}
            </button>
          </div>
        </form>
      )}

      {skills?.length === 0 && !form && <p className="muted">Nenhuma skill ainda. Ensine ao gestor um jeito de fazer que ele deve repetir sempre.</p>}
      {skills?.length > 0 && (
        <ul className="plist">
          {skills.map((k) => (
            <li key={k.id} className="prow">
              <div>
                <strong>
                  {k.name} <span className="muted">· versão {k.version}</span>
                </strong>
                <span className="muted">
                  {k.description} · {k.active ? 'ativa' : 'pausada'} · {formatDate(k.updatedAt)}
                </span>
              </div>
              <span className="pactions">
                <button className="btn btn-ghost btn-sm" onClick={() => setForm({ id: k.id, name: k.name, description: k.description, instructions: k.instructions })}>
                  Editar
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => call(() => api(`/agents/${agentId}/skills/${k.id}`, { method: 'PUT', body: { active: !k.active } }), k.active ? 'Skill pausada.' : 'Skill ativada.')}>
                  {k.active ? 'Pausar' : 'Ativar'}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
