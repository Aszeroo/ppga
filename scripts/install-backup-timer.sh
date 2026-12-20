#!/usr/bin/env bash
# Install a daily systemd user timer for the production backup.
# usage: scripts/install-backup-timer.sh [HH:MM]   (default 03:30)
#
# The script is copied to a stable user-local directory so the timer keeps
# working after this checkout or worktree is removed. Re-run the installer
# after changing scripts/backup-production.mjs.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NODE_BIN="$(command -v node)"
TIME="${1:-03:30}"
INSTALL_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/ppga-backup"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"

mkdir -p "$INSTALL_DIR" "$UNIT_DIR"
chmod 700 "$INSTALL_DIR"
install -m 600 "$ROOT/scripts/backup-production.mjs" "$INSTALL_DIR/backup-production.mjs"

cat > "$UNIT_DIR/ppga-backup.service" <<UNIT
[Unit]
Description=PPGA production backup
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
WorkingDirectory=$INSTALL_DIR
ExecStart=$NODE_BIN $INSTALL_DIR/backup-production.mjs
Environment=HOME=$HOME
UMask=0077
UNIT

cat > "$UNIT_DIR/ppga-backup.timer" <<UNIT
[Unit]
Description=Daily PPGA production backup

[Timer]
OnCalendar=*-*-* $TIME:00
Persistent=true

[Install]
WantedBy=timers.target
UNIT

systemctl --user daemon-reload
systemctl --user enable --now ppga-backup.timer
echo "Installed ppga-backup.timer (daily at $TIME). Next run:"
systemctl --user list-timers ppga-backup.timer --no-pager || true
