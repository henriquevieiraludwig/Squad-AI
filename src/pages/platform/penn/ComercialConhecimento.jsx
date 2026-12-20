// Gestor Comercial IA (fase 3): base de conhecimento. Conteúdos (pergunta frequente, texto, arquivo, link) com
// aprovação, teste da busca como o agente vai buscar, lacunas (perguntas sem resposta na base) e avaliação da busca.
// As regras (só aprovado entra na busca, alertas de instrução escondida, proteção de link) são do servidor.
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../../../api.js';
import { PageHead, FilterChips, EmptyState, ErrorState, LoadingRows, formatDate, fmtNumber } from '../common.jsx';
import { Pill } from './ui.jsx';
import './penn.css';
import './comercial.css';

const BASE = '/comercial/conhecimento';
const TIPO = { faq: 'Pergunta frequente', texto: 'Texto', arquivo: 'Arquivo', link: 'Link' };
const SECOES = [
  { value: 'conteudos', label: 'Conteúdos' },
  { value: 'testar', label: 'Testar busca' },
  { value: 'lacunas', label: 'Lacunas' },
  { value: 'avaliacao', label: 'Avaliação' },
];
const StatusDoc = ({ status }) => (status === 'aprovado' ? <Pill tone="ok">Aprovado</Pill> : <Pill tone="warn">Rascunho</Pill>);
const espaco = ({ usado, maximo }) => (!usado ? '0%' : usado / maximo < 0.01 ? 'menos de 1%' : `${Math.round((usado / maximo) * 100)}%`);
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');

function lerArquivo(f) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || '').split(',')[1] || '');
    r.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    r.readAsDataURL(f);
  });
}

export default function ComercialConhecimento({ notify }) {
  const { docId } = useParams();
  const [secao, setSecao] = useState('conteudos');
  if (docId) return <Documento id={docId} notify={notify} />;
  return (
    <div className="com com-kb">
      <PageHead title="Conhecimento do Comercial" lede="O que o agente pode usar para responder: perguntas frequentes, textos, arquivos e páginas da empresa. Só o conteúdo aprovado entra na busca." />
      <FilterChips label="Seção" options={SECOES} value={secao} onChange={setSecao} />
      {secao === 'conteudos' && <Conteudos notify={notify} />}
      {secao === 'testar' && <Testar />}
      {secao === 'lacunas' && <Lacunas notify={notify} />}
      {secao === 'avaliacao' && <Avaliacao notify={notify} />}
    </div>
  );
}

// ---------- Conteúdos ----------

