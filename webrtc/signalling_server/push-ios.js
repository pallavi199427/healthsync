const apn = require('@parse/node-apn');
const fs = require('fs');

// ============================================================================
// APPLE PUSH NOTIFICATION SERVICE (APNS) - iOS
// ============================================================================

let apnProvider = null;

/**
 * Initialize APNS provider
 * Call this once at startup if you have APNS credentials
 */
function initializeApnProvider() {
  const apnsKeyPath = process.env.APNS_KEY_PATH;
  const apnsKeyId = process.env.APNS_KEY_ID;
  const apnsTeamId = process.env.APNS_TEAM_ID;
  const apnsTopic = process.env.APNS_TOPIC; // Your app bundle ID

  if (!apnsKeyPath || !apnsKeyId || !apnsTeamId || !apnsTopic) {
    console.warn('[APNS] Missing configuration. iOS push notifications will not work.');
    console.warn('[APNS] Required env vars: APNS_KEY_PATH, APNS_KEY_ID, APNS_TEAM_ID, APNS_TOPIC');
    return null;
  }

  try {
    // Check if key file exists
    if (!fs.existsSync(apnsKeyPath)) {
      console.error(`[APNS] Key file not found at: ${apnsKeyPath}`);
      return null;
    }

    apnProvider = new apn.Provider({
      token: {
        key: apnsKeyPath,
        keyId: apnsKeyId,
        teamId: apnsTeamId
      },
      production: process.env.APNS_PRODUCTION === 'true',
      requestTimeout: 45000, // 45 seconds timeout (increased for network latency)
      connectionRetryLimit: 5, // Retry connection 5 times
      heartBeat: 30000 // Ping every 30 seconds (better health monitoring)
    });

    console.log('🍏 [APNS] Provider initialized successfully');
    console.log(`[APNS] ========================================`);
    console.log(`[APNS] CONFIGURATION DETAILS:`);
    console.log(`[APNS] Production mode: ${process.env.APNS_PRODUCTION === 'true'}`);
    console.log(`[APNS] Environment: ${process.env.APNS_PRODUCTION === 'true' ? 'PRODUCTION (api.push.apple.com)' : 'SANDBOX (api.sandbox.push.apple.com)'}`);
    console.log(`[APNS] Key ID: ${apnsKeyId}`);
    console.log(`[APNS] Team ID: ${apnsTeamId}`);
    console.log(`[APNS] Topic: ${apnsTopic}`);
    console.log(`[APNS] VoIP Topic: ${process.env.APNS_VOIP_TOPIC || apnsTopic + '.voip'}`);
    console.log(`[APNS] ========================================`);
    return apnProvider;
  } catch (error) {
    console.error('[APNS] Failed to initialize provider:', error.message);
    return null;
  }
}

/**
 * Force APNS provider to refresh its HTTP/2 connection
 * Call this when you suspect the connection is stale (e.g., after timeout)
 */
function refreshApnConnection() {
  if (apnProvider && apnProvider.client) {
    console.log('[APNS] Forcing connection refresh (destroying stale session)...');
    try {
      // Destroy the HTTP/2 session to force reconnection on next send
      if (apnProvider.client.session) {
        apnProvider.client.session.destroy();
      }
    } catch (error) {
      console.warn('[APNS] Error destroying session:', error.message);
    }
  }
}

/**
 * Send VoIP push notification to iOS device
 * VoIP pushes wake the app even when terminated and have higher priority
 *
 * @param {string} deviceToken - APNS device token
 * @param {object} payload - { callId, callUUID, doctorId, doctorName, bundleId }
 * @param {number} retryCount - Internal retry counter (default 0)
 * @returns {Promise<{success: boolean, sent?: array, failed?: array, error?: string, attempts?: number, duration_ms?: number, retried?: boolean}>}
 */
