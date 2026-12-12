// Lista suspensa com busca. Substitui o <select> nativo em todo o sistema com a mesma forma de uso:
// <Select value={v} onChange={(e) => set(e.target.value)}><option value="a">A</option>…</Select>
// Aceita <optgroup>, fragmentos e listas geradas por map. Com allowCustom, quem digita algo que não está na lista
// pode usar o texto digitado (ex.: um cargo que a empresa tem e o catálogo não).
import { Children, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function textoDe(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textoDe).join('');
  if (isValidElement(node)) return textoDe(node.props.children);
  return '';
}

function opcoesDe(children, grupo = null, out = []) {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return;
    if (c.type === Fragment) return opcoesDe(c.props.children, grupo, out);
    if (c.type === 'optgroup') return opcoesDe(c.props.children, c.props.label, out);
    if (c.type === 'option') {
      const label = textoDe(c.props.children);
      out.push({ value: String(c.props.value ?? label), label, disabled: Boolean(c.props.disabled), grupo });
    }
  });
  return out;
}

export default function Select({
  value,
  onChange,
  children,
  className = 'input',
  disabled = false,
  id,
  name,
  required,
  style,
  allowCustom = false,
  placeholder,
  searchPlaceholder = 'Buscar…',
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
  'aria-describedby': ariaDescribedBy,
}) {
  const opcoes = useMemo(() => opcoesDe(children), [children]);
  const atual = String(value ?? '');
  const selecionada = opcoes.find((o) => o.value === atual);
  const [aberta, setAberta] = useState(false);
  const [busca, setBusca] = useState('');
  const [ativa, setAtiva] = useState(0);
  const [pos, setPos] = useState(null);
  const botao = useRef(null);
  const caixa = useRef(null);
  const lista = useRef(null);
  const campo = useRef(null);
  const listId = useId();

  const filtradas = useMemo(() => {
    const q = semAcento(busca).trim();
    const base = q ? opcoes.filter((o) => semAcento(o.label).includes(q) || semAcento(o.grupo).includes(q)) : opcoes;
    const exata = q && opcoes.some((o) => semAcento(o.label) === q);
    return allowCustom && q && !exata ? [...base, { value: busca.trim(), label: `Usar “${busca.trim()}”`, custom: true }] : base;
  }, [opcoes, busca, allowCustom]);

  function posicionar() {
    const r = botao.current?.getBoundingClientRect();
    if (!r) return;
    const largura = Math.min(Math.max(r.width, 240), window.innerWidth - 16);
    const esquerda = Math.max(8, Math.min(r.left, window.innerWidth - largura - 8));
    const abaixo = window.innerHeight - r.bottom;
    const altura = Math.min(320, Math.max(abaixo, r.top) - 12);
    setPos(abaixo >= 240 || abaixo >= r.top ? { top: r.bottom + 4, left: esquerda, width: largura, maxHeight: altura } : { bottom: window.innerHeight - r.top + 4, left: esquerda, width: largura, maxHeight: altura });
  }

  function abrir(inicial = '') {
    if (disabled) return;
    setBusca(inicial);
    const i = opcoes.findIndex((o) => o.value === atual);
    setAtiva(inicial ? 0 : Math.max(0, i));
    posicionar();
    setAberta(true);
  }

  function fechar(focar = true) {
    setAberta(false);
    setBusca('');
    if (focar) botao.current?.focus();
  }

  function escolher(o) {
    if (!o || o.disabled) return;
    fechar();
    if (o.value !== atual) onChange?.({ target: { value: o.value, name }, currentTarget: { value: o.value, name } });
  }

  useLayoutEffect(() => {
    if (aberta) campo.current?.focus();
  }, [aberta]);

  useEffect(() => {
    if (!aberta) return undefined;
    const fora = (e) => {
      if (caixa.current?.contains(e.target) || botao.current?.contains(e.target)) return;
      fechar(false);
    };
    // Rolar a página ou abrir o teclado do celular só reposiciona a lista; ela fecha se o campo sair da tela.
    const rolou = (e) => {
      if (caixa.current?.contains(e.target)) return;
      const r = botao.current?.getBoundingClientRect();
      if (!r || r.bottom < 0 || r.top > window.innerHeight) return fechar(false);
      posicionar();
    };
    const redimensionou = () => posicionar();
    document.addEventListener('mousedown', fora);
    document.addEventListener('touchstart', fora);
    window.addEventListener('scroll', rolou, true);
    window.addEventListener('resize', redimensionou);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('touchstart', fora);
      window.removeEventListener('scroll', rolou, true);
      window.removeEventListener('resize', redimensionou);
    };
  }, [aberta]);

  useEffect(() => {
    if (!aberta) return;
    lista.current?.querySelector(`[data-i="${ativa}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [ativa, aberta]);

  function mover(passo) {
    if (!filtradas.length) return;
    let i = ativa;
    for (let n = 0; n < filtradas.length; n += 1) {
      i = (i + passo + filtradas.length) % filtradas.length;
      if (!filtradas[i].disabled) break;
    }
    setAtiva(i);
  }

  function teclaNaBusca(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      mover(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      mover(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      escolher(filtradas[ativa]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      fechar();
    } else if (e.key === 'Tab') {
      fechar(false);
    }
  }

  function teclaNoBotao(e) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      abrir();
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      abrir(e.key);
    }
  }

  const rotulo = selecionada ? selecionada.label : atual || placeholder || '';
  let grupoAnterior = null;

  return (
    <>
      <button
        ref={botao}
        type="button"
        id={id}
        className={`${className} sel-trigger`}
        style={style}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={aberta}
        aria-controls={aberta ? listId : undefined}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        onClick={() => (aberta ? fechar() : abrir())}
        onKeyDown={teclaNoBotao}
      >
        <span className={`sel-value${selecionada || atual ? '' : ' is-placeholder'}`}>{rotulo || ' '}</span>
      </button>
      {required && <input className="sel-required" tabIndex={-1} aria-hidden="true" required value={atual} onChange={() => {}} onFocus={() => botao.current?.focus()} />}
      {aberta &&
        pos &&
        createPortal(
          <div ref={caixa} className="sel-pop" style={{ top: pos.top, bottom: pos.bottom, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }}>
            <div className="sel-search">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                ref={campo}
                type="text"
                value={busca}
                placeholder={searchPlaceholder}
                aria-label={`Buscar${ariaLabel ? ` em ${ariaLabel}` : ''}`}
                aria-controls={listId}
                aria-activedescendant={filtradas[ativa] ? `${listId}-${ativa}` : undefined}
                onChange={(e) => {
                  setBusca(e.target.value);
                  setAtiva(0);
                }}
                onKeyDown={teclaNaBusca}
                autoComplete="off"
              />
            </div>
            <ul ref={lista} id={listId} role="listbox" className="sel-list" aria-label={ariaLabel}>
              {filtradas.length === 0 && <li className="sel-empty">Nada encontrado.</li>}
              {filtradas.map((o, i) => {
                const cabecalho = o.grupo && o.grupo !== grupoAnterior && !o.custom ? o.grupo : null;
                grupoAnterior = o.custom ? grupoAnterior : o.grupo;
                return (
                  <Fragment key={`${o.grupo || ''}:${o.value}:${i}`}>
                    {cabecalho && (
                      <li className="sel-group" role="presentation">
                        {cabecalho}
                      </li>
                    )}
                    <li
                      id={`${listId}-${i}`}
                      data-i={i}
                      role="option"
                      aria-selected={o.value === atual && !o.custom}
                      aria-disabled={o.disabled || undefined}
                      className={`sel-opt${i === ativa ? ' is-active' : ''}${o.value === atual && !o.custom ? ' is-selected' : ''}${o.custom ? ' is-custom' : ''}`}
                      onMouseEnter={() => setAtiva(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => escolher(o)}
                    >
                      {o.label || ' '}
                    </li>
                  </Fragment>
                );
              })}
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
}
