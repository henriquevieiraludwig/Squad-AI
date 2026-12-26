// Pré-diagnóstico do site no formato do formulário da EC11: três telas (a empresa e a área que mais dói, as 5 perguntas
// dessa área e o fecho). No fim, o relatório do handover de 26/12/2026: as dores confirmadas, o achado, "Falta um passo"
// quando a dor diverge da área marcada (complemento de um bloco só), as quatro áreas do Penn App, os 7 dias de
// degustação e o aceite pelo WhatsApp. As perguntas e os textos vêm do servidor (domain/preDiagnostico.js).
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useLocation, Link } from 'react-router-dom';
import { api } from '../../api.js';
import { SitePage, SiteHero } from './SiteChrome.jsx';
import './prediagnostico.css';

const GRAV = {
  alta: 'Gravidade alta',
  media: 'Gravidade média',
  baixa: 'Vale conferir',
};
const TELAS = ['Sua empresa', 'A área que mais dói', 'Fecho'];
const CONTATO = ['email', 'nome', 'empresa', 'telefone', 'aceite'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DA_EMPRESA = ['descricao', 'ramo', 'faturamento', 'tempoFuncionarios', 'area', 'sintoma'];
// Em que tela está cada campo (para voltar até o erro que o servidor apontar).
const telaDoCampo = (k) => (CONTATO.includes(k) || DA_EMPRESA.includes(k) ? 0 : /^a[1-5]$/.test(k) ? 1 : 2);

export default function PreDiagnostico() {
  const navigate = useNavigate();
  const [meta, setMeta] = useState(null);
  const [passo, setPasso] = useState(-1); // -1 abertura · 0, 1, 2 as três telas
  const [r, setR] = useState({ descricao: '', ramo: '', faturamento: '', tempoFuncionarios: '', area: '', sintoma: '', dor: null });
  const [contato, setContato] = useState({ nome: '', empresa: '', telefone: '', email: '', aceite: false });
  const [fields, setFields] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const topo = useRef(null);

  useEffect(() => {
    api('/pre-diagnostico/perguntas')
      .then(setMeta)
      .catch((err) => setError(err.message));
  }, []);
  useEffect(() => {
    topo.current?.focus();
  }, [passo, res]);

  const set = (k) => (v) => {
    setR((x) => ({ ...x, [k]: v }));
    setFields((f) => ({ ...f, [k]: undefined }));
  };
  const setC = (k) => (v) => {
    setContato((x) => ({ ...x, [k]: v }));
    setFields((f) => ({ ...f, [k]: undefined }));
  };

  // A área que trava: a escolhida ou, em "Não sei", a do sintoma.
  const areaId = meta ? meta.areas.find((a) => a.nome === r.area)?.id || (r.area === 'Não sei' ? meta.sintomas.find((x) => x.texto === r.sintoma)?.area : null) || null : null;
  const area = meta?.areas.find((a) => a.id === areaId) || null;
  const perguntasArea = areaId ? meta.perguntasArea[areaId] : [];
  const txt = (k) => String(r[k] || '').trim();

  function faltaNaTela(i) {
    const f = {};
    if (i === 0) {
      if (!EMAIL_RE.test(contato.email.trim())) f.email = 'Informe um e-mail válido.';
      if (!contato.nome.trim()) f.nome = 'Informe seu nome.';
      if (!contato.empresa.trim()) f.empresa = 'Informe o nome da empresa.';
      const d = contato.telefone.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
      if (d.length < 10 || d.length > 11) f.telefone = 'Informe o WhatsApp com DDD.';
      if (!contato.aceite) f.aceite = 'Para receber o pré-diagnóstico, autorize o uso destas respostas.';
      if (!r.ramo) f.ramo = 'Escolha uma opção.';
      if (!r.faturamento) f.faturamento = 'Escolha uma opção.';
      if (!txt('tempoFuncionarios')) f.tempoFuncionarios = 'Responda do jeito que é hoje.';
      if (!r.area) f.area = 'Escolha uma opção.';
      else if (!areaId) f.sintoma = 'Escolha o sintoma que mais se parece com o seu dia.';
    } else if (i === 1) {
      for (const p of perguntasArea) if (txt(p.id).length < 2) f[p.id] = 'Responda do jeito que é hoje.';
    } else {
      for (const p of meta.fecho) if (txt(p.id).length < (p.min || 2)) f[p.id] = p.min ? 'Conte com um pouco mais de detalhe.' : 'Responda do jeito que é hoje.';
      if (!r.dor) f.dor = 'Escolha de 1 a 5.';
    }
    return f;
  }
  function avancar() {
    const f = faltaNaTela(passo);
    setFields(f);
    if (!Object.keys(f).length) setPasso(passo + 1);
  }

  async function enviar() {
    const f = faltaNaTela(2);
    setFields(f);
    if (Object.keys(f).length) return;
    setError('');
    setBusy(true);
    try {
      const respostas = { ...r };
      for (const p of meta.fecho) respostas[p.id] = r[p.id] || '';
      const out = await api('/pre-diagnostico', { method: 'POST', body: { ...contato, respostas } });
      setRes(out);
    } catch (err) {
      setError(err.message);
      setFields(err.fields || {});
      const campos = Object.keys(err.fields || {});
      if (campos.length) setPasso(Math.min(...campos.map(telaDoCampo)));
    }
    setBusy(false);
  }

  async function escolher(opcao) {
    setBusy(true);
    setError('');
    try {
      const out = await api(`/pre-diagnostico/${res.token}/escolha`, { method: 'POST', body: { opcao } });
      if (out.conversa) {
        setRes((x) => ({ ...x, conversaPedida: true }));
        setBusy(false);
        return;
      }
      navigate(`/criar-conta?pd=${encodeURIComponent(res.token)}&plano=${opcao}`, {
        state: { nome: contato.nome, email: contato.email, empresa: contato.empresa },
      });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const erro = (k) =>
    fields[k] && (
      <span id={`${k}-erro`} className="field-error">
        {fields[k]}
      </span>
    );
  const campo = (k, label, { type = 'text', ajuda, valor, onChange, max = 160, placeholder } = {}) => (
    <div className="field" key={k}>
      <label htmlFor={k}>{label}</label>
      {ajuda && <span className="pd-ajuda">{ajuda}</span>}
      <input id={k} type={type} className="input" value={valor} onChange={(e) => onChange(e.target.value)} aria-invalid={fields[k] ? 'true' : undefined} maxLength={max} placeholder={placeholder} />
      {erro(k)}
    </div>
  );
  const texto = (p, { rows = 4 } = {}) => (
    <div className="field" key={p.id}>
      <label htmlFor={p.id}>{p.texto}</label>
      {p.ajuda && <span className="pd-ajuda">{p.ajuda}</span>}
      <textarea id={p.id} className="input" rows={rows} maxLength={1500} value={r[p.id] || ''} onChange={(e) => set(p.id)(e.target.value)} aria-invalid={fields[p.id] ? 'true' : undefined} placeholder="Escreva do seu jeito" />
      {erro(p.id)}
    </div>
  );
  const nav = (ultimo) => (
    <div className="pd-nav">
      <button type="button" className="ss-btn btn pd-voltar" onClick={() => setPasso(passo - 1)}>
        Voltar
      </button>
      <button type="submit" className="ss-btn ss-btn-ink btn" disabled={busy}>
        {ultimo ? (busy ? 'Analisando…' : 'Ver meu pré-diagnóstico') : 'Próxima'}
      </button>
    </div>
  );
  const progresso = (
    <>
      <div className="pd-progresso" aria-label={`Tela ${passo + 1} de 3`}>
        {TELAS.map((t, i) => (
          <span key={t} className={i < passo ? 'feito' : i === passo ? 'atual' : ''} />
        ))}
      </div>
      <span className="ss-eyebrow">
        Tela {passo + 1} de 3 · {passo === 1 && area ? area.nome : TELAS[passo]}
      </span>
    </>
  );

  return (
    <SitePage title="PENN App · Pré-diagnóstico" cta={false}>
      <SiteHero eyebrow="Pré-diagnóstico gratuito" title="Três telas. As dores confirmadas da sua empresa." lede={meta?.intro || 'Responda do jeito que é hoje — não existe resposta errada, existe resposta útil.'} />
      <section className="ss-section ss-paper">
        <div className="ss-wrap pd-wrap" ref={topo} tabIndex={-1}>
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}
          {!meta ? (
            !error && <p>Carregando…</p>
          ) : res ? (
            <Resultado
              res={res}
              meta={meta}
              contato={contato}
              busy={busy}
              onEscolher={escolher}
              onAtualizar={(resultado) => setRes((x) => ({ ...x, resultado }))}
              onAceite={() => api(`/pre-diagnostico/${res.token}/escolha`, { method: 'POST', body: { opcao: 'penn' } }).catch(() => {})}
            />
          ) : passo === -1 ? (
            <div className="pd-card">
              <p className="pd-fala">{meta.intro}</p>
              <button className="ss-btn ss-btn-ink btn" onClick={() => setPasso(0)}>
                Começar
              </button>
            </div>
          ) : passo === 0 ? (
            <form
              className="pd-card"
              onSubmit={(e) => {
                e.preventDefault();
                avancar();
              }}
              noValidate
            >
              {progresso}
              <h2 className="pd-pergunta">Sua empresa</h2>
              <div className="pd-campos">
                {campo('email', 'E-mail', { type: 'email', valor: contato.email, onChange: setC('email'), max: 160 })}
                {campo('nome', 'Nome do respondente', { valor: contato.nome, onChange: setC('nome'), max: 120 })}
                {campo('empresa', 'Nome da empresa', { valor: contato.empresa, onChange: setC('empresa'), max: 120 })}
                {campo('telefone', 'WhatsApp (com DDD)', { type: 'tel', valor: contato.telefone, onChange: setC('telefone'), max: 30, placeholder: '(11) 98888-7777' })}
                <label className="pd-aceite">
                  <input type="checkbox" checked={contato.aceite} onChange={(e) => setC('aceite')(e.target.checked)} />
                  <span>
                    {meta.consentimento} Veja a <a href="/privacidade">política de privacidade</a>.
                  </span>
                </label>
                {erro('aceite')}
                {texto({ id: 'descricao', ...meta.empresa.descricao })}
                <Opcoes id="ramo" titulo={meta.empresa.ramo.texto} opcoes={meta.empresa.ramo.opcoes} valor={r.ramo} onChange={set('ramo')} erro={erro('ramo')} />
                <Opcoes id="faturamento" titulo={meta.empresa.faturamento.texto} opcoes={meta.empresa.faturamento.opcoes} valor={r.faturamento} onChange={set('faturamento')} erro={erro('faturamento')} />
                {campo('tempoFuncionarios', meta.empresa.tempoFuncionarios.texto, { ajuda: meta.empresa.tempoFuncionarios.ajuda, valor: r.tempoFuncionarios, onChange: set('tempoFuncionarios'), max: 120 })}
                <Opcoes
                  id="area"
                  titulo={meta.empresa.area.texto}
                  ajuda={meta.empresa.area.ajuda}
                  opcoes={meta.empresa.area.opcoes}
                  valor={r.area}
                  onChange={(v) => {
                    set('area')(v);
                    if (v !== 'Não sei') set('sintoma')('');
                  }}
                  erro={erro('area')}
                />
                {r.area === 'Não sei' && (
                  <div className="pd-secao">
                    <h3>{meta.empresa.sintoma.titulo}</h3>
                    <Opcoes id="sintoma" titulo={meta.empresa.sintoma.texto} ajuda={meta.empresa.sintoma.ajuda} opcoes={meta.empresa.sintoma.opcoes} valor={r.sintoma} onChange={set('sintoma')} erro={erro('sintoma')} />
                  </div>
                )}
              </div>
              <div className="pd-nav">
                <button type="button" className="ss-btn btn pd-voltar" onClick={() => setPasso(-1)}>
                  Voltar
                </button>
                <button type="submit" className="ss-btn ss-btn-ink btn">
                  Próxima
                </button>
              </div>
            </form>
          ) : passo === 1 ? (
            <form
              className="pd-card"
              onSubmit={(e) => {
                e.preventDefault();
                avancar();
              }}
              noValidate
            >
              {progresso}
              <h2 className="pd-pergunta">{area?.nome}</h2>
              {area?.ajuda && <p className="pd-ajuda">{area.ajuda}</p>}
              <div className="pd-campos">{perguntasArea.map((p) => texto(p))}</div>
              {nav(false)}
            </form>
          ) : (
            <form
              className="pd-card"
              onSubmit={(e) => {
                e.preventDefault();
                enviar();
              }}
              noValidate
            >
              {progresso}
              <h2 className="pd-pergunta">Fecho</h2>
              <div className="pd-campos">
                {meta.fecho.map((p) =>
                  p.escala ? (
                    <div key={p.id} className="pd-campos">
                      {texto(p)}
                      <fieldset className="pd-opcoes pd-escala" aria-describedby={fields.dor ? 'dor-erro' : undefined}>
                        <legend>De 1 a 5, quanto isso dói hoje?</legend>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <label key={n} className={r.dor === n ? 'marcada' : ''}>
                            <input type="radio" name="dor" value={n} checked={r.dor === n} onChange={() => set('dor')(n)} />
                            <span>{n}</span>
                          </label>
                        ))}
                        {erro('dor')}
                      </fieldset>
                    </div>
                  ) : (
                    texto(p)
                  ),
                )}
              </div>
              {nav(true)}
            </form>
          )}
        </div>
      </section>
    </SitePage>
  );
}

