// Habilidades (arquitetura dos três andares): um processo é a habilidade de um gestor.
// Ciclo de vida: rascunho → em_curadoria → aprovada → aposentada.
// - O gestor pode PROPOR uma habilidade (com prova de que funcionou); ela nasce em curadoria e não é usada.
// - Só uma pessoa aprova; quem propôs não aprova (quem executa não valida, RN-05).
// - Só habilidade aprovada e ativa entra no conhecimento dos gestores.
// - Mudar uma habilidade aprovada gera nova versão.

export class HabilidadeError extends Error {}

export const ESTADOS_HABILIDADE = {
  rascunho: { label: 'Rascunho' },
  em_curadoria: { label: 'Em curadoria' },
  aprovada: { label: 'Aprovada' },
  aposentada: { label: 'Aposentada' },
};

const texto = (v, max) => String(v ?? '').trim().slice(0, max);
export const PROVA_MIN = 20;

// Proposta de um gestor: nome, etapas e a prova (onde e como funcionou). Sem prova, não entra na curadoria.
export function proposta({ titulo, gatilho, etapas, regras, prova }) {
  const p = {
    title: texto(titulo, 160),
    trigger: texto(gatilho, 400),
    steps: (Array.isArray(etapas) ? etapas : String(etapas || '').split('\n')).map((s) => texto(s, 1000)).filter(Boolean).slice(0, 40),
    rules: texto(regras, 2000),
    proof: texto(prova, 2000),
  };
  const falta = [];
  if (!p.title) falta.push('nome');
  if (!p.steps.length) falta.push('etapas');
  if (p.proof.length < PROVA_MIN) falta.push('prova (onde e como funcionou, com o resultado)');
  if (falta.length) throw new HabilidadeError(`A habilidade não foi proposta. Falta: ${falta.join(', ')}.`);
  return { ...p, status: 'em_curadoria' };
}

// Decisão da curadoria. "quem" é a pessoa que decide; "proposta" traz quem propôs (pessoa ou gestor).
export function decidir(h, { decisao, nota, quem }) {
  if (h.status !== 'em_curadoria') throw new HabilidadeError('Só uma habilidade em curadoria recebe decisão.');
  if (!quem?.userId) throw new HabilidadeError('Só uma pessoa decide a curadoria.');
  if (h.submittedBy && h.submittedBy === quem.userId) throw new HabilidadeError('Quem propôs a habilidade não pode aprová-la.');
  if (decisao === 'aprovar') {
    if (!h.proof || h.proof.length < PROVA_MIN) throw new HabilidadeError('Sem prova registrada, a habilidade não pode ser aprovada.');
    return { status: 'aprovada', active: true, approvedBy: quem.userId };
  }
  if (decisao === 'devolver') {
    const n = texto(nota, 500);
    if (!n) throw new HabilidadeError('Diga o que falta para devolver a habilidade.');
    return { status: 'rascunho', active: false, note: n };
  }
  throw new HabilidadeError('Decisão inválida: use aprovar ou devolver.');
}

// Enviar um rascunho (devolvido ou escrito por uma pessoa) para a curadoria.
export function enviar(h, { quem }) {
  if (h.status !== 'rascunho') throw new HabilidadeError('Só um rascunho vai para a curadoria.');
  if (!h.steps?.length) throw new HabilidadeError('Escreva as etapas antes de enviar.');
  if (!h.proof || h.proof.length < PROVA_MIN) throw new HabilidadeError('Registre a prova (onde e como funcionou) antes de enviar.');
  return { status: 'em_curadoria', submittedBy: quem?.userId || null };
}

// Edição: o conteúdo de uma habilidade aprovada mudou → nova versão.
export function novaVersao(antes, depois) {
  const mudou = ['title', 'trigger', 'rules'].some((k) => (antes[k] || '') !== (depois[k] || '')) || JSON.stringify(antes.steps || []) !== JSON.stringify(depois.steps || []);
  return mudou && antes.status === 'aprovada' ? (antes.version || 1) + 1 : antes.version || 1;
}

export function aposentar(h) {
  if (h.status === 'aposentada') throw new HabilidadeError('Esta habilidade já está aposentada.');
  return { status: 'aposentada', active: false };
}
