#!/usr/bin/env bash
# Runs the app on a server. See "Put it online" in README.md.
#   bash live.sh setup            first time: asks for the settings and starts the app
#   bash live.sh restore FILE     replaces all data with a backup file
#   bash live.sh user             adds a person, gives a new password, or removes someone
#   bash live.sh email            sets the Gmail sign-in for emailing invoices, and tries it
#   bash live.sh gmail            sets the Gmail account read for quotations, and tries it
#   bash live.sh update           gets the newest version from GitHub and restarts
#   bash live.sh backup           makes a backup now, in the backups folder
#   bash live.sh status | logs    what is running, or the latest messages
set -euo pipefail
cd "$(dirname "$0")"

if docker info >/dev/null 2>&1; then DOCKER=(docker); else DOCKER=(sudo docker); fi
compose() { "${DOCKER[@]}" compose -f docker-compose.live.yml "$@"; }
need_settings() { [ -f .env ] || { echo "Run this first: bash live.sh setup"; exit 1; }; }

start() {
  mkdir -p backups # before Docker makes it, or it belongs to root
  compose up -d --build --remove-orphans
  echo "Waiting for the app..."
  for _ in $(seq 60); do
    if compose exec -T back node -e "fetch('http://127.0.0.1:4100/api/auth/me').then(r=>process.exit(r.status===401?0:1),()=>process.exit(1))" </dev/null 2>/dev/null; then
      echo "It is running."
      return
    fi
    sleep 2
  done
  echo "The back end didn't start. These are its latest messages:"
  compose logs --tail 40 back
  exit 1
}

backup() {
  mkdir -p backups
  local file="backups/manual-$(date +%F-%H%M%S).dump"
  compose exec -T db pg_dump -U quotations -Fc quotations > "$file"
  echo "Saved $file"
}

case "${1:-}" in
  setup)
    if [ -f .env ]; then
      echo "The settings are already saved. Starting the app with them."
      start
      exit 0
    fi
    read -rp "Address of the app, or press Enter for quotes.totalsitemanagement.com: " domain
    domain="${domain:-quotes.totalsitemanagement.com}"
    [[ "$domain" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Type only the name, without https:// and slashes."; exit 1; }
    echo "Sign-in for your Total Site Management system, for the hourly store updates (press Enter to skip)."
    read -rp "Email: " email
    password=""
    if [ -n "$email" ]; then read -rsp "Password (it stays hidden): " password; echo; fi
    case "$email$password" in *\'*) echo "The email and password can't have a ' in them here."; exit 1;; esac
    umask 077
    {
      echo "# Settings of this server. It holds passwords: never share it."
      echo "DOMAIN=$domain"
      echo "DB_PASSWORD=$(openssl rand -hex 24)"
      if [ -n "$email" ]; then
        echo "TSM_API_URL=https://api.totalsitemanagement.com/api"
        echo "TSM_EMAIL='$email'"
        echo "TSM_PASSWORD='$password'"
      fi
    } > .env
    umask 022
    start
    echo "Next: bash live.sh restore FILE to bring your data, then bash live.sh user"
    ;;
  update)
    need_settings
    if [ -n "$(compose ps -q --status running db)" ]; then backup; fi
    git pull --ff-only
    start
    ;;
  email)
    need_settings
    echo "Gmail sign-in for emailing invoices. \"Email\" in README.md says how to get an app password."
    read -rp "Google account that signs in, such as mario@totalsitemanagement.com: " mail_user
    read -rsp "App password from Google, 16 letters (it stays hidden): " mail_password; echo
    mail_password="${mail_password// /}"
    read -rp "Send invoices from, or press Enter for accounting@totalsitemanagement.com: " mail_from
    mail_from="${mail_from:-accounting@totalsitemanagement.com}"
    for address in "$mail_user" "$mail_from"; do
      [[ "$address" =~ ^[^[:space:]@\']+@[^[:space:]@\']+\.[A-Za-z]{2,}$ ]] || { echo "\"$address\" is not an email address. Nothing was changed."; exit 1; }
    done
    [[ "$mail_password" =~ ^[A-Za-z0-9]{8,64}$ ]] || { echo "That doesn't look like a Google app password (16 letters). Nothing was changed."; exit 1; }
    umask 077
    { grep -v '^MAIL_' .env || true
      echo "MAIL_USER=$mail_user"
      echo "MAIL_PASSWORD='$mail_password'"
      echo "MAIL_FROM=$mail_from"
    } > .env.new
    mv .env.new .env
    umask 022
    start
    echo "Trying the sign-in with Gmail (nothing is sent)..."
    if compose exec -T back node dist/mail-check.js; then
      echo "Done. The Email button on an invoice now sends from $mail_from."
    else
      echo "Run bash live.sh email again with a new app password."
      exit 1
    fi
    ;;
  gmail)
    need_settings
    echo "The Gmail account where you write the reply drafts. It can be another account than the one sending invoices."
    read -rp "Gmail account to read, such as mario@totalsitemanagement.com: " quotes_user
    read -rsp "App password for that account, 16 letters (it stays hidden): " quotes_password; echo
    quotes_password="${quotes_password// /}"
    [[ "$quotes_user" =~ ^[^[:space:]@\']+@[^[:space:]@\']+\.[A-Za-z]{2,}$ ]] || { echo "\"$quotes_user\" is not an email address. Nothing was changed."; exit 1; }
    [[ "$quotes_password" =~ ^[A-Za-z0-9]{8,64}$ ]] || { echo "That doesn't look like a Google app password (16 letters). Nothing was changed."; exit 1; }
    umask 077
    { grep -v '^QUOTES_MAIL_' .env || true
      echo "QUOTES_MAIL_USER=$quotes_user"
      echo "QUOTES_MAIL_PASSWORD='$quotes_password'"
    } > .env.new
    mv .env.new .env
    umask 022
    start
    echo "Trying the sign-in with Gmail (nothing is changed)..."
    if compose exec -T back node dist/gmail-check.js; then
      echo "Done. Drafts in $quotes_user with a proposal now get a quotation."
    else
      echo "Run bash live.sh gmail again with a new app password."
      exit 1
    fi
    ;;
  user)
    need_settings
    compose exec back node dist/user.js
    ;;
  restore)
    need_settings
    file="${2:-}"
    [ -f "$file" ] || { echo "Give the backup file, such as: bash live.sh restore ~/quotations-backup.dump"; exit 1; }
    compose exec -T db pg_restore -l < "$file" > /dev/null || { echo "That is not a backup of this app."; exit 1; }
    read -rp "This replaces ALL data on this server with $file. Type yes to go on: " sure
    [ "$sure" = yes ] || { echo "Nothing was changed."; exit 1; }
    backup
    trap 'echo "That did not finish. Your earlier data is in the newest file of the backups folder. Restore that one the same way."' ERR
    compose stop back
    compose exec -T db psql -q -v ON_ERROR_STOP=1 -U quotations -d quotations -c 'SET client_min_messages = warning; DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
    compose exec -T db pg_restore --exit-on-error --no-owner --single-transaction -U quotations -d quotations < "$file"
    trap - ERR
    start
    echo "Your data is in. Now add the people who can sign in: bash live.sh user"
    ;;
  backup) need_settings; backup ;;
  status) need_settings; compose ps ;;
  logs) need_settings; compose logs --tail 100 ;;
  *) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//' ;;
esac
