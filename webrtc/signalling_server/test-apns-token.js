#!/usr/bin/env node

/**
 * APNS Token Diagnostic Tool
 *
 * Tests an APNS device token across different configurations to identify issues
 *
 * Usage:
 *   node test-apns-token.js <device-token>
 *
 * Example:
 *   node test-apns-token.js 346c9b20ef8f012fa80b6815b63f48ed2e248aa43619f752bc7e53c69c193201
 */

require('dotenv').config();
const apn = require('@parse/node-apn');
const fs = require('fs');

// ANSI color codes for pretty output
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
};

function log(msg, color = 'reset') {
  console.log(`${colors[color]}${msg}${colors.reset}`);
}

function header(msg) {
  console.log('\n' + '='.repeat(80));
  log(msg, 'cyan');
  console.log('='.repeat(80));
}

function subheader(msg) {
  console.log('\n' + '-'.repeat(80));
  log(msg, 'blue');
  console.log('-'.repeat(80));
}

// Get token from command line
const deviceToken = process.argv[2];

if (!deviceToken) {
  log('❌ Error: Device token required', 'red');
  log('\nUsage: node test-apns-token.js <device-token>', 'yellow');
  log('\nExample:', 'yellow');
  log('  node test-apns-token.js 346c9b20ef8f012fa80b6815b63f48ed2e248aa43619f752bc7e53c69c193201', 'yellow');
  process.exit(1);
}

// Validate token format
function validateTokenFormat(token) {
  const issues = [];

  // Check length
  if (token.length !== 64) {
    issues.push(`Invalid length: ${token.length} (expected 64)`);
  }

  // Check hex format
  if (!/^[0-9a-fA-F]{64}$/.test(token)) {
    issues.push('Not a valid hexadecimal string (should only contain 0-9, a-f, A-F)');
  }

  return issues;
}

// Load configuration
const apnsKeyPath = process.env.APNS_KEY_PATH || '/home/ubuntu/healthsync/webrtc/signalling_server/certs/AuthKey.p8';
const apnsKeyId = process.env.APNS_KEY_ID || 'H2GX29U6RR';
const apnsTeamId = process.env.APNS_TEAM_ID || 'F98BAYA772';
const apnsTopic = process.env.APNS_TOPIC || 'com.revival.revival365';
const apnsVoipTopic = process.env.APNS_VOIP_TOPIC || `${apnsTopic}.voip`;

async function testConfiguration(config, testNumber, totalTests) {
  const { production, topic, description } = config;

  subheader(`Test ${testNumber}/${totalTests}: ${description}`);
  log(`Environment: ${production ? 'PRODUCTION (api.push.apple.com)' : 'SANDBOX (api.sandbox.push.apple.com)'}`, 'yellow');
  log(`Topic: ${topic}`, 'yellow');
  log(`Testing...`, 'yellow');

  try {
    // Create provider
    const provider = new apn.Provider({
      token: {
        key: apnsKeyPath,
        keyId: apnsKeyId,
        teamId: apnsTeamId
      },
      production: production,
      requestTimeout: 10000
    });

    // Create test notification
    const notification = new apn.Notification();
    notification.payload = {
      aps: { 'content-available': 1 },
      test: true,
      message: 'APNS Token Diagnostic Test',
      timestamp: Date.now()
    };
    notification.topic = topic;
    notification.pushType = 'voip';
    notification.expiry = Math.floor(Date.now() / 1000) + 60; // Expire in 60 seconds

    // Send
    const startTime = Date.now();
    const result = await provider.send(notification, deviceToken);
    const duration = Date.now() - startTime;

    // Shutdown provider
    provider.shutdown();

    // Check result
    if (result.failed && result.failed.length > 0) {
      const failure = result.failed[0];
      const errorMsg = failure.response?.reason || failure.status || 'Unknown error';

      log(`❌ FAILED (${duration}ms)`, 'red');
      log(`   Error: ${errorMsg}`, 'red');
      log(`   Full failure object:`, 'red');
      log(`   ${JSON.stringify(failure, null, 2)}`, 'red');

      return { success: false, error: errorMsg, duration, fullError: failure };
    } else {
      log(`✅ SUCCESS! (${duration}ms)`, 'green');
      log(`   This configuration WORKS!`, 'green');
      return { success: true, duration };
    }

  } catch (error) {
    log(`❌ EXCEPTION: ${error.message}`, 'red');
    return { success: false, error: error.message };
  }
}

