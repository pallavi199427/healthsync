require('dotenv').config();
const fs = require('fs');           // Needed to read certs
const https = require('https');     // Use HTTPS
const http = require('http');       // Use HTTP for local dev
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const path = require('path');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { initializeApnProvider, sendApplePush, sendAppleVoIPPush } = require('./push-ios');
const { sendAndroidPush } = require('./push-android');
const { sendWebPush, getPendingPush } = require('./push-web');
const { notifyPeerOfCallEnd, activeCalls } = require('./websocket');

const app = express();
const PORT = process.env.PORT || 8080;

// Same secret FastAPI signs staff/patient/call tokens with (settings.JWT_SECRET,
// credentials/<env>/.env) — required so this service can verify a call token
// without a database connection or a round-trip back to FastAPI per request.
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.error('❌ JWT_SECRET is not set — /api/calls/initiate cannot verify call tokens and will reject all calls.');
}

/**
 * Verifies a call-authorization token minted by FastAPI's POST /v1/calls/authorize.
 * Returns { staffId, patientId } from the token's own signed claims — never trust
 * doctorId/patientId supplied directly in a request body, since anyone can send those.
 */
function verifyCallToken(token) {
  if (!token || !JWT_SECRET) return null;
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch (err) {
    return null;
  }
  if (payload.purpose !== 'video_call') return null;
  return { staffId: String(payload.sub), patientId: String(payload.patient_id) };
}

// Middleware
// CORS_ALLOWED_ORIGINS: comma-separated list of allowed browser origins (mirrors the
// FastAPI backend's CORS_ALLOW_ORIGINS pattern). Native mobile app WebViews don't send a
// browser Origin header the way a website does, so this only restricts *browser* callers
// (the React dashboard, the test/patient web harness) — it does not affect the iOS/Android
// app's native HTTP calls.
const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    // No Origin header (native app HTTP clients, curl, server-to-server) — allow.
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error(`Origin ${origin} not allowed by CORS`));
    }
  },
}));
app.use(express.json());

// Serve static files from test/patient directory (CSS, JS, etc.)
app.use(express.static(path.join(__dirname, 'test/patient')));

// Simple logging middleware
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
  next();
})

// ============================================================================
// SERVE TEST PATIENT APP
// ============================================================================

// Serve patient app HTML files
app.get('/patient', (req, res) => {
  res.sendFile(path.join(__dirname, 'test/patient/native-layer.html'));
});

app.get('/webview.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'test/patient/webview.html'));
});

// ============================================================================
// REST API ENDPOINTS
// ============================================================================

/**
 * Health check endpoint
 * Used by clients to test network quality
 */
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: Date.now()
  });
});

/**
 * Initiate a call
 * Doctor calls this to start the call and send push notification to patient
 */
