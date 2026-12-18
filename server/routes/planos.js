// Rotas dos planos de ação em cascata (Plano Geral e Planos dos Setores). Função da matriz: 'planejamento'.
// Ver: quem tem a função. Pedir proposta à IA: só o dono. Aprovar, recusar e ajustar: rotas de /api/drafts.
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { RascunhoError } from '../../domain/rascunhos.js';
import { draftView } from '../rascunhos.js';
import { planosDaEmpresa, proporPlanoGeral, proporPlanoSetor } from '../planos.js';
import { db } from '../db.js';
import { ocultarDraft } from './planejamento.js';
import { podeVerNumeros, escopoDe, filtroTarefasSql, areasDosPlanos } from '../escopo.js';
import { pode } from '../../domain/acesso.js';
import { objetivoSemNumeros } from '../../domain/numeros.js';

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
// Números só para quem os vê (podeVerNumeros: a matriz, para todos, inclusive o dono; mesma regra da Estratégia e
// dos conselhos). Só o financeiro sai: rascunho com algo financeiro fica oculto (ocultarDraft); nos objetivos, metas e
// ações, dinheiro vira "•••" e a meta do Financeiro sai sem alvo (objetivoSemNumeros). Percentuais e contagens de
// outras áreas ficam.
const v = (d, veFin) => (d ? ocultarDraft(draftView(d), veFin) : null);
const semNumeros = (objs, veFin) => (veFin ? objs : objs.map(objetivoSemNumeros));

// Ações (tarefas) que a pessoa vê: o mesmo recorte de /api/tasks (no SQL). null = o dono, todas.
async function tarefasVisiveis(orgId, esc) {
  const f = filtroTarefasSql(esc, 2);
  if (!f) return null;
  const rows = await db.all(
    `SELECT t.id FROM tasks t JOIN users r ON r.id = t.responsible_id LEFT JOIN processes p ON p.id = t.process_id AND p.org_id = t.org_id
      WHERE t.org_id = $1 AND (t.objective_id IS NOT NULL OR t.goal_id IS NOT NULL) AND ${f.sql}`,
    [orgId, ...f.params],
  );
  return new Set(rows.map((r) => Number(r.id)));
}
const soVisiveis = (objs, ids) => (ids ? objs.map((o) => ({ ...o, acoes: o.acoes.filter((a) => ids.has(Number(a.id))) })) : objs);

export function registerPlanosRoutes(app) {
  app.get('/api/planos', requireOrg('planejamento'), hp(async (req, res) => {
    const esc = await escopoDe(req.user);
    const [p, veFin, ids] = await Promise.all([planosDaEmpresa(req.user.orgId), podeVerNumeros(req.user, esc), tarefasVisiveis(req.user.orgId, esc)]);
    // Recorte por área: o setor aparece para quem vê os indicadores dele (como na Estratégia); as ações, como em
    // /api/tasks; os rascunhos do setor, para quem age nele (areasDosPlanos). O dono vê tudo.
    const areas = areasDosPlanos(esc);
    const veRascunho = (area) => !areas || areas.includes(area);
    const objs = (lista) => semNumeros(soVisiveis(lista, ids), veFin);
    res.json({
      geral: { ...p.geral, objetivos: objs(p.geral.objetivos), aprovado: v(p.geral.aprovado, veFin), aberto: v(p.geral.aberto, veFin) },
      setores: p.setores
        .filter((s) => pode(esc, s.id, 'indicadores'))
        .map((s) => ({ ...s, objetivos: objs(s.objetivos), aprovado: veRascunho(s.id) ? v(s.aprovado, veFin) : null, aberto: veRascunho(s.id) ? v(s.aberto, veFin) : null })),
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
