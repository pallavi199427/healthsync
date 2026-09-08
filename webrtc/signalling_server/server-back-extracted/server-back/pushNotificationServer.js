// Push Notification Server - Simplified (HTTPS only)

// --- 1. Dependencies ---
const express = require('express');
const apn = require('apn');
const path = require('path');
const fs = require('fs');
const https = require('https');
const { GoogleAuth } = require('google-auth-library');
const axios = require('axios');
const crypto = require('crypto');

// --- 2. APNs & FCM Configuration ---
const apnOptions = {
  token: {
    key: path.join(__dirname, 'AuthKey.p8'),
    keyId: 'H2GX29U6RR',
    teamId: 'F98BAYA772'
  },
  production: false
};
const apnProvider = new apn.Provider(apnOptions);
console.log('🍏 APNs Provider configured.');

const FCM_SERVICE_ACCOUNT_FILE = path.join(__dirname, '../../certs/firebase-service-account.json');
const FCM_PROJECT_ID = 'webrtc-test-f1c1b';
const FCM_SCOPES = ['https://www.googleapis.com/auth/firebase.messaging'];
let fcmAuth;

if (fs.existsSync(FCM_SERVICE_ACCOUNT_FILE)) {
    fcmAuth = new GoogleAuth({ keyFile: FCM_SERVICE_ACCOUNT_FILE, scopes: FCM_SCOPES });
    console.log('🤖 FCM Provider configured.');
} else {
    console.warn('⚠️  fcm.json not found. Android push notifications will be disabled.');
}

// --- 3. Express & HTTPS Server Setup ---
const app = express();

// SSL/HTTPS Configuration
const sslOptions = {
  key: fs.readFileSync('/home/ubuntu/certs/privkey.pem'),
  cert: fs.readFileSync('/home/ubuntu/certs/fullchain.pem')
};

const server = https.createServer(sslOptions, app);
console.log('🔐 HTTPS Server configured with SSL certificates');

// CORS Configuration
const allowedOrigins = process.env.ALLOWED_ORIGINS ||
  'http://localhost:3000,http://localhost:5173,https://revival365.ddns.net,https://revival365.ddns.net:3000';
console.log(`🔒 Allowed CORS Origins: ${allowedOrigins}`);

// CORS Middleware
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const allowedOriginsList = allowedOrigins.split(',');

  if (allowedOriginsList.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-api-key');
  res.setHeader('Access-Control-Allow-Credentials', 'true');

  // Handle preflight
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }

  next();
});

app.use(express.json());

// --- 4. Push Notification Functions ---
async function sendApnsPush(patient, callUUID) {
    const note = new apn.Notification();
    note.payload = {
      aps: { 'content-available': 1 },
      callUUID,
      callerName: 'Dr. Dashboard'
    };
    note.topic = `${patient.bundleId}.voip`;
    note.pushType = 'voip';

    console.log(`[Push] Sending APNs VoIP push to ${patient.bundleId} for call ${callUUID}`);
    return apnProvider.send(note, patient.pushToken);
}

async function sendFcmPush(patient, callUUID) {
    if (!fcmAuth) {
      throw new Error('FCM not configured.');
    }

    const accessToken = await fcmAuth.getAccessToken();
    const url = `https://fcm.googleapis.com/v1/projects/${FCM_PROJECT_ID}/messages:send`;
    const payload = {
        message: {
            token: patient.pushToken,
            data: {
              callerName: 'Dr. Dashboard',
              callUUID
            },
            android: { priority: 'high' }
        }
    };

    console.log(`[Push] Sending FCM push for call ${callUUID}`);
    return axios.post(url, payload, {
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });
}

// --- 5. API Endpoints ---

// Health Check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    service: 'Push Notification Server',
    timestamp: new Date().toISOString()
  });
});

// Send Push Notification (Main Endpoint)
app.post('/api/sendPush', async (req, res) => {
    const { patientId, pushToken, platform, bundleId, patientName } = req.body;

    console.log(`[Push] Received push request for patient: ${patientId} (${patientName || 'Unknown'})`);

    // Validate required fields
    if (!pushToken || !platform) {
        return res.status(400).json({
          error: 'Missing required fields: pushToken and platform are required.'
        });
    }

    if (platform === 'ios' && !bundleId) {
        return res.status(400).json({
          error: 'iOS requires bundleId field.'
        });
    }

    const callUUID = crypto.randomUUID();
    const patient = { pushToken, platform, bundleId };

    try {
        let result;

        if (platform === 'ios') {
            console.log(`📱 Sending APNs push to iOS patient: ${patientId}`);
            const apnsResponse = await sendApnsPush(patient, callUUID);

            if (apnsResponse.failed.length > 0) {
                apnsResponse.failed.forEach(f => {
                    console.error('❌ APNs Failure:', {
                        device: f.device,
                        status: f.status,
                        response: f.response,
                        error: f.error
                    });
                });
            }

            result = {
                sent: apnsResponse.sent,
                failed: apnsResponse.failed
            };
        } else if (platform === 'android') {
            console.log(`🤖 Sending FCM push to Android patient: ${patientId}`);
            const fcmResponse = await sendFcmPush(patient, callUUID);
            result = {
                sent: [pushToken],
                messageId: fcmResponse.data?.name || 'unknown'
            };
        } else {
            return res.status(400).json({
              error: `Unsupported platform: ${platform}`
            });
        }

        console.log('✅ Push sent successfully:', result);
        res.json({
            success: true,
            result,
            patientId,
            platform,
            callUUID
        });

    } catch (err) {
        console.error('❌ Push notification failed:',
          err.response ? err.response.data : err.message);
        res.status(500).json({
            success: false,
            error: 'Push send error',
            details: err.message
        });
    }
});

// --- 6. Start Server ---
const PORT = process.env.PORT || 8443;
const HOST = process.env.HOST || '0.0.0.0';

server.listen(PORT, HOST, () => {
  console.log(`✅ Push Notification Server started successfully`);
  console.log(`   - Local:   https://localhost:${PORT}`);
  console.log(`   - Network: https://${HOST}:${PORT}`);
  console.log(`   - External: https://revival365.ddns.net:${PORT}`);
  console.log(`\n📱 Available endpoints:`);
  console.log(`   - GET  /api/health`);
  console.log(`   - POST /api/sendPush`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('🛑 SIGTERM signal received: closing HTTP server');
  server.close(() => {
    console.log('✅ HTTP server closed');
    process.exit(0);
  });
});
