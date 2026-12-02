const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, 'animal_data_150.json');
const IMAGE_DIR = path.join(ROOT, 'animal_images');
const PORT = Number(process.env.PORT || 3000);
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || '';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5';
const AI_PROVIDER = (process.env.AI_PROVIDER || 'gemini').toLowerCase();

if (!fs.existsSync(IMAGE_DIR)) fs.mkdirSync(IMAGE_DIR, { recursive: true });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function callGeminiOnce(prompt) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 8192 }
  };
  let r;
  try {
    r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch (networkError) {
    const cause = networkError && networkError.cause ? ` (${networkError.cause.code || networkError.cause.message || networkError.cause})` : '';
    console.error('[Gemini] 連線失敗：', networkError.message, cause);
    const err = new Error(`無法連線到 Gemini API：${networkError.message}${cause}`);
    err.code = 'ai_error';
    throw err;
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const message = (data && data.error && data.error.message) || `Gemini API 回應 ${r.status}`;
    console.error(`[Gemini] API 回應錯誤（HTTP ${r.status}）：`, message);
    const err = new Error(message);
    err.code = r.status === 429 || r.status === 503 ? 'rate_limited' : r.status === 401 || r.status === 403 ? 'not_granted' : 'ai_error';
    throw err;
  }
  const finishReason = data && data.candidates && data.candidates[0] && data.candidates[0].finishReason;
  if (finishReason === 'MAX_TOKENS') { console.error('[Gemini] 回應被截斷：finishReason=MAX_TOKENS'); const err = new Error('Gemini 回應被截斷（內容太長），請重試或簡化資料'); err.code = 'ai_error'; throw err; }
  if (finishReason === 'SAFETY' || finishReason === 'RECITATION') { console.error(`[Gemini] 回應被擋：finishReason=${finishReason}`); const err = new Error('Gemini 因安全策略拒絕這次請求'); err.code = 'ai_error'; throw err; }
  const text = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts.map(p => p.text || '').join('');
  if (!text) { console.error('[Gemini] 沒有回傳內容，完整回應：', JSON.stringify(data)); const err = new Error('Gemini 沒有回傳內容'); err.code = 'ai_error'; throw err; }
  return text;
}

async function callGemini(prompt) {
  try {
    return await callGeminiOnce(prompt);
  } catch (error) {
    if (error.code === 'rate_limited') {
      console.error('Gemini 過載／額度限制，1.5 秒後重試一次：', error.message);
      await sleep(1500);
      return callGeminiOnce(prompt);
    }
    throw error;
  }
}

async function callClaudeOnce(prompt) {
  let r;
  try {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: CLAUDE_MODEL, max_tokens: 8192, messages: [{ role: 'user', content: prompt }] })
    });
  } catch (networkError) {
    const cause = networkError && networkError.cause ? ` (${networkError.cause.code || networkError.cause.message || networkError.cause})` : '';
    console.error('[Claude] 連線失敗：', networkError.message, cause);
    const err = new Error(`無法連線到 Claude API：${networkError.message}${cause}`);
    err.code = 'ai_error';
    throw err;
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const message = (data && data.error && data.error.message) || `Claude API 回應 ${r.status}`;
    console.error(`[Claude] API 回應錯誤（HTTP ${r.status}）：`, message);
    const err = new Error(message);
    err.code = r.status === 429 || r.status === 529 ? 'rate_limited' : r.status === 401 || r.status === 403 ? 'not_granted' : 'ai_error';
    throw err;
  }
  if (data.stop_reason === 'max_tokens') { console.error('[Claude] 回應被截斷：stop_reason=max_tokens'); const err = new Error('Claude 回應被截斷（內容太長），請重試或簡化資料'); err.code = 'ai_error'; throw err; }
  const text = Array.isArray(data.content) ? data.content.filter(b => b.type === 'text').map(b => b.text || '').join('') : '';
  if (!text) { console.error('[Claude] 沒有回傳內容，完整回應：', JSON.stringify(data)); const err = new Error('Claude 沒有回傳內容'); err.code = 'ai_error'; throw err; }
  return text;
}

async function callClaude(prompt) {
  try {
    return await callClaudeOnce(prompt);
  } catch (error) {
    if (error.code === 'rate_limited') {
      console.error('Claude 過載／額度限制，1.5 秒後重試一次：', error.message);
      await sleep(1500);
      return callClaudeOnce(prompt);
    }
    throw error;
  }
}

async function callAI(prompt) {
  return AI_PROVIDER === 'claude' ? callClaude(prompt) : callGemini(prompt);
}

function readAnimals() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch { return []; }
}

function writeAnimals(animals) {
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(animals, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

function imageFor(subid) {
  const file = fs.readdirSync(IMAGE_DIR).find(name => path.parse(name).name === subid);
  return file ? `/animal_images/${encodeURIComponent(file)}` : null;
}

function withImage(animal) {
  return { ...animal, imageUrl: imageFor(animal.animal_subid) };
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; if (body.length > 30 * 1024 * 1024) reject(new Error('request too large')); });
    req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error('invalid json')); } });
    req.on('error', reject);
  });
}

