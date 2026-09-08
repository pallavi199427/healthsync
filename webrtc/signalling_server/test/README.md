# Testing Guide - Web-Based Patient App

Complete guide for testing the signaling server with a web-based patient simulator.

---

## 🎯 Overview

This test suite simulates a patient mobile app in the browser, allowing you to test the complete call flow without building iOS/Android apps.

**Components:**
- **Native Layer** (`native-layer.html`) - Simulates iOS/Android push notification handling
- **WebView** (`webview.html`) - Production-ready WebRTC code (copy this to real apps!)

---

## 🚀 Quick Start

### **1. Start All Servers (3 Terminals)**

```bash
# Terminal 1: REST API
npm start

# Terminal 2: WebSocket
npm run websocket

# Terminal 3: Test Patient App
npm test
```

### **2. Open Patient App**

Navigate to: **http://localhost:3000/patient**

### **3. Initiate Call from Doctor Dashboard**

In your existing doctor dashboard, use these settings:

```javascript
POST http://localhost:8080/api/calls/initiate
{
  "doctorId": "doc_456",
  "patientId": "pat_123",
  "patientPushToken": "web_test_patient_123",
  "platform": "web",
  "doctorName": "Dr. Smith"
}
```

### **4. Accept Call**

1. Patient app automatically receives the "push notification"
2. Shows incoming call UI
3. Click **Accept**
4. WebView opens with WebRTC connection
5. Video call starts!

---

## 📋 Detailed Testing Flow

### **Phase 1: Setup**

1. **Start signaling servers:**
   ```bash
   npm start              # Terminal 1
   npm run websocket      # Terminal 2
   ```

2. **Start test patient app:**
   ```bash
   npm test               # Terminal 3
   ```

   You should see:
   ```
   🧪 Telehealth Test Server
   📡 Server running on: http://localhost:3000
   📱 Patient App: http://localhost:3000/patient
   ```

3. **Open patient app in browser:**
   - URL: http://localhost:3000/patient
   - The app automatically starts polling for incoming calls
   - Check browser console for polling logs

---

### **Phase 2: Doctor Initiates Call**

In your **real doctor dashboard**:

1. Set platform to **"web"**
2. Set push token to **"web_test_patient_123"**
3. Click "Start Call" or equivalent

**Expected behavior:**
- Doctor dashboard calls `/api/calls/initiate`
- Receives `callId` in response
- Connects to WebSocket
- Waits in "ringing" state

---

### **Phase 3: Patient Receives Notification**

