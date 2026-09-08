# Telehealth Signaling Server

WebRTC signaling server for telehealth video calls with iOS/Android/Web push notification support.

---

## 🚀 Quick Start

### **Option 1: Production Mode (iOS/Android)**

```bash
# Terminal 1: REST API
npm start

# Terminal 2: WebSocket Server
npm run websocket
```

### **Option 2: Testing Mode (Web Browser)**

```bash
# Terminal 1: REST API
npm start

# Terminal 2: WebSocket Server
npm run websocket

# Terminal 3: Test Patient App
npm test
```

Then:
- **Patient App**: http://localhost:3000/patient
- **Doctor Dashboard**: Use your existing doctor dashboard with `platform: "web"`

---

## 📋 Requirements

- **Node.js** 16+
- **npm** or **yarn**

---

## 🔧 Installation

```bash
# Clone repository
git clone <your-repo-url>
cd signalling_server

# Install dependencies
npm install

# Configure environment (optional for testing)
cp .env.example .env
```

---

## 🏗️ Architecture

```
Doctor Dashboard (Web)
         │
         ├──► REST API (port 8080)
         │      └─► Push Notifications
         │            ├─► iOS (APNS)
         │            ├─► Android (FCM)
         │            └─► Web (Testing - Polling)
         │
         └──► WebSocket (port 8081)
                └─► WebRTC Signaling (offer/answer/ICE)
         ┌───
         │
Patient App (iOS/Android/Web)
```

---

## 📡 Supported Platforms

### **1. Web (Testing)**
```javascript
// Doctor dashboard sends:
{
  "platform": "web",
  "patientPushToken": "web_test_patient_123"
}
```
- Server stores notification in memory
- Test patient app polls via `/api/push/poll/:webToken`
- Perfect for rapid development/testing

### **2. iOS (Production)**
```javascript
{
  "platform": "ios",
  "patientPushToken": "apns_device_token"
}
```
- Server sends via Apple Push Notification Service (APNS)
- Requires APNS credentials in `.env`

### **3. Android (Production)**
```javascript
{
  "platform": "android",
  "patientPushToken": "fcm_token"
}
```
- Server sends via Firebase Cloud Messaging (FCM)
- Requires FCM credentials in `.env`

---

## 🧪 Testing Workflow

### **Step 1: Start All Servers**

```bash
# Terminal 1: REST API (port 8080)
npm start

# Terminal 2: WebSocket (port 8081)
npm run websocket

# Terminal 3: Test Patient App (port 3000)
npm test
```

### **Step 2: Open Patient App**

Navigate to: **http://localhost:3000/patient**

The app will automatically start polling for incoming calls.

### **Step 3: Initiate Call from Doctor Dashboard**

In your **existing doctor dashboard**, use:

```javascript
POST http://localhost:8080/api/calls/initiate
{
  "doctorId": "doc_456",
  "patientId": "pat_123",
  "patientPushToken": "web_test_patient_123",
  "platform": "web",                           // ← Use "web" for testing
  "doctorName": "Dr. Smith"
}
```

### **Step 4: Accept Call**

1. Patient app receives "push notification" (simulated)
2. Shows "Incoming Call from Dr. Smith" UI
3. Click **Accept**
4. WebView launches with WebRTC connection
5. Video call established!

### **Step 5: Later - Switch to Production**

Change in doctor dashboard:
```javascript
{
  "platform": "ios",  // or "android"
  "patientPushToken": "<real_device_token>"
}
```

Same WebView code runs in native iOS/Android app!

---

## 📁 Project Structure

```
signalling_server/
│
├── server.js                    # REST API server (port 8080)
├── websocket.js                 # WebSocket server (port 8081)
├── push-ios.js                  # APNS helper (iOS)
├── push-android.js              # FCM helper (Android)
├── push-web.js                  # Web polling helper (Testing)
├── package.json                 # Dependencies
├── .env.example                 # Config template
├── README.md                    # This file
│
└── test/                        # Testing code (isolated)
    ├── test-server.js           # HTTP server for test pages
    ├── patient/
    │   ├── native-layer.html    # Mock iOS/Android push receiver
    │   └── webview.html         # Production-ready WebRTC code
    └── README.md                # Testing guide
```

---

## 🔑 API Endpoints

