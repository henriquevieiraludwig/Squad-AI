// Rotas dos planos de ação em cascata (Plano Geral e Planos dos Setores). Função da matriz: 'planejamento'.
// Ver: quem tem a função. Pedir proposta à IA: só o dono. Aprovar, recusar e ajustar: rotas de /api/drafts.
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { RascunhoError } from '../../domain/rascunhos.js';
import { draftView } from '../rascunhos.js';
import { planosDaEmpresa, proporPlanoGeral, proporPlanoSetor } from '../planos.js';
import { ocultarDraft, podeVerNumeros } from './planejamento.js';

const ehDono = (u) => u.role === 'owner';
const hp = (fn) =>
  h(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof RascunhoError) return res.status(err.status || 400).json({ error: err.message });
      throw err;
    }
  });
const soDono = (req) => {
  if (!ehDono(req.user)) throw new RascunhoError('Só o dono da empresa pede à IA os planos de ação.', 403);
};
// Números do financeiro só para quem vê o financeiro (mesma regra da Estratégia e do Conselho): rascunho com valores
// fica oculto (ocultarDraft) e o alvo de meta por indicador não sai.
const v = (d, veFin) => (d ? ocultarDraft(draftView(d), veFin) : null);
const semAlvo = (objs, veFin) => (veFin ? objs : objs.map((o) => ({ ...o, metas: o.metas.map((m) => (m.kind === 'indicador' ? { ...m, target: null, alvoOculto: true } : m)) })));

export function registerPlanosRoutes(app) {
  app.get('/api/planos', requireOrg('planejamento'), hp(async (req, res) => {
    const [p, veFin] = await Promise.all([planosDaEmpresa(req.user.orgId), podeVerNumeros(req.user)]);
    res.json({
      geral: { ...p.geral, objetivos: semAlvo(p.geral.objetivos, veFin), aprovado: v(p.geral.aprovado, veFin), aberto: v(p.geral.aberto, veFin) },
      setores: p.setores.map((s) => ({ ...s, objetivos: semAlvo(s.objetivos, veFin), aprovado: v(s.aprovado, veFin), aberto: v(s.aberto, veFin) })),
      avisoOculto: veFin ? null : 'Alvos e valores do financeiro só aparecem para quem tem acesso à área Financeiro.',
      podeDecidir: ehDono(req.user),
    });
  }));

  app.post('/api/planos/geral/gerar', requireOrg('planejamento'), hp(async (req, res) => {
    soDono(req);
    res.status(201).json({ draft: v(await proporPlanoGeral(req.user), await podeVerNumeros(req.user)) });
  }));

  app.post('/api/planos/setores/:area/gerar', requireOrg('planejamento'), hp(async (req, res) => {
    soDono(req);
    res.status(201).json({ draft: v(await proporPlanoSetor(req.user, req.params.area), await podeVerNumeros(req.user)) });
  }));
}
