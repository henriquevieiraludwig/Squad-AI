// Gestor Comercial IA, fase 4: configuração do agente (o assistente da tela preenche as variáveis do prompt).
// A empresa vê e edita só as próprias variáveis; o prompt de sistema é da EC11 e não é exibido ao cliente.
import { db } from '../db.js';
import { requireOrg, can } from '../auth.js';
import { requireArea } from '../escopo.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { comOrg, configDe } from '../comercial/banco.js';
import { promptAgente } from '../comercial/prompts.js';
import { limparConfigAgente, configAgenteDe, faltandoConfig, camposPermitidos, horarioTexto, ConfigAgenteError, DIAS, FUSOS, MAX_PERGUNTAS } from '../../domain/agenteComercial.js';

const naArea = requireArea('comercial', 'registros');
const veModulo = (u) => can(u, 'leads_ver') || can(u, 'atender') || can(u, 'leads_configurar');
const exigeVer = (req, res, next) => (veModulo(req.user) ? next() : res.status(403).json({ error: 'Seu perfil não tem acesso ao Comercial IA. Fale com o administrador da empresa.' }));

const publica = (c, modo, modelos = []) => ({
  config: c,
  faltando: faltandoConfig(c),
  camposPermitidos: camposPermitidos(c),
  horarioTexto: horarioTexto(c.horario),
  modo,
  prompt: { versao: promptAgente().versao },
  opcoes: { dias: DIAS, fusos: FUSOS, maxPerguntas: MAX_PERGUNTAS, modelos: (modelos || []).map((m) => ({ nome: m.nome, variaveis: m.variaveis, status: m.status || null })) },
});

export function registerComercialAgenteRoutes(app) {
  app.get('/api/comercial/agente', requireOrg(null), exigeVer, naArea, h(async (req, res) => {
    const orgId = req.user.orgId;
    const cfg = await comOrg(orgId, (t) => configDe(t, orgId));
    const equipe = await db.all('SELECT id, name FROM users WHERE org_id = $1 AND anonymized_at IS NULL ORDER BY name', [orgId]);
    res.json({ ...publica(configAgenteDe(cfg.agente), cfg.modo, cfg.templates), equipe: equipe.map((u) => ({ id: u.id, nome: u.name })), podeEditar: can(req.user, 'leads_configurar') });
  }));

  app.put('/api/comercial/agente', requireOrg('leads_configurar'), naArea, h(async (req, res) => {
    const orgId = req.user.orgId;
    let nova;
    try {
      nova = limparConfigAgente(req.body || {});
    } catch (err) {
      if (err instanceof ConfigAgenteError) return res.status(400).json({ error: err.message });
      throw err;
    }
    // Quem recebe o aviso de handoff: só pessoas desta empresa.
    if (nova.handoffNotificar.length) {
      const ok = await db.all('SELECT id FROM users WHERE org_id = $1 AND id = ANY($2::int[]) AND anonymized_at IS NULL', [orgId, nova.handoffNotificar]);
      if (ok.length !== nova.handoffNotificar.length) return res.status(400).json({ error: 'Quem recebe o aviso de handoff precisa ser da equipe desta empresa.' });
    }
    const r = await comOrg(orgId, async (t) => {
      const antes = await configDe(t, orgId);
      // Com o agente respondendo, a configuração não pode ficar incompleta.
      if (antes.modo !== 'sombra' && faltandoConfig(nova).length) return { incompleta: faltandoConfig(nova) };
      // Modelo do follow-up: precisa estar cadastrado na empresa (a aprovação da Meta é conferida de novo no envio).
      const semModelo = nova.followup.passos.find((p) => p.template && !(antes.templates || []).some((m) => m.nome === p.template));
      if (semModelo) return { erro: `Follow-up: o modelo "${semModelo.template}" não está cadastrado nos modelos do WhatsApp desta empresa.` };
      await t.run('UPDATE com_config SET agente = $2, atualizado_em = now() WHERE org_id = $1', [orgId, JSON.stringify(nova)]);
      return { antes: configAgenteDe(antes.agente), modo: antes.modo, modelos: antes.templates };
    });
    if (r.erro) return res.status(400).json({ error: r.erro });
    if (r.incompleta) return res.status(400).json({ error: `Com o agente respondendo, a configuração precisa estar completa. Falta: ${r.incompleta.join(', ')}. Para editar à vontade, volte ao modo sombra.` });
    await audit({ orgId, actorType: 'pessoa', actorId: req.user.id, action: 'comercial.agente_configurado', entity: 'com_config', entityId: orgId, before: r.antes, after: nova });
    res.json(publica(nova, r.modo, r.modelos));
  }));
}
