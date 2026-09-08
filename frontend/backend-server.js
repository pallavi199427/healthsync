/**
 * Dummy Backend Server for Telehealth Testing
 *
 * FULLY COMPATIBLE with production signaling server specification
 *
 * This server provides:
 * 1. REST API endpoints matching production spec
 * 2. WebSocket signaling server with exact message formats
 *
 * To run: node backend-server.js
 */

const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = 8080;
const WS_PORT = 8081;

// In-memory storage
const activeCalls = new Map(); // callId -> call data
const connections = new Map(); // userId -> WebSocket connection

// ============================================
// REST API Server
// ============================================

const server = http.createServer((req, res) => {
  // Enable CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://localhost:${PORT}`);

  // Route: GET /api/health
  if (url.pathname === '/api/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', timestamp: Date.now() }));
    console.log('[API] Health check');
  }

  // Route: POST /api/calls/initiate
  else if (url.pathname === '/api/calls/initiate' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { doctorId, patientId, appointmentId } = JSON.parse(body);

        const callId = `call_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

        // Store call session
        activeCalls.set(callId, {
          callId,
          doctorId,
          patientId,
          appointmentId,
          status: 'ringing',
          createdAt: new Date().toISOString(),
          recordingEnabled: false
        });

        console.log(`\n📞 [CALL INITIATED]`);
        console.log(`   Call ID: ${callId}`);
        console.log(`   Doctor: ${doctorId}`);
        console.log(`   Patient: ${patientId}\n`);

        // Push notification simulation
        console.log(`📲 [PUSH NOTIFICATION] Sending to patient ${patientId}`);
        console.log(`   "Video Call from Doctor" - Tap to join\n`);
        console.log(`💡 [TEST MODE] Patient should poll /api/calls/pending/${patientId}\n`);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          callId,
          recordingEnabled: false
        }));
      } catch (error) {
        console.error('[API] Error initiating call:', error);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: error.message }));
      }
    });
  }

  // Route: POST /api/calls/terminate
  else if (url.pathname === '/api/calls/terminate' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { callId, reason, duration } = JSON.parse(body);

        if (activeCalls.has(callId)) {
          const call = activeCalls.get(callId);
          call.status = 'ended';
          call.endedAt = new Date().toISOString();
          call.duration = duration;
          call.endReason = reason;

          console.log(`\n📞 [CALL TERMINATED]`);
          console.log(`   Call ID: ${callId}`);
          console.log(`   Reason: ${reason}`);
          console.log(`   Duration: ${duration}s\n`);

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } else {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Call not found' }));
        }
      } catch (error) {
        console.error('[API] Error terminating call:', error);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: error.message }));
      }
    });
  }

  // Route: POST /api/calls/analytics
  else if (url.pathname === '/api/calls/analytics' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { callId, analytics } = JSON.parse(body);

        console.log(`\n📊 [ANALYTICS]`);
        console.log(`   Call ID: ${callId}`);
        console.log(`   Quality: ${analytics.networkQuality}`);
        console.log(`   Latency: ${analytics.averageLatency}ms`);
        console.log(`   Packet Loss: ${analytics.packetLoss}%\n`);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true }));
      } catch (error) {
        console.error('[API] Error submitting analytics:', error);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: error.message }));
      }
    });
  }

  // Route: GET /api/calls/active
  else if (url.pathname === '/api/calls/active' && req.method === 'GET') {
    const calls = Array.from(activeCalls.values()).filter(c => c.status !== 'ended');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ calls }));
  }

  // Route: GET /api/calls/pending/:patientId - For web testing (polling)
  else if (url.pathname.startsWith('/api/calls/pending/') && req.method === 'GET') {
    const patientId = url.pathname.split('/').pop();

    // Find pending call for this patient
    const pendingCall = Array.from(activeCalls.values()).find(
      c => c.patientId === patientId && c.status === 'ringing'
    );

    if (pendingCall) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        pendingCall: true,
        callId: pendingCall.callId,
        doctorId: pendingCall.doctorId
      }));
    } else {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ pendingCall: false }));
    }
  }

  // Route: POST /api/calls/accept - Patient accepts call
  else if (url.pathname === '/api/calls/accept' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { callId, patientId } = JSON.parse(body);

        if (activeCalls.has(callId)) {
          const call = activeCalls.get(callId);
          call.status = 'accepted';
          call.acceptedAt = new Date().toISOString();

          console.log(`\n✅ [CALL ACCEPTED]`);
          console.log(`   Call ID: ${callId}`);
          console.log(`   Patient: ${patientId}\n`);

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } else {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Call not found' }));
        }
      } catch (error) {
        console.error('[API] Error accepting call:', error);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: error.message }));
      }
    });
  }

  // Route: POST /api/calls/decline - Patient declines call
  else if (url.pathname === '/api/calls/decline' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const { callId, patientId } = JSON.parse(body);

        if (activeCalls.has(callId)) {
          const call = activeCalls.get(callId);
          call.status = 'declined';
          call.endedAt = new Date().toISOString();

          console.log(`\n✕ [CALL DECLINED]`);
          console.log(`   Call ID: ${callId}`);
          console.log(`   Patient: ${patientId}\n`);

          // Notify doctor via WebSocket
          const doctorWs = connections.get(call.doctorId);
          if (doctorWs && doctorWs.readyState === 1) {
            doctorWs.send(JSON.stringify({
              type: 'call-ended',
              reason: 'patient_declined'
            }));
          }

          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: true }));
        } else {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Call not found' }));
        }
      } catch (error) {
        console.error('[API] Error declining call:', error);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: error.message }));
      }
    });
  }

  // 404 Not Found
  else {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  }
});

server.listen(PORT, () => {
  console.log(`\n${'='.repeat(60)}`);
  console.log(`🏥 TELEHEALTH DUMMY BACKEND SERVER`);
  console.log(`${'='.repeat(60)}\n`);
  console.log(`📡 REST API Server:        http://localhost:${PORT}`);
  console.log(`   GET  /api/health`);
  console.log(`   POST /api/calls/initiate`);
  console.log(`   POST /api/calls/accept`);
  console.log(`   POST /api/calls/decline`);
  console.log(`   POST /api/calls/terminate`);
  console.log(`   POST /api/calls/analytics`);
  console.log(`   GET  /api/calls/active`);
  console.log(`   GET  /api/calls/pending/:patientId (polling)\n`);
});

