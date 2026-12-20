// Ambiente de teste: plataforma completa com PGlite em memória, Claude falso e Telegram falso.
import http from 'node:http';

// Servidor falso que imita a API do Claude e a do Telegram.
export function startFakes() {
  const claude = { requests: [], queue: [] };
  const telegram = { sent: [] };
  // WhatsApp falso (Cloud API): use apiBase = `${url}/wa` nas credenciais. falhar > 0 faz os próximos envios darem erro.
  const whatsapp = { sent: [], falhar: 0 };
  // Microsoft Graph falso (MS_GRAPH_URL = `${url}/graph`): caixa de entrada, respostas e envios.
  const graph = { inbox: [], replies: [], sent: [], conta: 'vendas@empresa.test', eventos: [], criados: [], falharAgenda: 0 };
  // Google Agenda falso (GOOGLE_CALENDAR_URL = `${url}/gcal`): eventos ocupados e eventos criados.
  const gcal = { eventos: [], criados: [], consultas: 0 };
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const data = body ? JSON.parse(body) : {};
      res.setHeader('content-type', 'application/json');
      if (req.url.startsWith('/v1/messages')) {
        claude.requests.push(data);
        // Como a API real: mensagem de sistema só depois de uma do usuário (erro 400 em produção).
        const ruim = (data.messages || []).findIndex((m, i) => m.role === 'system' && data.messages[i - 1]?.role !== 'user');
        if (ruim >= 0) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: `messages.${ruim}: role 'system' must follow a 'user' message` } }));
        }
        // Item da fila pode ser uma função do pedido (a resposta depende do que as ferramentas devolveram).
        let next = claude.queue.shift() || { content: [{ type: 'text', text: 'Resposta do agente.' }], stop_reason: 'end_turn' };
        if (typeof next === 'function') next = next(data);
        // Item da fila com erro: a API recusa (400, sem nova tentativa do SDK). Com atraso: demora para responder.
        if (next.erro) {
          res.statusCode = next.erro;
          return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'falha simulada' } }));
        }
        const enviar = () => res.end(
          JSON.stringify({
            id: `msg_${claude.requests.length}`,
            type: 'message',
            role: 'assistant',
            model: data.model,
            content: next.content,
            stop_reason: next.stop_reason,
            stop_sequence: null,
            usage: next.usage || { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          }),
        );
        if (next.atraso) return setTimeout(enviar, next.atraso);
        return enviar();
      }
      if (req.url.startsWith('/graph/')) {
        const path = req.url.slice(6).split('?')[0];
        if (path === '/me/mailFolders/inbox/messages') return res.end(JSON.stringify({ value: graph.inbox }));
        if (path === '/me/calendarView') {
          if (graph.falharAgenda > 0) {
            graph.falharAgenda -= 1;
            res.statusCode = 503;
            return res.end(JSON.stringify({ error: { message: 'Agenda fora do ar (simulado)' } }));
          }
          const q = new URL(req.url, 'http://x').searchParams;
          const de = Date.parse(q.get('startDateTime'));
          const ate = Date.parse(q.get('endDateTime'));
          const todos = [...graph.eventos, ...graph.criados.map((c) => ({ start: c.start, end: c.end, showAs: 'busy' }))];
          const value = todos.filter((e) => Date.parse(`${e.start.dateTime}Z`) < ate && Date.parse(`${e.end.dateTime}Z`) > de);
          return res.end(JSON.stringify({ value }));
        }
        if (path === '/me/events' && req.method === 'POST') {
          graph.criados.push(data);
          return res.end(JSON.stringify({ id: `evt${graph.criados.length}`, webLink: 'https://outlook.test/evt', onlineMeeting: { joinUrl: 'https://teams.test/reuniao' } }));
        }
        const rep = path.match(/^\/me\/messages\/([^/]+)\/reply$/);
        if (rep) {
          graph.replies.push({ id: decodeURIComponent(rep[1]), ...data });
          res.statusCode = 202;
          return res.end('');
        }
        if (path === '/me/sendMail') {
          graph.sent.push(data);
          res.statusCode = 202;
          return res.end('');
        }
        if (path.startsWith('/me')) return res.end(JSON.stringify({ mail: graph.conta, displayName: 'Vendas' }));
      }
      if (req.url.startsWith('/gcal/calendars/primary/events')) {
        if (req.method === 'POST') {
          gcal.criados.push(data);
          return res.end(JSON.stringify({ id: `g${gcal.criados.length}`, hangoutLink: 'https://meet.test/abc' }));
        }
        gcal.consultas += 1;
        const q = new URL(req.url, 'http://x').searchParams;
        const de = Date.parse(q.get('timeMin'));
        const ate = Date.parse(q.get('timeMax'));
        const todos = [...gcal.eventos, ...gcal.criados.map((c) => ({ start: c.start, end: c.end }))];
        const items = todos.filter((e) => Date.parse(e.start.dateTime || `${e.start.date}T03:00:00Z`) < ate && Date.parse(e.end.dateTime || `${e.end.date}T03:00:00Z`) > de);
        return res.end(JSON.stringify({ items }));
      }
      const wa = req.url.match(/^\/wa\/(\d+)\/messages$/);
      if (wa) {
        if (whatsapp.falhar > 0) {
          whatsapp.falhar -= 1;
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: { message: 'Falha simulada', code: 131026 } }));
        }
        whatsapp.sent.push(data);
        return res.end(JSON.stringify({ messages: [{ id: `wamid.saida${whatsapp.sent.length}` }] }));
      }
      const tg = req.url.match(/^\/bot([^/]+)\/(\w+)$/);
      if (tg) {
        if (tg[2] === 'sendMessage') telegram.sent.push(data);
        if (tg[2] === 'getMe') return res.end(JSON.stringify({ ok: true, result: { username: 'empresa_bot' } }));
        return res.end(JSON.stringify({ ok: true, result: { message_id: telegram.sent.length } }));
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}`, claude, telegram, whatsapp, graph, gcal })));
}

export async function startPlatform() {
  const fakes = await startFakes();
  process.env.NODE_ENV = 'test';
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
  process.env.ANTHROPIC_API_KEY = 'teste';
  process.env.ANTHROPIC_BASE_URL = fakes.url;
  process.env.TELEGRAM_API_URL = fakes.url;
  process.env.MS_GRAPH_URL = `${fakes.url}/graph`;
  process.env.GOOGLE_CALENDAR_URL = `${fakes.url}/gcal`;
  process.env.ENABLE_ALL_INTEGRATIONS = '1'; // os testes cobrem também as integrações em andamento
  process.env.PUBLIC_URL = 'http://plataforma.test';
  process.env.APP_URL = 'http://plataforma.test';
  if (!process.env.DATABASE_URL) process.env.PGLITE_DIR = 'memory://';
  delete process.env.RESEND_API_KEY;

  const { initDb, db, closeDb } = await import('../server/db.js');
  const { ensureDefaultPartner } = await import('../server/brand.js');
  const { registerJobHandlers } = await import('../server/job-handlers.js');
  const { createApp } = await import('../server/index.js');
  const { drainJobs } = await import('../server/jobs.js');
  const { outbox } = await import('../server/email.js');

  await initDb();
  if (process.env.DATABASE_URL) {
    // Banco Postgres de teste: começa vazio.
    await db.run(`DO $$ DECLARE r record; BEGIN
      FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations' LOOP
        EXECUTE 'TRUNCATE TABLE ' || quote_ident(r.tablename) || ' RESTART IDENTITY CASCADE';
      END LOOP; END $$`);
  }
  const platform = await ensureDefaultPartner();
  // Nos testes, o cadastro aberto continua ligado para criar empresas rapidamente.
  await db.run(`UPDATE partners SET settings = jsonb_set(settings, '{allowSignup}', 'true'::jsonb) WHERE id = $1`, [platform.id]);
  platform.settings = { ...(platform.settings || {}), allowSignup: true };
  registerJobHandlers();
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;

  // Cliente HTTP com cookies e cabeçalho Host (para simular os domínios dos parceiros).
  function client(host = 'plataforma.test') {
    let cookie = '';
    async function call(method, path, body) {
      // Cadastro e convite pedem o aceite dos termos: o cliente de teste marca a caixa, como a pessoa faria.
      // Para testar a recusa, mande acceptTerms: false explicitamente (test/privacidade.test.js).
      if (method === 'POST' && body && typeof body === 'object' && !('acceptTerms' in body) && (path === '/api/auth/signup' || /^\/api\/invites\/[^/]+\/accept$/.test(path))) {
        body = { ...body, acceptTerms: true };
      }
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const res = await new Promise((resolve, reject) => {
        const req = http.request(
          {
            host: '127.0.0.1',
            port,
            path,
            method,
            headers: {
              Host: host,
              ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
              ...(cookie ? { Cookie: cookie } : {}),
            },
          },
          (r) => {
            let data = '';
            r.on('data', (c) => (data += c));
            r.on('end', () => resolve({ status: r.statusCode, headers: r.headers, text: data }));
          },
        );
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
      });
      const set = res.headers['set-cookie'];
      if (set) cookie = set.map((c) => c.split(';')[0]).join('; ');
      let json = null;
      try {
        json = JSON.parse(res.text);
      } catch {}
      return { status: res.status, body: json, headers: res.headers, text: res.text };
    }
    return {
      get: (p) => call('GET', p),
      post: (p, b = {}) => call('POST', p, b),
      put: (p, b = {}) => call('PUT', p, b),
      patch: (p, b = {}) => call('PATCH', p, b),
      del: (p, b) => call('DELETE', p, b),
      get cookie() {
        return cookie;
      },
      set cookie(v) {
        cookie = v;
      },
    };
  }

  const lastLink = (to, path) => {
    const mail = [...outbox].reverse().find((m) => m.to === to && m.text.includes(path));
    if (!mail) return null;
    return mail.text.match(new RegExp(`${path}\\?token=([\\w-]+)`))?.[1] || null;
  };

  // Envia uma requisição crua (ex.: webhook com cabeçalhos próprios).
  function raw(method, path, body, headers = {}) {
    const payload = JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port, path, method, headers: { Host: 'plataforma.test', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload), ...headers } },
        (r) => {
          r.resume();
          r.on('end', () => resolve(r.statusCode));
        },
      );
      req.on('error', reject);
      req.write(payload);
      req.end();
    });
  }

  return {
    db,
    port,
    raw,
    platform,
    client,
    fakes,
    outbox,
    drainJobs,
    lastLink,
    async stop() {
      server.close();
      fakes.server.close();
      await closeDb();
    },
  };
}
