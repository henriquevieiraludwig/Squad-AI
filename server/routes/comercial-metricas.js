// Gestor Comercial IA, fase 5.3: painel de métricas (funil, conversas, agente, custo por conversa) e exportação CSV.
// Quem vê o módulo vê o painel; custo e exportação (dados pessoais dos leads) só para quem configura o Comercial.
// Toda exportação fica na auditoria.
import { requireOrg, can } from '../auth.js';
import { requireArea } from '../escopo.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { metricasComercial, exportarComercial, canalDoFiltro } from '../comercial/metricas.js';
import { periodoDoPainel } from '../../domain/metricasComercial.js';

const naArea = requireArea('comercial', 'registros');
const veModulo = (u) => can(u, 'leads_ver') || can(u, 'atender') || can(u, 'leads_configurar');
const exigeVer = (req, res, next) => (veModulo(req.user) ? next() : res.status(403).json({ error: 'Seu perfil não tem acesso ao Comercial IA. Fale com o administrador da empresa.' }));

export function registerComercialMetricasRoutes(app) {
  app.get('/api/comercial/metricas', requireOrg(null), exigeVer, naArea, h(async (req, res) => {
    const p = periodoDoPainel({ de: req.query.de, ate: req.query.ate });
    if (p.erro) return res.status(400).json({ error: p.erro });
    const comCusto = can(req.user, 'leads_configurar');
    const m = await metricasComercial(req.user.orgId, p, { canal: canalDoFiltro(req.query.canal), comCusto });
    res.json({ ...m, podeExportar: comCusto });
  }));

  app.get('/api/comercial/exportar', requireOrg('leads_configurar'), naArea, h(async (req, res) => {
    const tipo = req.query.tipo === 'conversas' ? 'conversas' : req.query.tipo === 'leads' ? 'leads' : null;
    if (!tipo) return res.status(400).json({ error: 'Escolha o que exportar: leads ou conversas.' });
    const p = periodoDoPainel({ de: req.query.de, ate: req.query.ate });
    if (p.erro) return res.status(400).json({ error: p.erro });
    const canal = canalDoFiltro(req.query.canal);
    const r = await exportarComercial(req.user.orgId, tipo, p, { canal });
    await audit({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, action: 'comercial.exportacao', entity: 'com_exportacao', after: { tipo, de: p.de, ate: p.ate, canal: canal || 'todos', linhas: r.linhas } });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${r.nome}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(r.conteudo);
  }));
}
