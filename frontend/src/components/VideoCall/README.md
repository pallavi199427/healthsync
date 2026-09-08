# VideoCall Feature

Telehealth video calling between doctors and patients using WebRTC + WebSocket signaling.

---

## Architecture Overview

```
Doctor (Browser)                        Patient (Mobile App)
       │                                        │
       │  POST /calls/initiate ──────────────▶ Push Notification (APNs/FCM)
       │                                        │
       │◀──────────── WebSocket (Signaling) ───▶│
       │         (offer / answer / ICE)         │
       │                                        │
       │◀══════════════ WebRTC P2P ════════════▶│
                   (audio + video)
```

**Three services handle the call lifecycle:**

| Service | File | Responsibility |
|---|---|---|
| `telecallService` | `services/telecallService.ts` | REST API — initiate/terminate calls, analytics |
| `signalingService` | `services/signalingService.ts` | WebSocket — WebRTC negotiation messages |
| `WebRTCService` | `services/webrtcService.ts` | Peer connection, media streams, ICE, bitrate |

---

## Call Flow

### Phase 0 — PreCallCheck
- Doctor clicks **Video** tab → `PreCallCheck` component mounts
- Camera + microphone permissions requested via `getUserMedia`
- Network latency measured against backend `/healthz`
- Preview stream kept **alive** and passed to the call (avoids camera restart on transition)
- Doctor selects call duration (5–60 min) and clicks **Start Call**

### Phase 1 — Initiation (parallel)
Three operations run in parallel via `Promise.all` to minimise wait time:
1. `POST /calls/initiate` → sends push notification to patient app (APNs/FCM)
2. Local media stream setup (reuses PreCallCheck preview stream if available)
3. WebSocket pre-connection placeholder

Returns: `callId`, `recordingEnabled`

### Phase 2 — Signaling connection
- WebSocket connects to signaling server with `{ userId, callId }`
- Server registers doctor and waits for patient to join

### Phase 3 — Ringing (30s timeout)
- UI immediately shows **"Calling…"** (optimistic — shown before API responds)
- 30-second `ringingTimeoutRef` timeout starts
- Patient receives push notification and opens the app

### Phase 4 — Patient connects
- Signaling server sends `patient-connected` to doctor
- Ringing timeout cleared; 10-second offer timeout starts
- `callStateRef` (not stale `callState`) checked in timeout callback

### Phase 5 — WebRTC negotiation
```
Patient ──offer──▶ Doctor
Doctor ──answer──▶ Patient
Both ◀──ICE candidates──▶ Both
```
- ICE candidates that arrive before remote description is set are **buffered** in `pendingIceCandidates` and flushed after `setRemoteDescription` completes
- Offer handler is debounced (500ms) and mutex-locked (`isProcessingOffer`) to prevent duplicate processing

### Phase 6 — Connected
- WebRTC `connectionState === 'connected'` fires → `callState` set to `'connected'`
- Remote video stream attached to `<video>` element with aggressive autoplay retry (exponential backoff: 500ms → 1s → 1.5s → 2s)
- `CallHUD` shows timer, network quality, recording indicator
- `PatientInfoPanel` shows vitals, medications, notes alongside the video

### Phase 7 — Call End
Either side can end the call:
- **Doctor ends**: `handleEndCall()` → `isEndingRef = true` (synchronous, prevents race) → `terminateCall` API → `leave-call` WebSocket → `cleanup()`
- **Patient ends**: `call-ended` WebSocket message → `handleEndCall()`
- **Network drop**: WebRTC `disconnected` → `reconnecting` state → ICE restart (max 2 attempts) → `failed` if unrecoverable
- **No answer**: 30s timeout → `no_answer` state → doctor can retry

---

## Key Files

```
VideoCall/
├── VideoCallRoom.tsx      Main orchestrator — state machine, all handlers
├── VideoCallRoom.css      Styles for call UI (fixed full-screen overlay)
├── PreCallCheck.tsx       Pre-call diagnostics + camera preview
├── PreCallCheck.css
├── CallHUD.tsx            In-call overlay: timer, network quality, recording dot
├── CallHUD.css
├── CallControls.tsx       Mic / camera toggles + end call button
├── CallControls.css
├── PatientInfoPanel.tsx   Patient vitals sidebar shown during call
├── PatientInfoPanel.css
├── ChatPanel.tsx          In-call text chat (UI only)
├── ChatPanel.css
└── DebugConsole.tsx       Developer overlay showing signaling/WebRTC events
```

---

## State Machine

```
precheck → ringing → connecting → connected → ending → ended
                  ↘ declined
                  ↘ no_answer
                  ↘ failed
                         ↑
                   reconnecting (transient — ICE restart attempted)
```

State is managed via `useState<CallState>` and mirrored to `callStateRef` so event-handler closures always read the current value without stale-closure bugs.

---

## ICE / TURN Configuration

| Server | Type | Purpose |
|---|---|---|
| `stun.l.google.com:19302` | STUN | Public IP discovery |
| `stun1.l.google.com:19302` | STUN | Fallback STUN |
| `VITE_TURN_SERVER_URL` (env) | TURN UDP+TCP | NAT traversal (primary) |
| Metered.ca fallback | TURN UDP/TCP/TLS/DTLS | NAT traversal (fallback) |

---

## Adaptive Bitrate

Network quality is assessed every ~5s from WebRTC stats (RTT + packet loss):

| Quality | Max Bitrate | Trigger |
|---|---|---|
| excellent | 400 kbps | RTT < 80ms, loss < 2% |
| good | 300 kbps | RTT < 120ms, loss < 3% |
| fair | 200 kbps | RTT < 200ms, loss < 4% |
| poor | 150 kbps | RTT < 300ms, loss < 6% |
| critical | 100 kbps | RTT < 350ms, loss < 8% |
| audio-only | 0 kbps video | RTT ≥ 350ms or loss ≥ 8% |

---

## Known Bugs Fixed

| Bug | Root Cause | Fix |
|---|---|---|
| Offer timeout never fired | `callState` stale closure in `setTimeout` | Use `callStateRef.current` |
| ICE candidates never sent | `callSession` stale closure (null at registration) | Use `callSessionRef.current` |
| Duplicate handlers on "Call Again" | `signalingService.on()` accumulates; Map only tracks one | Deregister existing handler before re-registering |
| Camera stays on after Cancel | `previewStream` closure in cleanup was `null` at mount | Use `previewStreamRef` for cleanup |
| Ugly loading spinner on Video tab | `isLoadingPatientData` initialised `true`; patient fetch blocks PreCallCheck | Initialise `false`; fetch runs in background |

---

## Environment Variables

| Variable | Description |
|---|---|
| `VITE_TURN_SERVER_URL` | TURN server URL (e.g. `turn:yourserver.com:3478`) |
| `VITE_TURN_USERNAME` | TURN credentials username |
| `VITE_TURN_CREDENTIAL` | TURN credentials password |
| `VITE_SIGNALING_URL` | WebSocket signaling server URL |
| `VITE_TELECALL_API_URL` | REST API base URL for call initiation/termination |
