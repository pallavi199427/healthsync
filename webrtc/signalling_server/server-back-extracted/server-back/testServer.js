// testServer.js - Tier 4 Super Robust (Logging & Disconnect Handling)

// --- 1. Dependencies ---
const express = require('express');
const apn = require('apn');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https'); // Added for HTTPS support
const { Server } = require('socket.io');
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
console.log('🍏 APN Provider configured.');

const FCM_SERVICE_ACCOUNT_FILE = path.join(__dirname, '../../certs/firebase-service-account.json');
const FCM_PROJECT_ID = 'webrtc-test-f1c1b';
const FCM_SCOPES = ['https://www.googleapis.com/auth/firebase.messaging'];
let fcmAuth;
if (fs.existsSync(FCM_SERVICE_ACCOUNT_FILE)) {
    fcmAuth = new GoogleAuth({ keyFile: FCM_SERVICE_ACCOUNT_FILE, scopes: FCM_SCOPES });
    console.log('🤖 FCM Provider configured.');
} else {
    console.warn('⚠️ fcm.json not found. Android push notifications will be disabled.');
}

// --- 3. Data Management ---
const PATIENTS_FILE = path.join(__dirname, 'patients.json');
const WEBRTC_CONFIG_FILE = path.join(__dirname, 'callConfig.json');
let patients = {};
let webRTCConfig = {};

function loadData() {
  try {
    if (fs.existsSync(PATIENTS_FILE)) {
      patients = JSON.parse(fs.readFileSync(PATIENTS_FILE, 'utf8'));
      console.log('✅ Patient data loaded.');
    }
    if (fs.existsSync(WEBRTC_CONFIG_FILE)) {
      webRTCConfig = JSON.parse(fs.readFileSync(WEBRTC_CONFIG_FILE, 'utf8')).connection || {};
      console.log('✅ WebRTC config loaded.');
    } else {
      throw new Error('callConfig.json not found.');
    }
  } catch (err) {
    console.error('❌ FATAL: Could not load data files:', err.message);
    process.exit(1);
  }
}

function savePatients() {
  fs.writeFile(PATIENTS_FILE, JSON.stringify(patients, null, 2), err => {
    if (err) console.error('❌ Error saving patient data:', err);
  });
}

// --- 4. Express & Socket.IO Server Setup ---
const app = express();

// SSL/HTTPS Configuration
const sslOptions = {
  key: fs.readFileSync('/home/ubuntu/certs/privkey.pem'),
  cert: fs.readFileSync('/home/ubuntu/certs/fullchain.pem')
};

const server = https.createServer(sslOptions, app);
console.log('🔐 HTTPS Server configured with SSL certificates');

const allowedOrigins = process.env.ALLOWED_ORIGINS || 'http://localhost:3000,http://localhost:5173,https://revival365.ddns.net,https://revival365.ddns.net:3000';
console.log(`🔒 Allowed CORS Origins: ${allowedOrigins}`);
const io = new Server(server, {
  cors: {
    origin: allowedOrigins.split(','),
    methods: ["GET", "POST"],
    credentials: true
  },
});

// Add CORS middleware for Express HTTP routes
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
app.use(express.static(path.join(__dirname, 'public')));

let doctorSocket = null;
let connectedUsers = {}; // { socketId: { username, role, lastPing, inCallWith } }

