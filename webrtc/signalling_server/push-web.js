/**
 * Web Push Notification Helper (For Testing Only)
 *
 * This module handles "web" platform push notifications for testing.
 * Instead of using APNS/FCM, it stores notifications in memory
 * that test clients can poll for.
 *
 * In production, use push-ios.js or push-android.js instead.
 */

// In-memory storage for pending push notifications
// Format: Map<webToken, pushPayload>
const pendingPushes = new Map();

// Cleanup old pushes after 5 minutes
const PUSH_EXPIRY_MS = 5 * 60 * 1000;

/**
 * Send push notification to web client (stores for polling)
 *
 * @param {string} webToken - Web identifier (e.g., "web_test_patient_123")
 * @param {object} payload - { callId, doctorId, doctorName, type }
 * @returns {Promise<{success: boolean, error?: string}>}
 */
async function sendWebPush(webToken, payload) {
  const { callId, doctorId, doctorName, type, callInitiatedAt, callDurationSeconds } = payload;

  try {
    // Store push notification with timestamp
    pendingPushes.set(webToken, {
      type,
      callId,
      doctorId,
      doctorName,
      callInitiatedAt: callInitiatedAt || Date.now(),
      callDurationSeconds: callDurationSeconds || 600, // Dynamic duration from doctor UI (default 10 min)
      patientTimeoutSeconds: 30, // Patient has 30 seconds to answer before auto-cancel
      timestamp: Date.now()
    });

    console.log(`[WEB PUSH] Stored notification for ${webToken}: ${callId}`);

    // Schedule cleanup after expiry
    setTimeout(() => {
      if (pendingPushes.has(webToken)) {
        const push = pendingPushes.get(webToken);
        if (Date.now() - push.timestamp >= PUSH_EXPIRY_MS) {
          pendingPushes.delete(webToken);
          console.log(`[WEB PUSH] Expired notification for ${webToken}`);
        }
      }
    }, PUSH_EXPIRY_MS);

    return { success: true };

  } catch (error) {
    console.error('[WEB PUSH] Error storing notification:', error);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Get pending push notification for a web client (polling endpoint)
 *
 * @param {string} webToken - Web identifier
 * @returns {object|null} Push payload or null if none pending
 */
function getPendingPush(webToken) {
  const push = pendingPushes.get(webToken);

  if (push) {
    // Delete after retrieval (one-time delivery)
    pendingPushes.delete(webToken);
    console.log(`[WEB PUSH] Retrieved notification for ${webToken}`);
    return push;
  }

  return null;
}

/**
 * Check if there's a pending push without retrieving it
 *
 * @param {string} webToken - Web identifier
 * @returns {boolean}
 */
function hasPendingPush(webToken) {
  return pendingPushes.has(webToken);
}

/**
 * Clear all pending pushes (for testing/cleanup)
 */
function clearAllPushes() {
  const count = pendingPushes.size;
  pendingPushes.clear();
  console.log(`[WEB PUSH] Cleared ${count} pending notifications`);
}

/**
 * Get statistics
 */
function getStats() {
  return {
    pendingCount: pendingPushes.size,
    tokens: Array.from(pendingPushes.keys())
  };
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  sendWebPush,
  getPendingPush,
  hasPendingPush,
  clearAllPushes,
  getStats
};
