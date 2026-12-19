#!/usr/bin/env bash
# Teste de restauração (auditoria de 19/12/2026, item 31): prova que o backup volta.
# Uso: RESTORE_URL=postgres://.../banco_vazio_de_teste BACKUP_PASSPHRASE_FILE=... ./scripts/restore-test.sh arquivo.dump.enc
# NUNCA aponte RESTORE_URL para o banco de produção. O banco de destino deve estar vazio.
set -euo pipefail
ARQ="${1:?informe o arquivo .dump.enc}"
: "${RESTORE_URL:?defina RESTORE_URL (banco vazio de teste)}"
: "${BACKUP_PASSPHRASE_FILE:?defina BACKUP_PASSPHRASE_FILE}"
case "$RESTORE_URL" in *prod*|*supabase.co*) echo "RESTORE_URL parece produção. Abortado." >&2; exit 1;; esac
sha256sum -c "$ARQ.sha256"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$ARQ" \
  | pg_restore --no-owner --no-privileges --exit-on-error --dbname "$RESTORE_URL"
echo "Contagens no banco restaurado:"
psql "$RESTORE_URL" -At -c "SELECT 'organizations', count(*) FROM organizations UNION ALL SELECT 'users', count(*) FROM users UNION ALL SELECT 'tasks', count(*) FROM tasks UNION ALL SELECT 'audit_log', count(*) FROM audit_log"
echo "Restauração concluída. Registre data, arquivo e contagens em docs/conformidade/backups.md."