// --- 5. Signaling Logic (Socket.IO) ---
io.on('connection', (socket) => {
  console.log(`[Signaling] New connection: ${socket.id}`);

  socket.on('join', ({ username, role }) => {
    console.log(`[Signaling] User '${username}' joined as '${role}' with ID ${socket.id}`);
    connectedUsers[socket.id] = { username, role, lastPing: Date.now(), inCallWith: null };

    if (role === 'doctor') {
      doctorSocket = socket;
      console.log(`[Signaling] 👨‍⚕️ Doctor registered: ${socket.id}`);
    }
    if (doctorSocket) {
      io.to(doctorSocket.id).emit('user-list', Object.values(connectedUsers).map(u => u.username));
    }
  });

  socket.on('heartbeat', () => {
    if (connectedUsers[socket.id]) {
        connectedUsers[socket.id].lastPing = Date.now();
    }
  });

  // Relay signaling messages
  socket.on('call-user', (data) => {
    console.log(`[Signaling] Relaying 'call-user' from ${data.from} to doctor.`);
    if (doctorSocket) io.to(doctorSocket.id).emit('call-user', data);
  });
  socket.on('call-answered', ({ to, answer }) => {
    console.log(`[Signaling] Relaying 'call-answered' from doctor to ${to}.`);
    const targetSocketId = Object.keys(connectedUsers).find(id => connectedUsers[id].username === to);
    if (targetSocketId) io.to(targetSocketId).emit('call-answered', { from: 'doctor', answer });
  });
  socket.on('ice-candidate', ({ to, candidate }) => {
    const fromUsername = connectedUsers[socket.id]?.username || 'Unknown';
    console.log(`[Signaling] Relaying 'ice-candidate' from ${fromUsername} to ${to}.`);
    const targetIsDoctor = to === 'doctor';
    const targetSocket = targetIsDoctor ? doctorSocket : Object.values(io.sockets.sockets).find(s => connectedUsers[s.id]?.username === to);
    if (targetSocket) targetSocket.emit('ice-candidate', { from: fromUsername, candidate });
  });
  socket.on('call-ended', ({ to }) => {
    console.log(`[Signaling] Relaying 'call-ended' to ${to}.`);
    const targetSocketId = Object.keys(connectedUsers).find(id => connectedUsers[id].username === to);
    if(targetSocketId) io.to(targetSocketId).emit('call-ended');
  });

  socket.on('disconnect', () => {
    const disconnectedUser = connectedUsers[socket.id];
    const username = disconnectedUser?.username;
    console.log(`[Signaling] User '${username || 'Unknown'}' disconnected.`);

    // --- ROBUSTNESS FIX: If the disconnected user was in a call, notify the other party. ---
    if (disconnectedUser && disconnectedUser.inCallWith) {
        console.log(`[Signaling] Disconnected user ${username} was in a call with ${disconnectedUser.inCallWith}. Notifying other party.`);
        const otherPartyName = disconnectedUser.inCallWith;
        const otherPartySocket = otherPartyName === 'doctor' ? doctorSocket : Object.values(io.sockets.sockets).find(s => connectedUsers[s.id]?.username === otherPartyName);
        if (otherPartySocket) {
            otherPartySocket.emit('call-ended', { reason: 'Other user disconnected' });
        }
    }

    delete connectedUsers[socket.id];
    if (socket.id === doctorSocket?.id) {
      doctorSocket = null;
      console.log(`[Signaling] 👨‍⚕️ Doctor has disconnected.`);
    }
    if (doctorSocket) {
      io.to(doctorSocket.id).emit('user-list', Object.values(connectedUsers).map(u => u.username));
    }
  });
});

setInterval(() => {
    const now = Date.now();
    const timeout = 60000; // 1 minute
    Object.keys(connectedUsers).forEach(socketId => {
        if (now - (connectedUsers[socketId].lastPing || 0) > timeout) {
            console.log(`[Heartbeat] Pruning stale user due to no heartbeat: ${connectedUsers[socketId].username}`);
            io.sockets.sockets.get(socketId)?.disconnect(true);
        }
    });
}, 30000); // Check every 30 seconds

// --- 6. API Endpoints ---
const authenticateDoctor = (req, res, next) => {
    const apiKey = req.headers['x-api-key'];
    if (apiKey === 'SECRET_DOCTOR_API_KEY') {
        console.log(`[Security] Doctor API request authenticated successfully.`);
        return next();
    }
    console.warn(`[Security] Unauthorized API request attempt. Missing or invalid API key.`);
    res.status(401).json({ error: 'Unauthorized' });
};

