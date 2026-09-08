require('dotenv').config();
const fs = require('fs');
const https = require('https');
const http = require('http');
const WebSocket = require('ws');

const WS_PORT = process.env.WS_PORT || 8081;

// ============================================================================
// IN-MEMORY CONNECTION STORE
// ============================================================================
const connections = new Map();
const activeCalls = new Map();
// ICE candidate buffer for candidates that arrive before peer connects
// Structure: Map<callId, { forDoctor: [], forPatient: [] }>
const iceCandidateBuffers = new Map();
const MAX_BUFFERED_CANDIDATES = 50; // Prevent memory issues

// ============================================================================
// HTTP/HTTPS SERVER (falls back to HTTP if certs not present)
// ============================================================================
const certsExist = fs.existsSync('/home/ubuntu/certs/privkey.pem') && fs.existsSync('/home/ubuntu/certs/fullchain.pem');
const httpsServer = certsExist
  ? https.createServer({ key: fs.readFileSync('/home/ubuntu/certs/privkey.pem'), cert: fs.readFileSync('/home/ubuntu/certs/fullchain.pem') })
  : http.createServer();

// ============================================================================
// WEBSOCKET SERVER
// ============================================================================
const wss = new WebSocket.Server({ server: httpsServer });

// Add server-level error handler to prevent unhandled 'error' events
wss.on('error', (error) => {
  console.error('[WSS Server Error]', error);
  // Log but don't crash - let the server recover
});

