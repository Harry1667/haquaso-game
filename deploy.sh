#!/bin/bash
# 把目前資料夾的版本放上 https://arsenal.looptw.com（Oracle 伺服器 /opt/handy-arsenal，PM2 名稱 handy-arsenal，埠 3032）
# 用法：bash deploy.sh    金鑰（.env）不會被上傳，伺服器上已經有一份。
set -euo pipefail
KEY="${ARSENAL_SSH_KEY:-$HOME/Documents/important file/ssh-key-2026-04-08.key}"
REMOTE=ubuntu@137.131.7.230
# 這台直接連不到伺服器時（例如在外面的網路被擋），設 ARSENAL_JUMP=使用者@中繼主機 轉一手
SSH_OPTS="-o BatchMode=yes -o ConnectTimeout=20 ${ARSENAL_JUMP:+-J $ARSENAL_JUMP}"
cd "$(dirname "$0")"
for f in server.js public/src/*/*.js; do node --check "$f"; done
rsync -az --delete -e "ssh -i '$KEY' $SSH_OPTS" --exclude='.env' --exclude='.claude' --exclude='.git' --exclude='node_modules' --exclude='.DS_Store' --exclude='server.log' --exclude='cache' --exclude='public/assets/models/_test' ./ "$REMOTE:/opt/handy-arsenal/"
ssh -i "$KEY" $SSH_OPTS "$REMOTE" 'export PATH=/www/server/nodejs/v22.22.2/bin:$PATH; sudo env PATH=$PATH pm2 restart handy-arsenal >/dev/null'
sleep 2
echo "首頁：$(curl -s -o /dev/null -w '%{http_code}' https://arsenal.looptw.com/)　狀態：$(curl -s https://arsenal.looptw.com/api/status)"