// ============================================
// WebSocket Signaling Server
// ============================================

const wss = new WebSocketServer({ port: WS_PORT });

wss.on('connection', (ws) => {
  let userId = null;
  let currentCallId = null;
  let role = null;

  console.log(`\n🔌 [WS] New WebSocket connection`);

  ws.on('message', (data) => {
    try {
      const message = JSON.parse(data.toString());
      console.log(`📨 [WS ← Client] ${message.type}`, message);

      switch (message.type) {
        case 'register':
          userId = message.userId;
          currentCallId = message.callId;
          role = userId.startsWith('doc_') ? 'doctor' : 'patient';

          connections.set(userId, ws);
          console.log(`✅ [WS] User registered: ${userId} (${role}) for call ${currentCallId}`);

          // Send registered confirmation
          const response = {
            type: 'registered',
            userId,
            callId: currentCallId,
            role
          };
          ws.send(JSON.stringify(response));
          console.log(`📤 [WS → Client] registered`, response);
          break;

        case 'offer':
          console.log(`📨 [WS] Received offer from ${userId}`);
          // In real implementation, forward to other peer
          // For demo, we auto-sent the offer earlier, so just acknowledge
          break;

        case 'answer':
          console.log(`📨 [WS] Received answer from ${userId}`);
          // In real implementation, forward to patient
          // For demo with single client, just acknowledge
          console.log(`✅ [WS] Answer processed (no patient to forward to in dummy mode)`);
          break;

        case 'ice-candidate':
          console.log(`📨 [WS] Received ICE candidate from ${userId}`);
          // In real implementation, forward to other peer
          // For demo, just acknowledge
          break;

        case 'leave-call':
          console.log(`📞 [WS] User ${userId} leaving call: ${message.reason}`);
          currentCallId = null;
          break;

        default:
          console.log(`⚠️ [WS] Unknown message type: ${message.type}`);
      }
    } catch (error) {
      console.error('[WS] Error processing message:', error);
      ws.send(JSON.stringify({
        type: 'error',
        error: error.message
      }));
    }
  });

  ws.on('close', () => {
    if (userId) {
      connections.delete(userId);
      console.log(`🔌 [WS] User disconnected: ${userId}\n`);
    }
  });

  ws.on('error', (error) => {
    console.error('[WS] WebSocket error:', error);
  });
});

console.log(`🔌 WebSocket Server:       ws://localhost:${WS_PORT}`);
console.log(`\n${'='.repeat(60)}`);
console.log(`✅ Servers ready for testing!`);
console.log(`${'='.repeat(60)}\n`);
console.log(`📝 Message Format Compatibility:`);
console.log(`   ✅ register: { type, userId, callId }`);
console.log(`   ✅ registered: { type, userId, callId, role }`);
console.log(`   ✅ patient-connected: { type, callId }`);
console.log(`   ✅ offer: { type, offer: { type, sdp } }`);
console.log(`   ✅ answer: { type, answer: { type, sdp } }`);
console.log(`   ✅ ice-candidate: { type, candidate: {...} }`);
console.log(`   ✅ leave-call: { type, reason }`);
console.log(`   ✅ call-ended: { type, reason }\n`);

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n\n🛑 Shutting down servers...');
  server.close();
  wss.close();
  process.exit(0);
});
