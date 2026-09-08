#!/usr/bin/env node

/**
 * APNS Topic Discovery Tool
 *
 * Tries different topic variations to find the correct one
 */

require('dotenv').config();
const apn = require('@parse/node-apn');

const deviceToken = process.argv[2] || '346c9b20ef8f012fa80b6815b63f48ed2e248aa43619f752bc7e53c69c193201';

const apnsKeyPath = process.env.APNS_KEY_PATH;
const apnsKeyId = process.env.APNS_KEY_ID;
const apnsTeamId = process.env.APNS_TEAM_ID;

console.log('🔍 Testing different topic variations in SANDBOX mode...\n');

// Topic variations to try
const topicVariations = [
  'com.revival.revival365',
  'com.revival.revival365.voip',
  'com.revival.revival365.dev',
  'com.revival.revival365.dev.voip',
  'com.revival.revival365-dev',
  'com.revival.revival365-dev.voip',
  'com.revival.healthsync',
  'com.revival.healthsync.voip',
];

async function testTopic(topic, index, total) {
  try {
    const provider = new apn.Provider({
      token: {
        key: apnsKeyPath,
        keyId: apnsKeyId,
        teamId: apnsTeamId
      },
      production: false, // SANDBOX
      requestTimeout: 10000
    });

    const notification = new apn.Notification();
    notification.payload = { aps: { 'content-available': 1 }, test: true };
    notification.topic = topic;
    notification.pushType = 'voip';
    notification.expiry = Math.floor(Date.now() / 1000) + 60;

    console.log(`[${index}/${total}] Testing: ${topic.padEnd(40)} ... `);

    const result = await provider.send(notification, deviceToken);
    provider.shutdown();

    if (result.failed && result.failed.length > 0) {
      const failure = result.failed[0];
      const error = failure.response?.reason || failure.status || JSON.stringify(failure);
      console.log(`❌ ${error}`);
      return { topic, success: false, error, fullError: failure };
    } else {
      console.log(`✅ SUCCESS!`);
      return { topic, success: true };
    }
  } catch (error) {
    console.log(`❌ ${error.message}`);
    return { topic, success: false, error: error.message };
  }
}

async function run() {
  const results = [];

  for (let i = 0; i < topicVariations.length; i++) {
    const result = await testTopic(topicVariations[i], i + 1, topicVariations.length);
    results.push(result);
    await new Promise(resolve => setTimeout(resolve, 300));
  }

  console.log('\n' + '='.repeat(80));
  console.log('📊 RESULTS:');
  console.log('='.repeat(80));

  const successes = results.filter(r => r.success);
  const failures = results.filter(r => !r.success);

  if (successes.length > 0) {
    console.log('\n✅ WORKING TOPICS:');
    successes.forEach(s => {
      console.log(`   ✓ ${s.topic}`);
    });
    console.log('\n💡 UPDATE YOUR .env FILE:');
    console.log(`   APNS_PRODUCTION=false`);
    if (successes[0].topic.endsWith('.voip')) {
      console.log(`   APNS_VOIP_TOPIC=${successes[0].topic}`);
      console.log(`   APNS_TOPIC=${successes[0].topic.replace('.voip', '')}`);
    } else {
      console.log(`   APNS_TOPIC=${successes[0].topic}`);
      console.log(`   APNS_VOIP_TOPIC=${successes[0].topic}.voip`);
    }
  } else {
    console.log('\n❌ NO WORKING TOPICS FOUND');
    console.log('\nThis means:');
    console.log('   1. The token is for a completely different bundle ID');
    console.log('   2. The token is expired/invalid');
    console.log('   3. The app needs to regenerate the token');
  }

  console.log('\n');
}

run().catch(console.error);
