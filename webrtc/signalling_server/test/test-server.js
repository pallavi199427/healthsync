/**
 * Test HTTP Server
 *
 * Serves the test patient app HTML pages
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3000;

const server = http.createServer((req, res) => {
  let filePath = '';

  // Route requests
  if (req.url === '/' || req.url === '/patient') {
    filePath = path.join(__dirname, 'patient', 'native-layer.html');
  } else if (req.url === '/webview' || req.url.startsWith('/webview.html') || req.url.startsWith('/patient/webview.html')) {
    filePath = path.join(__dirname, 'patient', 'webview.html');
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
          <p>Available test page:</p>
          <a href="/patient">📱 Patient App (Test)</a>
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
  console.log('Available page:');
  console.log(`  📱 Patient App: http://localhost:${PORT}/patient`);
  console.log('\n' + '='.repeat(70));
  console.log('\n💡 Quick Start:');
  console.log('  1. Ensure signaling servers are running:');
  console.log('     - Terminal 1: npm start (REST API)');
  console.log('     - Terminal 2: npm run websocket');
  console.log('  2. Open patient app: http://localhost:3000/patient');
  console.log('  3. Use your doctor dashboard to initiate call with:');
  console.log('     - Platform: "web"');
  console.log('     - Push Token: "web_test_patient_123"');
  console.log('  4. Patient app will receive notification automatically');
  console.log('  5. Click Accept to start WebRTC call\n');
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
