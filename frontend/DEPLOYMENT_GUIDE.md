# Deployment Guide - Environment Flexibility

This application is designed to work across multiple environments without code changes. Just configure your `.env` file!

## 🎯 Design Philosophy

**Zero Hardcoding**: The application automatically detects the current environment and adapts:
- Auto-detects protocol (HTTP/HTTPS) from browser URL
- Auto-detects hostname/domain from browser URL
- Auto-detects API ports from centralized configuration

**Result**: Deploy once, works everywhere!

---

## 🚀 Quick Start for New Deployment

### 1. Copy Environment Template
```bash
cp .env.example .env
```

### 2. Choose Your Configuration Strategy

#### Option A: Auto-Detection (Recommended)
**Leave all API URLs commented out** in `.env`

The app will automatically construct URLs based on where it's accessed:
- Access at `https://example.com:3000` → API at `https://example.com:8000`
- Access at `http://localhost:3000` → API at `http://localhost:8000`

**When to use**: Same domain/IP for frontend and backend (most common)

#### Option B: Manual Override
**Uncomment and set** API URLs in `.env`

```bash
VITE_BACKEND_API_URL=https://api.yourdomain.com:8000
VITE_HEALTH_API_URL=https://api.yourdomain.com:8000
VITE_PATIENT_API_URL=https://api.yourdomain.com:8000
```

**When to use**:
- Cross-domain APIs (frontend on one domain, backend on another)
- Different IP addresses for services
- Testing against remote servers

### 3. Configure WebRTC (Required)
These must be set regardless of auto-detection:

```bash
# Signaling server for WebRTC
VITE_SIGNALING_SERVER_URL=wss://yourdomain.com:3001

# TURN server for NAT traversal
VITE_TURN_SERVER_URL=turn:turn.yourdomain.com:3478
VITE_TURN_USERNAME=your-username
VITE_TURN_CREDENTIAL=your-credential
```

### 4. Build and Deploy
```bash
npm install
npm run build
```

Deploy the `dist/` folder to your web server.

---

## 📦 Port Configuration

The application uses these ports (configurable in `src/config/apiConfig.ts`):

| Service | Port | Purpose |
|---------|------|---------|
| **Frontend** | 3000 | Vite dev server (dev) / Nginx (production) |
| **FastAPI Backend** | 8000 | All APIs: health, patients, protocols, nutrition, AGP |
| **Signaling Server** | 3001 | WebRTC signaling (WebSocket) |
| **TURN Server** | 3478 | NAT traversal for WebRTC |

**To change ports**: Edit `PORTS` object in `src/config/apiConfig.ts`

---

## 🌍 Environment Examples

### Production (HTTPS with Domain)
```bash
# .env
# Leave API URLs commented for auto-detection
#VITE_BACKEND_API_URL=  # Auto-detects
#VITE_HEALTH_API_URL=   # Auto-detects
#VITE_PATIENT_API_URL=  # Auto-detects

VITE_SIGNALING_SERVER_URL=wss://api.revival365ai.com:3001
VITE_TURN_SERVER_URL=turn:turn.revival365ai.com:3478
VITE_TURN_USERNAME=produser
VITE_TURN_CREDENTIAL=prodpass
```

**Access**: `https://api.revival365ai.com:3000`
**Backend URL**: Auto-detected as `https://api.revival365ai.com:8000`

---

### UAT/Staging
```bash
# .env
# Auto-detection enabled
VITE_SIGNALING_SERVER_URL=wss://uatv2api.revival365ai.com:3001
VITE_TURN_SERVER_URL=turn:turn.revival365ai.com:3478
VITE_TURN_USERNAME=uatuser
VITE_TURN_CREDENTIAL=uatpass
```

**Access**: `https://uatv2api.revival365ai.com:3000`
**Backend URL**: Auto-detected as `https://uatv2api.revival365ai.com:8000`

---

### Local Development (HTTP)
```bash
# .env
# Auto-detection enabled (will use http://localhost)
VITE_SIGNALING_SERVER_URL=ws://localhost:3001
VITE_TURN_SERVER_URL=turn:turn.revival365ai.com:3478
VITE_TURN_USERNAME=devuser
VITE_TURN_CREDENTIAL=devpass
```