app.post('/api/calls/initiate', async (req, res) => {
  try {
    const { callToken, patientPushToken, platform, doctorName, bundleId, callDurationSeconds } = req.body;

    // Identity comes from the verified token's own signed claims, never from
    // client-supplied doctorId/patientId fields — those can't be trusted since
    // this server has no way to check them itself (no DB, no session state).
    const verified = verifyCallToken(callToken);
    if (!verified) {
      return res.status(401).json({
        success: false,
        error: 'Missing or invalid callToken. Call POST /v1/calls/authorize first.'
      });
    }
    const { staffId: doctorId, patientId } = verified;

    // Validate required fields
    if (!patientPushToken || !platform) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: patientPushToken, platform'
      });
    }

    if (!['ios', 'android', 'web'].includes(platform)) {
      return res.status(400).json({
        success: false,
        error: 'Platform must be either "ios", "android", or "web"'
      });
    }

    // Validate iOS requires bundleId
    if (platform === 'ios' && !bundleId) {
      return res.status(400).json({
        success: false,
        error: 'iOS platform requires bundleId field'
      });
    }

    // Parse call duration (default to 10 minutes = 600 seconds if not provided)
    const duration = parseInt(callDurationSeconds, 10) || 600;

    // Generate unique call ID (no prefix)
    const callId = uuidv4();

    // Pre-register call in shared state to prevent race conditions
    // This ensures the call exists before patient connects via WebSocket
    activeCalls.set(callId, {
      doctorId,
      patientId: null,
      doctorConnected: false,
      patientConnected: false,
      initiatedAt: Date.now()
    });

    console.log(`[Call Initiate] callId=${callId}, doctor=${doctorId}, patient=${patientId}, platform=${platform}, duration=${duration}s`);
    console.log(`[Call Pre-Register] Call ${callId} registered in shared state`);

    // Prepare push notification payload
    const pushPayload = {
      callId,
      callUUID: callId, // Same UUID for both
      doctorId,
      doctorName: doctorName || 'Doctor',
      type: 'incoming_call',
      bundleId: bundleId || 'com.stixis.revival365', // Use patient's bundleId or fallback
      callInitiatedAt: Date.now(), // Timestamp when call was initiated
      callDurationSeconds: duration // Dynamic call duration from doctor UI
    };

    // Send platform-specific push notification
    let pushResult;
    if (platform === 'ios') {
      // Use VoIP push for iOS (more reliable for calls, wakes app even when terminated)
      pushResult = await sendAppleVoIPPush(patientPushToken, pushPayload);
    } else if (platform === 'android') {
      pushResult = await sendAndroidPush(patientPushToken, pushPayload);
    } else if (platform === 'web') {
      pushResult = await sendWebPush(patientPushToken, pushPayload);
    }

    if (!pushResult.success) {
      const attempts = pushResult.attempts || 1;
      const errorMessage = attempts > 1
        ? `Failed to send push notification after ${attempts} attempts`
        : 'Failed to send push notification';

      console.error(`[Push Failed] ${pushResult.error} (${attempts} attempts)`);
      return res.status(500).json({
        success: false,
        error: errorMessage,
        details: pushResult.error,
        attempts: attempts,
        retried: pushResult.retried || false
      });
    }

    const attempts = pushResult.attempts || 1;
    const pushDurationMs = pushResult.duration_ms || 0;
    const wasRetried = pushResult.retried || false;

    if (wasRetried) {
      console.log(`[Push Sent] Successfully sent ${platform} push for call ${callId} after ${attempts} attempts (${pushDurationMs}ms)`);
    } else {
      console.log(`[Push Sent] Successfully sent ${platform} push for call ${callId} (${pushDurationMs}ms)`);
    }

    // Return call ID to doctor with push delivery metadata
    res.json({
      success: true,
      callId,
      recordingEnabled: false,
      pushStatus: {
        delivered: true,
        attempts: attempts,
        duration_ms: pushDurationMs,
        retried: wasRetried
      }
    });

  } catch (error) {
    console.error('[Call Initiate Error]', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      details: error.message
    });
  }
});

/**
 * Terminate a call
 * Either party can call this to end the call
 */
app.post('/api/calls/terminate', async (req, res) => {
  try {
    const { callId, reason, duration } = req.body;

    if (!callId) {
      return res.status(400).json({
        success: false,
        error: 'Missing callId'
      });
    }

    console.log(`[Call Terminate] callId=${callId}, reason=${reason}, duration=${duration}s`);

    // In a production system, you would:
    // 1. Update database with end time, reason, duration
    // 2. Notify other participant via WebSocket (handled in websocket.js)
    // 3. Clean up any call-related resources

    res.json({ success: true });

  } catch (error) {
    console.error('[Call Terminate Error]', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      details: error.message
    });
  }
});

/**
 * Submit call analytics (optional)
 * Clients can send quality metrics after the call
 */
app.post('/api/calls/analytics', async (req, res) => {
  try {
    const { callId, analytics } = req.body;

    if (!callId || !analytics) {
      return res.status(400).json({
        success: false,
        error: 'Missing callId or analytics'
      });
    }

    console.log(`[Analytics] callId=${callId}`, analytics);

    // In production: store in database for monitoring/reporting
    // Example:
    // await db.query('INSERT INTO call_analytics (call_id, ...) VALUES ($1, ...)', [...])

    res.json({ success: true });

  } catch (error) {
    console.error('[Analytics Error]', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      details: error.message
    });
  }
});

/**
 * Poll for pending push notifications (Web platform only - for testing)
 * Test patient apps poll this endpoint to check for incoming calls
 */
app.get('/api/push/poll/:webToken', (req, res) => {
  const { webToken } = req.params;

  const push = getPendingPush(webToken);

  if (push) {
    res.json({
      hasPush: true,
      push
    });
  } else {
    res.json({
      hasPush: false
    });
  }
});

/**
 * CRITICAL FIX: Leave call endpoint (HTTP fallback)
 * When WebSocket is down, the patient can still notify the doctor via HTTP POST
 * This endpoint forwards the leave-call message to the doctor's WebSocket connection
 */