function Conteudos({ notify }) {
  const navigate = useNavigate();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [incluindo, setIncluindo] = useState(false);
  const carregar = useCallback(() => {
    setErro('');
    api(BASE).then(setDados).catch((e) => setErro(e.message));
  }, []);
  useEffect(carregar, [carregar]);

  if (erro && !dados) return <ErrorState message={erro} onRetry={carregar} />;
  if (!dados) return <LoadingRows rows={4} />;
  const { documentos, limite, busca, podeEditar } = dados;
  return (
    <section className="com-kb-secao">
      <div className="com-kb-barra">
        <p className="muted">
          {fmtNumber(documentos.length)} conteúdo{documentos.length === 1 ? '' : 's'} · {fmtNumber(documentos.filter((d) => d.status === 'aprovado').length)} aprovado{documentos.filter((d) => d.status === 'aprovado').length === 1 ? '' : 's'} · {espaco(limite)} do espaço da empresa
        </p>
        <Pill tone={busca.significado ? 'ok' : 'neutral'}>{busca.significado ? 'Busca por palavras e por significado' : 'Busca só por palavras'}</Pill>
        {podeEditar && !incluindo && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setIncluindo(true)}>
            Incluir conteúdo
          </button>
        )}
      </div>
      {!busca.significado && podeEditar && (
        <p className="com-kb-nota muted">
          {busca.chave ? 'O banco ainda não tem a extensão pgvector.' : 'A busca por significado liga quando a chave da Voyage AI for configurada no servidor.'} Enquanto isso, o agente encontra o que tiver as mesmas palavras da pergunta.
        </p>
      )}
      {incluindo && (
        <Incluir
          onFechar={() => setIncluindo(false)}
          onIncluido={(id, alertas) => {
            setIncluindo(false);
            notify?.(alertas ? 'Conteúdo incluído com alertas. Revise antes de aprovar.' : 'Conteúdo incluído em rascunho. Aprove para o agente usar.');
            navigate(`/app/comercial/conhecimento/${id}`);
          }}
        />
      )}
      {documentos.length === 0 ? (
        <EmptyState title="Nenhum conteúdo ainda" text="Comece pelas perguntas que os clientes mais fazem: prazo de entrega, formas de pagamento, horário e onde fica a loja." />
      ) : (
        <div className="ptable-wrap">
          <table className="ptable com-kb-docs">
            <thead>
              <tr>
                <th scope="col">Conteúdo</th>
                <th scope="col">Tipo</th>
                <th scope="col">Situação</th>
                <th scope="col">Trechos</th>
                <th scope="col">Atualizado</th>
              </tr>
            </thead>
            <tbody>
              {documentos.map((d) => (
                <tr key={d.id}>
                  <td>
                    <Link to={`/app/comercial/conhecimento/${d.id}`} className="com-kb-link">
                      {d.titulo}
                    </Link>
                    {d.alertas.length > 0 && <span className="com-kb-alerta">{d.alertas.length === 1 ? '1 alerta' : `${d.alertas.length} alertas`}</span>}
                  </td>
                  <td>{TIPO[d.tipo]}</td>
                  <td>
                    <StatusDoc status={d.status} />
                  </td>
                  <td className="tabular">{d.trechos}</td>
                  <td className="muted">{formatDate(d.atualizadoEm, true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Incluir({ onFechar, onIncluido }) {
  const [tipo, setTipo] = useState('faq');
  const [f, setF] = useState({ pergunta: '', resposta: '', titulo: '', texto: '', url: '' });
  const [arquivo, setArquivo] = useState(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const enviar = async (e) => {
    e.preventDefault();
    setErro('');
    setOcupado(true);
    try {
      let corpo = { tipo };
      if (tipo === 'faq') corpo = { ...corpo, pergunta: f.pergunta, resposta: f.resposta };
      if (tipo === 'texto') corpo = { ...corpo, titulo: f.titulo, texto: f.texto };
      if (tipo === 'link') corpo = { ...corpo, url: f.url, titulo: f.titulo };
      if (tipo === 'arquivo') {
        if (!arquivo) throw new Error('Escolha um arquivo.');
        if (arquivo.size > 10 * 1024 * 1024) throw new Error('O arquivo passa de 10 MB.');
        corpo = { ...corpo, fileName: arquivo.name, titulo: f.titulo, data: await lerArquivo(arquivo) };
      }
      const r = await api(BASE, { method: 'POST', body: corpo });
      onIncluido(r.documento.id, r.documento.alertas.length > 0);
    } catch (err) {
      setErro(err.message);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <form className="panel com-kb-form" onSubmit={enviar}>
      <h2>Incluir conteúdo</h2>
      <FilterChips label="Tipo de conteúdo" options={Object.entries(TIPO).map(([value, label]) => ({ value, label }))} value={tipo} onChange={setTipo} />
      {tipo === 'faq' && (
        <>
          <div className="field">
            <label htmlFor="kb-pergunta">Pergunta</label>
            <input id="kb-pergunta" className="input" value={f.pergunta} onChange={set('pergunta')} maxLength={500} placeholder="Ex.: Vocês entregam em Campinas?" required />
          </div>
          <div className="field">
            <label htmlFor="kb-resposta">Resposta</label>
            <textarea id="kb-resposta" className="input" rows={4} value={f.resposta} onChange={set('resposta')} maxLength={8000} required />
          </div>
        </>
      )}
      {(tipo === 'texto' || tipo === 'arquivo' || tipo === 'link') && (
        <div className="field">
          <label htmlFor="kb-titulo">Título{tipo === 'texto' ? '' : ' (opcional)'}</label>
          <input id="kb-titulo" className="input" value={f.titulo} onChange={set('titulo')} maxLength={160} required={tipo === 'texto'} />
        </div>
      )}
      {tipo === 'texto' && (
        <div className="field">
          <label htmlFor="kb-texto">Texto</label>
          <textarea id="kb-texto" className="input" rows={8} value={f.texto} onChange={set('texto')} required />
          <span className="hint">Use linhas começando com # para separar seções (ex.: # Entrega). Cada seção vira trechos próprios.</span>
        </div>
      )}
      {tipo === 'arquivo' && (
        <div className="field">
          <label htmlFor="kb-arquivo">Arquivo</label>
          <input id="kb-arquivo" className="input" type="file" accept=".pdf,.docx,.txt,.md,.csv" onChange={(e) => setArquivo(e.target.files?.[0] || null)} required />
          <span className="hint">PDF com texto selecionável, DOCX, TXT, MD ou CSV, até 10 MB.</span>
        </div>
      )}
      {tipo === 'link' && (
        <div className="field">
          <label htmlFor="kb-url">Endereço da página</label>
          <input id="kb-url" className="input" type="url" value={f.url} onChange={set('url')} placeholder="https://www.suaempresa.com.br/perguntas" required />
          <span className="hint">O texto da página é copiado agora. Se a página mudar, inclua de novo. Texto escondido na página é removido e sinalizado.</span>
        </div>
      )}
      {erro && (
        <p className="form-error" role="alert">
          {erro}
        </p>
      )}
      <div className="com-kb-acoes">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onFechar}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={ocupado}>
          {ocupado ? 'Incluindo…' : 'Incluir em rascunho'}
        </button>
      </div>
    </form>
  );
}

// ---------- Detalhe ----------

function Documento({ id, notify }) {
  const navigate = useNavigate();
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const carregar = useCallback(() => {
    setErro('');
    api(`${BASE}/${id}`).then(setDados).catch((e) => setErro(e.message));
  }, [id]);
  useEffect(carregar, [carregar]);

  const acao = async (caminho, corpo, msg, metodo = 'POST') => {
    setOcupado(true);
    try {
      await api(`${BASE}/${id}${caminho}`, { method: metodo, body: corpo });
      notify?.(msg);
      if (metodo === 'DELETE') return navigate('/app/comercial/conhecimento');
      setEditando(false);
      setConfirmar(false);
      carregar();
    } catch (e) {
      notify?.(e.message, 'error');
    } finally {
      setOcupado(false);
    }
  };

  const voltar = (
    <Link to="/app/comercial/conhecimento" className="com-voltar is-sempre">
      ← Todos os conteúdos
    </Link>
  );
  if (erro && !dados)
    return (
      <div className="com com-kb">
        {voltar}
        <ErrorState message={erro} onRetry={carregar} />
      </div>
    );
  if (!dados) return <LoadingRows rows={5} />;
  const { documento: d, trechos, podeEditar } = dados;
  const temAlerta = d.alertas.length > 0;
  return (
    <div className="com com-kb">
      {voltar}
      <PageHead title={d.titulo} lede={`${TIPO[d.tipo]}${d.origem ? ` · ${d.origem}` : ''} · versão ${d.versao}`} />
      <section className="panel com-kb-doc">
        <div className="com-kb-barra">
          <StatusDoc status={d.status} />
          <p className="muted">
            Incluído por {d.criadoPor || 'alguém que saiu da equipe'} em {formatDate(d.criadoEm, true)}
            {d.aprovadoEm ? ` · aprovado por ${d.aprovadoPor || '—'} em ${formatDate(d.aprovadoEm, true)}` : ''}
          </p>
          {podeEditar && (
            <div className="com-kb-acoes">
              {d.status === 'rascunho' && !temAlerta && (
                <button type="button" className="btn btn-primary btn-sm" disabled={ocupado} onClick={() => acao('/aprovar', {}, 'Aprovado. O agente já pode usar este conteúdo.')}>
                  Aprovar
                </button>
              )}
              {d.status === 'aprovado' && (
                <button type="button" className="btn btn-ghost btn-sm" disabled={ocupado} onClick={() => acao('/rascunho', {}, 'Voltou para rascunho: o agente deixa de usar este conteúdo.')}>
                  Suspender
                </button>
              )}
              {(d.tipo === 'faq' || d.tipo === 'texto') && !editando && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditando(true)}>
                  Editar
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm com-kb-remover"
                disabled={ocupado}
                onClick={() => window.confirm('Remover este conteúdo da base? O agente deixa de usá-lo e os trechos são apagados.') && acao('', undefined, 'Conteúdo removido.', 'DELETE')}
              >
                Remover
              </button>
            </div>
          )}
        </div>

        {temAlerta && (
          <div className="com-kb-alertas" role="note">
            <h2>Revise antes de aprovar</h2>
            <p>Este conteúdo tem partes que parecem instruções para a IA, e não informação sobre a empresa. O agente trata a base como informação e nunca como ordem, mas confira se o texto é mesmo da sua empresa.</p>
            <ul>
              {d.alertas.map((a) => (
                <li key={a.id}>{a.rotulo}</li>
              ))}
            </ul>
            {podeEditar && d.status === 'rascunho' && (
              <>
                <label className="com-switch">
                  <input type="checkbox" checked={confirmar} onChange={(e) => setConfirmar(e.target.checked)} />
                  <span>
                    <b>Revisei os trechos marcados e o conteúdo é da empresa</b>
                  </span>
                </label>
                <button type="button" className="btn btn-primary btn-sm" disabled={!confirmar || ocupado} onClick={() => acao('/aprovar', { confirmarAlertas: true }, 'Aprovado com alertas revisados.')}>
                  Aprovar mesmo assim
                </button>
              </>
            )}
          </div>
        )}

        {editando ? (
          <Editar d={d} ocupado={ocupado} onCancelar={() => setEditando(false)} onSalvar={(corpo) => acao('', corpo, 'Salvo. Voltou para rascunho: aprove de novo para o agente usar.', 'PATCH')} />
        ) : (
          <>
            <h2 className="com-kb-sub">
              {trechos.length === 1 ? '1 trecho' : `${trechos.length} trechos`} <span className="muted">como o agente vai ler</span>
            </h2>
            <ol className="com-kb-trechos">
              {trechos.map((t) => (
                <li key={t.id} className={t.alertas.length ? 'is-alerta' : ''}>
                  {t.secao && <p className="com-kb-secao-nome">{t.secao}</p>}
                  <p className="com-kb-trecho">{t.texto}</p>
                  {t.alertas.length > 0 && <p className="com-motivo">{t.alertas.map((a) => a.rotulo).join(' · ')}</p>}
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
  );
}

function Editar({ d, ocupado, onCancelar, onSalvar }) {
  const faq = d.tipo === 'faq';
  const [a, setA] = useState(d.titulo);
  const [b, setB] = useState(d.texto);
  return (
    <form
      className="com-kb-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSalvar(faq ? { pergunta: a, resposta: b } : { titulo: a, texto: b });
      }}
    >
      <div className="field">
        <label htmlFor="kb-ed-a">{faq ? 'Pergunta' : 'Título'}</label>
        <input id="kb-ed-a" className="input" value={a} onChange={(e) => setA(e.target.value)} required />
      </div>
      <div className="field">
        <label htmlFor="kb-ed-b">{faq ? 'Resposta' : 'Texto'}</label>
        <textarea id="kb-ed-b" className="input" rows={faq ? 4 : 12} value={b} onChange={(e) => setB(e.target.value)} required />
      </div>
      <div className="com-kb-acoes">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancelar}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={ocupado}>
          Salvar em rascunho
        </button>
      </div>
    </form>
  );
}

// ---------- Testar busca ----------

function Testar() {
  const [pergunta, setPergunta] = useState('');
  const [r, setR] = useState(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const buscar = async (e) => {
    e.preventDefault();
    setErro('');
    setOcupado(true);
    try {
      setR(await api(`${BASE}/buscar`, { method: 'POST', body: { pergunta } }));
    } catch (err) {
      setErro(err.message);
    } finally {
      setOcupado(false);
    }
  };
  return (
    <section className="com-kb-secao">
      <form className="panel com-kb-form" onSubmit={buscar}>
        <div className="field">
          <label htmlFor="kb-q">Pergunta de um cliente</label>
          <input id="kb-q" className="input" value={pergunta} onChange={(e) => setPergunta(e.target.value)} maxLength={1000} placeholder="Ex.: Qual o prazo de entrega para Campinas?" required />
          <span className="hint">A busca usa só o conteúdo aprovado, como o agente. Pergunta sem resposta na base vira lacuna.</span>
        </div>
        <div className="com-kb-acoes">
          <button type="submit" className="btn btn-primary btn-sm" disabled={ocupado}>
            {ocupado ? 'Buscando…' : 'Buscar'}
          </button>
        </div>
      </form>
      {erro && (
        <p className="form-error" role="alert">
          {erro}
        </p>
      )}
      {r && (
        <div className="com-kb-resultado" aria-live="polite">
          <div className="com-kb-barra">
            {r.evidencia ? <Pill tone="ok">A base tem resposta</Pill> : <Pill tone="warn">Sem resposta na base: registrada como lacuna</Pill>}
            <span className="muted">{r.modo === 'hibrida' ? 'Busca por palavras e por significado' : 'Busca por palavras'}</span>
          </div>
          {r.aviso && <p className="com-motivo">{r.aviso}</p>}
          {r.resultados.length === 0 ? (
            <p className="muted">Nenhum trecho aprovado parecido com a pergunta.</p>
          ) : (
            <ol className="com-kb-trechos">
              {r.resultados.map((x) => (
                <li key={x.trechoId}>
                  <p className="com-kb-secao-nome">
                    <Link to={`/app/comercial/conhecimento/${x.documentoId}`}>{x.titulo}</Link>
                    {x.secao ? ` › ${x.secao}` : ''}
                  </p>
                  <p className="com-kb-trecho">{x.texto}</p>
                  <p className="com-kb-por muted">
                    {x.posPalavra ? `Palavras: ${x.posPalavra}º${x.cobertura !== null ? ` (${Math.round(x.cobertura * 100)}% dos termos)` : ''}` : 'Sem palavras em comum'}
                    {x.similaridade !== null ? ` · Significado: ${x.posSentido}º (semelhança ${x.similaridade.toLocaleString('pt-BR', { maximumFractionDigits: 2 })})` : ''}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}

// ---------- Lacunas ----------

const FILTRO_LACUNA = [
  { value: 'aberta', label: 'Abertas' },
  { value: 'resolvida', label: 'Resolvidas' },
  { value: 'ignorada', label: 'Ignoradas' },
];

function Lacunas({ notify }) {
  const [status, setStatus] = useState('aberta');
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState('');
  const [respondendo, setRespondendo] = useState(null);
  const carregar = useCallback(() => {
    setErro('');
    api(`${BASE}/lacunas?status=${status}`).then(setDados).catch((e) => setErro(e.message));
  }, [status]);
  useEffect(carregar, [carregar]);

  const tratar = async (id, corpo, msg) => {
    try {
      await api(`${BASE}/lacunas/${id}`, { method: 'POST', body: corpo });
      notify?.(msg);
      setRespondendo(null);
      carregar();
    } catch (e) {
      notify?.(e.message, 'error');
    }
  };

  return (
    <section className="com-kb-secao">
      <p className="muted">Perguntas que a base não soube responder, da mais repetida para a menos. Sem dado pessoal: e-mail, telefone e documentos aparecem mascarados.</p>
      <FilterChips label="Situação" options={FILTRO_LACUNA} value={status} onChange={setStatus} />
      {erro && !dados && <ErrorState message={erro} onRetry={carregar} />}
      {!dados && !erro && <LoadingRows rows={3} />}
      {dados && dados.lacunas.length === 0 && <EmptyState title={status === 'aberta' ? 'Nenhuma lacuna aberta' : 'Nada por aqui'} text={status === 'aberta' ? 'Quando uma pergunta não tiver resposta na base, ela aparece aqui para você responder.' : ''} />}
      {dados && dados.lacunas.length > 0 && (
        <ul className="com-kb-lacunas">
          {dados.lacunas.map((l) => (
            <li key={l.id} className="panel">
              <div className="com-kb-barra">
                <p className="com-kb-pergunta">{l.pergunta}</p>
                <span className="muted tabular">
                  {l.ocorrencias === 1 ? '1 vez' : `${l.ocorrencias} vezes`} · {l.origem === 'conversa' ? 'em conversa' : 'em teste'} · última em {formatDate(l.ultimaEm, true)}
                </span>
              </div>
              {l.status === 'resolvida' && l.documentoId && (
                <p className="muted">
                  Respondida em <Link to={`/app/comercial/conhecimento/${l.documentoId}`}>pergunta frequente</Link>
                  {l.documentoStatus === 'rascunho' ? ' (falta aprovar)' : ''}.
                </p>
              )}
              {l.status === 'aberta' && dados.podeEditar && (respondendo === l.id ? <Responder lacuna={l} onCancelar={() => setRespondendo(null)} onSalvar={(corpo) => tratar(l.id, corpo, 'Resposta incluída em rascunho. Aprove para o agente usar.')} /> : (
                <div className="com-kb-acoes">
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setRespondendo(l.id)}>
                    Responder
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => tratar(l.id, { ignorar: true }, 'Lacuna ignorada. Se a pergunta voltar, ela reabre.')}>
                    Ignorar
                  </button>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Responder({ lacuna, onCancelar, onSalvar }) {
  const [pergunta, setPergunta] = useState(lacuna.pergunta);
  const [resposta, setResposta] = useState('');
  return (
    <form
      className="com-kb-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSalvar({ pergunta, resposta });
      }}
    >
      <div className="field">
        <label htmlFor={`lac-p-${lacuna.id}`}>Pergunta (ajuste se quiser)</label>
        <input id={`lac-p-${lacuna.id}`} className="input" value={pergunta} onChange={(e) => setPergunta(e.target.value)} maxLength={500} required />
      </div>
      <div className="field">
        <label htmlFor={`lac-r-${lacuna.id}`}>Resposta</label>
        <textarea id={`lac-r-${lacuna.id}`} className="input" rows={3} value={resposta} onChange={(e) => setResposta(e.target.value)} maxLength={8000} required />
      </div>
      <div className="com-kb-acoes">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancelar}>
          Cancelar
        </button>
        <button type="submit" className="btn btn-primary btn-sm">
          Salvar como pergunta frequente
        </button>
      </div>
    </form>
  );
}

// ---------- Avaliação ----------

function Avaliacao({ notify }) {
  const [dados, setDados] = useState(null);
  const [docs, setDocs] = useState([]);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [f, setF] = useState({ pergunta: '', esperado: 'trecho', documentoId: '', trechoEsperado: '' });
  const carregar = useCallback(() => {
    setErro('');
    api(`${BASE}/avaliacao`).then(setDados).catch((e) => setErro(e.message));
    api(BASE).then((r) => setDocs(r.documentos)).catch(() => {});
  }, []);
  useEffect(carregar, [carregar]);

  const incluir = async (e) => {
    e.preventDefault();
    try {
      await api(`${BASE}/avaliacao/casos`, {
        method: 'POST',
        body: { pergunta: f.pergunta, semResposta: f.esperado === 'nenhum', documentoId: f.esperado === 'documento' ? Number(f.documentoId) : undefined, trechoEsperado: f.esperado === 'trecho' ? f.trechoEsperado : undefined },
      });
      setF({ pergunta: '', esperado: f.esperado, documentoId: '', trechoEsperado: '' });
      carregar();
    } catch (err) {
      notify?.(err.message, 'error');
    }
  };
  const remover = async (id) => {
    try {
      await api(`${BASE}/avaliacao/casos/${id}`, { method: 'DELETE' });
      carregar();
    } catch (err) {
      notify?.(err.message, 'error');
    }
  };
  const executar = async () => {
    setOcupado(true);
    try {
      await api(`${BASE}/avaliacao/executar`, { method: 'POST', body: {} });
      notify?.('Avaliação concluída e registrada.');
      carregar();
    } catch (err) {
      notify?.(err.message, 'error');
    } finally {
      setOcupado(false);
    }
  };

  if (erro && !dados) return <ErrorState message={erro} onRetry={carregar} />;
  if (!dados) return <LoadingRows rows={4} />;
  const { casos, rodadas, podeEditar } = dados;
  const ultima = rodadas[0];
  return (
    <section className="com-kb-secao">
      <p className="muted">Perguntas de exemplo com a resposta que a busca deveria achar. Rode depois de mudar a base para ver se a busca melhorou ou piorou. Inclua também perguntas que a base não deve responder.</p>
      {ultima && (
        <div className="com-kb-metricas" aria-label="Última avaliação">
          <div>
            <span className="muted">Achou no 1º resultado</span>
            <b className="tabular">{pct(ultima.acertosTop1, ultima.comResposta)}</b>
            <span className="muted tabular">
              {ultima.acertosTop1} de {ultima.comResposta}
            </span>
          </div>
          <div>
            <span className="muted">Achou nos 3 primeiros</span>
            <b className="tabular">{pct(ultima.acertosTop3, ultima.comResposta)}</b>
            <span className="muted tabular">
              {ultima.acertosTop3} de {ultima.comResposta}
            </span>
          </div>
          <div>
            <span className="muted">Reconheceu quando tinha ou não resposta</span>
            <b className="tabular">{pct(ultima.evidenciaCerta, ultima.total)}</b>
            <span className="muted tabular">
              {ultima.evidenciaCerta} de {ultima.total}
            </span>
          </div>
          <p className="com-kb-fonte muted">
            Fonte: avaliação de {formatDate(ultima.executadaEm, true)} por {ultima.executadaPor || '—'}, {ultima.total} casos, {ultima.modo === 'hibrida' ? 'busca por palavras e significado' : ultima.modo === 'mista' ? 'busca mista (parte só por palavras)' : 'busca por palavras'}. MRR {ultima.mrr.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.
          </p>
        </div>
      )}
      <div className="com-kb-barra">
        <h2 className="com-kb-sub">
          {casos.length === 1 ? '1 caso' : `${casos.length} casos`} <span className="muted">de até {dados.maxCasos}</span>
        </h2>
        {podeEditar && (
          <button type="button" className="btn btn-primary btn-sm" disabled={ocupado || !casos.length} onClick={executar}>
            {ocupado ? 'Avaliando…' : 'Rodar avaliação'}
          </button>
        )}
      </div>
      {casos.length > 0 && (
        <div className="ptable-wrap">
          <table className="ptable">
            <thead>
              <tr>
                <th scope="col">Pergunta</th>
                <th scope="col">Resposta esperada</th>
                {podeEditar && (
                  <th scope="col">
                    <span className="visually-hidden">Remover</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {casos.map((c) => (
                <tr key={c.id}>
                  <td>{c.pergunta}</td>
                  <td className="muted">{c.semResposta ? 'A base não deve responder' : c.documentoTitulo ? `Conteúdo: ${c.documentoTitulo}` : c.documentoId ? 'Conteúdo removido' : `Trecho: “${c.trechoEsperado}”`}</td>
                  {podeEditar && (
                    <td>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => remover(c.id)}>
                        Remover
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {podeEditar && (
        <form className="panel com-kb-form" onSubmit={incluir}>
          <h2 className="com-kb-sub">Novo caso</h2>
          <div className="field">
            <label htmlFor="av-p">Pergunta</label>
            <input id="av-p" className="input" value={f.pergunta} onChange={(e) => setF({ ...f, pergunta: e.target.value })} maxLength={500} required />
          </div>
          <div className="field">
            <label htmlFor="av-e">Onde está a resposta</label>
            <select id="av-e" className="input" value={f.esperado} onChange={(e) => setF({ ...f, esperado: e.target.value })}>
              <option value="trecho">Num trecho com estas palavras</option>
              <option value="documento">Num conteúdo da base</option>
              <option value="nenhum">A base não deve responder</option>
            </select>
          </div>
          {f.esperado === 'trecho' && (
            <div className="field">
              <label htmlFor="av-t">Trecho esperado</label>
              <input id="av-t" className="input" value={f.trechoEsperado} onChange={(e) => setF({ ...f, trechoEsperado: e.target.value })} maxLength={300} placeholder="Ex.: 5 dias úteis" required />
            </div>
          )}
          {f.esperado === 'documento' && (
            <div className="field">
              <label htmlFor="av-d">Conteúdo</label>
              <select id="av-d" className="input" value={f.documentoId} onChange={(e) => setF({ ...f, documentoId: e.target.value })} required>
                <option value="">Escolha…</option>
                {docs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.titulo}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="com-kb-acoes">
            <button type="submit" className="btn btn-ghost btn-sm">
              Incluir caso
            </button>
          </div>
        </form>
      )}
      {rodadas.length > 1 && (
        <>
          <h2 className="com-kb-sub">Rodadas anteriores</h2>
          <div className="ptable-wrap">
            <table className="ptable">
              <thead>
                <tr>
                  <th scope="col">Quando</th>
                  <th scope="col">Casos</th>
                  <th scope="col">No 1º</th>
                  <th scope="col">Nos 3 primeiros</th>
                  <th scope="col">Reconheceu</th>
                </tr>
              </thead>
              <tbody>
                {rodadas.map((x) => (
                  <tr key={x.id}>
                    <td>{formatDate(x.executadaEm, true)}</td>
                    <td className="tabular">{x.total}</td>
                    <td className="tabular">{pct(x.acertosTop1, x.comResposta)}</td>
                    <td className="tabular">{pct(x.acertosTop3, x.comResposta)}</td>
                    <td className="tabular">{pct(x.evidenciaCerta, x.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
