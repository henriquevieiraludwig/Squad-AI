// PENN informal: o plano da empresa se constrói enquanto ela opera, em 9 capítulos.
// A completude de cada capítulo sobe com os fragmentos que pontuam; o total é a média dos 9.

export const CHAPTERS = 9;

// Faixas de completude por número de fragmentos que pontuam no capítulo.
export function chapterCompleteness(count) {
  if (count >= 10) return 100;
  if (count >= 8) return 80;
  if (count >= 6) return 60;
  if (count >= 3) return 40;
  if (count >= 1) return 20;
  return 0;
}

export function completeness(fragments) {
  const byChapter = Array.from({ length: CHAPTERS }, (_, i) => ({ chapter: i + 1, fragments: 0, scoring: 0, origins: {} }));
  for (const f of fragments) {
    const c = byChapter[Number(f.chapter) - 1];
    if (!c) continue;
    c.fragments += 1;
    if (f.scores !== false) c.scoring += 1;
    if (f.origin) c.origins[f.origin] = (c.origins[f.origin] || 0) + 1;
  }
  const chapters = byChapter.map((c) => ({
    chapter: c.chapter,
    fragments: c.fragments,
    percent: chapterCompleteness(c.scoring),
    mainOrigin: Object.entries(c.origins).sort((a, b) => b[1] - a[1])[0]?.[0] || null,
  }));
  const total = Math.round(chapters.reduce((s, c) => s + c.percent, 0) / CHAPTERS);
  return { total, chapters, missing: chapters.filter((c) => c.percent === 0).length };
}

// Diretrizes permanentes do dono entram no contexto de todos os gestores (RN-09/RN-18: vale na mensagem seguinte).
export function directivesForPrompt(directives) {
  const active = directives.filter((d) => !d.revokedAt);
  if (!active.length) return '';
  return [
    'Diretrizes permanentes do dono (obrigatórias; se um pedido contrariar uma delas, aponte a contradição ao dono e não decida sozinho):',
    ...active.map((d) => `- ${d.text}${d.scope && d.scope !== 'todos' ? ` (vale para: ${d.scope})` : ''}`),
  ].join('\n');
}