function Opcoes({ id, titulo, ajuda, esconderTitulo, opcoes, valor, onChange, erro }) {
  return (
    <fieldset className="pd-opcoes" aria-describedby={erro ? `${id}-erro` : undefined}>
      <legend className={esconderTitulo ? 'sr-only' : undefined}>{titulo}</legend>
      {ajuda && <span className="pd-ajuda">{ajuda}</span>}
      {opcoes.map((o) => (
        <label key={o} className={valor === o ? 'marcada' : ''}>
          <input type="radio" name={id} value={o} checked={valor === o} onChange={() => onChange(o)} />
          <span>{o}</span>
        </label>
      ))}
      {erro}
    </fieldset>
  );
}

const ordinal = (n) => `${n}ª`;

function Resultado({ res, meta, contato, busy, onEscolher, onAtualizar, onAceite }) {
  const { pontos, recomendado, motivo, faltaUmPasso, oQueMuda, degustacao, relatorio, complementos } = res.resultado;
  const nomeArea = (id) => meta.areas.find((a) => a.id === id)?.nome || '';
  const area = meta.areas.find((a) => a.id === res.resultado.area);
  const achado = pontos.find((p) => p.achado);
  const diagnostico = pontos.filter((p) => !p.achado);
  const [abrirComplemento, setAbrirComplemento] = useState(false);
  const ultimo = complementos?.[complementos.length - 1];
  return (
    <div className="pd-resultado">
      <span className="ss-eyebrow">Pré-diagnóstico empresarial</span>
      {relatorio > 1 && ultimo && (
        <span className="pd-selo-versao">
          {ordinal(relatorio)} versão — complemento {nomeArea(ultimo.area)} incorporado
        </span>
      )}
      <h2>{pontos.length ? (pontos.length === 1 ? 'Uma dor confirmada na sua empresa' : `${pontos.length} dores confirmadas na sua empresa`) : 'Precisamos olhar mais de perto'}</h2>
      {relatorio > 1 && ultimo && (
        <p className="pd-nota-versao">
          O primeiro relatório pediu o complemento {nomeArea(ultimo.area)}; as respostas chegaram e estão aqui.
        </p>
      )}

      {achado && (
        <section className="pd-achado">
          <span className="pd-kicker">O achado</span>
          <h3>{achado.critica}</h3>
          <p className="pd-ancora">
            Sobre {achado.ancora.sobre}, você disse: <q>{achado.ancora.trecho}</q>
          </p>
          {achado.beneficio && <p>Quando isso se resolve: {achado.beneficio}</p>}
        </section>
      )}
      {diagnostico.length > 0 && (
        <ol className="pd-pontos">
          {diagnostico.map((p) => (
            <li key={p.critica} className={`g-${p.gravidade}`}>
              <span className="pd-grav">
                {GRAV[p.gravidade]} · {p.setor}
              </span>
              <h3>{p.critica}</h3>
              <p className="pd-ancora">
                Sobre {p.ancora.sobre}, você disse: <q>{p.ancora.trecho}</q>
              </p>
              {p.beneficio && <p>Quando isso se resolve: {p.beneficio}</p>}
            </li>
          ))}
        </ol>
      )}
      {!pontos.length && <p>Suas respostas não confirmaram uma dor clara. Isso não quer dizer que não exista: quer dizer que vale investigar com calma.</p>}
      {/* Com o aceite por WhatsApp, o relatório fecha na fala do cliente; sem ele, segue a rota da oferta (doc 07). */}
      {(res.aceite ? res.resultado.fecho : motivo) && <p className="pd-motivo">{res.aceite ? res.resultado.fecho : motivo}</p>}

      {faltaUmPasso && (
        <section className="pd-falta">
          <span className="pd-kicker">Falta um passo</span>
          <p>
            Você respondeu o bloco de {nomeArea(res.resultado.areaDeclarada)}, mas a dor que você declarou é de {nomeArea(faltaUmPasso.area)}. Faltam as 5 perguntas de{' '}
            {nomeArea(faltaUmPasso.area)} — 2 a 3 minutos.
          </p>
          {abrirComplemento ? (
            <Complemento
              areaId={faltaUmPasso.area}
              meta={meta}
              inicial={{ empresa: contato.empresa, nome: contato.nome }}
              token={res.token}
              onPronto={(out) => {
                setAbrirComplemento(false);
                if (out.resultado) onAtualizar(out.resultado);
              }}
            />
          ) : (
            <button className="ss-btn ss-btn-gold btn pd-largo" onClick={() => setAbrirComplemento(true)}>
              Responder o complemento {nomeArea(faltaUmPasso.area)} →
            </button>
          )}
        </section>
      )}
      {oQueMuda && <p className="pd-muda">{oQueMuda}</p>}

      <section className="pd-penn">
        <h2 className="pd-escolha-titulo">As quatro áreas do Penn App</h2>
        <p>{meta.penn.texto}</p>
        <div className="pd-areas">
          {meta.penn.areas.map((a) => (
            <article key={a.id} className={a.id === res.resultado.area ? 'trava' : ''}>
              <h3>{a.nome}</h3>
              <p>
                <strong>{a.abre}.</strong> {a.rotina}
              </p>
              <p className="pd-opera">Ele opera: {a.opera}</p>
            </article>
          ))}
        </div>
      </section>

      {res.aceite ? (
        <section className="pd-bonus">
          <span className="pd-kicker">{meta.degustacao.kicker}</span>
          <h2 className="pd-escolha-titulo">{meta.degustacao.titulo}</h2>
          {degustacao && <p>{degustacao}</p>}
          <table className="pd-momentos">
            <tbody>
              {meta.degustacao.momentos.map(([quando, o]) => (
                <tr key={quando}>
                  <th scope="row">{quando}</th>
                  <td>{o}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="pd-nao-e">{meta.degustacao.naoE}</p>
          <h3>{meta.aceite.titulo}</h3>
          <p>{meta.aceite.texto}</p>
          <a className="ss-btn ss-btn-gold btn pd-largo" href={res.aceite} target="_blank" rel="noopener noreferrer" onClick={onAceite}>
            {meta.aceite.botao}
          </a>
        </section>
      ) : res.conversaPedida ? (
        <div className="pd-card" role="status">
          <h2 className="pd-escolha-titulo">Combinado.</h2>
          <p>A EC11 vai chamar você no WhatsApp que deixou para combinar a conversa. Suas dores confirmadas ficam guardadas: se quiser seguir depois, você não responde de novo.</p>
        </div>
      ) : (
        <>
          <h2 className="pd-escolha-titulo">Como você quer seguir?</h2>
          <div className={`pd-opcoes-finais ${res.opcoes.length === 3 ? 'pd-tres' : ''}`}>
            {res.opcoes.map((o) => (
              <article key={o.id} className={`pd-oferta ${o.id === recomendado ? 'recomendada' : ''}`}>
                {o.id === recomendado && <span className="pd-selo">Recomendado para você</span>}
                <h3>{o.nome}</h3>
                <p>{o.resumo}</p>
                <ul>
                  {o.itens.map((i) => (
                    <li key={i}>{i}</li>
                  ))}
                </ul>
                {o.id === 'penn' && (
                  <p className="pd-teste">
                    {area ? `Teste de 7 dias em ${area.nome}, a área que trava. ` : '7 dias grátis. '}O cartão é pedido no início e a cobrança só começa no 8º dia; cancele antes e não paga nada.
                  </p>
                )}
                <button className={`ss-btn btn ${o.id === recomendado ? 'ss-btn-ink' : 'pd-voltar'}`} disabled={busy} onClick={() => onEscolher(o.id)}>
                  {o.id === 'penn' ? (area ? `Começar os 7 dias em ${area.nome}` : 'Começar os 7 dias do PENN') : o.id === 'conversa' ? 'Quero a conversa de 30 minutos' : 'Quero o Diagnóstico Consultivo'}
                </button>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// Formulário do complemento: nome da empresa, seu nome e as 5 perguntas abertas da área.
function Complemento({ areaId, meta, inicial = {}, token, onPronto }) {
  const [v, setV] = useState({ empresa: inicial.empresa || '', nome: inicial.nome || '' });
  const [fields, setFields] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const perguntas = meta.perguntasArea[areaId] || [];
  const set = (k) => (e) => {
    setV((x) => ({ ...x, [k]: e.target.value }));
    setFields((f) => ({ ...f, [k]: undefined }));
  };
  async function enviar(e) {
    e.preventDefault();
    const f = {};
    if (!v.empresa.trim()) f.empresa = 'Informe o nome da empresa.';
    if (!v.nome.trim()) f.nome = 'Informe seu nome.';
    for (const p of perguntas) if (String(v[p.id] || '').trim().length < 2) f[p.id] = 'Responda do jeito que é hoje.';
    setFields(f);
    if (Object.keys(f).length) return;
    setBusy(true);
    setError('');
    try {
      const respostas = Object.fromEntries(perguntas.map((p) => [p.id, v[p.id]]));
      const out = await api('/pre-diagnostico/complemento', { method: 'POST', body: { area: areaId, empresa: v.empresa, nome: v.nome, token, respostas } });
      onPronto(out);
    } catch (err) {
      setError(err.message);
      setFields(err.fields || {});
    }
    setBusy(false);
  }
  const erro = (k) =>
    fields[k] && (
      <span id={`c-${k}-erro`} className="field-error">
        {fields[k]}
      </span>
    );
  return (
    <form className="pd-card pd-complemento" onSubmit={enviar} noValidate>
      <p className="pd-ajuda">{meta.complementos[areaId]}</p>
      {error && (
        <div className="form-alert" role="alert">
          {error}
        </div>
      )}
      <div className="pd-campos">
        {!token && (
          <>
            <div className="field">
              <label htmlFor="c-empresa">Nome da empresa</label>
              <input id="c-empresa" value={v.empresa} onChange={set('empresa')} maxLength={120} aria-invalid={Boolean(fields.empresa)} />
              {erro('empresa')}
            </div>
            <div className="field">
              <label htmlFor="c-nome">Seu nome</label>
              <input id="c-nome" value={v.nome} onChange={set('nome')} maxLength={120} aria-invalid={Boolean(fields.nome)} />
              {erro('nome')}
            </div>
          </>
        )}
        {perguntas.map((p) => (
          <div className="field" key={p.id}>
            <label htmlFor={`c-${p.id}`}>{p.texto}</label>
            <textarea id={`c-${p.id}`} rows={4} value={v[p.id] || ''} onChange={set(p.id)} maxLength={1500} placeholder="Escreva do seu jeito" aria-invalid={Boolean(fields[p.id])} />
            {erro(p.id)}
          </div>
        ))}
      </div>
      <div className="pd-nav">
        <span />
        <button type="submit" className="ss-btn ss-btn-ink btn" disabled={busy}>
          {busy ? 'Enviando…' : 'Enviar o complemento'}
        </button>
      </div>
    </form>
  );
}

// Página pública do complemento: o mesmo endereço para todos, sem id na URL (/pre-diagnostico/complemento/financeiro).
export function PreDiagnosticoComplemento() {
  const { area } = useParams();
  const { state } = useLocation();
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState('');
  const [pronto, setPronto] = useState(false);
  useEffect(() => {
    api('/pre-diagnostico/perguntas')
      .then(setMeta)
      .catch((err) => setError(err.message));
  }, []);
  const nome = meta?.areas.find((a) => a.id === area)?.nome;
  return (
    <SitePage title="PENN App · Complemento do pré-diagnóstico" cta={false}>
      <SiteHero eyebrow="Complemento do pré-diagnóstico" title={nome ? `Complemento de ${nome}` : 'Complemento do pré-diagnóstico'} lede="Cinco perguntas abertas, 2 a 3 minutos. Responda do jeito que é hoje." />
      <section className="ss-section ss-paper">
        <div className="ss-wrap pd-wrap">
          {error && (
            <div className="form-alert" role="alert">
              {error}
            </div>
          )}
          {!meta ? (
            !error && <p>Carregando…</p>
          ) : !nome ? (
            <p>
              Este complemento não existe. <Link to="/pre-diagnostico">Faça o pré-diagnóstico</Link>.
            </p>
          ) : pronto ? (
            <div className="pd-card" role="status">
              <h2 className="pd-escolha-titulo">Recebido.</h2>
              <p>As respostas entram junto com o seu pré-diagnóstico. A EC11 envia a nova versão do relatório pelo WhatsApp que você deixou.</p>
            </div>
          ) : (
            <Complemento areaId={area} meta={meta} inicial={state || {}} onPronto={() => setPronto(true)} />
          )}
        </div>
      </section>
    </SitePage>
  );
}