wss.on('connection', (ws) => {
  let userId = null;
  let callId = null;
  let role = null;

  console.log(`[WSS] New connection established`);

  // ------------------- MESSAGE HANDLER -------------------
  ws.on('message', (data) => {
    try {
      const message = JSON.parse(data.toString());
      console.log(`[WSS Received] type=${message.type}, userId=${userId}, callId=${callId}`);

      switch (message.type) {
        case 'register': handleRegister(ws, message); break;
        case 'offer': handleOffer(ws, message); break;
        case 'answer': handleAnswer(ws, message); break;
        case 'ice-candidate': handleIceCandidate(ws, message); break;
        case 'leave-call': handleLeaveCall(ws, message); break;
        default:
          ws.send(JSON.stringify({ type: 'error', error: `Unknown message type: ${message.type}` }));
      }
    } catch (err) {
      console.error('[WSS] Error parsing message:', err);
      ws.send(JSON.stringify({ type: 'error', error: 'Invalid message format' }));
    }
  });

  // ------------------- DISCONNECT HANDLER -------------------
  ws.on('close', () => {
    if (userId && callId) {
      const connectionKey = `${userId}:${callId}`;
      connections.delete(connectionKey);

      const call = activeCalls.get(callId);
      if (call) {
        const otherUserId = userId === call.doctorId ? call.patientId : call.doctorId;
        const otherWs = connections.get(`${otherUserId}:${callId}`);
        if (otherWs && otherWs.readyState === WebSocket.OPEN) {
          otherWs.send(JSON.stringify({ type: 'call-ended', reason: 'peer_disconnected' }));
        }
        activeCalls.delete(callId);
        // Clean up ICE candidate buffer for this call
        iceCandidateBuffers.delete(callId);
      }
      console.log(`[WSS Disconnect] ${connectionKey}`);
    }
  });

  ws.on('error', (err) => console.error('[WSS Error]', err));

  // ------------------- HANDLERS -------------------
  function handleRegister(ws, message) {
    const { userId: msgUserId, callId: msgCallId } = message;
    if (!msgUserId || !msgCallId) return ws.send(JSON.stringify({ type:'error', error:'Missing userId or callId' }));

    // The call must already exist — pre-registered by POST /api/calls/initiate
    // after verifying a signed callToken. A callId with no prior HTTP call means
    // nobody was ever authorized for it, so there is nothing to join as either role.
    let call = activeCalls.get(msgCallId);
    if (!call) {
      return ws.send(JSON.stringify({ type: 'error', error: 'Call not found or not authorized' }));
    }

    userId = msgUserId;
    callId = msgCallId;
    const connectionKey = `${userId}:${callId}`;

    if (!call.doctorConnected && userId === call.doctorId) {
      connections.set(connectionKey, ws);
      call.doctorConnected = true;
      role = 'doctor';
      console.log(`[Register] Doctor joined call ${callId}`);

      // Initialize ICE candidate buffer for this call
      if (!iceCandidateBuffers.has(callId)) {
        iceCandidateBuffers.set(callId, { forDoctor: [], forPatient: [] });
      }
    } else if (!call.patientConnected && userId !== call.doctorId) {
      connections.set(connectionKey, ws);
      call.patientId = userId;
      call.patientConnected = true;
      role = 'patient';
      console.log(`[Register] Patient joined call ${callId}`);

      const doctorWs = connections.get(`${call.doctorId}:${callId}`);
      if (doctorWs && doctorWs.readyState === WebSocket.OPEN) {
        doctorWs.send(JSON.stringify({ type:'patient-connected', callId }));
      }

      // 🔧 CRITICAL FIX: Send buffered ICE candidates to patient who just joined
      const buffer = iceCandidateBuffers.get(callId);
      if (buffer && buffer.forPatient.length > 0) {
        console.log(`[ICE Buffer] Sending ${buffer.forPatient.length} buffered candidates to patient`);
        buffer.forPatient.forEach(candidate => {
          ws.send(JSON.stringify({ type: 'ice-candidate', candidate }));
        });
        buffer.forPatient = []; // Clear buffer after sending
      }
    } else {
      // Either this callId's doctor slot is already taken by someone else, or
      // this userId claims to be the doctor but doesn't match call.doctorId.
      userId = null;
      callId = null;
      return ws.send(JSON.stringify({ type: 'error', error: 'Not authorized to join this call in that role' }));
    }

    ws.send(JSON.stringify({ type:'registered', userId, callId, role }));
  }

  // ------------------- OFFER / ANSWER / ICE / LEAVE -------------------
  function handleOffer(ws, message) {
    const call = activeCalls.get(callId);
    if (!call) return ws.send(JSON.stringify({ type: 'error', error: 'Call not found' }));

    const otherUserId = userId === call.doctorId ? call.patientId : call.doctorId;
    if (!otherUserId) return ws.send(JSON.stringify({ type: 'error', error: 'Other party not connected' }));

    const otherWs = connections.get(`${otherUserId}:${callId}`);
    if (otherWs && otherWs.readyState === WebSocket.OPEN) {
      otherWs.send(JSON.stringify({ type: 'offer', offer: message.offer }));
      console.log(`[Offer] Forwarded from ${userId} to ${otherUserId}`);
    }
  }

  function handleAnswer(ws, message) {
    const call = activeCalls.get(callId);
    if (!call) return ws.send(JSON.stringify({ type: 'error', error: 'Call not found' }));

    const otherUserId = userId === call.doctorId ? call.patientId : call.doctorId;
    if (!otherUserId) return ws.send(JSON.stringify({ type: 'error', error: 'Other party not connected' }));

    const otherWs = connections.get(`${otherUserId}:${callId}`);
    if (otherWs && otherWs.readyState === WebSocket.OPEN) {
      otherWs.send(JSON.stringify({ type: 'answer', answer: message.answer }));
      console.log(`[Answer] Forwarded from ${userId} to ${otherUserId}`);
    }
  }

  function handleIceCandidate(ws, message) {
    const call = activeCalls.get(callId);
    if (!call) {
      console.warn(`[ICE] Call ${callId} not found - ignoring candidate`);
      return ws.send(JSON.stringify({ type: 'error', error: 'Call not found' }));
    }

    const otherUserId = userId === call.doctorId ? call.patientId : call.doctorId;
    const isFromDoctor = userId === call.doctorId;

    // 🔧 CRITICAL FIX: If other peer not connected yet, buffer the ICE candidate
    if (!otherUserId) {
      console.log(`[ICE Buffer] Other peer not connected yet, buffering candidate from ${userId}`);

      // Get or create buffer for this call
      let buffer = iceCandidateBuffers.get(callId);
      if (!buffer) {
        buffer = { forDoctor: [], forPatient: [] };
        iceCandidateBuffers.set(callId, buffer);
      }

      // Buffer candidate for the appropriate peer
      const targetBuffer = isFromDoctor ? buffer.forPatient : buffer.forDoctor;

      // Prevent buffer overflow
      if (targetBuffer.length < MAX_BUFFERED_CANDIDATES) {
        targetBuffer.push(message.candidate);
        console.log(`[ICE Buffer] Buffered (${targetBuffer.length}/${MAX_BUFFERED_CANDIDATES}) for ${isFromDoctor ? 'patient' : 'doctor'}`);
      } else {
        console.warn(`[ICE Buffer] Buffer full! Dropping candidate (max ${MAX_BUFFERED_CANDIDATES})`);
      }
      return;
    }

    const otherWs = connections.get(`${otherUserId}:${callId}`);
    if (otherWs && otherWs.readyState === WebSocket.OPEN) {
      otherWs.send(JSON.stringify({ type: 'ice-candidate', candidate: message.candidate }));
      console.log(`[ICE] Forwarded from ${userId} to ${otherUserId}`);
    } else {
      // Connection exists but WebSocket not ready - buffer it
      console.warn(`[ICE Buffer] Peer ${otherUserId} not ready, buffering candidate`);
      let buffer = iceCandidateBuffers.get(callId);
      if (!buffer) {
        buffer = { forDoctor: [], forPatient: [] };
        iceCandidateBuffers.set(callId, buffer);
      }
      const targetBuffer = isFromDoctor ? buffer.forPatient : buffer.forDoctor;
      if (targetBuffer.length < MAX_BUFFERED_CANDIDATES) {
        targetBuffer.push(message.candidate);
      }
    }
  }

  function handleLeaveCall(ws, message) {
    const call = activeCalls.get(callId);
    if (!call) return;

    const otherUserId = userId === call.doctorId ? call.patientId : call.doctorId;
    if (otherUserId) {
      const otherWs = connections.get(`${otherUserId}:${callId}`);
      if (otherWs && otherWs.readyState === WebSocket.OPEN) {
        otherWs.send(JSON.stringify({ type: 'call-ended', reason: message.reason || 'peer_left' }));
      }
    }

    connections.delete(`${userId}:${callId}`);
    activeCalls.delete(callId);
    // Clean up ICE candidate buffer for this call
    iceCandidateBuffers.delete(callId);
    console.log(`[Leave] ${userId} left call ${callId}`);
  }
});