async function sendAppleVoIPPush(deviceToken, payload, retryCount = 0) {
  const MAX_RETRIES = 2; // 3 total attempts (1 initial + 2 retries)
  const startTime = Date.now();
  // Initialize provider if not already done
  if (!apnProvider) {
    apnProvider = initializeApnProvider();
  }

  // If still no provider, return error
  if (!apnProvider) {
    console.error('[APNS] Cannot send push - provider not initialized');
    return {
      success: false,
      error: 'APNS provider not configured. Check environment variables.',
      attempts: retryCount + 1,
      duration_ms: Date.now() - startTime
    };
  }

  const { callId, callUUID, doctorId, doctorName, bundleId, callInitiatedAt, callDurationSeconds } = payload;

  try {
    // Create VoIP notification
    const notification = new apn.Notification();
    notification.payload = {
      aps: { 'content-available': 1 },
      callUUID: callUUID || callId,
      callerName: doctorName || 'Dr. Dashboard',
      callId,
      doctorId,
      type: 'voip_call',
      handle: 'generic',
      callInitiatedAt: callInitiatedAt || Date.now(),
      callDurationSeconds: callDurationSeconds || 600, // Dynamic duration from doctor UI (default 10 min)
      patientTimeoutSeconds: 30 // Patient has 30 seconds to answer before auto-cancel
    };
    // Use VoIP topic if available, otherwise append .voip to regular topic
    const voipTopic = process.env.APNS_VOIP_TOPIC || `${bundleId || process.env.APNS_TOPIC}.voip`;
    notification.topic = voipTopic;
    notification.pushType = 'voip';

    console.log(`📱 [APNS] Sending VoIP push to ${voipTopic} for call ${callUUID || callId} (attempt ${retryCount + 1}/${MAX_RETRIES + 1})`);
    console.log(`[APNS] 🔍 DEBUG INFO:`);
    console.log(`[APNS]   - Device Token: ${deviceToken.substring(0, 20)}...${deviceToken.substring(deviceToken.length - 10)}`);
    console.log(`[APNS]   - Token Length: ${deviceToken.length} chars`);
    console.log(`[APNS]   - Expected: 64 hex characters`);
    console.log(`[APNS]   - VoIP Topic: ${voipTopic}`);
    console.log(`[APNS]   - Environment: ${process.env.APNS_PRODUCTION === 'true' ? 'PRODUCTION' : 'SANDBOX'}`);
    console.log(`[APNS]   - Bundle ID: ${bundleId || process.env.APNS_TOPIC}`);

    // Send notification
    const result = await apnProvider.send(notification, deviceToken);

    // Check for failures
    if (result.failed && result.failed.length > 0) {
      result.failed.forEach(f => {
        console.error('❌ [APNS] VoIP Failure. Full failure object:', JSON.stringify(f, null, 2));
      });

      const failure = result.failed[0];
      const errorMsg = failure.response?.reason
        || failure.status
        || failure.error?.message
        || failure.error
        || 'Unknown APNS error';

      // Provide diagnostic guidance based on error
      console.error(`\n[APNS] 🔍 DIAGNOSTIC GUIDANCE FOR ERROR: ${errorMsg}`);
      if (errorMsg === 'BadDeviceToken') {
        console.error(`[APNS] ⚠️  BadDeviceToken means:`);
        console.error(`[APNS]     1. Token is invalid/malformed/expired`);
        console.error(`[APNS]     2. ENVIRONMENT MISMATCH: Production token sent to sandbox (or vice versa)`);
        console.error(`[APNS]     3. Token doesn't match the bundle ID/topic`);
        console.error(`[APNS]     4. App was uninstalled/reinstalled (token invalidated)`);
        console.error(`[APNS] 💡 Current environment: ${process.env.APNS_PRODUCTION === 'true' ? 'PRODUCTION' : 'SANDBOX'}`);
        console.error(`[APNS] 💡 Current topic: ${voipTopic}`);
        console.error(`[APNS] 💡 If app is from Diawi (Ad Hoc/Enterprise): Use PRODUCTION mode`);
        console.error(`[APNS] 💡 If app is from Xcode (Development): Use SANDBOX mode`);
      } else if (errorMsg === 'DeviceTokenNotForTopic') {
        console.error(`[APNS] ⚠️  DeviceTokenNotForTopic means:`);
        console.error(`[APNS]     Token is valid but for a different bundle ID`);
        console.error(`[APNS] 💡 Expected topic: ${voipTopic}`);
        console.error(`[APNS] 💡 Check if iOS app bundle ID matches`);
      } else if (errorMsg === 'Unregistered') {
        console.error(`[APNS] ⚠️  Unregistered means:`);
        console.error(`[APNS]     App was deleted or token was revoked`);
      }
      console.error(`[APNS]\n`);

      // Check if error is retryable (timeout, stream cancel, or network errors)
      const isRetryable =
        String(errorMsg).includes('timeout') ||
        String(errorMsg).includes('ETIMEDOUT') ||
        String(errorMsg).includes('ERR_HTTP2_STREAM_CANCEL') ||
        String(errorMsg).includes('stream') ||
        String(errorMsg).includes('write failed') ||
        String(errorMsg).includes('InternalServerError');

      if (isRetryable && retryCount < MAX_RETRIES) {
        const delay = Math.min(1000 * Math.pow(2, retryCount), 4000);  // Exponential backoff: 1s, 2s, 4s
        console.log(`⚠️ [APNS] Retryable error detected: "${errorMsg}". Retrying in ${delay}ms... (attempt ${retryCount + 2}/${MAX_RETRIES + 1})`);

        // Force reconnection by destroying the stale session
        refreshApnConnection();

        await new Promise(resolve => setTimeout(resolve, delay));
        return sendAppleVoIPPush(deviceToken, payload, retryCount + 1);
      }

      const duration = Date.now() - startTime;
      console.error(`❌ [APNS] Final failure after ${retryCount + 1} attempts (${duration}ms): ${errorMsg}`);
      return {
        success: false,
        sent: result.sent,
        failed: result.failed,
        error: errorMsg,
        attempts: retryCount + 1,
        duration_ms: duration,
        retried: retryCount > 0
      };
    }

    const duration = Date.now() - startTime;
    const successMsg = retryCount > 0
      ? `✅ [APNS] Successfully sent VoIP push for call ${callUUID || callId} after ${retryCount + 1} attempts (${duration}ms)`
      : `✅ [APNS] Successfully sent VoIP push for call ${callUUID || callId} (${duration}ms)`;
    console.log(successMsg);

    return {
      success: true,
      sent: result.sent,
      failed: result.failed,
      attempts: retryCount + 1,
      duration_ms: duration,
      retried: retryCount > 0
    };

  } catch (error) {
    console.error('❌ [APNS] Error sending VoIP push:', error);

    // Check if error is retryable
    const isRetryable =
      error.message?.includes('timeout') ||
      error.message?.includes('ETIMEDOUT') ||
      error.message?.includes('ERR_HTTP2_STREAM_CANCEL') ||
      error.message?.includes('write failed') ||
      error.code === 'ETIMEDOUT' ||
      error.code === 'ERR_HTTP2_STREAM_CANCEL';

    if (isRetryable && retryCount < MAX_RETRIES) {
      const delay = Math.min(1000 * Math.pow(2, retryCount), 4000);
      console.log(`⚠️ [APNS] Retryable exception: "${error.message}". Retrying in ${delay}ms... (attempt ${retryCount + 2}/${MAX_RETRIES + 1})`);

      // Force reconnection
      refreshApnConnection();

      await new Promise(resolve => setTimeout(resolve, delay));
      return sendAppleVoIPPush(deviceToken, payload, retryCount + 1);
    }

    const duration = Date.now() - startTime;
    return {
      success: false,
      error: error.message,
      attempts: retryCount + 1,
      duration_ms: duration,
      retried: retryCount > 0
    };
  }
}

