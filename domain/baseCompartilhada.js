// Base compartilhada da EC11 (arquitetura v2): Constituição, Banco de Críticas e Biblioteca.
// Só leitura para os clientes e para os agentes; entra em uso só depois da curadoria humana.
// Quem escreveu uma entrada não a aprova (quem executa não valida, RN-05). Sem dependência de server/.

export class BaseError extends Error {}

export const TIPOS_BASE = {
  constituicao: { id: 'constituicao', label: 'Constituição', texto: 'Princípios e regras do método EC11 que valem para toda empresa.' },
  criticas: { id: 'criticas', label: 'Banco de Críticas', texto: 'Erros recorrentes que a EC11 já viu e como evitar.' },
  biblioteca: { id: 'biblioteca', label: 'Biblioteca', texto: 'Referências, modelos e explicações de método.' },
};

const texto = (v, max) => String(v ?? '').trim().slice(0, max);
export const MAX_CONTEUDO = 20000;

export function novaEntrada(b) {
  const e = { kind: b.kind, title: texto(b.title, 160), content: texto(b.content, MAX_CONTEUDO) };
  if (!TIPOS_BASE[e.kind]) throw new BaseError('Escolha o tipo: Constituição, Banco de Críticas ou Biblioteca.');
  if (!e.title) throw new BaseError('Dê um título.');
  if (e.content.length < 20) throw new BaseError('Escreva o conteúdo (pelo menos uma frase completa).');
  return e;
}

// Editar uma entrada aprovada volta ela para rascunho (nova versão precisa de nova curadoria).
export function editar(atual, b) {
  if (atual.status === 'aposentada') throw new BaseError('Entrada aposentada não muda.');
  const e = novaEntrada({ ...b, kind: atual.kind });
  return { ...e, status: 'rascunho', version: atual.status === 'aprovada' ? atual.version + 1 : atual.version };
}

export function aprovar(atual, { userId }) {
  if (atual.status !== 'rascunho') throw new BaseError('Só um rascunho pode ser aprovado.');
  if (!userId) throw new BaseError('Só uma pessoa aprova.');
  if (atual.createdBy && atual.createdBy === userId) throw new BaseError('Quem escreveu não aprova a própria entrada: peça a outra pessoa da EC11.');
  return { status: 'aprovada', approvedBy: userId };
}

export function aposentar(atual) {
  if (atual.status === 'aposentada') throw new BaseError('Já está aposentada.');
  return { status: 'aposentada' };
}

// Busca simples nas entradas aprovadas (sem modelo): todas as palavras com mais de 2 letras contam.
const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
export function buscar(entradas, consulta, { max = 5 } = {}) {
  const termos = norm(consulta).split(/\W+/).filter((t) => t.length > 2);
  if (!termos.length) return entradas.slice(0, max);
  return entradas
    .map((e) => {
      const alvo = norm(`${e.title} ${e.title} ${e.content}`);
      return { e, n: termos.reduce((s, t) => s + (alvo.includes(t) ? 1 : 0), 0) };
    })
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, max)
    .map((x) => x.e);
}
