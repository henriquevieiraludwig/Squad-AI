// Gestor Comercial IA, fase 5.3: painel de métricas (funil, conversas, agente, custo por conversa) e exportação CSV.
// Quem vê o módulo vê o painel; custo e exportação (dados pessoais dos leads) só para quem configura o Comercial.
// Toda exportação fica na auditoria.
import { requireOrg, can } from '../auth.js';
import { requireArea } from '../escopo.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { metricasComercial, exportarComercial, canalDoFiltro } from '../comercial/metricas.js';
import { periodoDoPainel } from '../../domain/metricasComercial.js';
import { consumoComercial, exportarContato, anonimizarContato } from '../comercial/privacidade.js';

const idDe = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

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

  // Fase 5.4: consumo do mês contra os limites do plano (definidos pela EC11).
  app.get('/api/comercial/consumo', requireOrg('leads_configurar'), naArea, h(async (req, res) => {
    res.json(await consumoComercial(req.user.orgId));
  }));

  // Dados de um contato (pedido de acesso ou portabilidade do titular). Fica na auditoria, sem o conteúdo.
  app.get('/api/comercial/contatos/:id/exportar', requireOrg('leads_configurar'), naArea, h(async (req, res) => {
    const id = idDe(req.params.id);
    const r = id && (await exportarContato(req.user.orgId, id));
    if (!r) return res.status(404).json({ error: 'Contato não encontrado.' });
    await audit({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, action: 'comercial.contato_exportado', entity: 'com_contato', entityId: id, after: { conversas: r.conversas.length } });
    res.setHeader('Content-Disposition', `attachment; filename="contato-${id}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    res.json(r);
  }));

  // Exclusão por contato (pedido do titular): anonimiza nome, endereço, qualificação e o conteúdo das mensagens, notas
  // e registros do agente. Não tem volta: exige confirmação explícita.
  app.post('/api/comercial/contatos/:id/anonimizar', requireOrg('leads_configurar'), naArea, h(async (req, res) => {
    const id = idDe(req.params.id);
    if (req.body?.confirmar !== true) return res.status(400).json({ error: 'A exclusão não tem volta. Confirme para continuar.' });
    const motivo = String(req.body?.motivo || 'pedido do titular').replace(/\s+/g, ' ').trim().slice(0, 200) || 'pedido do titular';
    const r = id && (await anonimizarContato(req.user.orgId, id, { ator: req.user.id, motivo }));
    if (!r) return res.status(404).json({ error: 'Contato não encontrado.' });
    res.json({ ok: true, jaEstava: Boolean(r.ja), conversas: r.conversas ?? 0, mensagens: r.mensagens ?? 0 });
  }));
}
