// Banco de Críticas do método EC11 (só proprietários da EC11): problemas típicos de PME por setor, com as perguntas
// SPIN. Alimenta o pré-diagnóstico e os diagnósticos. Importa a planilha, edita e acrescenta pelo sistema.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fileToBase64 } from '../../../api.js';
import { PageHead, SearchInput, FilterChips, ErrorState, LoadingRows, EmptyState, formatDate } from '../common.jsx';
import { Pill } from '../penn/ui.jsx';
import { proximoCodigo, semAcento } from '../../../../domain/bancoCriticas.js';
import './metodo.css';

const VAZIA = { codigo: '', setor: '', assunto: '', critica: '', sintomas: '', perguntasProblema: '', implicacoes: '', perguntasImplicacao: '', beneficios: '', perguntasNecessidade: '', metricas: '', solucoes: '', palavrasChave: '', estrutural: false };
const LONGOS = new Set(['sintomas', 'perguntasProblema', 'implicacoes', 'perguntasImplicacao', 'beneficios', 'perguntasNecessidade', 'metricas', 'solucoes']);

export default function BancoCriticas({ notify }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [setor, setSetor] = useState('todos');
  const [editar, setEditar] = useState(null); // crítica ou VAZIA
  const [importar, setImportar] = useState(false);
  const [aberta, setAberta] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      setD(await api('/metodo/criticas'));
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const setores = useMemo(() => [...new Set((d?.criticas || []).map((c) => c.setor))].sort(), [d]);
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (d?.criticas || []).filter((c) => (setor === 'todos' || c.setor === setor) && (!t || `${c.codigo} ${c.assunto} ${c.critica} ${c.sintomas}`.toLowerCase().includes(t)));
  }, [d, q, setor]);

  async function alternar(c) {
    try {
      await api(`/metodo/criticas/${c.id}/ativa`, { method: 'POST', body: { ativa: !c.ativa } });
      notify(c.ativa ? `${c.codigo} desativada: sai do pré-diagnóstico e dos diagnósticos.` : `${c.codigo} reativada.`);
      load();
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  return (
    <>
      <PageHead title="Banco de Críticas" lede="Os problemas típicos de PME que o método EC11 investiga. O pré-diagnóstico e os diagnósticos cruzam as respostas do cliente com estas críticas: a crítica é a hipótese, a resposta do cliente é a evidência.">
        <button className="btn btn-secondary" onClick={() => setImportar(true)}>
          Importar planilha
        </button>
        <button className="btn btn-primary" onClick={() => setEditar(VAZIA)}>
          Nova crítica
        </button>
      </PageHead>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !d ? (
        <LoadingRows rows={5} />
      ) : d.criticas.length === 0 ? (
        <section className="panel">
          <EmptyState title="O banco ainda está vazio" text="Importe a planilha do Banco de Críticas (.xlsx, 12 colunas) ou cadastre a primeira crítica. Depois, é só acrescentar por aqui.">
            <button className="btn btn-primary" onClick={() => setImportar(true)}>
              Importar planilha
            </button>
          </EmptyState>
        </section>
      ) : (
        <section className="panel">
          <div className="metodo-filtros">
            <SearchInput id="busca-critica" value={q} onChange={setQ} placeholder="Buscar por ID, assunto ou sintoma" label="Buscar crítica" />
            <FilterChips label="Setor" value={setor} onChange={setSetor} options={[{ value: 'todos', label: `Todos (${d.criticas.length})` }, ...setores.map((s) => ({ value: s, label: `${s} (${d.criticas.filter((c) => c.setor === s).length})` }))]} />
          </div>
          {lista.length === 0 ? (
            <p className="muted">Nenhuma crítica com esse filtro.</p>
          ) : (
            <ul className="criticas-lista">
              {lista.map((c) => (
                <li key={c.id} className={c.ativa ? '' : 'inativa'}>
                  <button className="critica-linha" onClick={() => setAberta(aberta === c.id ? null : c.id)} aria-expanded={aberta === c.id}>
                    <span className="critica-cod">{c.codigo}</span>
                    <span className="critica-txt">
                      <b>{c.critica}</b>
                      <small>
                        {c.setor}
                        {c.assunto ? ` · ${c.assunto}` : ''}
                      </small>
                    </span>
                    <span className="critica-tags">
                      {c.estrutural && <Pill tone="warn">Estrutural</Pill>}
                      {!c.ativa && <Pill>Desativada</Pill>}
                    </span>
                  </button>
                  {aberta === c.id && (
                    <div className="critica-detalhe">
                      {d.campos
                        .filter((f) => LONGOS.has(f.id) && c[f.id])
                        .map((f) => (
                          <div key={f.id}>
                            <h4>{f.label}</h4>
                            <p>{c[f.id]}</p>
                          </div>
                        ))}
                      {c.palavrasChave && (
                        <div>
                          <h4>Palavras que o motor procura</h4>
                          <p>{c.palavrasChave}</p>
                        </div>
                      )}
                      <p className="muted small">
                        Versão {c.versao}
                        {c.atualizadoPorNome ? ` · ${c.atualizadoPorNome}` : ''} · {formatDate(c.atualizadoEm, true)}
                      </p>
                      <div className="critica-acoes">
                        <button className="btn btn-secondary btn-sm" onClick={() => setEditar(c)}>
                          Editar
                        </button>
                        <button className="btn btn-ghost btn-sm" onClick={() => alternar(c)}>
                          {c.ativa ? 'Desativar' : 'Reativar'}
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {editar && d && (
        <EditarDialog
          critica={editar}
          campos={d.campos}
          setores={d.setores || []}
          codigos={d.criticas.map((c) => c.codigo)}
          onClose={() => setEditar(null)}
          onSaved={(c) => {
            setEditar(null);
            notify(`Crítica ${c.codigo} salva.`);
            load();
          }}
        />
      )}
      {importar && (
        <ImportarDialog
          onClose={() => setImportar(false)}
          onDone={(r) => {
            setImportar(false);
            notify(`Planilha importada: ${r.novas} nova(s), ${r.atualizadas} atualizada(s)${r.erros.length ? `, ${r.erros.length} linha(s) com erro` : ''}.`);
            load();
          }}
        />
      )}
    </>
  );
}

// Setor: lista pesquisável com os setores de uma organização. Digitar filtra; Enter ou clique escolhe.
function SetorCombo({ setores, value, onChange }) {
  const [q, setQ] = useState(value || '');
  const [aberto, setAberto] = useState(false);
  const [ativo, setAtivo] = useState(0);
  const t = semAcento(q);
  const lista = setores.filter((x) => !t || semAcento(`${x.nome} ${x.prefixo}`).includes(t) || q === value);
  const escolher = (x) => {
    onChange(x.nome);
    setQ(x.nome);
    setAberto(false);
  };
  return (
    <div className="setor-combo">
      <input
        className="input"
        role="combobox"
        aria-expanded={aberto}
        aria-controls="setor-lista"
        aria-autocomplete="list"
        aria-activedescendant={aberto && lista[ativo] ? `setor-op-${lista[ativo].prefixo}` : undefined}
        value={q}
        placeholder="Busque o setor"
        onFocus={() => setAberto(true)}
        onBlur={() => setTimeout(() => {
          setAberto(false);
          setQ(value || '');
        }, 120)}
        onChange={(e) => {
          setQ(e.target.value);
          setAberto(true);
          setAtivo(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), setAberto(true), setAtivo((i) => Math.min(i + 1, lista.length - 1)));
          else if (e.key === 'ArrowUp') (e.preventDefault(), setAtivo((i) => Math.max(i - 1, 0)));
          else if (e.key === 'Enter' && aberto && lista[ativo]) (e.preventDefault(), escolher(lista[ativo]));
          else if (e.key === 'Escape' && aberto) (e.preventDefault(), e.stopPropagation(), setAberto(false));
        }}
      />
      {aberto && (
        <ul id="setor-lista" role="listbox" className="setor-lista">
          {lista.length === 0 && <li className="muted small setor-vazio">Nenhum setor com esse nome.</li>}
          {lista.map((x, i) => (
            <li
              key={x.prefixo}
              id={`setor-op-${x.prefixo}`}
              role="option"
              aria-selected={x.nome === value}
              className={i === ativo ? 'is-ativo' : ''}
              onMouseDown={(e) => (e.preventDefault(), escolher(x))}
              onMouseEnter={() => setAtivo(i)}
            >
              <span>{x.nome}</span>
              <span className="critica-cod">{x.prefixo}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function EditarDialog({ critica, campos, setores, codigos, onClose, onSaved }) {
  const ref = useRef(null);
  const [f, setF] = useState(critica);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const setorEscolhido = setores.find((x) => x.nome === f.setor);
  // Prévia do ID: o servidor gera o definitivo na hora de salvar (o próximo número livre do setor).
  const idMostrado = critica.id ? critica.codigo : setorEscolhido ? proximoCodigo(setorEscolhido.prefixo, codigos) : '';

  async function salvar(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { codigo, ...corpo } = f; // o ID vem do servidor, nunca do formulário
      const r = critica.id ? await api(`/metodo/criticas/${critica.id}`, { method: 'PUT', body: corpo }) : await api('/metodo/criticas', { method: 'POST', body: corpo });
      onSaved(r.critica);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="dialog dialog-wide" onClose={onClose} aria-labelledby="critica-titulo">
      <form onSubmit={salvar} noValidate>
        <div className="dialog-head">
          <h2 id="critica-titulo">{critica.id ? `Editar ${critica.codigo}` : 'Nova crítica'}</h2>
          <p>Escreva como o problema aparece numa PME. As perguntas são o roteiro SPIN que o consultor e os agentes usam.</p>
        </div>
        <div className="dialog-body metodo-form">
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}
          {campos.map((c) =>
            c.id === 'codigo' ? (
              <div key={c.id} className="field">
                <span className="label" id="cod-rotulo">
                  {c.label}
                </span>
                <input className="input" aria-labelledby="cod-rotulo" value={idMostrado} readOnly tabIndex={-1} placeholder="Escolha o setor" />
                <small className="hint">{critica.id ? 'O ID não muda.' : 'Gerado pelo setor. Não é editável.'}</small>
              </div>
            ) : c.id === 'setor' ? (
              <div key={c.id} className="field">
                <span className="label">Setor *</span>
                <SetorCombo setores={critica.id && f.setor && !setorEscolhido ? [{ nome: f.setor, prefixo: '—' }, ...setores] : setores} value={f.setor} onChange={(v) => setF((x) => ({ ...x, setor: v }))} />
              </div>
            ) : (
            <label key={c.id} className={`field ${LONGOS.has(c.id) || c.id === 'critica' ? 'field-full' : ''}`}>
              <span className="label">
                {c.label}
                {c.obrigatorio ? ' *' : ''}
              </span>
              {LONGOS.has(c.id) || c.id === 'critica' ? <textarea className="input" rows={c.id === 'critica' ? 2 : 3} value={f[c.id] || ''} onChange={set(c.id)} maxLength={c.max} /> : <input className="input" value={f[c.id] || ''} onChange={set(c.id)} maxLength={c.max} />}
            </label>
            ),
          )}
          <label className="field field-full">
            <span className="label">Palavras que o motor procura nas respostas (separadas por vírgula)</span>
            <input className="input" value={f.palavrasChave || ''} onChange={set('palavrasChave')} placeholder="planilha, caixa apertado, não sei a margem" />
            <small className="hint">Opcional. Sem elas, o motor usa as palavras do problema e dos sintomas.</small>
          </label>
          <label className="metodo-check field-full">
            <input type="checkbox" checked={Boolean(f.estrutural)} onChange={set('estrutural')} />
            <span>Crítica estrutural (dados, margem ou caixa): com a dor quantificada, vira ponto cego de gravidade alta.</span>
          </label>
        </div>
        <div className="dialog-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || (!critica.id && !setorEscolhido)}>
            {busy ? 'Salvando…' : 'Salvar crítica'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function ImportarDialog({ onClose, onDone }) {
  const ref = useRef(null);
  const [file, setFile] = useState(null);
  const [previa, setPrevia] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  async function enviar(soPrevia) {
    if (!file) return setError('Escolha a planilha (.xlsx).');
    setBusy(true);
    setError('');
    try {
      const r = await api('/metodo/criticas/importar', { method: 'POST', body: { fileName: file.name, data: await fileToBase64(file), previa: soPrevia } });
      if (soPrevia) setPrevia(r);
      else onDone(r);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  return (
    <dialog ref={ref} className="dialog" onClose={onClose} aria-labelledby="importar-titulo">
      <div className="dialog-head">
        <h2 id="importar-titulo">Importar planilha do Banco de Críticas</h2>
        <p>Planilha .xlsx com as 12 colunas (ID da Crítica, Setor, Assunto, Crítica…). Críticas novas entram; as que já existem, pelo ID, são atualizadas.</p>
      </div>
      <div className="dialog-body">
        {error && (
          <div className="form-alert" role="alert">
            {error}
          </div>
        )}
        <label className="field">
          <span className="label">Planilha</span>
          <input
            type="file"
            accept=".xlsx"
            onChange={(e) => {
              setFile(e.target.files?.[0] || null);
              setPrevia(null);
            }}
          />
        </label>
        {previa && (
          <div className="importar-previa">
            <p>
              Aba <b>{previa.aba}</b>: <b>{previa.novas}</b> crítica(s) nova(s) e <b>{previa.atualizadas}</b> para atualizar.
            </p>
            {previa.erros.length > 0 && (
              <ul className="erros">
                {previa.erros.slice(0, 8).map((e) => (
                  <li key={e.linha}>
                    Linha {e.linha}: {e.erro}
                  </li>
                ))}
              </ul>
            )}
            <ul className="exemplos">
              {previa.exemplos.map((x) => (
                <li key={x.codigo}>
                  <b>{x.codigo}</b> · {x.setor} · {x.critica}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="dialog-foot">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancelar
        </button>
        {previa ? (
          <button className="btn btn-primary" disabled={busy} onClick={() => enviar(false)}>
            {busy ? 'Importando…' : 'Confirmar importação'}
          </button>
        ) : (
          <button className="btn btn-primary" disabled={busy || !file} onClick={() => enviar(true)}>
            {busy ? 'Lendo…' : 'Conferir planilha'}
          </button>
        )}
      </div>
    </dialog>
  );
}
