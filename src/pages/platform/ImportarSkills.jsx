// Estúdio EC11: importa as skills de um documento (.docx) para os três gerentes. Cada skill começa num título
// "1. #Nome". A prévia sugere o gerente; o proprietário confirma antes de gravar.
import { useEffect, useRef, useState } from 'react';
import { api, fileToBase64 } from '../../api.js';

const OPCOES = [
  ['financeiro', 'Gerente Financeiro'],
  ['comercial', 'Gerente Comercial'],
  ['marketing', 'Gerente de Marketing'],
  ['todos', 'Os três gerentes'],
  ['nao', 'Não importar'],
];

export default function ImportarSkills({ onClose, onDone }) {
  const ref = useRef(null);
  const [file, setFile] = useState(null);
  const [data, setData] = useState('');
  const [skills, setSkills] = useState(null);
  const [destinos, setDestinos] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function conferir() {
    if (!file) return setError('Escolha o documento (.docx).');
    setBusy(true);
    setError('');
    try {
      const b64 = await fileToBase64(file);
      const r = await api('/estudio/skills/importar', { method: 'POST', body: { fileName: file.name, data: b64, previa: true } });
      setData(b64);
      setSkills(r.skills);
      setDestinos(Object.fromEntries(r.skills.map((k) => [k.indice, k.sugestao])));
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  async function gravar() {
    setBusy(true);
    setError('');
    try {
      const r = await api('/estudio/skills/importar', { method: 'POST', body: { fileName: file.name, data, previa: false, destinos } });
      onDone(r);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="dialog dialog-wide" onClose={onClose} aria-labelledby="importar-skills-titulo">
      <div className="dialog-head">
        <h2 id="importar-skills-titulo">Importar skills de um documento</h2>
        <p>
          Documento .docx em que cada skill começa num título numerado, como <b>1. #Controladoria Financeira</b>. Cada gerente usa as próprias skills sozinho na conversa: ninguém precisa chamar pelo nome. Skill com o mesmo nome é atualizada.
        </p>
      </div>
      <div className="dialog-body" style={{ display: 'grid', gap: 14 }}>
        {error && (
          <div className="form-alert" role="alert">
            {error}
          </div>
        )}
        {!skills ? (
          <label className="field">
            <span className="label">Documento</span>
            <input type="file" accept=".docx" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </label>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Skill</th>
                <th>Vai para</th>
              </tr>
            </thead>
            <tbody>
              {skills.map((k) => (
                <tr key={k.indice}>
                  <td>
                    <b>{k.nome}</b>
                    <br />
                    <small className="muted">
                      {k.descricao}
                      {k.cortada ? ' · texto maior que 20 mil caracteres: será cortado' : ''}
                    </small>
                  </td>
                  <td>
                    <label className="visually-hidden" htmlFor={`dest-${k.indice}`}>
                      Gerente da skill {k.nome}
                    </label>
                    <select id={`dest-${k.indice}`} className="input" value={destinos[k.indice]} onChange={(e) => setDestinos((d) => ({ ...d, [k.indice]: e.target.value }))}>
                      {OPCOES.map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="dialog-foot">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancelar
        </button>
        {skills ? (
          <button className="btn btn-primary" disabled={busy} onClick={gravar}>
            {busy ? 'Gravando…' : `Importar ${Object.values(destinos).filter((d) => d !== 'nao').length} skill(s)`}
          </button>
        ) : (
          <button className="btn btn-primary" disabled={busy || !file} onClick={conferir}>
            {busy ? 'Lendo…' : 'Conferir documento'}
          </button>
        )}
      </div>
    </dialog>
  );
}