**Access**: `http://localhost:3000`
**Backend URL**: Auto-detected as `http://localhost:8000`

---

### Local Development (HTTPS)
```bash
# .env
# Auto-detection enabled
VITE_SIGNALING_SERVER_URL=wss://localhost:3001
VITE_TURN_SERVER_URL=turn:turn.revival365ai.com:3478
VITE_TURN_USERNAME=devuser
VITE_TURN_CREDENTIAL=devpass
```

**Start with**: `./start-https.sh`
**Access**: `https://localhost:3000`
**Backend URL**: Auto-detected as `https://localhost:8000`

---

### Cross-Domain Setup
Frontend on `frontend.com`, Backend on `backend.com`:

```bash
# .env - Manual override required
VITE_BACKEND_API_URL=https://backend.com:8000
VITE_HEALTH_API_URL=https://backend.com:8000
VITE_PATIENT_API_URL=https://backend.com:8000
VITE_SIGNALING_SERVER_URL=wss://backend.com:3001
VITE_TURN_SERVER_URL=turn:turn.backend.com:3478
VITE_TURN_USERNAME=crossuser
VITE_TURN_CREDENTIAL=crosspass
```

**Important**: Backend must have CORS configured to allow `frontend.com`

---

## 🔧 Backend CORS Configuration

### FastAPI Backend (Port 8000)
Already configured with wildcard in `/home/ubuntu/project_backup/server/src/app.py`:

```python
allow_origins=["*"]  # Allows all origins
```

**For production**: Replace `["*"]` with specific origins for security

---

## 🐛 Debugging

### Check Active Configuration
Open browser console (dev mode only):
```
🔧 API Configuration Initialized:
  - Backend API: https://example.com:8000
  - Health API: https://example.com:8000
  - Patient API: https://example.com:8000
  ✓ Auto-detected from window.location
```

### Common Issues

**Issue**: APIs returning 404 or CORS errors
**Fix**:
1. Check browser console for configured URLs
2. Verify backends are running on correct ports
3. Check CORS configuration on backends

**Issue**: Auto-detection using wrong domain
**Fix**: Set `VITE_BACKEND_API_URL` explicitly in `.env`

**Issue**: HTTPS/HTTP mismatch
**Fix**: Ensure frontend and backend use same protocol, or set URLs explicitly

---

## 📝 Deployment Checklist

- [ ] Copy `.env.example` to `.env`
- [ ] Configure signaling server URL
- [ ] Configure TURN server credentials
- [ ] Set API URLs (if not using auto-detection)
- [ ] Build the application (`npm run build`)
- [ ] Deploy `dist/` folder
- [ ] Configure backend CORS (add your domain to allowed origins)
- [ ] Verify all services running on correct ports
- [ ] Test in browser console (check API configuration logs)
- [ ] Test video call feature (WebRTC + TURN)

---

## 🔐 SSL/HTTPS Setup

See [HTTPS_SETUP.md](./HTTPS_SETUP.md) for detailed SSL certificate configuration.

**Summary for new deployment**:
1. Install Let's Encrypt certificate for your domain
2. Copy certificates to `certs/` folder
3. Configure Vite and FastAPI to use certificates
4. Update `.env` with `wss://` for signaling (not `ws://`)

---

## 🎓 Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                     Browser                                  │
│  Access: https://yourdomain.com:3000                        │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐ │
│  │  apiConfig.ts - Auto-detects:                          │ │
│  │  - Protocol: https://                                  │ │
│  │  - Hostname: yourdomain.com                            │ │
│  │  - Constructs: https://yourdomain.com:8000               │ │
│  └────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
                          ↓
                ┌─────────┘
                ↓
┌──────────────────────────────┐
│  FastAPI (8000)              │
│  Health, Glucose, AGP,       │
│  Nutrition, Patients,        │
│  Protocols, Notes, Reports   │
└──────────────────────────────┘
```

---

## 📞 Support

For issues or questions:
1. Check browser console for API configuration
2. Verify `.env` file configuration
3. Check backend CORS settings
4. Review logs on backend servers

---

**Last Updated**: November 2025
**Version**: 2.0 (Deployment-Flexible Architecture)
