# Backups e restauração (item 31)

## Camadas
1. **Provedor do banco (principal).** Supabase: backups automáticos e, conforme o plano, recuperação a um ponto no tempo (PITR).
   **Infra, a confirmar pela EC11:** qual plano está contratado, quantos dias de retenção e se o PITR está ligado.
2. **Cópia independente (este repositório).** `scripts/backup.sh` gera um `pg_dump` criptografado (AES-256, PBKDF2 com 200 mil
   iterações) e um `.sha256`. A senha fica num arquivo do cofre, nunca na linha de comando nem no log.
3. **Chave de criptografia dos dados (`ENCRYPTION_KEY`).** Sem ela, as credenciais de integração (`credentials_enc`) não
   abrem, mesmo com o backup. Guarde uma cópia no cofre, separada do backup. Nunca troque a chave de um ambiente com dados.

## Como fazer
```bash
DATABASE_URL=... BACKUP_PASSPHRASE_FILE=/cofre/senha-backup ./scripts/backup.sh ./backups
```
Guarde o arquivo fora do provedor do banco (outra conta ou outro provedor), com acesso restrito.

## Teste de restauração (obrigatório, pelo menos a cada trimestre)
```bash
RESTORE_URL=postgres://.../banco_vazio_de_teste BACKUP_PASSPHRASE_FILE=/cofre/senha-backup ./scripts/restore-test.sh ./backups/penn-....dump.enc
```
O script confere o hash, restaura num banco vazio, mostra contagens e se recusa a rodar num endereço que pareça produção.

## Registro de testes
| Data | Ambiente | Arquivo | Resultado | Quem |
|---|---|---|---|---|
| 19/12/2026 | Postgres 16 local, dados de teste | penn-20261219-125551.dump.enc | Restaurado; contagens conferidas; senha errada recusada; dado não legível no arquivo | Engenharia (auditoria) |

## Pendências
- Infra: confirmar backups e PITR do Supabase e a retenção contratada.
- Infra: agendar a cópia independente (por exemplo, job agendado fora do Render) e definir onde os arquivos ficam.
- Definir RPO e RTO (quanto dado se aceita perder e em quanto tempo volta). Decisão de negócio.
