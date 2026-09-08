# Telehealth Testing Guide - Web Patient App

**Complete end-to-end testing without iOS/Android devices!**

---

## 🎯 **Overview**

This test setup allows you to test the complete doctor ↔ patient video call flow using only web browsers. No mobile devices required!

**What's Included**:
- ✅ Web-based patient app ([test/patient/webview.html](patient/webview.html))
- ✅ Full WebRTC video/audio support
- ✅ Polling-based call detection (simulates push notifications)
- ✅ Production-ready code (can be copied to iOS/Android WebView)

---

## 🚀 **Quick Start (3-Window Setup)**

### **Terminal 1: Start Backend**
```bash
node backend-server.js
```

### **Browser Window 1: Open Patient App**
```
file:///c:/Users/vanna/Documents/dev/apple/dha_view_old/test/patient/webview.html
```
Or open the file directly in your browser.

You should see: **"Waiting for incoming call..."**

### **Browser Window 2: Open Doctor Dashboard**
```bash
npm run dev
```
Then navigate to `http://localhost:3000`

---

## 📞 **Testing the Full Call Flow**

### **Step 1: Doctor Initiates Call**
1. Open doctor dashboard (`http://localhost:3000`)
2. Click on **"John Smith"** patient card (or any patient)
3. Click **"Video Consultation"** button
4. Allow camera/microphone access
5. Pre-call check completes
6. Click **"Start Call"** button

### **Step 2: Patient Receives Call** (Automatic)
1. Patient app (webview.html) polls every 2 seconds
2. Detects incoming call
3. Shows **"Incoming Video Call"** screen
4. Click **"Accept"** button

### **Step 3: WebRTC Connection Established**
1. Patient sends WebRTC offer to doctor
2. Doctor receives offer and sends answer
3. ICE candidates exchanged
4. **Video call connected!** 🎉

### **Step 4: End Call**
- Doctor can click "End Call" button
- Or patient can click "End Call" button
- Call terminated properly on both sides

---

## 🔧 **Configuration**

### **Patient App Configuration**
Edit `test/patient/webview.html` if needed:
```javascript
const CONFIG = {
  patientId: 'pat_123',              // Must match patient in doctor dashboard
  apiUrl: 'http://localhost:8080/api',
  wsUrl: 'ws://localhost:8081',
  pollInterval: 2000                  // Poll every 2 seconds
};
```

### **Backend Configuration**
The backend automatically supports both modes:
- **Web Testing**: Uses polling (`/api/calls/pending/:patientId`)
- **Production**: Uses push notifications (FCM/APNS)

---

## 📊 **How It Works**

### **Web Testing Mode (Polling)**
```
1. Doctor clicks "Start Call"
   └─> POST /api/calls/initiate
       └─> Creates call with status='ringing'

2. Patient app polls
   └─> GET /api/calls/pending/pat_123
       └─> Returns { pendingCall: true, callId: "..." }

3. Patient accepts
   └─> POST /api/calls/accept
   └─> Connects to WebSocket
   └─> Sends offer to doctor

4. Doctor receives offer
   └─> Sends answer to patient

5. WebRTC connection established!
```

### **Production Mode (Push Notifications)**
```
1. Doctor clicks "Start Call"
   └─> POST /api/calls/initiate
       └─> Backend sends FCM/APNS push notification

2. Patient receives push
   └─> Patient app opens
   └─> Connects to WebSocket
   └─> Sends offer to doctor

3. Same WebRTC flow as web testing
```

**The WebRTC signaling is identical in both modes!**

---

## 🧪 **Testing Checklist**

### **Pre-Call**
- [ ] Patient app loads successfully
- [ ] Shows "Waiting for incoming call..."
- [ ] Polling happens every 2 seconds (check network tab)

### **Call Initiation**
- [ ] Doctor clicks "Start Call"
- [ ] Backend creates call with status='ringing'
- [ ] Patient app detects call within 2 seconds
- [ ] "Incoming Video Call" screen appears

### **Call Acceptance**
- [ ] Patient clicks "Accept"
- [ ] Camera/microphone access granted
- [ ] WebSocket connects successfully
- [ ] Offer sent to doctor
- [ ] Doctor receives offer

### **WebRTC Connection**
- [ ] Answer sent from doctor to patient
- [ ] ICE candidates exchanged
- [ ] Connection state: "connected"
- [ ] **Both videos visible**

