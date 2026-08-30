// Minimal CDP client. Node 25 has a global WebSocket, so no dependencies.
export async function attach(port = 9222) {
  const list = await (await fetch(`http://localhost:${port}/json`)).json();
  // Work in our own tab so nothing else on the machine is disturbed.
  const made = await (await fetch(`http://localhost:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  return open(made.webSocketDebuggerUrl, made.id, port);
}

export function open(wsUrl, targetId, port) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const listeners = new Map();

  const ready = new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(`${msg.error.message} (${JSON.stringify(msg.error.data ?? '')})`)) : res(msg.result);
    } else if (msg.method) {
      (listeners.get(msg.method) ?? []).forEach((f) => f(msg.params));
    }
  });

  const send = async (method, params = {}) => {
    await ready;
    const n = ++id;
    return new Promise((res, rej) => {
      pending.set(n, { res, rej });
      ws.send(JSON.stringify({ id: n, method, params }));
      setTimeout(() => {
        if (pending.has(n)) { pending.delete(n); rej(new Error(`timeout: ${method}`)); }
      }, 45000);
    });
  };

  const on = (method, fn) => {
    if (!listeners.has(method)) listeners.set(method, []);
    listeners.get(method).push(fn);
  };

  /** Evaluate in the page and return the value, throwing page exceptions here. */
  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', {
      expression: `(async () => { ${expr} })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'page threw');
    return r.result.value;
  };

  const goto = async (url, settleMs = 2500) => {
    await send('Page.navigate', { url });
    await new Promise((r) => setTimeout(r, settleMs));
  };

  const close = async () => {
    try { await fetch(`http://localhost:${port}/json/close/${targetId}`); } catch {}
    try { ws.close(); } catch {}
  };

  return { send, on, evaluate, goto, close, ready, targetId };
}
