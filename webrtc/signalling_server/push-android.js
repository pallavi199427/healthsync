const admin = require('firebase-admin');
const { GoogleAuth } = require('google-auth-library');
const axios = require('axios');
const fs = require('fs');

// ============================================================================
// FIREBASE CLOUD MESSAGING (FCM) - Android
// ============================================================================

let fcmInitialized = false;
let fcmAuth = null;
let fcmProjectId = null;

/**
 * Initialize Firebase Admin SDK (legacy approach)
 * Call this once at startup if you have Firebase credentials
 */
function initializeFirebase() {
  const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;

  if (!serviceAccountPath) {
    console.warn('[FCM] Missing FIREBASE_SERVICE_ACCOUNT_PATH. Android push notifications will not work.');
    return false;
  }

  try {
    // Check if file exists
    if (!fs.existsSync(serviceAccountPath)) {
      console.error(`[FCM] Service account file not found at: ${serviceAccountPath}`);
      return false;
    }

    const serviceAccount = require(serviceAccountPath);

    // Initialize Firebase Admin SDK
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
      });
    }

    fcmInitialized = true;
    console.log('🤖 [FCM] Firebase Admin SDK initialized successfully');
    console.log(`[FCM] Project ID: ${serviceAccount.project_id}`);
    return true;
  } catch (error) {
    console.error('[FCM] Failed to initialize Firebase:', error.message);
    return false;
  }
}

/**
 * Initialize FCM with Google Auth Library (modern approach)
 * This is an alternative to Firebase Admin SDK
 */
function initializeFcmAuth() {
  const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;

  if (!serviceAccountPath) {
    console.warn('[FCM] Missing FIREBASE_SERVICE_ACCOUNT_PATH. Android push notifications will not work.');
    return false;
  }

  try {
    // Check if file exists
    if (!fs.existsSync(serviceAccountPath)) {
      console.error(`[FCM] Service account file not found at: ${serviceAccountPath}`);
      return false;
    }

    const serviceAccount = require(serviceAccountPath);
    fcmProjectId = serviceAccount.project_id;

    const FCM_SCOPES = ['https://www.googleapis.com/auth/firebase.messaging'];
    fcmAuth = new GoogleAuth({
      keyFile: serviceAccountPath,
      scopes: FCM_SCOPES
    });

    console.log('🤖 [FCM] Google Auth Library initialized successfully');
    console.log(`[FCM] Project ID: ${fcmProjectId}`);
    return true;
  } catch (error) {
    console.error('[FCM] Failed to initialize Google Auth:', error.message);
    return false;
  }
}

/**
 * Send push notification to Android device using Firebase Admin SDK
 *
 * @param {string} fcmToken - Firebase Cloud Messaging token
 * @param {object} payload - { callId, doctorId, doctorName, hasVideo }
 * @returns {Promise<{success: boolean, messageId?: string, error?: string}>}
 */
