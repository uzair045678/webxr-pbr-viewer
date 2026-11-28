const targets = await (await fetch('http://localhost:9222/json/list')).json();
const target = targets.find((t) => t.type === 'page' && t.url.includes('uzair045678.github.io'));
if (!target) {
  console.log('target not found');
  process.exit(1);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
let events = [];
let nextId = 0;

ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message);
    pending.delete(message.id);
  } else {
    events.push(message);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++nextId;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });

await new Promise((resolve) => ws.addEventListener('open', resolve));
for (const d of ['Runtime.enable', 'Log.enable', 'Page.enable', 'Network.enable']) await send(d);

const rounds = [];
for (let i = 0; i < 3; i++) {
  events = [];
  await send('Page.reload', { ignoreCache: true });
  await new Promise((resolve) => setTimeout(resolve, 9000));

  const probe = await send('Runtime.evaluate', {
    expression: `JSON.stringify({
      canvas: (() => { const c = document.querySelector('#app'); return c ? c.width + 'x' + c.height : 'none'; })(),
      prompt: !!document.querySelector('.arprompt'),
      backend: document.querySelector('.hud__backend')?.textContent ?? 'ar-chrome',
      hasXR: typeof navigator.xr,
    })`,
    returnByValue: true,
  });

  const problems = [];
  for (const event of events) {
    if (event.method === 'Runtime.exceptionThrown') {
      problems.push(`exception: ${(event.params.exceptionDetails.exception?.description ?? '').split('\n')[0]}`);
    }
    if (event.method === 'Network.loadingFailed') {
      problems.push(`net fail: ${event.params.errorText} ${event.params.blockedReason ?? ''}`);
    }
    if (event.method === 'Log.entryAdded' && event.params.entry.level === 'error') {
      problems.push(`log: ${event.params.entry.text} ${event.params.entry.url ?? ''}`);
    }
  }
  rounds.push({ round: i + 1, state: JSON.parse(probe.result.result.value), problems: problems.slice(0, 5) });
}

console.log(JSON.stringify(rounds, null, 2));
ws.close();
