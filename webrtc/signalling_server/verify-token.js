/**
 * Debug script to verify FCM token details
 * Run: node verify-token.js <FCM_TOKEN>
 */

const admin = require('firebase-admin');
const serviceAccount = require('./certs/firebase-service-account.json');

// Initialize Firebase Admin
if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
  });
}

const token = process.argv[2];

if (!token) {
  console.error('Usage: node verify-token.js <FCM_TOKEN>');
  process.exit(1);
}

console.log('\n=== Server Configuration ===');
console.log('Project ID:', serviceAccount.project_id);
console.log('Sender ID:', serviceAccount.client_id);
console.log('\n=== Testing Token ===');
console.log('Token:', token.substring(0, 50) + '...');

// Try sending a test message
admin.messaging().send({
  token: token,
  data: {
    test: 'verification'
  }
})
.then((response) => {
  console.log('\n✅ SUCCESS: Token is valid for this project');
  console.log('Message ID:', response);
})
.catch((error) => {
  console.log('\n❌ ERROR:', error.code);
  console.log('Message:', error.message);

  if (error.code === 'messaging/mismatched-credential') {
    console.log('\n🔍 DIAGNOSIS:');
    console.log('The FCM token was generated for a DIFFERENT Firebase project.');
    console.log('\nFix:');
    console.log('1. Verify google-services.json has project_id: webrtc-test-f1c1b');
    console.log('2. In your mobile app, clear app data or uninstall/reinstall');
    console.log('3. Generate a NEW FCM token');
    console.log('4. The token should match sender ID: 117668305901740597116');
  }
});
