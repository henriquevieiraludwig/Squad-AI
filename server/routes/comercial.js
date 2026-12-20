// Gestor Comercial IA (fase 1): contatos, leads, consentimento e uso, sempre dentro de comOrg (isolamento no banco).
// A empresa vem só da sessão (req.user.orgId). Papéis do módulo pela matriz da EC11 (shared/permissoes.js):
// leitor = leads_ver, operador = atender, administrador = leads_configurar; o dono tem tudo.
import { db } from '../db.js';
import { requireOrg, can } from '../auth.js';
import { h } from './org.js';
import { audit } from '../audit.js';
import { comOrg } from '../comercial/banco.js';
import { CANAIS, ETAPA_IDS, normalizarEndereco, mascararEndereco, limparNome } from '../../shared/comercial.js';

const veModulo = (u) => can(u, 'leads_ver') || can(u, 'atender') || can(u, 'leads_configurar');
function exigeVer(req, res, next) {
  if (!veModulo(req.user)) return res.status(403).json({ error: 'Seu perfil não tem acesso ao Comercial IA. Fale com o administrador da empresa.' });
  next();
}

const idDe = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : null;
};
const ator = (req) => ({ orgId: req.user.orgId, actorType: 'pessoa', actorId: req.user.id });

// Uso por empresa (dentro da transação do módulo).
export async function registrarUso(t, orgId, tipo, { quantidade = 1, custoMicros = 0, referencia = '' } = {}) {
  await t.run('INSERT INTO com_usage_events (org_id, tipo, quantidade, custo_micros, referencia) VALUES ($1, $2, $3, $4, $5)', [orgId, tipo, quantidade, custoMicros, String(referencia).slice(0, 120)]);
}

async function contatoCompleto(t, id) {
  const contato = await t.get('SELECT * FROM com_contatos WHERE id = $1', [id]);
  if (!contato) return null;
  const leads = await t.all('SELECT * FROM com_leads WHERE contato_id = $1 ORDER BY id DESC', [id]);
  const consentimentos = await t.all('SELECT tipo, origem, criado_em FROM com_consentimentos WHERE contato_id = $1 ORDER BY id', [id]);
  return { ...contato, leads, consentimentos };
}

