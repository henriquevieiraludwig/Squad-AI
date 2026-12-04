// Redefine a senha de uma conta pelo terminal do servidor (Render > Shell).
// Uso: npm run set-password -- voce@empresa.com
// A senha é pedida no terminal, sem aparecer na tela nem ficar no histórico de comandos.
import { createInterface } from 'node:readline';
import { initDb, closeDb, db } from '../server/db.js';
import { hashPassword } from '../server/auth.js';

const email = String(process.argv[2] || '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Informe o e-mail: npm run set-password -- voce@empresa.com');
  process.exit(1);
}

// Um único leitor para as duas perguntas; o que é digitado não aparece na tela.
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
let muted = false;
rl._writeToOutput = (s) => {
  if (!muted) rl.output.write(s);
};
const lines = rl[Symbol.asyncIterator]();
const ask = async (q) => {
  process.stdout.write(q);
  muted = true;
  const { value = '' } = await lines.next();
  muted = false;
  process.stdout.write('\n');
  return value;
};

await initDb();
const users = await db.all('SELECT id, name FROM users WHERE email = $1', [email]);
if (!users.length) {
  console.error(`Nenhuma conta com o e-mail ${email}.`);
  rl.close();
  await closeDb();
  process.exit(1);
}
const password = await ask('Nova senha (mínimo 8 caracteres): ');
const again = await ask('Repita a nova senha: ');
rl.close();
if (password.length < 8 || password !== again) {
  console.error(password !== again ? 'As senhas não conferem.' : 'A senha precisa ter pelo menos 8 caracteres.');
  await closeDb();
  process.exit(1);
}
const hash = await hashPassword(password);
for (const u of users) {
  await db.run('UPDATE users SET password_hash = $1, email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $2', [hash, u.id]);
  await db.run('DELETE FROM sessions WHERE user_id = $1', [u.id]);
}
console.log(`Senha redefinida para ${email} (${users.length} conta${users.length > 1 ? 's' : ''}). Sessões abertas foram encerradas.`);
await closeDb();
