// Modelos do Claude que a plataforma usa. Por enquanto só Haiku e Sonnet (sem Opus), com o Haiku na maior parte:
// conversas dos gestores, Comercial IA, planejamento e conselhos. O Sonnet fica para a análise que pede mais
// raciocínio e roda poucas vezes por empresa: o diagnóstico PENN, capítulo a capítulo.
// Variável de ambiente pode trocar o modelo de um uso, mas só por outro Haiku ou Sonnet; qualquer outro valor é
// ignorado e volta ao padrão.
export const HAIKU = 'claude-haiku-5-5';
export const SONNET = 'claude-sonnet-5-6';

export function modeloPermitido(valor, padrao) {
  const id = String(valor || '').trim();
  return /^claude-(haiku|sonnet)-[0-9a-z-]+$/.test(id) ? id : padrao;
}

// Uso do dia a dia (gestores, Comercial, planejamento, conselhos).
export const modeloPadrao = () => modeloPermitido(process.env.AGENT_MODEL, HAIKU);
// Análise mais pesada (diagnóstico PENN).
export const modeloAnalise = () => modeloPermitido(process.env.MODELO_ANALISE, SONNET);

// O Haiku não tem troca automática de modelo quando recusa um pedido; o Sonnet tem.
export const temFallback = (modelo) => /^claude-sonnet-/.test(modelo);
