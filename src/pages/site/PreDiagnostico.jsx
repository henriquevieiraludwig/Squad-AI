// Pré-diagnóstico do site: 7 perguntas, uma por vez, e 3 pontos cegos da empresa, de graça. No fim, a pessoa
// escolhe entre o PENN (guia, com 7 dias de teste) e o Diagnóstico Consultivo (dor e solução).
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api.js';
import { SitePage, SiteHero } from './SiteChrome.jsx';
import './prediagnostico.css';

const GRAV = {
  alta: 'Gravidade alta',
  media: 'Gravidade média',
  baixa: 'Vale conferir',
};

export default function PreDiagnostico() {
  const navigate = useNavigate();
  const [meta, setMeta] = useState(null);
  const [passo, setPasso] = useState(-1); // -1 abertura · 0..6 perguntas · 7 contato
  const [r, setR] = useState({
    setor: '',
    funcionarios: '',
    faturamento: '',
    p2: '',
    p3: '',
    p4: '',
    p5: '',
    p6: '',
    p7: '',
  });
  const [contato, setContato] = useState({
    nome: '',
    email: '',
    empresa: '',
    telefone: '',
    aceite: false,
  });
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

  function faltaNoPasso(i) {
    const p = meta.perguntas[i];
    const f = {};
    if (p.id === 'p1') {
      if (!r.setor.trim()) f.setor = 'Diga o setor.';
      if (!r.funcionarios) f.funcionarios = 'Escolha uma opção.';
    } else if (p.opcoes && !r[p.id]) f[p.id] = 'Escolha uma opção.';
    else if (p.min && r[p.id].trim().length < p.min) f[p.id] = 'Conte com um pouco mais de detalhe.';
    return f;
  }
  function avancar() {
    const f = faltaNoPasso(passo);
    setFields(f);
    if (!Object.keys(f).length) setPasso(passo + 1);
  }

  async function enviar(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const out = await api('/pre-diagnostico', {
        method: 'POST',
        body: { ...contato, respostas: r },
      });
      setRes(out);
    } catch (err) {
      setError(err.message);
      setFields(err.fields || {});
      const idx = meta.perguntas.findIndex((p) => (p.campos || [p.id]).some((c) => err.fields?.[c]));
      if (idx >= 0) setPasso(idx);
    }
    setBusy(false);
  }

  async function escolher(opcao) {
    setBusy(true);
    setError('');
    try {
      const r = await api(`/pre-diagnostico/${res.token}/escolha`, {
        method: 'POST',
        body: { opcao },
      });
      if (r.conversa) {
        setRes((x) => ({ ...x, conversaPedida: true }));
        setBusy(false);
        return;
      }
      navigate(`/criar-conta?pd=${encodeURIComponent(res.token)}&plano=${opcao}`, {
        state: {
          nome: contato.nome,
          email: contato.email,
          empresa: contato.empresa,
        },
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
  const p = meta && passo >= 0 && passo < 7 ? meta.perguntas[passo] : null;

  return (
    <SitePage title="PENN App · Pré-diagnóstico" cta={false}>
      <SiteHero
        eyebrow="Pré-diagnóstico gratuito"
        title="7 perguntas. 3 pontos cegos da sua empresa."
        lede="Leva de 5 a 10 minutos. No final você recebe 3 pontos cegos da sua empresa, de graça e sem compromisso."
      />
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
            <Resultado res={res} busy={busy} onEscolher={escolher} />
          ) : passo === -1 ? (
            <div className="pd-card">
              <p className="pd-fala">
                Oi. Sou o assistente da EC11. Vou te fazer 7 perguntas rápidas. No final eu te devolvo 3 pontos cegos da sua empresa, de graça e sem compromisso. Se não fizer sentido, você
                simplesmente ignora.
              </p>
              <button className="ss-btn ss-btn-ink btn" onClick={() => setPasso(0)}>
                Podemos começar
              </button>
            </div>
          ) : p ? (
            <form
              className="pd-card"
              onSubmit={(e) => {
                e.preventDefault();
                avancar();
              }}
              noValidate
            >
              <div className="pd-progresso" aria-label={`Pergunta ${passo + 1} de 7`}>
                {meta.perguntas.map((q, i) => (
                  <span key={q.id} className={i < passo ? 'feito' : i === passo ? 'atual' : ''} />
                ))}
              </div>
              <span className="ss-eyebrow">
                Pergunta {passo + 1} de 7 · {p.titulo}
              </span>
              <h2 className="pd-pergunta">{p.texto}</h2>
              {p.id === 'p1' ? (
                <div className="pd-campos">
                  <div className="field">
                    <label htmlFor="setor">Setor</label>
                    <input
                      id="setor"
                      className="input"
                      value={r.setor}
                      onChange={(e) => set('setor')(e.target.value)}
                      placeholder="Restaurante, loja de roupas, indústria de alimentos…"
                      maxLength={120}
                      aria-invalid={fields.setor ? 'true' : undefined}
                    />
                    {erro('setor')}
                  </div>
                  <Opcoes
                    id="funcionarios"
                    titulo="Quantas pessoas trabalham na empresa?"
                    opcoes={meta.funcionarios}
                    valor={r.funcionarios}
                    onChange={set('funcionarios')}
                    erro={erro('funcionarios')}
                  />
                  <Opcoes id="faturamento" titulo="Faturamento aproximado (opcional)" opcoes={meta.faturamento} valor={r.faturamento} onChange={set('faturamento')} />
                </div>
              ) : p.opcoes ? (
                <Opcoes id={p.id} titulo={p.texto} esconderTitulo opcoes={p.opcoes} valor={r[p.id]} onChange={set(p.id)} erro={erro(p.id)} />
              ) : (
                <div className="field">
                  <label htmlFor={p.id} className="sr-only">
                    {p.texto}
                  </label>
                  <textarea
                    id={p.id}
                    className="input"
                    rows={5}
                    maxLength={1500}
                    value={r[p.id]}
                    onChange={(e) => set(p.id)(e.target.value)}
                    aria-invalid={fields[p.id] ? 'true' : undefined}
                    placeholder={p.id === 'p4' ? 'Ex.: uns R$ 10 mil por mês, ou 2 dias por semana apagando incêndio' : 'Escreva do seu jeito'}
                  />
                  {erro(p.id)}
                </div>
              )}
              <div className="pd-nav">
                <button type="button" className="ss-btn btn pd-voltar" onClick={() => setPasso(passo - 1)}>
                  Voltar
                </button>
                <button type="submit" className="ss-btn ss-btn-ink btn">
                  {passo === 6 ? 'Ver meus pontos cegos' : 'Próxima'}
                </button>
              </div>
            </form>
          ) : (
            <form className="pd-card" onSubmit={enviar} noValidate>
              <span className="ss-eyebrow">Última etapa</span>
              <h2 className="pd-pergunta">Para quem enviamos o resultado?</h2>
              <div className="pd-campos">
                {[
                  ['nome', 'Seu nome', 'text'],
                  ['email', 'E-mail', 'email'],
                  ['empresa', 'Nome da empresa', 'text'],
                  ['telefone', 'WhatsApp (opcional)', 'tel'],
                ].map(([k, label, type]) => (
                  <div className="field" key={k}>
                    <label htmlFor={k}>{label}</label>
                    <input id={k} type={type} className="input" value={contato[k]} onChange={(e) => setC(k)(e.target.value)} aria-invalid={fields[k] ? 'true' : undefined} maxLength={160} />
                    {erro(k)}
                  </div>
                ))}
                <label className="pd-aceite">
                  <input type="checkbox" checked={contato.aceite} onChange={(e) => setC('aceite')(e.target.checked)} />
                  <span>
                    Aceito que a EC11 use estas respostas para o meu pré-diagnóstico e para falar comigo sobre ele. Veja a <a href="/privacidade">política de privacidade</a>.
                  </span>
                </label>
                {erro('aceite')}
              </div>
              <div className="pd-nav">
                <button type="button" className="ss-btn btn pd-voltar" onClick={() => setPasso(6)}>
                  Voltar
                </button>
                <button type="submit" className="ss-btn ss-btn-ink btn" disabled={busy}>
                  {busy ? 'Analisando…' : 'Ver meus pontos cegos'}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </SitePage>
  );
}

function Opcoes({ id, titulo, esconderTitulo, opcoes, valor, onChange, erro }) {
  return (
    <fieldset className="pd-opcoes" aria-describedby={erro ? `${id}-erro` : undefined}>
      <legend className={esconderTitulo ? 'sr-only' : undefined}>{titulo}</legend>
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

function Resultado({ res, busy, onEscolher }) {
  const { pontos, recomendado, motivo } = res.resultado;
  return (
    <div className="pd-resultado">
      <span className="ss-eyebrow">Seu resultado</span>
      <h2>{pontos.length ? `${pontos.length === 1 ? 'Um ponto cego' : `${pontos.length} pontos cegos`} da sua empresa` : 'Precisamos olhar mais de perto'}</h2>
      {pontos.length > 0 ? (
        <ol className="pd-pontos">
          {pontos.map((p) => (
            <li key={p.codigo} className={`g-${p.gravidade}`}>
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
      ) : (
        <p>Suas respostas não apontaram um ponto cego claro. Isso não quer dizer que não exista: quer dizer que vale investigar com calma.</p>
      )}
      <p className="pd-motivo">{motivo}</p>
      {res.conversaPedida ? (
        <div className="pd-card" role="status">
          <h2 className="pd-escolha-titulo">Combinado.</h2>
          <p>A EC11 vai entrar em contato pelo e-mail ou telefone que você deixou para combinar a conversa. Seus pontos cegos ficam guardados: se quiser seguir depois, você não responde de novo.</p>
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
            {o.id === 'penn' && <p className="pd-teste">7 dias grátis. O cartão é pedido no início e a cobrança só começa no 8º dia; cancele antes e não paga nada.</p>}
            <button className={`ss-btn btn ${o.id === recomendado ? 'ss-btn-ink' : 'pd-voltar'}`} disabled={busy} onClick={() => onEscolher(o.id)}>
              {o.id === 'penn' ? 'Começar os 7 dias do PENN' : o.id === 'conversa' ? 'Quero a conversa de 30 minutos' : 'Quero o Diagnóstico Consultivo'}
            </button>
          </article>
        ))}
      </div>
      </>
      )}
    </div>
  );
}
