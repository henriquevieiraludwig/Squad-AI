// Barreira de números (RN-01): antes de sair, a resposta é conferida. Todo valor em reais, percentual
// ou número a partir de 1.000 (fora anos) precisa ter aparecido numa fonte desta conversa (resultado de ferramenta,
// documento, mensagem da pessoa). Se não apareceu, a resposta é barrada e refeita.

const round2 = (n) => Math.round(n * 100) / 100;

// Valores candidatos de um texto numérico: aceita formato brasileiro e o de JSON.
function leituras(raw) {
  const s = raw.replace(/\s/g, '');
  const out = new Set();
  const br = s.replace(/\./g, '').replace(',', '.');
  if (/^-?\d+(\.\d+)?$/.test(br)) out.add(round2(Number(br)));
  if (/^-?\d+(\.\d+)?$/.test(s)) out.add(round2(Number(s)));
  const en = s.replace(/,/g, '');
  if (/^-?\d+(\.\d+)?$/.test(en)) out.add(round2(Number(en)));
  return [...out];
}

const NUM = /(R\$\s*)?-?\d+(?:[.,]\d+)*(\s*%)?/g;

// Números que a barreira confere numa resposta: reais, percentuais e valores a partir de 1.000.
export function numerosConferidos(texto) {
  const out = [];
  for (const m of String(texto || '').matchAll(NUM)) {
    const raw = m[0];
    const dinheiro = Boolean(m[1]);
    const pct = Boolean(m[2]);
    const corpo = raw.replace(/R\$|%/g, '').trim();
    // Datas (05/11/2026) e horas não entram: o regex não junta "/" nem ":".
    const vals = leituras(corpo);
    if (!vals.length) continue;
    const v = vals[0];
    // Ano solto (1900 a 2100, sem separador) não é valor.
    const ano = !dinheiro && !pct && /^\d{4}$/.test(corpo) && v >= 1900 && v <= 2100;
    if (ano) continue;
    if (dinheiro || pct || Math.abs(v) >= 1000) out.push({ texto: raw.trim(), valores: vals });
  }
  return out;
}

// Todos os valores numéricos que aparecem nas fontes.
export function valoresDasFontes(fontes) {
  const set = new Set();
  for (const f of fontes) {
    for (const m of String(f || '').matchAll(/-?\d+(?:[.,]\d+)*/g)) for (const v of leituras(m[0])) set.add(v);
  }
  return set;
}

// Devolve os números da resposta que não vieram de nenhuma fonte.
export function numerosSemOrigem(resposta, fontes) {
  const conhecidos = valoresDasFontes(fontes);
  return numerosConferidos(resposta).filter((n) => !n.valores.some((v) => conhecidos.has(v) || conhecidos.has(-v)));
}