**In patient app (http://localhost:3000/patient):**

1. **Automatic polling detects push notification**
   - Browser console shows: "📲 Received push notification!"
   - Native-style UI appears with incoming call

2. **Incoming call UI displays:**
   - Doctor name: "Dr. Smith"
   - Accept/Decline buttons
   - Ringing animation

---

### **Phase 4: Patient Accepts Call**

1. **Click "Accept" button**

2. **Native layer simulation:**
   - Logs: "✅ User accepted call"
   - Logs: "Launching WebView with callId=..., doctorId=..."
   - Opens new window/tab (simulates WebView)

3. **WebView opens:**
   - URL: `./webview.html?callId=...&doctorId=...`
   - Requests camera/microphone permissions
   - Connects to WebSocket
   - Creates WebRTC offer

---

### **Phase 5: WebRTC Connection**

**In WebView window:**

1. **Camera/microphone permissions:**
   - Browser prompts for access
   - Grant permissions

2. **WebRTC signaling:**
   - Connects to WebSocket
   - Sends `register` message
   - Creates and sends `offer`
   - Receives `answer` from doctor
   - Exchanges ICE candidates

3. **Connection established:**
   - Status shows: "✅ Connected"
   - Local video displays (patient's camera)
   - Remote video displays (doctor's camera)
   - Call timer starts

---

### **Phase 6: End Call**

**Either party can end the call:**

- **Patient:** Click "End Call" in WebView
- **Doctor:** Click "End Call" in dashboard

**Expected behavior:**
- WebSocket sends `leave-call` message
- Other party receives `call-ended` notification
- Video streams stop
- Connections close
- WebView closes (patient)
- Doctor dashboard returns to ready state

---

## 🔍 What to Verify

### ✅ **Patient App (Native Layer) Checklist**

- [ ] Loads successfully at http://localhost:3000/patient
- [ ] Console shows polling started
- [ ] Receives push notification when doctor initiates
- [ ] Shows incoming call UI with correct doctor name
- [ ] Accept button works
- [ ] Decline button works
- [ ] WebView launches after accept

### ✅ **Patient App (WebView) Checklist**

- [ ] Opens in new window with correct URL parameters
- [ ] Requests camera/microphone permissions
- [ ] Shows local video feed
- [ ] Connects to WebSocket successfully
- [ ] Sends `register` message
- [ ] Creates and sends WebRTC `offer`
- [ ] Receives `answer` from doctor
- [ ] Exchanges ICE candidates
- [ ] Shows remote video (doctor's camera)
- [ ] Connection state becomes "connected"
- [ ] Call timer works
- [ ] End call button works

### ✅ **Server Checklist**

- [ ] `/api/calls/initiate` accepts `platform: "web"`
- [ ] Push notification stored in memory
- [ ] `/api/push/poll/:webToken` returns pending push
- [ ] WebSocket accepts both doctor and patient connections
- [ ] Routes `offer` from patient to doctor
- [ ] Routes `answer` from doctor to patient
- [ ] Routes ICE candidates bidirectionally
- [ ] Handles `leave-call` properly
- [ ] Cleans up connections on disconnect

---

## 🎨 UI Features

### **Native Layer (native-layer.html)**

- **Polling indicator** in logs
- **Incoming call notification** with animation
- **Accept/Decline buttons**
- **Configuration panel** for server URL and tokens
- **Live logs** showing all events

### **WebView (webview.html)**

- **Status bar** showing connection state
- **Video panels** (local + remote)
- **Info panel** with callId, doctorId, connection state, duration
- **End call button**
- **Live logs** showing WebRTC events

---

## 📊 Expected Console Output

### **Patient Native Layer**

```
[INFO] Patient app initialized
[INFO] This simulates iOS/Android native layer
[INFO] Started polling every 2000ms
[SUCCESS] 📲 Received push notification!
[INFO] Call from Dr. Smith (ID: call_abc123)
[SUCCESS] ✅ User accepted call
[INFO] Launching WebView with callId=call_abc123, doctorId=doc_456
[SUCCESS] ✅ WebView launched successfully
```

### **Patient WebView**

```
[SUCCESS] Initializing call: call_abc123
[INFO] Doctor: doc_456, Patient: pat_123
[INFO] Requesting camera and microphone...
[SUCCESS] ✅ Local media stream obtained
[SUCCESS] ✅ RTCPeerConnection created
[INFO] Added video track
[INFO] Added audio track
[INFO] Connecting to WebSocket: ws://localhost:8081
[SUCCESS] ✅ WebSocket connected
[SEND] SEND: register
[RECEIVE] RECV: registered
[SUCCESS] ✅ Registered with server
[SUCCESS] ✅ Created offer
[SEND] SEND: offer
[RECEIVE] RECV: answer
[SUCCESS] ✅ Set remote description (answer)
[RECEIVE] RECV: ice-candidate
[SUCCESS] ✅ Added ICE candidate
[SEND] SEND: ICE candidate
[INFO] Connection state: connected
```

---

## 🔧 Configuration

### **Server URLs (in native-layer.html)**

```javascript
Server URL: http://localhost:8080      // REST API
WebSocket URL: ws://localhost:8081     // (auto-configured in webview.html)
```

### **Web Token**

```javascript
Web Token: web_test_patient_123
```

This must match the `patientPushToken` sent from doctor dashboard.

### **Poll Interval**

```javascript
Poll Interval: 2000 (ms)
```

How often to check for incoming calls. Default 2 seconds.

---

## 🚨 Troubleshooting

### **"No polling logs in console"**

- Check that test server is running: `npm test`
- Refresh the page
- Check browser console for errors

### **"Push notification not received"**

- Verify REST API is running: `npm start`
- Check `patientPushToken` matches: `"web_test_patient_123"`
- Check `platform` is set to `"web"` in doctor dashboard
- Look at server console for push logs

### **"WebView doesn't open"**

- Check browser popup blocker
- Allow popups from localhost
- Try different browser (Chrome/Edge recommended)

### **"Camera/mic permissions denied"**

- Grant permissions when browser prompts
- Check browser settings
- Check another app isn't using camera
- Restart browser

### **"Connection stays in 'connecting'"**

- Check WebSocket server is running: `npm run websocket`
- Verify doctor is also connected and waiting
- Check firewall settings
- Look for ICE candidate exchange in logs

### **"No remote video"**

- Ensure doctor also granted camera/mic permissions
- Check doctor's WebRTC implementation
- Look for `ontrack` events in console
- Verify ICE candidates are being exchanged

---

## 🎯 Testing Scenarios

### **Scenario 1: Normal Call Flow**
1. Doctor initiates
2. Patient accepts
3. Call connects
4. Video flows both ways
5. Either party ends call
✅ **Expected:** Clean connection and disconnection

### **Scenario 2: Patient Declines**
1. Doctor initiates
2. Patient clicks "Decline"
✅ **Expected:** Doctor receives notification, call ends

### **Scenario 3: Network Test**
1. Establish call
2. Close WebView abruptly
✅ **Expected:** Doctor receives disconnect notification

### **Scenario 4: Multiple ICE Candidates**
1. Establish call
2. Watch logs for ICE exchange
✅ **Expected:** Multiple candidates exchanged, connection succeeds

---

## 📝 Notes for Production

### **WebView Code is Production-Ready!**

The code in `webview.html` can be **copied directly** into iOS/Android WebView:

**iOS (Swift):**
```swift
let webView = WKWebView()
let url = URL(string: "https://yourapp.com/webview?callId=\(callId)&doctorId=\(doctorId)")
webView.load(URLRequest(url: url!))
```

**Android (Kotlin):**
```kotlin
val webView = WebView(this)
webView.settings.javaScriptEnabled = true
webView.settings.mediaPlaybackRequiresUserGesture = false
webView.loadUrl("https://yourapp.com/webview?callId=$callId&doctorId=$doctorId")
```

### **Only Native Layer Changes for Production**

- iOS: Replace with real CallKit + APNS
- Android: Replace with real notification + FCM
- WebView code stays **identical**!

---

## 🚀 Next Steps

1. ✅ Test complete flow with web platform
2. 📱 Build iOS/Android native shell
3. 📋 Copy `webview.html` code to native WebView
4. 🔔 Configure real APNS/FCM
5. 🧪 Test with real devices
6. 🌐 Deploy to production

---

**Happy Testing! 🎉**
