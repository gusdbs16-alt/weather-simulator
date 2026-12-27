// 실제 Chrome으로 탭을 열어 실행하고 오류·성능을 확인한다 (화면 시험).
// 사용: node scripts/smoke.mjs [탭id] [실행할 모델 시간 s] [스크린샷 경로] [폭] [dark] [페이지에서 먼저 실행할 JS]
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const [, , id = 'gust-front', until = '120', shot = '', width = '1360', dark = '', pre = ''] = process.argv;
const root = path.resolve(import.meta.dirname, '../web'), types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const srv = createServer(async (q, r) => { const f = path.join(root, path.normalize(new URL(q.url, 'http://x').pathname)); try { const b = await readFile(f.endsWith('/') ? f + 'index.html' : f); r.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/html' }); r.end(b); } catch { r.writeHead(404); r.end(); } }).listen(0, '127.0.0.1');
await new Promise(r => srv.once('listening', r)); const port = srv.address().port;
const prof = await mkdtemp(path.join(tmpdir(), 'wsim-')), bin = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ch = spawn(bin, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const ws0 = await new Promise((ok, no) => { let b = ''; ch.stderr.on('data', d => { b += d; const m = b.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); setTimeout(() => no(new Error('Chrome 시작 실패')), 20000); });
const dbg = new URL(ws0).host, tab = (await (await fetch(`http://${dbg}/json`)).json()).find(t => t.type === 'page');
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; }); let n = 0; const wait = new Map(), errs = [];
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)(m); wait.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errs.push(m.params.args.map(a => a.value || a.description).join(' ')); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errs.push(m.params.entry.text + ' ' + (m.params.entry.url || '')); };
const cmd = (method, params = {}) => new Promise(r => { wait.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const ev = async x => { const r = (await cmd('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
let code = 0;
try {
  for (const d of ['Runtime', 'Page', 'Log']) await cmd(d + '.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: +width, height: 900, deviceScaleFactor: 1, mobile: +width < 600 });
  if (dark === 'dark') await cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await cmd('Page.navigate', { url: `http://127.0.0.1:${port}/#${id}` });
  const until_ = async (x, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(x)) return true; await new Promise(r => setTimeout(r, 150)); } return false; };
  if (!await until_('!!(window.__lab && __lab.fr)', 20000)) throw new Error('첫 화면이 뜨지 않음');
  if (pre) await ev(pre);
  await ev(`(()=>{__lab.rate=1e7;__lab.tm=Math.min(__lab.tm,${+until});__lab.setPlay(true)})()`); const t0 = Date.now();
  if (!await until_('__lab.done', 900000)) throw new Error('시간 안에 끝나지 않음');
  const sec = (Date.now() - t0) / 1000, o = await ev('JSON.stringify({t:__lab.fr.t,diag:__lab.fr.diag,health:__lab.fr.health,msg:document.querySelector("#msg").textContent,over:document.documentElement.scrollWidth-innerWidth})');
  console.log(JSON.stringify({ id, 걸린초: +sec.toFixed(1), 배속: +(until / sec).toFixed(0), ...JSON.parse(o) }));
  await ev(`(()=>{__lab.tm=1e9;document.querySelector('[data-l]').click()})()`); if (!await until_('!!(__lab.fr && (__lab.c.lessons[0].play === false ? !__lab.playing && __lab.fr.t === 0 : __lab.fr.t > 0))', 30000)) throw new Error('실험 버튼을 눌러도 계산이 시작되지 않음 (play: false인 실습은 처음 장면이 나오지 않음)'); await ev('__lab.setPlay(false)');
  if (shot) { const m = (await cmd('Page.getLayoutMetrics')).result.cssContentSize; const r = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: +width, height: m.height, scale: 1 } }); await writeFile(shot, Buffer.from(r.result.data, 'base64')); }
} catch (e) { console.error(e.message); code = 1; }
if (errs.length) { console.error('콘솔 오류:', errs); code = 1; }
ws.close(); ch.kill(); srv.close(); await new Promise(r => setTimeout(r, 500)); await rm(prof, { recursive: true, force: true, maxRetries: 5 }); process.exit(code);
