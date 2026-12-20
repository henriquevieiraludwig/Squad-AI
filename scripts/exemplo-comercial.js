// Semeia as duas empresas fictícias do Comercial IA no banco local.
// Uso: node scripts/exemplo-comercial.js   (com EXEMPLO_SENHA=... para criar o login dos donos de exemplo)
// Recusa produção: dados de exemplo não entram em banco real.
import { initDb, closeDb } from '../server/db.js';
import { semearExemplo } from '../server/comercial/exemplo.js';

const url = process.env.DATABASE_URL || '';
if (process.env.NODE_ENV === 'production' || /supabase\.co|supabase\.com|render\.com|prod/i.test(url)) {
  console.error('Recusado: este script é só para banco local ou de teste.');
  process.exit(1);
}
await initDb();
const empresas = await semearExemplo({ senha: process.env.EXEMPLO_SENHA || null });
for (const e of empresas) console.log(`Empresa ${e.orgId}: ${e.nome}`);
if (!process.env.EXEMPLO_SENHA) console.log('Sem EXEMPLO_SENHA: só os dados foram criados, sem login dos donos.');
await closeDb();
