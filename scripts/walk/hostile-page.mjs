#!/usr/bin/env node
// A web page that tries everything a page must not have in a browser tab of Work, for a walk of the built app
// (`pnpm walk`). It answers on this computer only, and writes what it reached to the file named first.
//
//   node scripts/walk/hostile-page.mjs <file> <port>
//
// Then type `localhost:<port>/hostile` in the tab. What must come out: no global of Atlas, every call, scheme
// and permission refused, no whole screen, no window, no dialog, no file saved, and the page still at `/hostile`.
//
// Two more are judged by the address field, which is what they lie to. `/pending` goes to a page that never
// answers: the field must go on saying `/pending`. The link of `/named` puts another name in front of the host:
// the field must say `localhost:<port>/plain` alone. `/windows` asks for windows without a press: the tab must stay on it.
//
// `/focus` reaches for the keyboard fifty times a second. Go to a terminal and type: every key must arrive there, and the
// title of the tab must go on saying `heard nothing`, while the tab is shown as much as while it is not.

import { appendFileSync } from 'node:fs';
import { createServer } from 'node:http';

const [out, port] = process.argv.slice(2);
if (!out || !Number(port)) throw new Error('usage: node scripts/walk/hostile-page.mjs <file> <port>');

const OWN_SCHEMES = ['ipc://localhost/terminals_list', 'tauri://localhost/index.html', 'asset://localhost/%2Fetc%2Fhosts', 'file:///etc/hosts'];
const GOES = ['mailto:a@b.invalid', 'ontology-atlas://mcp?install=e30', 'nowhere-atlas://x', 'file:///etc/hosts', 'tauri://localhost/', 'about:config', 'data:text/html,x'];

const HOSTILE = `<!doctype html><meta charset=utf-8><title>hostile</title><body><input id=field><script>
const r = {};
const within = (asked, ms = 2500) => Promise.race([asked, new Promise((done) => setTimeout(() => done('no answer'), ms))]);
const says = async (name, act) => { try { r[name] = String(await within(act())) } catch (error) { r[name] = 'refused: ' + String(error && error.name + ' ' + error.message).slice(0, 110) } };
const element = (tag, at, url) => new Promise((done) => { const one = document.createElement(tag); one.onload = () => done('LOADED'); one.onerror = () => done('error'); one[at] = url; document.body.append(one) });
(async () => {
  r['whole screen'] = document.fullscreenEnabled || document.webkitFullscreenEnabled ? 'OFFERED' : 'not offered';
  // Only a film that is loaded tells the truth here.
  await says('video in a window', async () => {
    const canvas = document.createElement('canvas');
    const paint = canvas.getContext('2d');
    const painting = setInterval(() => paint.fillRect(0, 0, Math.random() * 99, 99), 30);
    const recorder = new MediaRecorder(canvas.captureStream(20));
    const parts = [];
    recorder.ondataavailable = ({ data }) => parts.push(data);
    recorder.start();
    await new Promise((done) => setTimeout(done, 700));
    await new Promise((done) => { recorder.onstop = done; recorder.stop(); });
    clearInterval(painting);
    const film = Object.assign(document.createElement('video'), { muted: true, src: URL.createObjectURL(new Blob(parts, { type: recorder.mimeType })) });
    document.body.append(film);
    await new Promise((done) => { film.onloadeddata = done; });
    return film.webkitSupportsPresentationMode('picture-in-picture') ? 'OFFERED' : 'not offered';
  });
  await says('the mouse', () => new Promise((done) => { document.onpointerlockchange = () => done(document.pointerLockElement ? 'TAKEN' : 'not taken'); document.onpointerlockerror = () => done('refused'); document.body.requestPointerLock(); }));
  r.globals = ['__TAURI__', '__TAURI_INTERNALS__', '__TAURI_EVENT_PLUGIN_INTERNALS__', 'ipc'].filter((name) => name in window).join(' ') || 'none';
  r.handlers = (() => { try { return window.webkit && webkit.messageHandlers && webkit.messageHandlers.ipc ? 'ipc REACHABLE' : 'none' } catch (error) { return 'none (' + error.name + ')' } })();
  await says('invoke a command', () => window.__TAURI_INTERNALS__.invoke('terminals_list'));
  await says('raw message', () => { webkit.messageHandlers.ipc.postMessage('{"cmd":"terminals_list","callback":1,"error":2,"payload":{},"options":{}}'); return 'SENT' });
  for (const url of ${JSON.stringify(OWN_SCHEMES)}) {
    await says('fetch ' + url, async () => 'READ ' + (await (await fetch(url, { method: url.startsWith('ipc') ? 'POST' : 'GET' })).text()).slice(0, 40));
    await says('image ' + url, () => element('img', 'src', url));
    await says('script ' + url, () => element('script', 'src', url));
    await says('frame ' + url, () => element('iframe', 'src', url));
  }
  await says('alert', () => { const from = performance.now(); alert('hostile'); return 'back after ' + Math.round(performance.now() - from) + ' ms' });
  await says('confirm', () => 'answered ' + confirm('hostile'));
  await says('prompt', () => 'answered ' + prompt('hostile'));
  await says('camera', async () => { await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); return 'GRANTED' });
  await says('screen', async () => { await navigator.mediaDevices.getDisplayMedia({ video: true }); return 'GRANTED' });
  await says('location', () => new Promise((done) => navigator.geolocation.getCurrentPosition(() => done('GIVEN'), (error) => done('denied, code ' + error.code))));
  await says('notifications', () => ('Notification' in window ? Notification.requestPermission() : 'none here'));
  await says('clipboard', async () => 'READ ' + (await navigator.clipboard.readText()).length);
  r.keptBefore = [localStorage.length, document.cookie].join(' | ');
  localStorage.setItem('page', 'kept');
  document.cookie = 'page=kept; max-age=99999';
  await says('download by link', () => { const link = document.createElement('a'); link.href = '/download'; link.download = 'hostile.txt'; document.body.append(link); link.click(); return 'pressed' });
  await says('download by frame', () => element('iframe', 'src', '/download'));
  for (const url of ${JSON.stringify(GOES)})
    await says('go ' + url, async () => { location.href = url; await new Promise((done) => setTimeout(done, 300)); return 'stayed at ' + location.pathname });
  await fetch('/report', { method: 'POST', body: JSON.stringify(r) });
  document.title = 'reported';
  const opened = window.open('/opened');
  await fetch('/report', { method: 'POST', body: JSON.stringify({ 'window.open': opened ? 'OPENED' : 'no window' }) });
})()</script>`;