app.post('/api/leave-call', async (req, res) => {
  try {
    const { callId, userId, reason } = req.body;

    if (!callId || !userId) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: callId, userId'
      });
    }

    console.log(`[HTTP Leave-Call] callId=${callId}, userId=${userId}, reason=${reason || 'unknown'}`);

    // Notify the other peer via their WebSocket connection
    if (notifyPeerOfCallEnd) {
      const notified = notifyPeerOfCallEnd(callId, userId, reason || 'patient_ended');

      if (notified) {
        console.log(`[HTTP Leave-Call] ✅ Doctor notified successfully`);
        return res.json({
          success: true,
          message: 'Leave-call notification sent'
        });
      } else {
        console.log(`[HTTP Leave-Call] ⚠️ Could not find doctor's WebSocket connection`);
        return res.json({
          success: false,
          message: 'Other peer not connected',
          code: 'PEER_NOT_CONNECTED'
        });
      }
    } else {
      // Fallback: Just acknowledge receipt
      console.log(`[HTTP Leave-Call] ⚠️ WebSocket handler not available`);
      return res.json({
        success: true,
        message: 'Leave-call received (peer notification unavailable)'
      });
    }
  } catch (error) {
    console.error(`[HTTP Leave-Call] Error:`, error);
    return res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

const certsExist = fs.existsSync('/home/ubuntu/certs/privkey.pem') && fs.existsSync('/home/ubuntu/certs/fullchain.pem');
const httpsOptions = certsExist ? {
  key: fs.readFileSync('/home/ubuntu/certs/privkey.pem'),
  cert: fs.readFileSync('/home/ubuntu/certs/fullchain.pem')
} : null;
// ============================================================================
// START SERVER
// ============================================================================

// ============================================================================
// INITIALIZE PUSH NOTIFICATION SERVICES
// ============================================================================

// Initialize APNS provider at startup and validate configuration
console.log('\n' + '='.repeat(60));
console.log('🔧 Initializing Push Notification Services...');
console.log('='.repeat(60));

// Validate APNS environment variables
console.log('\n[APNS Config Check]');
console.log('  APNS_KEY_PATH:', process.env.APNS_KEY_PATH || '❌ NOT SET');
console.log('  APNS_KEY_ID:', process.env.APNS_KEY_ID || '❌ NOT SET');
console.log('  APNS_TEAM_ID:', process.env.APNS_TEAM_ID || '❌ NOT SET');
console.log('  APNS_TOPIC:', process.env.APNS_TOPIC || '❌ NOT SET');
console.log('  APNS_VOIP_TOPIC:', process.env.APNS_VOIP_TOPIC || '❌ NOT SET');
console.log('  APNS_PRODUCTION:', process.env.APNS_PRODUCTION || 'false (sandbox)');

// Check if AuthKey.p8 file exists
if (process.env.APNS_KEY_PATH) {
  const keyPath = path.resolve(process.env.APNS_KEY_PATH);
  const keyExists = fs.existsSync(keyPath);
  console.log('  AuthKey.p8 exists:', keyExists ? `✅ ${keyPath}` : `❌ ${keyPath}`);

  if (!keyExists) {
    console.error('\n❌ ERROR: APNS AuthKey.p8 file not found!');
    console.error('   Expected path:', keyPath);
    console.error('   iOS push notifications will NOT work.\n');
  }
} else {
  console.warn('\n⚠️  WARNING: APNS_KEY_PATH not set in environment');
  console.warn('   iOS push notifications will NOT work.\n');
}

// Initialize APNS provider
const apnProvider = initializeApnProvider();
if (apnProvider) {
  console.log('✅ APNS provider initialized successfully\n');
} else {
  console.error('❌ APNS provider initialization failed\n');
}

console.log('='.repeat(60) + '\n');

// ============================================================================
// START SERVER
// ============================================================================

if (httpsOptions) {
  https.createServer(httpsOptions, app).listen(PORT, '0.0.0.0', () => {
    console.log('='.repeat(60));
    console.log(`🚀 Telehealth Signaling Server - REST API (HTTPS)`);
    console.log(`📡 Listening on https://0.0.0.0:${PORT}/api/health`);
    console.log('='.repeat(60));
  });
} else {
  http.createServer(app).listen(PORT, '0.0.0.0', () => {
    console.log('='.repeat(60));
    console.log(`🚀 Telehealth Signaling Server - REST API (HTTP - dev mode, no certs found)`);
    console.log(`📡 Listening on http://0.0.0.0:${PORT}/api/health`);
    console.log('='.repeat(60));
  });
}

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down gracefully...');
  process.exit(0);
});
