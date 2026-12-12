// Tema da aplicação: claro (padrão), escuro ou igual ao sistema. A escolha fica no navegador da pessoa.
// Só a aplicação (/app) muda de tema; o site e as telas de entrada continuam claros.
import { useEffect, useState } from 'react';

const CHAVE = 'penn.tema';
export const TEMAS = [
  { id: 'claro', label: 'Claro' },
  { id: 'escuro', label: 'Escuro' },
  { id: 'sistema', label: 'Igual ao sistema' },
];

export function lerTema() {
  try {
    const t = localStorage.getItem(CHAVE);
    return TEMAS.some((x) => x.id === t) ? t : 'claro';
  } catch {
    return 'claro';
  }
}

const sistemaEscuro = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;
export const resolver = (t) => (t === 'escuro' || (t === 'sistema' && sistemaEscuro()) ? 'dark' : 'light');

function aplicar(t) {
  const el = document.documentElement;
  if (resolver(t) === 'dark') el.dataset.theme = 'dark';
  else delete el.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolver(t) === 'dark' ? '#0d1015' : '#FAFAF8');
}

// Hook da aplicação: aplica o tema enquanto a tela está aberta e devolve a escolha e como mudar.
export function useTema() {
  const [tema, setTemaBruto] = useState(lerTema);
  useEffect(() => {
    aplicar(tema);
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const mudou = () => aplicar(tema);
    if (tema === 'sistema') mq?.addEventListener?.('change', mudou);
    return () => mq?.removeEventListener?.('change', mudou);
  }, [tema]);
  useEffect(
    () => () => {
      delete document.documentElement.dataset.theme;
    },
    [],
  );
  useEffect(() => {
    // Outra aba mudou o tema.
    const ouvir = (e) => e.key === CHAVE && setTemaBruto(lerTema());
    window.addEventListener('storage', ouvir);
    return () => window.removeEventListener('storage', ouvir);
  }, []);
  const setTema = (t) => {
    try {
      localStorage.setItem(CHAVE, t);
    } catch {
      /* sem armazenamento: vale só nesta aba */
    }
    setTemaBruto(t);
    window.dispatchEvent(new CustomEvent('penn-tema', { detail: t }));
  };
  useEffect(() => {
    const ouvir = (e) => setTemaBruto(e.detail);
    window.addEventListener('penn-tema', ouvir);
    return () => window.removeEventListener('penn-tema', ouvir);
  }, []);
  return { tema, setTema, escuro: resolver(tema) === 'dark' };
}
