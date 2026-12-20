// Logo enviada pela empresa (a mesma nos dois temas; no escuro ganha um fundo claro pelo CSS) ou, na EC11 sem logo
// própria, a marca padrão: "EC11" em preto no tema claro e em branco no escuro.
export function logoDoPortal(user) {
  if (user.orgLogoEm) {
    const src = `/api/org/logo?v=${user.orgLogoEm}`;
    return { claro: src, escuro: src, propria: true };
  }
  if (user.isStudio) return { claro: '/marca/ec11.png', escuro: '/marca/ec11-escuro.png', propria: false };
  return null;
}
