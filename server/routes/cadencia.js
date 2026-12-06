// Horário comercial da empresa (T-407). Leitura para todos; mudança só para quem configura.
import { db, json } from '../db.js';
import { requireOrg } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { horarioDaEmpresa } from '../cadencia.js';
import { CadenciaError, validarHorario, descreverHorario, HORARIO_PADRAO, DIAS } from '../../domain/cadencia.js';

const view = (x) => ({ hours: x.cadastrado || HORARIO_PADRAO, padrao: !x.cadastrado, efetivo: x.dias, fechadosPorDiretriz: x.fechadosPorDiretriz.map((d) => DIAS[d]), descricao: descreverHorario(x) });

export function registerCadenciaRoutes(app) {
  app.get('/api/business-hours', requireOrg(), h(async (req, res) => {
    res.json(view(await horarioDaEmpresa(req.user.orgId)));
  }));

  app.put('/api/business-hours', requireOrg('diretrizes'), h(async (req, res) => {
    let hours;
    try {
      hours = validarHorario(req.body?.hours);
    } catch (err) {
      if (err instanceof CadenciaError) return res.status(400).json({ error: err.message });
      throw err;
    }
    const before = await db.get('SELECT business_hours FROM organizations WHERE id = $1', [req.user.orgId]);
    await db.run('UPDATE organizations SET business_hours = $2 WHERE id = $1', [req.user.orgId, json(hours)]);
    await audit({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id, actorLabel: req.user.name, action: 'mudou o horário comercial', entity: 'empresa', entityId: req.user.orgId, before: before?.business_hours || null, after: hours });
    res.json(view(await horarioDaEmpresa(req.user.orgId)));
  }));
}