async function sendAndroidPush(fcmToken, payload) {
  // Initialize Firebase if not already done
  if (!fcmInitialized) {
    const initialized = initializeFirebase();
    if (!initialized) {
      return {
        success: false,
        error: 'FCM not configured. Check FIREBASE_SERVICE_ACCOUNT_PATH environment variable.'
      };
    }
  }

  const { callId, doctorId, doctorName, hasVideo, callInitiatedAt, callDurationSeconds } = payload;

  try {
    const message = {
      token: fcmToken,
      data: {
        callId: callId || '',
        doctorId: doctorId || '',
        doctorName: doctorName || 'Dr. Dashboard',
        hasVideo: String(hasVideo !== undefined ? hasVideo : true),
        callInitiatedAt: String(callInitiatedAt || Date.now()),
        callDurationSeconds: String(callDurationSeconds || 600), // Dynamic duration from doctor UI (default 10 min)
        patientTimeoutSeconds: '30' // Patient has 30 seconds to answer before auto-cancel
      },
      android: {
        priority: 'high'
      }
    };

    console.log(`🤖 [FCM] Sending push for call ${callId}`);
    console.log(`[FCM] Token (first 50 chars): ${fcmToken.substring(0, 50)}...`);
    console.log(`[FCM] Payload:`, JSON.stringify(message.data, null, 2));

    const response = await admin.messaging().send(message);
    console.log(`✅ [FCM] Successfully sent push for call ${callId}. Message ID:`, response);

    return {
      success: true,
      messageId: response
    };

  } catch (error) {
    console.error('❌ [FCM] Error sending push:', error);

    // Enhanced error logging for SenderId mismatch
    if (error.code === 'messaging/mismatched-credential') {
      const serviceAccount = require(process.env.FIREBASE_SERVICE_ACCOUNT_PATH || './certs/firebase-service-account.json');
      console.error('\n🔍 [FCM] SENDER ID MISMATCH DETECTED:');
      console.error(`[FCM] Server Project ID: ${serviceAccount.project_id}`);
      console.error(`[FCM] Server Sender ID: ${serviceAccount.client_id}`);
      console.error(`[FCM] Token (first 50 chars): ${fcmToken.substring(0, 50)}...`);
      console.error('\n[FCM] ⚠️  This token was generated for a DIFFERENT Firebase project!');
      console.error('[FCM] Fix:');
      console.error('[FCM]   1. Verify mobile app google-services.json has:');
      console.error(`[FCM]      - project_id: "${serviceAccount.project_id}"`);
      console.error(`[FCM]      - mobilesdk_app_id contains sender: "${serviceAccount.client_id}"`);
      console.error('[FCM]   2. Uninstall and reinstall the mobile app');
      console.error('[FCM]   3. Generate a NEW FCM token');
      console.error('[FCM]   4. Use the new token in API calls\n');
    }

    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Send push notification to Android device using Google Auth Library
 * This is an alternative to Firebase Admin SDK
 *
 * @param {string} fcmToken - Firebase Cloud Messaging token
 * @param {object} payload - { callId, doctorId, doctorName, hasVideo }
 * @returns {Promise<{success: boolean, messageId?: string, error?: string}>}
 */
async function sendAndroidPushWithAuth(fcmToken, payload) {
  // Initialize FCM Auth if not already done
  if (!fcmAuth) {
    const initialized = initializeFcmAuth();
    if (!initialized) {
      return {
        success: false,
        error: 'FCM not configured. Check FIREBASE_SERVICE_ACCOUNT_PATH environment variable.'
      };
    }
  }

  const { callId, doctorId, doctorName, hasVideo, callInitiatedAt, callDurationSeconds } = payload;

  try {
    // Get access token
    const accessToken = await fcmAuth.getAccessToken();
    const url = `https://fcm.googleapis.com/v1/projects/${fcmProjectId}/messages:send`;

    const messagePayload = {
      message: {
        token: fcmToken,
        data: {
          callId: callId || '',
          doctorId: doctorId || '',
          doctorName: doctorName || 'Dr. Dashboard',
          hasVideo: String(hasVideo !== undefined ? hasVideo : true),
          callInitiatedAt: String(callInitiatedAt || Date.now()),
          callDurationSeconds: String(callDurationSeconds || 600), // Dynamic duration from doctor UI (default 10 min)
          patientTimeout: '30' // Patient has 30 seconds to answer before auto-cancel
        },
        android: {
          priority: 'high'
        }
      }
    };

    console.log(`🤖 [FCM] Sending push via Google Auth for call ${callId}`);
    console.log(`[FCM] Payload:`, JSON.stringify(messagePayload.message.data, null, 2));

    const response = await axios.post(url, messagePayload, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json; UTF-8'
      }
    });

    console.log(`✅ [FCM] Successfully sent push. Response:`, response.data);
    return {
      success: true,
      messageId: response.data?.name || 'unknown'
    };

  } catch (error) {
    console.error('❌ [FCM] Error sending push via Google Auth:',
      error.response ? error.response.data : error.message);
    return {
      success: false,
      error: error.message
    };
  }
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  initializeFirebase,
  initializeFcmAuth,
  sendAndroidPush,
  sendAndroidPushWithAuth
};