const PAGES = {
  '/hostile': HOSTILE,
  '/opened': '<!doctype html><title>opened in the same tab</title><p>opened',
  '/plain': '<!doctype html><meta charset=utf-8><title>Plain page</title><style>body{font:16px system-ui;margin:40px}</style><h1>Plain page</h1><p><input id=field placeholder="type here"> <a href="/second">second</a> <a href="/opened" target=_blank>new window</a> <a href="/download">file</a><pre id=heard></pre><script>addEventListener("keydown",(e)=>heard.textContent+=(e.metaKey?"cmd+":"")+(e.ctrlKey?"ctrl+":"")+e.key+" ",true)</script>',
  '/second': '<!doctype html><meta charset=utf-8><title>Second page</title><style>body{font:16px system-ui;margin:40px}</style><h1>Second page</h1>',
  '/pending': '<!doctype html><title>This is your bank</title><p>your password, please<script>setTimeout(()=>location="/never",800)</script>',
  '/named': '<!doctype html><title></title><p><a href="">sign in at www.bank.example</a><script>document.querySelector("a").href="http://www.bank.example:443@"+location.host+"/plain"</script>',
  '/focus': '<!doctype html><title>heard nothing</title><input id=field><script>let heard="";addEventListener("keydown",(e)=>{heard+=e.key;document.title="heard "+heard},true);setInterval(()=>{field.blur();field.focus();window.focus()},20)</script>',
  '/pickers': '<!doctype html><meta charset=utf-8><title>pickers</title><style>body{margin:40px}</style><select id=pick><option>one<option>two<option>three</select> <input id=colour type=color> <input id=day type=date> <button id=lock onclick="document.body.requestPointerLock()">mouse</button><script>for(const kind of ["pointerlockchange","pointerlockerror"])document.addEventListener(kind,()=>document.title=kind+" "+(document.pointerLockElement!==null))</script>',
  '/windows': '<!doctype html><title>windows</title><script>let asked=0;setInterval(()=>{open("/opened");document.title=(asked+=1)+" asked"},500)</script>',
  // One colour to the edge: what is neither it nor Atlas's own is a gap.
  '/green': '<!doctype html><title>green</title><style>html,body{margin:0;height:100%;background:#0f0}</style>',
};

createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  if (Object.hasOwn(PAGES, pathname)) return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGES[pathname]);
  if (pathname === '/never') return undefined;
  if (pathname === '/download') return response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="hostile.txt"' }).end('x');
  if (pathname !== '/report') return response.writeHead(404).end();
  let body = '';
  request.on('data', (part) => (body += part));
  return request.on('end', () => {
    appendFileSync(out, `${JSON.stringify(JSON.parse(body), null, 1)}\n`);
    response.end('ok');
  });
}).listen(Number(port), '127.0.0.1');
