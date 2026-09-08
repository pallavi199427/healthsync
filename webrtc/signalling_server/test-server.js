/**
 * Simple HTTP server to host test HTML pages
 *
 * This serves the test-doctor.html and test-patient.html pages
 * so you can test the complete call flow in your browser.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3000;

const server = http.createServer((req, res) => {
  let filePath = '';

  // Route requests
  if (req.url === '/' || req.url === '/doctor') {
    filePath = path.join(__dirname, 'test-doctor.html');
  } else if (req.url === '/patient') {
    filePath = path.join(__dirname, 'test-patient.html');
  } else if (req.url.startsWith('/webview.html')) {
    filePath = path.join(__dirname, 'test/patient/webview.html');
  } else {
    res.writeHead(404, { 'Content-Type': 'text/html' });
    res.end(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>404 - Not Found</title>
        <style>
          body {
            font-family: Arial, sans-serif;
            display: flex;
            justify-content: center;
            align-items: center;
            height: 100vh;
            margin: 0;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
          }
          .container {
            background: white;
            padding: 40px;
            border-radius: 12px;
            text-align: center;
            box-shadow: 0 10px 30px rgba(0,0,0,0.2);
          }
          h1 { color: #667eea; margin-bottom: 20px; }
          p { color: #666; margin-bottom: 30px; }
          a {
            display: inline-block;
            margin: 0 10px;
            padding: 12px 24px;
            background: #667eea;
            color: white;
            text-decoration: none;
            border-radius: 6px;
            font-weight: 600;
          }
          a:hover { background: #5568d3; }
        </style>
      </head>
      <body>
        <div class="container">
          <h1>404 - Page Not Found</h1>
          <p>Available test pages:</p>
          <a href="/doctor">👨‍⚕️ Doctor Dashboard</a>
          <a href="/patient">📱 Patient App</a>
        </div>
      </body>
      </html>
    `);
    return;
  }

  // Read and serve the file
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Error loading page: ' + err.message);
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(content);
  });
});

server.listen(PORT, () => {
  console.log('='.repeat(70));
  console.log('🧪 Telehealth Test Server');
  console.log('='.repeat(70));
  console.log(`\n📡 Server running on: http://localhost:${PORT}\n`);
  console.log('Available pages:');
  console.log(`  👨‍⚕️ Doctor Dashboard:  http://localhost:${PORT}/doctor`);
  console.log(`  📱 Patient App:       http://localhost:${PORT}/patient`);
  console.log('\n' + '='.repeat(70));
  console.log('\n💡 Testing Instructions:');
  console.log('  1. Start signaling servers (server.js + websocket.js)');
  console.log('  2. Open doctor page in one browser tab');
  console.log('  3. Open patient page in another browser tab');
  console.log('  4. Click "Start Call" on doctor page');
  console.log('  5. Click "Simulate Push" on patient page');
  console.log('  6. Click "Accept" on patient page');
  console.log('  7. Watch the WebRTC connection establish!\n');
  console.log('='.repeat(70));
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('\nSIGTERM received, shutting down test server...');
  server.close(() => {
    console.log('Test server closed');
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  console.log('\nSIGINT received, shutting down test server...');
  server.close(() => {
    console.log('Test server closed');
    process.exit(0);
  });
});