app.get('/api/webrtc-config', authenticateDoctor, (req, res) => res.json(webRTCConfig));
app.get('/api/patients', authenticateDoctor, (req, res) => {
    const patientList = Object.keys(patients).map(name => ({ name, platform: patients[name].platform || 'default' }));
    res.json(patientList);
});
app.post('/api/register', (req, res) => {
    const { name, platform, pushToken, bundleId } = req.body;
    console.log(`[API] Received registration request for user: ${name}`);
    if (!name || !platform || !pushToken) return res.status(400).json({ error: 'Missing required fields.' });
    if (platform === 'ios' && !bundleId) return res.status(400).json({ error: 'iOS requires a bundleId.' });
    patients[name] = { platform, pushToken };
    if (platform === 'ios') patients[name].bundleId = bundleId;
    savePatients();
    console.log(`[API] Patient ${name} registered successfully.`);
    res.status(200).json({ message: `Patient ${name} registered.` });
});

// --- 7. Push Notification Logic ---
async function sendApnsPush(patient, callUUID) {
    const note = new apn.Notification();
    note.payload = { aps: { 'content-available': 1 }, callUUID, callerName: 'Dr. Dashboard' };
    note.topic = `${patient.bundleId}.voip`;
    note.pushType = 'voip';
    console.log(`[Push] Sending APNs VoIP push to ${patient.bundleId} for call ${callUUID}`);
    return apnProvider.send(note, patient.pushToken);
}
async function sendFcmPush(patient, callUUID) {
    if (!fcmAuth) throw new Error('FCM not configured.');
    const accessToken = await fcmAuth.getAccessToken();
    const url = `https://fcm.googleapis.com/v1/projects/${FCM_PROJECT_ID}/messages:send`;
    const payload = {
        message: {
            token: patient.pushToken,
            data: { callerName: 'Dr. Dashboard', callUUID },
            android: { priority: 'high' }
        }
    };
    console.log(`[Push] Sending FCM push for call ${callUUID}`);
    return axios.post(url, payload, { headers: { 'Authorization': `Bearer ${accessToken}` } });
}

async function invalidatePatientToken(patientName) {
    if (patients[patientName]) {
        console.warn(`[Push] Invalidating stale push token for patient: ${patientName}`);
        delete patients[patientName].pushToken;
        savePatients();
    }
}

// MODIFIED ENDPOINT: Accept patient data in request body (no patients.json lookup)
app.post('/api/sendPush', async (req, res) => {
    const { patientId, pushToken, platform, bundleId, patientName } = req.body;

    console.log(`[Push] Received push request for patient: ${patientId} (${patientName || 'Unknown'})`);

    // Validate required fields
    if (!pushToken || !platform) {
        return res.status(400).json({ error: 'Missing required fields: pushToken and platform are required.' });
    }

    if (platform === 'ios' && !bundleId) {
        return res.status(400).json({ error: 'iOS requires bundleId field.' });
    }

    const callUUID = crypto.randomUUID();
    const patient = { pushToken, platform, bundleId }; // Use data from request body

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
            return res.status(400).json({ error: `Unsupported platform: ${platform}` });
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
        console.error('❌ Push notification failed:', err.response ? err.response.data : err.message);
        res.status(500).json({
            success: false,
            error: 'Push send error',
            details: err.message
        });
    }
});

app.post('/api/callDeclined', (req, res) => {
    const { username } = req.body;
    console.log(`[API] Received call-declined notification from ${username}`);
    if (doctorSocket && username) {
        io.to(doctorSocket.id).emit('call-declined', { from: username });
    }
    res.sendStatus(200);
});

// --- 8. Start Server ---
const PORT = process.env.PORT || 8443;
const HOST = process.env.HOST || '0.0.0.0'; // Listen on all network interfaces
loadData();
server.listen(PORT, HOST, () => {
  console.log(`✅ Telehealth Server started successfully`);
  console.log(`   - Local:   http://localhost:${PORT}`);
  console.log(`   - Network: http://${HOST}:${PORT}`);
  console.log(`   - External: https://revival365.ddns.net:${PORT}`);
});