export function registerComercialRoutes(app) {
  app.get('/api/comercial/contatos', requireOrg(null), exigeVer, h(async (req, res) => {
    const busca = String(req.query.busca || '').slice(0, 80);
    const etapa = ETAPA_IDS.includes(req.query.etapa) ? req.query.etapa : null;
    const like = `%${busca.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await comOrg(req.user.orgId, (t) =>
      t.all(
        `SELECT c.id, c.canal, c.endereco, c.nome, c.opt_out_em, c.criado_em,
                l.id AS lead_id, l.etapa, l.responsavel_id
           FROM com_contatos c
           LEFT JOIN LATERAL (SELECT id, etapa, responsavel_id FROM com_leads WHERE contato_id = c.id ORDER BY id DESC LIMIT 1) l ON true
          WHERE ($1 = '%%' OR c.nome ILIKE $1 OR c.endereco ILIKE $1)
            AND ($2::text IS NULL OR l.etapa = $2)
          ORDER BY c.id DESC LIMIT 200`,
        [like, etapa],
      ),
    );
    res.json({ contatos: rows });
  }));

  app.get('/api/comercial/contatos/:id', requireOrg(null), exigeVer, h(async (req, res) => {
    const id = idDe(req.params.id);
    const c = id && (await comOrg(req.user.orgId, (t) => contatoCompleto(t, id)));
    if (!c) return res.status(404).json({ error: 'Contato não encontrado.' });
    res.json({ contato: c });
  }));

  app.post('/api/comercial/contatos', requireOrg('atender'), h(async (req, res) => {
    const b = req.body || {};
    const canal = CANAIS.includes(b.canal) ? b.canal : null;
    const endereco = canal && normalizarEndereco(canal, b.endereco);
    if (!endereco) return res.status(400).json({ error: 'Informe o canal (whatsapp ou email) e um telefone com DDI ou e-mail válido.' });
    const nome = limparNome(b.nome);
    const origemOptIn = b.optIn ? limparNome(b.optIn.origem || '') : '';
    if (b.optIn && !origemOptIn) return res.status(400).json({ error: 'Diga de onde veio a autorização de contato (por exemplo: formulário do site).' });
    const orgId = req.user.orgId;
    const out = await comOrg(orgId, async (t) => {
      const existe = await t.get('SELECT id FROM com_contatos WHERE canal = $1 AND endereco = $2', [canal, endereco]);
      if (existe) return { conflito: existe.id };
      const c = await t.get(
        'INSERT INTO com_contatos (org_id, canal, endereco, nome, opt_in_em) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [orgId, canal, endereco, nome, origemOptIn ? new Date() : null],
      );
      const l = await t.get("INSERT INTO com_leads (org_id, contato_id, origem) VALUES ($1, $2, 'cadastro manual') RETURNING id", [orgId, c.id]);
      if (origemOptIn) await t.run("INSERT INTO com_consentimentos (org_id, contato_id, tipo, origem, ator_id) VALUES ($1, $2, 'opt_in', $3, $4)", [orgId, c.id, origemOptIn, req.user.id]);
      await registrarUso(t, orgId, 'contato_criado', { referencia: `contato:${c.id}` });
      return { id: c.id, leadId: l.id };
    });
    if (out.conflito) return res.status(409).json({ error: 'Este contato já está cadastrado.', id: out.conflito });
    await audit({ ...ator(req), action: 'comercial.contato_criado', entity: 'com_contato', entityId: out.id, after: { canal, endereco: mascararEndereco(canal, endereco), leadId: out.leadId, optIn: Boolean(origemOptIn) } });
    res.status(201).json(out);
  }));

  app.patch('/api/comercial/leads/:id', requireOrg('atender'), h(async (req, res) => {
    const id = idDe(req.params.id);
    const b = req.body || {};
    const mudar = {};
    if (b.etapa !== undefined) {
      if (!ETAPA_IDS.includes(b.etapa)) return res.status(400).json({ error: 'Etapa desconhecida.' });
      mudar.etapa = b.etapa;
    }
    if (b.responsavelId !== undefined) {
      const rid = b.responsavelId === null ? null : idDe(b.responsavelId);
      // A pessoa responsável precisa ser da mesma empresa (a tabela users fica fora do papel do módulo).
      if (b.responsavelId !== null && !(rid && (await db.get('SELECT 1 FROM users WHERE id = $1 AND org_id = $2', [rid, req.user.orgId])))) {
        return res.status(400).json({ error: 'Responsável não encontrado nesta empresa.' });
      }
      mudar.responsavel_id = rid;
    }
    if (!Object.keys(mudar).length) return res.status(400).json({ error: 'Nada para alterar.' });
    const r = id && (await comOrg(req.user.orgId, async (t) => {
      const antes = await t.get('SELECT etapa, responsavel_id FROM com_leads WHERE id = $1', [id]);
      if (!antes) return null;
      const sets = Object.keys(mudar).map((k, i) => `${k} = $${i + 2}`).join(', ');
      await t.run(`UPDATE com_leads SET ${sets}, atualizado_em = now() WHERE id = $1`, [id, ...Object.values(mudar)]);
      return { antes };
    }));
    if (!r) return res.status(404).json({ error: 'Lead não encontrado.' });
    await audit({ ...ator(req), action: 'comercial.lead_atualizado', entity: 'com_lead', entityId: id, before: r.antes, after: mudar });
    res.json({ ok: true });
  }));

  // Opt-out: a partir daqui nenhum envio sai para este contato (a checagem de envio entra na fase 2).
  app.post('/api/comercial/contatos/:id/opt-out', requireOrg('atender'), h(async (req, res) => {
    const id = idDe(req.params.id);
    const origem = limparNome(req.body?.origem || 'registrado pela equipe');
    const orgId = req.user.orgId;
    const r = id && (await comOrg(orgId, async (t) => {
      const c = await t.get('SELECT id, opt_out_em FROM com_contatos WHERE id = $1', [id]);
      if (!c) return null;
      if (!c.opt_out_em) {
        await t.run('UPDATE com_contatos SET opt_out_em = now(), atualizado_em = now() WHERE id = $1', [id]);
        await t.run("INSERT INTO com_consentimentos (org_id, contato_id, tipo, origem, ator_id) VALUES ($1, $2, 'opt_out', $3, $4)", [orgId, id, origem, req.user.id]);
      }
      return { ja: Boolean(c.opt_out_em) };
    }));
    if (!r) return res.status(404).json({ error: 'Contato não encontrado.' });
    if (!r.ja) await audit({ ...ator(req), action: 'comercial.opt_out', entity: 'com_contato', entityId: id, after: { origem } });
    res.json({ ok: true, jaEstava: r.ja });
  }));

  // Uso do mês por tipo de evento (administrador do módulo).
  app.get('/api/comercial/uso', requireOrg('leads_configurar'), h(async (req, res) => {
    const mes = /^\d{4}-\d{2}$/.test(req.query.mes || '') ? req.query.mes : new Date().toISOString().slice(0, 7);
    const linhas = await comOrg(req.user.orgId, (t) =>
      t.all(
        `SELECT tipo, SUM(quantidade)::int AS quantidade, SUM(custo_micros)::bigint AS custo_micros
           FROM com_usage_events
          WHERE criado_em >= to_date($1, 'YYYY-MM') AND criado_em < (to_date($1, 'YYYY-MM') + interval '1 month')
          GROUP BY tipo ORDER BY tipo`,
        [mes],
      ),
    );
    res.json({ mes, uso: linhas.map((l) => ({ ...l, custo_micros: Number(l.custo_micros) })) });
  }));
}