### **Call Control**
- [ ] Mute button works
- [ ] Video toggle works
- [ ] End call works (doctor side)
- [ ] End call works (patient side)

### **Cleanup**
- [ ] WebSocket disconnects
- [ ] Camera/mic released
- [ ] UI resets to "Waiting for calls..."

---

## 🐛 **Troubleshooting**

### **Patient app not detecting calls**
- Check patient app console for errors
- Verify backend is running on port 8080
- Check network tab - should see `GET /api/calls/pending/pat_123` every 2 seconds
- Verify `patientId` in webview.html matches the patient in doctor dashboard

### **WebSocket not connecting**
- Verify backend WebSocket server is running on port 8081
- Check browser console for WebSocket errors
- Ensure no firewall blocking ws://localhost:8081

### **No video showing**
- Grant camera/microphone permissions in browser
- Check browser console for getUserMedia errors
- Try a different browser (Chrome/Edge recommended)
- Verify both doctor and patient have granted permissions

### **Call not connecting**
- Check both browser consoles for errors
- Verify ICE candidates are being exchanged
- Check backend console for message flow
- Try using different STUN servers if behind restrictive firewall

---

## 📝 **Backend API Endpoints (Testing Mode)**

### **Polling for Incoming Calls**
```http
GET /api/calls/pending/:patientId

Response (no call):
{ "pendingCall": false }

Response (incoming call):
{
  "pendingCall": true,
  "callId": "call_xyz",
  "doctorId": "doc_456"
}
```

### **Accept Call**
```http
POST /api/calls/accept
Content-Type: application/json

{
  "callId": "call_xyz",
  "patientId": "pat_123"
}
```

### **Decline Call**
```http
POST /api/calls/decline
Content-Type: application/json

{
  "callId": "call_xyz",
  "patientId": "pat_123"
}
```

---

## 🔄 **Production Deployment**

The WebView HTML is **production-ready**! To use in iOS/Android:

### **iOS (WebView)**
1. Copy `test/patient/webview.html` to your iOS project
2. Load it in WKWebView
3. Update CONFIG.apiUrl and CONFIG.wsUrl to production URLs
4. Implement push notifications to trigger WebView

### **Android (WebView)**
1. Copy `test/patient/webview.html` to your Android project
2. Load it in WebView
3. Update CONFIG.apiUrl and CONFIG.wsUrl to production URLs
4. Enable JavaScript and media permissions
5. Implement push notifications to trigger WebView

### **Changes Needed**
```javascript
// In webview.html, update:
const CONFIG = {
  patientId: 'FROM_NATIVE_CODE',  // Injected by iOS/Android
  apiUrl: 'https://your-production-server.com/api',
  wsUrl: 'wss://your-production-server.com',
  pollInterval: 0  // Disable polling in production (use push)
};
```

---

## 💡 **Tips**

1. **Use Two Browsers**: Open doctor dashboard in Chrome and patient app in Edge for best testing
2. **Check Console Logs**: Both apps have detailed logging (look for 📨, ✅, ❌ emojis)
3. **Monitor Backend**: Backend console shows complete message flow
4. **Test Scenarios**:
   - Happy path (accept call)
   - Decline call
   - End call (doctor)
   - End call (patient)
   - Network interruption (close tab)

---

## 📚 **Files**

| File | Purpose |
|------|---------|
| `test/patient/webview.html` | Complete patient app with WebRTC |
| `test/README.md` | This file |
| `backend-server.js` | Updated with polling endpoints |

---

## ✅ **What's Working**

- ✅ Polling-based call detection
- ✅ WebRTC offer/answer exchange
- ✅ ICE candidate exchange
- ✅ Video/audio streaming
- ✅ Call controls (mute, video, end)
- ✅ Proper cleanup on end call
- ✅ Beautiful UI with animations
- ✅ Production-ready code

---

## 🎓 **Learning WebRTC**

The patient WebView code demonstrates:
- ✅ `getUserMedia()` for camera/mic access
- ✅ `RTCPeerConnection` creation
- ✅ Offer/answer SDP exchange
- ✅ ICE candidate gathering and exchange
- ✅ Remote stream handling
- ✅ Connection state monitoring
- ✅ Proper resource cleanup

It's a complete, working example of WebRTC!

---

**Happy Testing! 🚀**

For production backend implementation, see [BACKEND_IMPLEMENTATION_GUIDE.md](../BACKEND_IMPLEMENTATION_GUIDE.md)