async function runDiagnostics() {
  header('🔍 APNS TOKEN DIAGNOSTIC TOOL');

  // Display configuration
  console.log('\n📋 Configuration:');
  log(`   Key Path: ${apnsKeyPath}`, 'cyan');
  log(`   Key ID: ${apnsKeyId}`, 'cyan');
  log(`   Team ID: ${apnsTeamId}`, 'cyan');
  log(`   Base Topic: ${apnsTopic}`, 'cyan');
  log(`   VoIP Topic: ${apnsVoipTopic}`, 'cyan');

  // Validate certificate exists
  if (!fs.existsSync(apnsKeyPath)) {
    log(`\n❌ ERROR: Certificate file not found at ${apnsKeyPath}`, 'red');
    process.exit(1);
  }
  log(`   ✓ Certificate file exists`, 'green');

  // Display token info
  console.log('\n📱 Device Token:');
  log(`   Token: ${deviceToken}`, 'cyan');
  log(`   Length: ${deviceToken.length} characters`, 'cyan');

  // Validate token format
  const formatIssues = validateTokenFormat(deviceToken);
  if (formatIssues.length > 0) {
    log('\n⚠️  TOKEN FORMAT ISSUES:', 'red');
    formatIssues.forEach(issue => log(`   - ${issue}`, 'red'));
    log('\nProceeding with tests anyway...', 'yellow');
  } else {
    log(`   ✓ Token format is valid (64 hex characters)`, 'green');
  }

  // Test configurations
  const testConfigs = [
    {
      production: true,
      topic: apnsVoipTopic,
      description: 'Production with VoIP topic (com.revival.revival365.voip)'
    },
    {
      production: false,
      topic: apnsVoipTopic,
      description: 'Sandbox with VoIP topic (com.revival.revival365.voip)'
    },
    {
      production: true,
      topic: apnsTopic,
      description: 'Production with base topic (com.revival.revival365)'
    },
    {
      production: false,
      topic: apnsTopic,
      description: 'Sandbox with base topic (com.revival.revival365)'
    }
  ];

  header('🧪 RUNNING TESTS');

  const results = [];
  for (let i = 0; i < testConfigs.length; i++) {
    const result = await testConfiguration(testConfigs[i], i + 1, testConfigs.length);
    results.push({ config: testConfigs[i], result });

    // Small delay between tests
    if (i < testConfigs.length - 1) {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }

  // Summary
  header('📊 TEST SUMMARY');

  const successfulTests = results.filter(r => r.result.success);
  const failedTests = results.filter(r => !r.result.success);

  console.log('');
  log(`Total Tests: ${results.length}`, 'cyan');
  log(`Passed: ${successfulTests.length}`, successfulTests.length > 0 ? 'green' : 'red');
  log(`Failed: ${failedTests.length}`, failedTests.length > 0 ? 'red' : 'green');

  if (successfulTests.length > 0) {
    console.log('\n✅ WORKING CONFIGURATIONS:');
    successfulTests.forEach((test, idx) => {
      log(`\n${idx + 1}. ${test.config.description}`, 'green');
      log(`   Environment: ${test.config.production ? 'PRODUCTION' : 'SANDBOX'}`, 'green');
      log(`   Topic: ${test.config.topic}`, 'green');
    });

    console.log('\n💡 RECOMMENDATION:');
    const firstSuccess = successfulTests[0];
    log(`   Update your .env file to use:`, 'yellow');
    log(`   APNS_PRODUCTION=${firstSuccess.config.production}`, 'yellow');
    log(`   APNS_VOIP_TOPIC=${firstSuccess.config.topic}`, 'yellow');
  }

  if (failedTests.length > 0) {
    console.log('\n❌ FAILED CONFIGURATIONS:');
    failedTests.forEach((test, idx) => {
      log(`\n${idx + 1}. ${test.config.description}`, 'red');
      log(`   Error: ${test.result.error}`, 'red');
    });
  }

  // Diagnosis
  header('🔬 DIAGNOSIS');

  if (successfulTests.length === 0) {
    log('\n❌ No configurations worked. Possible issues:', 'red');
    log('   1. Token is invalid or expired', 'yellow');
    log('   2. Token was generated for a different app/bundle ID', 'yellow');
    log('   3. App was uninstalled/reinstalled (token invalidated)', 'yellow');
    log('   4. Certificate Key ID or Team ID is incorrect', 'yellow');
    log('   5. Token was generated with wrong provisioning profile', 'yellow');

    // Analyze errors
    const badTokenErrors = failedTests.filter(t => t.result.error?.includes('BadDeviceToken'));
    const topicErrors = failedTests.filter(t => t.result.error?.includes('Topic'));

    if (badTokenErrors.length === testConfigs.length) {
      log('\n💡 All tests failed with BadDeviceToken:', 'yellow');
      log('   This suggests the token itself is invalid or for a different app', 'yellow');
      log('   Action: Generate a fresh token from the iOS app', 'yellow');
    } else if (topicErrors.length > 0) {
      log('\n💡 Some tests failed with topic-related errors:', 'yellow');
      log('   This suggests bundle ID mismatch', 'yellow');
      log('   Action: Verify iOS app bundle ID matches the topics being tested', 'yellow');
    }

  } else if (successfulTests.length === 1) {
    log('\n✅ Found exactly ONE working configuration!', 'green');
    const working = successfulTests[0];
    log(`   Use: ${working.config.production ? 'PRODUCTION' : 'SANDBOX'} mode`, 'green');
    log(`   Topic: ${working.config.topic}`, 'green');

  } else {
    log('\n⚠️  Multiple configurations worked. This is unusual.', 'yellow');
    log('   Use the first working configuration listed above.', 'yellow');
  }

  console.log('\n' + '='.repeat(80) + '\n');
}

// Run diagnostics
runDiagnostics()
  .then(() => {
    process.exit(0);
  })
  .catch(error => {
    log(`\n❌ Fatal error: ${error.message}`, 'red');
    console.error(error);
    process.exit(1);
  });