function saveImage(subid, image) {
  if (!image || !image.data) return imageFor(subid);
  const match = String(image.data).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) throw new Error('imageData must be a base64 data URL');
  const ext = ({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' })[match[1]] || '.bin';
  const safeSubid = String(subid).replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${safeSubid}${ext}`;
  for (const old of fs.readdirSync(IMAGE_DIR)) {
    if (path.parse(old).name === safeSubid && old !== fileName) fs.unlinkSync(path.join(IMAGE_DIR, old));
  }
  fs.writeFileSync(path.join(IMAGE_DIR, fileName), Buffer.from(match[2], 'base64'));
  return `/animal_images/${encodeURIComponent(fileName)}`;
}

async function api(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/ai/status') {
    const model = AI_PROVIDER === 'claude' ? CLAUDE_MODEL : GEMINI_MODEL;
    const hasKey = AI_PROVIDER === 'claude' ? !!ANTHROPIC_API_KEY : !!GEMINI_API_KEY;
    return json(res, 200, { provider: AI_PROVIDER, model, hasKey });
  }
  if (req.method === 'POST' && pathname === '/api/ai/scenario') {
    const hasKey = AI_PROVIDER === 'claude' ? !!ANTHROPIC_API_KEY : !!GEMINI_API_KEY;
    if (!hasKey) return json(res, 400, { error: `伺服器尚未設定 ${AI_PROVIDER === 'claude' ? 'ANTHROPIC_API_KEY' : 'GEMINI_API_KEY'} 環境變數`, code: 'not_granted' });
    const body = await readBody(req);
    if (!body.prompt) return json(res, 400, { error: 'prompt is required' });
    try {
      const text = await callAI(body.prompt);
      return json(res, 200, { text });
    } catch (error) {
      console.error(`${AI_PROVIDER} 呼叫失敗：`, error.message);
      return json(res, error.code === 'rate_limited' ? 429 : error.code === 'not_granted' ? 401 : 502, { error: error.message, code: error.code || 'ai_error' });
    }
  }

  const animals = readAnimals();
  if (req.method === 'GET' && pathname === '/api/animals') return json(res, 200, animals.map(withImage));

  const match = pathname.match(/^\/api\/animals\/([^/]+)$/);
  const subid = match ? decodeURIComponent(match[1]) : null;

  if (req.method === 'POST' && pathname === '/api/animals') {
    const body = await readBody(req);
    const id = String(body.animal_subid || `LOCAL-${Date.now()}`).trim();
    if (!id) return json(res, 400, { error: 'animal_subid is required' });
    if (animals.some(a => a.animal_subid === id)) return json(res, 409, { error: 'animal_subid already exists' });
    const animal = { ...body, animal_subid: id, animal_createtime: body.animal_createtime || new Date().toISOString().slice(0, 10) };
    delete animal.image;
    const imageUrl = saveImage(id, body.image);
    if (imageUrl) animal.album_file = imageUrl;
    delete animal.imageData;
    writeAnimals([...animals, animal]);
    return json(res, 201, { ...withImage(animal), imageUrl });
  }

  if (match && req.method === 'PUT') {
    const index = animals.findIndex(a => a.animal_subid === subid);
    if (index < 0) return json(res, 404, { error: 'animal not found' });
    const body = await readBody(req);
    const updated = { ...animals[index], ...body, animal_subid: animals[index].animal_subid };
    delete updated.image;
    const imageUrl = saveImage(subid, body.image);
    if (imageUrl) updated.album_file = imageUrl;
    delete updated.imageData;
    animals[index] = updated;
    writeAnimals(animals);
    return json(res, 200, withImage(updated));
  }

  if (match && req.method === 'DELETE') {
    const index = animals.findIndex(a => a.animal_subid === subid);
    if (index < 0) return json(res, 404, { error: 'animal not found' });
    animals.splice(index, 1);
    for (const file of fs.readdirSync(IMAGE_DIR)) if (path.parse(file).name === subid) fs.unlinkSync(path.join(IMAGE_DIR, file));
    writeAnimals(animals);
    return json(res, 200, { ok: true, animal_subid: subid });
  }
  return json(res, 404, { error: 'route not found' });
}

function staticFile(res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\//, '');
  const target = path.resolve(ROOT, decodeURIComponent(relative));
  if (!target.startsWith(ROOT) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) return false;
  const ext = path.extname(target).toLowerCase();
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };
  res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
  fs.createReadStream(target).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url.pathname);
    if (!staticFile(res, url.pathname)) json(res, 404, { error: 'not found' });
  } catch (error) {
    console.error(error);
    json(res, 500, { error: error.message || 'server error' });
  }
});

server.listen(PORT, () => {
  console.log(`相遇後端已啟動：http://localhost:${PORT}`);
  if (AI_PROVIDER === 'claude') {
    console.log(ANTHROPIC_API_KEY ? `Claude AI 已啟用（模型：${CLAUDE_MODEL}）` : '未設定 ANTHROPIC_API_KEY，情境互動會使用示範情境（啟動前執行：AI_PROVIDER=claude ANTHROPIC_API_KEY=你的key node server.js）');
  } else {
    console.log(GEMINI_API_KEY ? `Gemini AI 已啟用（模型：${GEMINI_MODEL}）` : '未設定 GEMINI_API_KEY，情境互動會使用示範情境（啟動前執行：GEMINI_API_KEY=你的key node server.js）');
  }
});
