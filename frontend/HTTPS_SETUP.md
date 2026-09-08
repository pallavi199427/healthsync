# HTTPS Setup Complete

## What's Been Done

✅ **SSL Certificate Installed**
- Domain: `uatv2api.revival365ai.com`
- Certificate copied to: `/home/ubuntu/dha_view_old/certs/`
- Expires: February 4, 2026

✅ **Vite Dev Server (Port 3000) - CONFIGURED**
- Updated `vite.config.js` to use SSL certificates
- Ready to run with HTTPS

## How to Run Services with HTTPS

### 1. Start Vite Dev Server with HTTPS (Port 3000)

**IMPORTANT: Use the startup script to ensure correct Node.js version:**

```bash
cd /home/ubuntu/dha_view_old
./start-https.sh
```

**Or manually load nvm first:**
```bash
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
nvm use 22.21.1
npm run dev
```

Your React app will now be available at:
- **https://uatv2api.revival365ai.com:3000**
- **https://13.232.23.208:3000**

**Node.js Version Requirement:**
- ⚠️ Must use Node.js v22.21.1 or later (v22.21.0 has a WebSocket bug)
- The `start-https.sh` script automatically loads the correct version

---

### 2. Start FastAPI with HTTPS (Port 8000)

**Current command:**
```bash
cd /home/ubuntu/project_backup/server
uvicorn src.app:app --host 0.0.0.0 --port 8000 --reload
```

**NEW command with HTTPS:**
```bash
cd /home/ubuntu/project_backup/server
uvicorn src.app:app --host 0.0.0.0 --port 8000 --reload \
  --ssl-keyfile=/home/ubuntu/dha_view_old/certs/privkey.pem \
  --ssl-certfile=/home/ubuntu/dha_view_old/certs/fullchain.pem
```

---

## Quick Start Guide

**Option 1: HTTPS for Vite Only (Quick Test)**
```bash
cd /home/ubuntu/dha_view_old
npm run dev
```
- Access at: https://uatv2api.revival365ai.com:3000
- ⚠️ Backend API calls will fail due to mixed content (HTTPS → HTTP blocked)

**Option 2: Full HTTPS Stack (Recommended)**

Terminal 1 - Vite:
```bash
cd /home/ubuntu/dha_view_old
npm run dev
```

Terminal 2 - FastAPI:
```bash
cd /home/ubuntu/project_backup/server
uvicorn src.app:app --host 0.0.0.0 --port 8000 --reload \
  --ssl-keyfile=/home/ubuntu/dha_view_old/certs/privkey.pem \
  --ssl-certfile=/home/ubuntu/dha_view_old/certs/fullchain.pem
```

---

## Troubleshooting

### Browser Shows "Not Secure" Warning
- The certificate is valid for `uatv2api.revival365ai.com` only
- If accessing via IP address (13.232.23.208), browser will show warning
- Click "Advanced" → "Proceed" to continue

### Mixed Content Errors
- All backend services must use HTTPS when frontend is on HTTPS
- Check browser console for blocked requests

### Certificate Renewal
- Certificates auto-renew via certbot
- After renewal, copy new certs to project:
```bash
sudo cp /etc/letsencrypt/live/uatv2api.revival365ai.com/*.pem /home/ubuntu/dha_view_old/certs/
sudo chown ubuntu:ubuntu /home/ubuntu/dha_view_old/certs/*.pem
```

---

## Next Steps

1. ✅ Test Vite dev server: `npm run dev`
2. ✅ Start FastAPI with HTTPS
3. ⏳ Test WebRTC functionality with camera/mic access
