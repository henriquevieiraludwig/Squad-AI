// Aviso de cookies e central de preferências (auditoria de 19/12/2026, itens 15 e 16).
// - "Aceitar" e "Só os necessários" têm o mesmo peso: recusar é tão fácil quanto aceitar.
// - Nada opcional vem ligado. A escolha fica neste navegador e a prova vai para o servidor (/api/consent).
// - O link "Preferências de cookies" (rodapé) reabre a central a qualquer momento: window.dispatchEvent(new Event('penn:cookies')).
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { COOKIES } from '../../shared/legal.js';
import './cookies.css';

const CHAVE = 'penn.consentimento';

export function lerConsentimento() {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    return v && v.versao === COOKIES.versao ? v : null;
  } catch {
    return null;
  }
}

function idVisitante() {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    if (v?.id) return v.id;
  } catch {
    /* segue e cria um novo */
  }
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const opcionais = COOKIES.categorias.filter((c) => !c.obrigatoria);

export function abrirPreferenciasCookies() {
  window.dispatchEvent(new Event('penn:cookies'));
}

export default function Cookies() {
  const [atual, setAtual] = useState(lerConsentimento);
  const [central, setCentral] = useState(false);
  const [escolhas, setEscolhas] = useState(() => Object.fromEntries(opcionais.map((c) => [c.id, Boolean(lerConsentimento()?.escolhas?.[c.id])])));

  useEffect(() => {
    const abrir = () => {
      setEscolhas(Object.fromEntries(opcionais.map((c) => [c.id, Boolean(lerConsentimento()?.escolhas?.[c.id])])));
      setCentral(true);
    };
    window.addEventListener('penn:cookies', abrir);
    return () => window.removeEventListener('penn:cookies', abrir);
  }, []);

  function salvar(valores) {
    const id = idVisitante();
    const completo = Object.fromEntries(COOKIES.categorias.map((c) => [c.id, c.obrigatoria ? true : Boolean(valores[c.id])]));
    const registro = { id, versao: COOKIES.versao, escolhas: completo, em: new Date().toISOString() };
    try {
      localStorage.setItem(CHAVE, JSON.stringify(registro));
    } catch {
      /* sem armazenamento: a escolha vale só nesta visita */
    }
    api('/consent', { method: 'POST', body: { visitorId: id, choices: completo } }).catch(() => {});
    setAtual(registro);
    setCentral(false);
  }

  const todos = (v) => Object.fromEntries(opcionais.map((c) => [c.id, v]));

  return (
    <>
      {!atual && !central && (
        <div className="cookies-aviso" role="region" aria-label="Aviso de cookies">
          <p>
            Usamos cookies necessários para manter você conectado com segurança. Ferramentas opcionais, como medição, só rodam com o seu sim.{' '}
            <a href="/cookies">Política de cookies</a>
          </p>
          <div className="cookies-acoes">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => salvar(todos(false))}>
              Só os necessários
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => salvar(todos(true))}>
              Aceitar todos
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCentral(true)}>
              Personalizar
            </button>
          </div>
        </div>
      )}
      {central && (
        <div className="cookies-fundo" role="presentation" onClick={() => setCentral(false)}>
          <div className="cookies-central" role="dialog" aria-modal="true" aria-labelledby="cookies-titulo" onClick={(e) => e.stopPropagation()}>
            <h2 id="cookies-titulo">Preferências de cookies</h2>
            <p className="cookies-sub">
              Você pode mudar de ideia quando quiser, pelo link no rodapé. Cada escolha fica registrada com data e versão ({COOKIES.versao}).
            </p>
            {COOKIES.categorias.map((c) => (
              <div key={c.id} className="cookies-cat">
                <label className="cookies-linha">
                  <input
                    type="checkbox"
                    checked={c.obrigatoria ? true : Boolean(escolhas[c.id])}
                    disabled={c.obrigatoria}
                    onChange={(e) => setEscolhas((x) => ({ ...x, [c.id]: e.target.checked }))}
                  />
                  <strong>{c.nome}</strong>
                  {c.obrigatoria && <span className="cookies-tag">Sempre ligados</span>}
                </label>
                <p>{c.descricao}</p>
                {c.itens.length > 0 && (
                  <ul>
                    {c.itens.map((i) => (
                      <li key={i.nome}>
                        <code>{i.nome}</code> ({i.tipo}): {i.finalidade} {i.duracao}.
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            <div className="cookies-acoes">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => salvar(todos(false))}>
                Só os necessários
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => salvar(escolhas)}>
                Salvar escolhas
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
