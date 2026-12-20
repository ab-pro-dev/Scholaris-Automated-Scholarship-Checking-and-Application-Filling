// Docker DNS publishes this alias only on the private control network.
export const CONTROL_HOST = 'chromium-control';
export const CONTROL_PORT = 3100;
export const CONTROL_ENDPOINT = `http://${CONTROL_HOST}:${CONTROL_PORT}`;

export const PROXY_HOST = 'browser-proxy';
export const PROXY_PORT = 3128;
export const PROXY_ENDPOINT = `http://${PROXY_HOST}:${PROXY_PORT}`;
