// Simple proxy server — keeps the Anthropic API key server-side
// Run: node server.js
// Then start Vite dev server separately: npm run dev (in blind-spot-react/)

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

// Load .env file if present
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  fs.readFileSync(envPath, 'utf8').split('\n').forEach(line => {
    const [key, ...rest] = line.split('=');
    if (key && rest.length) process.env[key.trim()] = rest.join('=').trim();
  });
}

const PORT = 3001;
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;

if (!ANTHROPIC_API_KEY) {
  console.error('ERROR: ANTHROPIC_API_KEY is not set.');
  console.error('Add it to Blind Spot/.env (same folder as server.js), then run: npm run server');
  process.exit(1);
}

const server = http.createServer((req, res) => {
  // CORS for Vite dev server
  res.setHeader('Access-Control-Allow-Origin', 'http://localhost:5173');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === 'POST' && req.url === '/api/score') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      let prompt, maxTokens;
      try {
        ({ prompt, maxTokens } = JSON.parse(body));
      } catch {
        res.writeHead(400);
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
        return;
      }

      const payload = JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: maxTokens ?? 1024,
        messages: [{ role: 'user', content: prompt }],
      });

      const options = {
        hostname: 'api.anthropic.com',
        path: '/v1/messages',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
          'Content-Length': Buffer.byteLength(payload),
        },
      };

      const apiReq = https.request(options, apiRes => {
        let data = '';
        apiRes.on('data', chunk => { data += chunk; });
        apiRes.on('end', () => {
          if (apiRes.statusCode !== 200) {
            res.writeHead(apiRes.statusCode ?? 500);
            res.end(data);
            return;
          }
          try {
            const parsed = JSON.parse(data);
            // Anthropic format: content[0].text
            const text = parsed.content?.[0]?.text ?? '';
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ text }));
          } catch {
            res.writeHead(500);
            res.end(JSON.stringify({ error: 'Failed to parse Anthropic response' }));
          }
        });
      });

      apiReq.on('error', err => {
        console.error('Anthropic API error:', err.message);
        res.writeHead(502);
        res.end(JSON.stringify({ error: err.message }));
      });

      apiReq.write(payload);
      apiReq.end();
    });
    return;
  }

  res.writeHead(404);
  res.end(JSON.stringify({ error: 'Not found' }));
});

server.listen(PORT, () => {
  console.log(`Blind Spot proxy server running on http://localhost:${PORT}`);
  console.log('Start the Vite dev server separately: cd blind-spot-react && npm run dev');
});