### **Initiate Call**
```http
POST /api/calls/initiate
Content-Type: application/json

{
  "doctorId": "doc_456",
  "patientId": "pat_123",
  "patientPushToken": "web_test_patient_123",
  "platform": "web",
  "doctorName": "Dr. Smith"
}

Response:
{
  "success": true,
  "callId": "call_abc123...",
  "recordingEnabled": false
}
```

### **Poll for Push (Web Testing Only)**
```http
GET /api/push/poll/:webToken

Response (if push pending):
{
  "hasPush": true,
  "push": {
    "type": "incoming_call",
    "callId": "call_abc123",
    "doctorId": "doc_456",
    "doctorName": "Dr. Smith"
  }
}

Response (no push):
{
  "hasPush": false
}
```

### **Terminate Call**
```http
POST /api/calls/terminate
{
  "callId": "call_abc123",
  "reason": "doctor_ended",
  "duration": 324
}
```

### **Health Check**
```http
GET /api/health

Response:
{
  "status": "ok",
  "timestamp": 1234567890
}
```

---

## 🔌 WebSocket Protocol

### Connection
```
ws://localhost:8081
```

### Messages

**Register:**
```json
Client → Server:
{ "type": "register", "userId": "pat_123", "callId": "call_abc" }

Server → Client:
{ "type": "registered", "userId": "pat_123", "callId": "call_abc", "role": "patient" }
```

**Patient Joins (Server → Doctor):**
```json
{ "type": "patient-connected", "callId": "call_abc" }
```

**WebRTC Offer (Patient → Doctor):**
```json
{ "type": "offer", "offer": { "type": "offer", "sdp": "..." } }
```

**WebRTC Answer (Doctor → Patient):**
```json
{ "type": "answer", "answer": { "type": "answer", "sdp": "..." } }
```

**ICE Candidates (Bidirectional):**
```json
{ "type": "ice-candidate", "candidate": { ... } }
```

**Leave Call:**
```json
{ "type": "leave-call", "reason": "doctor_ended" }
```

---

## 🔐 Production Setup (iOS/Android)

### **For iOS (APNS)**

1. Get APNS auth key from Apple Developer Portal
2. Create `.env` file:
```bash
APNS_KEY_PATH=./certs/AuthKey_XXXXXXXXXX.p8
APNS_KEY_ID=XXXXXXXXXX
APNS_TEAM_ID=YYYYYYYYYY
APNS_TOPIC=com.yourcompany.telehealth
APNS_PRODUCTION=false
```

### **For Android (FCM)**

1. Download Firebase service account JSON
2. Add to `.env`:
```bash
FIREBASE_SERVICE_ACCOUNT_PATH=./certs/firebase-service-account.json
```

See [Backend Implementation Guide](./Backend%20Implementation%20Guide.md) for detailed setup.

---

## 📚 Documentation

- **[test/README.md](./test/README.md)** - Complete testing guide
- **[INTEGRATION_TESTING_GUIDE.md](./INTEGRATION_TESTING_GUIDE.md)** - API integration reference
- **[Backend Implementation Guide.md](./Backend%20Implementation%20Guide.md)** - Full backend specification
- **[DEBUG_CONSOLE_GUIDE.md](./DEBUG_CONSOLE_GUIDE.md)** - 🔍 Visual debug sequence tracker
- **[CALL_SEQUENCE_SPECIFICATION.md](./CALL_SEQUENCE_SPECIFICATION.md)** - Complete call flow reference

---

## 🛠️ npm Scripts

```bash
npm start              # Start REST API server (port 8080)
npm run websocket      # Start WebSocket server (port 8081)
npm test               # Start test patient app (port 3000)
npm run dev            # Start REST API with auto-reload
```

---

## 🐛 Troubleshooting

### "Port already in use"
```bash
# Windows
netstat -ano | findstr :8080
taskkill /PID <PID> /F

# macOS/Linux
lsof -ti:8080 | xargs kill -9
```

### "WebSocket connection failed"
- Ensure WebSocket server is running: `npm run websocket`
- Check URL is `ws://localhost:8081` (not `wss://`)

### "Push notification not received (testing)"
- Ensure REST API server is running
- Ensure patient app is polling (check browser console)
- Verify `patientPushToken` matches in both doctor dashboard and patient app

### "No video streams"
- Grant camera/microphone permissions when prompted
- Check another app isn't using your camera
- Try Chrome or Edge browser

---

## 📝 License

MIT

---

## 🤝 Support

For issues, please refer to the documentation or contact your development team.
