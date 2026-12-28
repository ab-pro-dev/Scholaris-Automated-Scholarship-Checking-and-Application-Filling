// Served only by the loopback test gateway. No dashboard code runs here.
if (window.opener) {
  const dashboard = 'http://127.0.0.1:49172';
  let parentWindow = window.opener;
  const image = document.querySelector('img');
  const status = document.querySelector('[role=timer]');
  const end = document.querySelector('button');
  let nonce, connectionId, socket, countdown;
  let sequence = 0;
  let ended = false;
  let busy = true;
  const timeout = setTimeout(() => closeSession(), 30000);

  function closeSession(frozen = false) {
    if (ended) return;
    ended = true;
    clearTimeout(timeout);
    clearInterval(countdown);
    window.removeEventListener('message', handshake);
    window.opener = parentWindow = null;
    socket?.close();
    image.removeAttribute('src');
    status.textContent = frozen ? 'Verification complete. Return to Scholaris to review the form.' :
      'Session ended. Return to Scholaris to check your application.';
    end.textContent = 'Close window';
    end.focus();
    // Before the first frame, closing the popup signals the dashboard to
    // cancel its unused reservation even if the grant was already sent.
    if (!frozen && !image.hasAttribute('data-frame')) window.close();
  }
  end.onclick = () => ended ? window.close() : closeSession();
  window.addEventListener('pagehide', () => closeSession());

  function input(event) {
    if (ended || socket?.readyState !== WebSocket.OPEN) return;
    if (busy) {
      document.querySelector('#hint').textContent = 'Input paused. Check the last character before continuing.';
      return;
    }
    document.querySelector('#hint').textContent = '';
    busy = true;
    socket.send(JSON.stringify({ type: 'input', revision: 1, event: { ...event, sequence: ++sequence } }));
  }
  image.onclick = event => {
    const box = image.getBoundingClientRect();
    input({ type: 'pointer', x: Math.floor((event.clientX - box.left) * 1280 / box.width),
      y: Math.floor((event.clientY - box.top) * 800 / box.height) });
  };
  image.onkeydown = event => {
    if (event.key === 'Escape') return end.focus();
    if (event.key === 'Tab' && event.shiftKey) return;
    if (event.ctrlKey || event.altKey || event.metaKey || event.repeat ||
        !/^(Tab|Backspace|Enter|[a-z0-9-])$/.test(event.key)) return;
    event.preventDefault();
    input({ type: 'key', key: event.key });
  };

  async function receive({ data }) {
    try {
      if (ended) return;
      if (typeof data === 'string') {
        const message = JSON.parse(data);
        if (message.type === 'pending' && !connectionId && parentWindow) {
          connectionId = message.connectionId;
          parentWindow.postMessage({ type: 'pending', connectionId, nonce }, dashboard);
          return;
        }
        return closeSession(message.type === 'frozen' && !parentWindow);
      }
      if (parentWindow || !busy || !(data instanceof Blob) || data.size > 1048576) return closeSession();
      const url = URL.createObjectURL(data);
      try {
        image.src = url;
        await image.decode();
        if (ended || image.naturalWidth !== 1280 || image.naturalHeight !== 800) return closeSession();
        if (!sequence) image.focus();
        image.dataset.frame = String(sequence);
        busy = false;
      } finally { URL.revokeObjectURL(url); }
    } catch { closeSession(); }
  }

  function handshake({ source, origin, data }) {
    if (ended || origin !== dashboard || source !== parentWindow) return;
    if (!nonce && data?.type === 'init' && typeof data.nonce === 'string') {
      nonce = data.nonce;
      socket = new WebSocket('wss://' + location.host + '/v1/viewer');
      socket.onmessage = receive;
      socket.onclose = () => closeSession();
      return;
    }
    if (!connectionId || data?.type !== 'grant' || data.nonce !== nonce) return;
    window.removeEventListener('message', handshake);
    window.opener = parentWindow = null;
    clearTimeout(timeout);
    const deadline = Date.parse(data.expiresAt);
    function tick() {
      const seconds = Math.ceil((deadline - Date.now()) / 1000);
      if (!(seconds > 0)) return closeSession();
      status.textContent = 'Time remaining · ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    }
    countdown = setInterval(tick, 1000);
    tick();
    if (!ended) socket.send(JSON.stringify({ type: 'attach', grant: data.grant }));
  }
  window.addEventListener('message', handshake);
  parentWindow.postMessage({ type: 'ready' }, dashboard);
}