// ============================================================================
// EXPORT HELPER FUNCTION FOR HTTP FALLBACK
// ============================================================================
/**
 * CRITICAL FIX: Allow HTTP endpoint to notify peer of call end
 * Called from server.js when patient uses HTTP fallback
 */
function notifyPeerOfCallEnd(callId, leavingUserId, reason) {
  try {
    const call = activeCalls.get(callId);
    if (!call) {
      console.log(`[HTTP Notify] Call ${callId} not found (may not have connected yet)`);
      // This is OK - the call might have been initiated but WebSocket never established
      // Clean up any state just in case
      activeCalls.delete(callId);
      iceCandidateBuffers.delete(callId);
      // Return true since there's no peer to notify
      return true;
    }

    // Determine who the other user is
    const otherUserId = leavingUserId === call.doctorId ? call.patientId : call.doctorId;
    if (!otherUserId) {
      console.log(`[HTTP Notify] No other user in call ${callId} (call not fully established)`);
      // Clean up pre-registered call state
      connections.delete(`${leavingUserId}:${callId}`);
      activeCalls.delete(callId);
      iceCandidateBuffers.delete(callId);
      // Return true since there's no peer to notify
      return true;
    }

    // Find the other user's WebSocket connection
    const otherWs = connections.get(`${otherUserId}:${callId}`);
    if (otherWs && otherWs.readyState === WebSocket.OPEN) {
      try {
        // Send call-ended message to the other peer
        otherWs.send(JSON.stringify({
          type: 'call-ended',
          reason: reason || 'peer_left'
        }));

        console.log(`[HTTP Notify] ✅ Sent call-ended to ${otherUserId}`);

        // Clean up call state
        connections.delete(`${leavingUserId}:${callId}`);
        activeCalls.delete(callId);
        iceCandidateBuffers.delete(callId);

        return true;
      } catch (sendError) {
        console.error(`[HTTP Notify] Failed to send message to ${otherUserId}:`, sendError);
        // Still clean up state even if send failed
        connections.delete(`${leavingUserId}:${callId}`);
        activeCalls.delete(callId);
        iceCandidateBuffers.delete(callId);
        return false;
      }
    } else {
      console.log(`[HTTP Notify] ⚠️ Other user ${otherUserId} not connected`);
      return false;
    }
  } catch (error) {
    console.error(`[HTTP Notify] Error:`, error);
    return false;
  }
}

// Export for use in server.js
module.exports = {
  notifyPeerOfCallEnd,
  activeCalls  // Export to allow server.js to pre-register calls
};

// ============================================================================
// START HTTPS + WSS SERVER
// ============================================================================
httpsServer.listen(WS_PORT, '0.0.0.0', () => {
  const protocol = certsExist ? 'wss' : 'ws';
  console.log('='.repeat(60));
  console.log(`🔌 Telehealth Signaling Server - WebSocket${certsExist ? ' (WSS)' : ' (WS - dev mode, no certs found)'}`);
  console.log(`📡 Listening on ${protocol}://0.0.0.0:${WS_PORT}`);
  console.log('='.repeat(60));
});

// Graceful shutdown with timeout
let isShuttingDown = false;

function shutdown(signal) {
  if (isShuttingDown) {
    console.log(`${signal} already in progress, please wait...`);
    return;
  }
  isShuttingDown = true;

  console.log(`\n${signal} received, gracefully shutting down...`);

  // Force exit after 5 seconds if graceful shutdown hangs
  const forceExitTimeout = setTimeout(() => {
    console.log('⚠️  Graceful shutdown timeout - forcing exit');
    process.exit(1);
  }, 5000);

  // Close all active WebSocket connections
  wss.clients.forEach(client => {
    client.close(1000, 'Server shutting down');
  });

  // Close WebSocket server
  wss.close((err) => {
    if (err) {
      console.error('Error closing WebSocket server:', err);
    }

    // Close HTTPS server
    httpsServer.close((err) => {
      if (err) {
        console.error('Error closing HTTPS server:', err);
      }

      console.log('✅ Server closed successfully');
      clearTimeout(forceExitTimeout);
      process.exit(0);
    });
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