/**
 * Send regular alert push notification to iOS device
 *
 * @param {string} deviceToken - APNS device token
 * @param {object} payload - { callId, doctorId, doctorName, type }
 * @param {number} retryCount - Internal retry counter (default 0)
 * @returns {Promise<{success: boolean, sent?: array, failed?: array, error?: string, attempts?: number, duration_ms?: number, retried?: boolean}>}
 */
async function sendApplePush(deviceToken, payload, retryCount = 0) {
  const MAX_RETRIES = 2; // 3 total attempts (1 initial + 2 retries)
  const startTime = Date.now();

  // Initialize provider if not already done
  if (!apnProvider) {
    apnProvider = initializeApnProvider();
  }

  // If still no provider, return error
  if (!apnProvider) {
    console.error('[APNS] Cannot send push - provider not initialized');
    return {
      success: false,
      error: 'APNS provider not configured. Check environment variables.',
      attempts: retryCount + 1,
      duration_ms: Date.now() - startTime
    };
  }

  const { callId, doctorId, doctorName, type, callInitiatedAt, callDurationSeconds } = payload;

  try {
    // Create notification
    const notification = new apn.Notification({
      alert: {
        title: `Video Call from ${doctorName}`,
        body: 'Tap to join your consultation'
      },
      sound: 'default',
      badge: 1,
      category: 'INCOMING_CALL',
      priority: 10, // High priority
      pushType: 'alert',
      payload: {
        type,
        callId,
        doctorId,
        doctorName,
        callInitiatedAt: callInitiatedAt || Date.now(),
        callDurationSeconds: callDurationSeconds || 600, // Dynamic duration from doctor UI (default 10 min)
        patientTimeout: 30 // Patient has 30 seconds to answer before auto-cancel
      }
    });

    // Set topic (bundle ID)
    notification.topic = process.env.APNS_TOPIC;

    console.log(`📱 [APNS] Sending alert push for call ${callId} (attempt ${retryCount + 1}/${MAX_RETRIES + 1})`);
    console.log(`[APNS] Device token: ${deviceToken?.substring(0, 20)}...`);
    console.log(`[APNS] Topic: ${notification.topic}`);

    // Send notification
    const result = await apnProvider.send(notification, deviceToken);

    // Check for failures
    if (result.failed && result.failed.length > 0) {
      const failure = result.failed[0];
      console.error('❌ [APNS] Alert send failed. Full failure object:', JSON.stringify(failure, null, 2));

      // Extract error message from various possible locations
      const errorMsg = failure.response?.reason
        || failure.status
        || failure.error?.message
        || failure.error
        || 'Unknown APNS error';

      // Check if error is retryable
      const isRetryable =
        String(errorMsg).includes('timeout') ||
        String(errorMsg).includes('ETIMEDOUT') ||
        String(errorMsg).includes('ERR_HTTP2_STREAM_CANCEL') ||
        String(errorMsg).includes('stream') ||
        String(errorMsg).includes('write failed') ||
        String(errorMsg).includes('InternalServerError');

      if (isRetryable && retryCount < MAX_RETRIES) {
        const delay = Math.min(1000 * Math.pow(2, retryCount), 4000);
        console.log(`⚠️ [APNS] Retryable error detected: "${errorMsg}". Retrying in ${delay}ms... (attempt ${retryCount + 2}/${MAX_RETRIES + 1})`);

        // Force reconnection
        refreshApnConnection();

        await new Promise(resolve => setTimeout(resolve, delay));
        return sendApplePush(deviceToken, payload, retryCount + 1);
      }

      const duration = Date.now() - startTime;
      console.error(`❌ [APNS] Final failure after ${retryCount + 1} attempts (${duration}ms): ${errorMsg}`);
      return {
        success: false,
        sent: result.sent,
        failed: result.failed,
        error: errorMsg,
        attempts: retryCount + 1,
        duration_ms: duration,
        retried: retryCount > 0
      };
    }

    const duration = Date.now() - startTime;
    const successMsg = retryCount > 0
      ? `✅ [APNS] Successfully sent alert push for call ${callId} after ${retryCount + 1} attempts (${duration}ms)`
      : `✅ [APNS] Successfully sent alert push for call ${callId} (${duration}ms)`;
    console.log(successMsg);

    return {
      success: true,
      sent: result.sent,
      failed: result.failed,
      attempts: retryCount + 1,
      duration_ms: duration,
      retried: retryCount > 0
    };

  } catch (error) {
    console.error('❌ [APNS] Error sending push:', error);

    // Check if error is retryable
    const isRetryable =
      error.message?.includes('timeout') ||
      error.message?.includes('ETIMEDOUT') ||
      error.message?.includes('ERR_HTTP2_STREAM_CANCEL') ||
      error.message?.includes('write failed') ||
      error.code === 'ETIMEDOUT' ||
      error.code === 'ERR_HTTP2_STREAM_CANCEL';

    if (isRetryable && retryCount < MAX_RETRIES) {
      const delay = Math.min(1000 * Math.pow(2, retryCount), 4000);
      console.log(`⚠️ [APNS] Retryable exception: "${error.message}". Retrying in ${delay}ms... (attempt ${retryCount + 2}/${MAX_RETRIES + 1})`);

      // Force reconnection
      refreshApnConnection();

      await new Promise(resolve => setTimeout(resolve, delay));
      return sendApplePush(deviceToken, payload, retryCount + 1);
    }

    const duration = Date.now() - startTime;
    return {
      success: false,
      error: error.message,
      attempts: retryCount + 1,
      duration_ms: duration,
      retried: retryCount > 0
    };
  }
}

/**
 * Shutdown APNS provider (call this on server shutdown)
 */
function shutdownApnProvider() {
  if (apnProvider) {
    apnProvider.shutdown();
    console.log('[APNS] Provider shut down');
  }
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  initializeApnProvider,
  sendApplePush,
  sendAppleVoIPPush,
  shutdownApnProvider
};
