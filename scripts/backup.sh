#!/usr/bin/env bash
# Backup lógico criptografado do banco (auditoria de 19/12/2026, item 31).
# Uso: DATABASE_URL=... BACKUP_PASSPHRASE_FILE=/caminho/da/senha ./scripts/backup.sh [pasta-de-destino]
# - A senha vem de um arquivo (nunca na linha de comando nem no log). Guarde-a no cofre, separada do backup.
# - Saída: penn-AAAAmmdd-HHMMSS.dump.enc (pg_dump formato custom, AES-256 com PBKDF2) e o .sha256 dele.
# - O backup principal é o do provedor (Supabase: backups diários / PITR). Este é a cópia independente.
set -euo pipefail
: "${DATABASE_URL:?defina DATABASE_URL}"
: "${BACKUP_PASSPHRASE_FILE:?defina BACKUP_PASSPHRASE_FILE (arquivo com a senha do backup)}"
[ -r "$BACKUP_PASSPHRASE_FILE" ] || { echo "Não consigo ler $BACKUP_PASSPHRASE_FILE" >&2; exit 1; }
DEST="${1:-.}"
mkdir -p "$DEST"
ARQ="$DEST/penn-$(date -u +%Y%m%d-%H%M%S).dump.enc"
umask 077
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass "file:$BACKUP_PASSPHRASE_FILE" -out "$ARQ"
sha256sum "$ARQ" > "$ARQ.sha256"
echo "Backup criado: $ARQ ($(du -h "$ARQ" | cut -f1))"
