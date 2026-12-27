import type { Page } from 'playwright';
import type { Gateway } from './viewer-gateway.js';

export async function connectViewer(viewer: Page, gateway: Gateway) {
  await viewer.route('**/*', route => route.request().url() === gateway.origin + '/'
    ? route.continue() : route.abort());
  await viewer.goto(gateway.origin);
  return viewer.evaluate(url => {
    const socket = new WebSocket(url);
    const image = document.querySelector('img')!;
    const blank = image.removeAttribute.bind(image, 'src');
    window.addEventListener('pagehide', () => { blank(); socket.close(); });
    socket.addEventListener('close', blank);
    const client = { receive() { return new Promise<MessageEvent>((resolve, reject) => {
      const listeners = new AbortController();
      const timer = setTimeout(() => socket.close(), 15_000);
      socket.addEventListener('message', event => {
        clearTimeout(timer); listeners.abort(); resolve(event);
      }, { signal: listeners.signal });
      socket.addEventListener('close', () => {
        clearTimeout(timer); listeners.abort(); reject(new Error('Viewer closed'));
      }, { signal: listeners.signal });
    }); } };
    Object.assign(window, {
      async exchange(message: unknown) {
        const reply = client.receive();
        socket.send(JSON.stringify(message));
        const { data } = await reply;
        if (typeof data === 'string' && JSON.parse(data).type === 'frozen') { blank(); return false; }
        if (!(data instanceof Blob) || data.size > 1_048_576) throw new Error('Invalid frame');
        const src = URL.createObjectURL(data);
        try {
          image.src = src;
          await image.decode();
          return image.naturalWidth === 1280 && image.naturalHeight === 800;
        } finally { URL.revokeObjectURL(src); }
      },
    });
    return client.receive().then(({ data }) => {
      const pending = JSON.parse(data);
      if (pending.type !== 'pending') throw new Error('Missing pending connection');
      return String(pending.connectionId);
    });
  }, gateway.url);
}
