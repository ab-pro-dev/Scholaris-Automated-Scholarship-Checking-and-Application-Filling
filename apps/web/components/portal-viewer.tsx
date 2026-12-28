'use client';

import { useEffect, useRef, useState } from 'react';
import { authenticatedFetch } from '@/lib/auth-client';
import { declineFormRead } from '@/lib/applications-client';

type Props = { origin: string; applicationId: string; pauseId: string; refresh: () => Promise<void> };
type Reservation = { id: string; version: number; state: string; expiresAt: string };
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export function PortalViewer({ origin, applicationId, pauseId, refresh }: Props) {
  const [message, setMessage] = useState('');
  const [active, setActive] = useState(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  // The test API supplies this origin. No route, query or portal URL can select a viewer.
  if (typeof window === 'undefined' || window.location.origin !== 'http://127.0.0.1:49172' ||
      !/^https:\/\/localhost:\d{1,5}$/.test(origin)) return null;

  function launch() {
    if (stop.current) return;
    const popup = window.open(origin + '/', '_blank', 'popup,width=1000,height=780');
    if (!popup) return setMessage('Allow pop-ups for this site or use the direct portal link.');
    const child = popup;
    const nonce = crypto.randomUUID();
    const requestId = crypto.randomUUID();
    const reservations = '/api/v1/applications/' + applicationId + '/handoffs';
    let phase = 'ready';
    let reservation: Reservation | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const failed = 'The connection ended. Check the application status before trying again.';
    const finished = () => phase === 'done';
    function finish(text: string, cancel = true) {
      if (finished()) return;
      const unknownReservation = cancel && phase === 'reserving' && !reservation;
      phase = 'done';
      clearTimeout(timer);
      window.removeEventListener('message', receive);
      window.removeEventListener('pagehide', leave);
      child.close();
      if (cancel && reservation) void declineFormRead(reservation.id).catch(() => {});
      function reset() {
        stop.current = null;
        setActive(false);
        setMessage(text);
      }
      if (unknownReservation) {
        // Never replay creation. A failed cleanup still leaves the server expiry in force.
        void authenticatedFetch(reservations, {
          method: 'DELETE', body: JSON.stringify({ requestId, pauseId }), signal: AbortSignal.timeout(5000),
        }).then(reset, reset);
      } else reset();
    }
    function leave() { finish('Viewer closed.'); }
    async function check() {
      if (!reservation || phase !== 'connected') return;
      try {
        const row = await authenticatedFetch<Reservation>('/api/v1/handoffs/' + reservation.id);
        if (phase !== 'connected') return;
        if (row.state === 'FROZEN') {
          finish('Verification complete.', false);
          await refresh();
        } else if (row.state === 'ENDED' || child.closed || Date.parse(row.expiresAt) <= Date.now()) {
          finish(failed);
        } else timer = setTimeout(check, 3000);
      } catch { finish(failed); }
    }
    async function receive(event: MessageEvent) {
      if (event.source !== child || event.origin !== origin || child.closed) return;
      const data = event.data;
      if (phase === 'ready' && data?.type === 'ready') {
        phase = 'pending';
        child.postMessage({ type: 'init', nonce }, origin);
        return;
      }
      if (phase !== 'pending' || data?.type !== 'pending' || data.nonce !== nonce ||
          typeof data.connectionId !== 'string' || !uuid.test(data.connectionId)) return;
      phase = 'reserving';
      window.removeEventListener('message', receive);
      try {
        const row = await authenticatedFetch<Reservation>(reservations, {
          method: 'POST', body: JSON.stringify({ requestId, pauseId, consent: true }),
        });
        if (finished()) return void declineFormRead(row.id).catch(() => {});
        reservation = row;
        const { grant } = await authenticatedFetch<{ grant: string }>('/api/v1/handoffs/' + row.id + '/grant', {
          method: 'POST', body: JSON.stringify({ version: row.version, connectionId: data.connectionId }),
        });
        if (finished() || child.closed) return finish(failed);
        child.postMessage({ type: 'grant', nonce, grant, expiresAt: row.expiresAt }, origin);
        phase = 'connected';
        clearTimeout(timer);
        setMessage('Complete verification in the private window. Return here to decide whether to read the form.');
        void check();
      } catch { finish(failed); }
    }
    stop.current = leave;
    setActive(true);
    setMessage('Connecting to the private window…');
    timer = setTimeout(() => finish(failed), 30_000);
    window.addEventListener('pagehide', leave);
    window.addEventListener('message', receive);
  }

  return (
    <section className="space-y-3 border-y border-[var(--border)] py-5" aria-labelledby="viewer-title">
      <h2 id="viewer-title" className="font-serif text-xl font-semibold">Private verification · Test portal</h2>
      <p className="text-sm leading-relaxed">Open portal.example.test in a separate window. Use test credentials only.
        Opening the viewer allows a temporary connection. Reading the form requires a separate decision.</p>
      <button type="button" onClick={active ? () => stop.current?.() : launch}
        className="min-h-[44px] rounded-md border border-current px-4 text-sm font-semibold focus-visible:outline-offset-4">
        {active ? 'End session' : 'Open private viewer'}
      </button>
      <p role="status" className="text-sm">{message}</p>
    </section>
  );
}
