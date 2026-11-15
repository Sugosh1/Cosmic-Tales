// Installable app (PWA). The service worker runs only on the built site (Netlify/Vercel, `npm run
// preview`); on the dev server any old worker is removed so it can never serve a stale copy.
const OFFLINE_MSG = "You're offline, and this part isn't saved on this device yet. Connect to the internet to see it.";

export function initPWA() {
  if (!('serviceWorker' in navigator)) return;
  if (!import.meta.env.PROD) {
    navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
    caches?.keys().then((ks) => ks.filter((k) => k.startsWith('ct-')).forEach((k) => caches.delete(k))).catch(() => {});
    return;
  }
  addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      // look for a new deploy every time the app opens, when it comes back to the screen, and every
      // hour while it stays open (a new version installs in the background and takes over by itself)
      const check = () => reg.update().catch(() => {});
      check();
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      setInterval(check, 60 * 60 * 1000);
    }).catch(() => {});
  });
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'offline-miss') showOffline(); });
  // On the very first visit the page starts loading before the worker is ready, so those files went
  // straight to the network. Once the worker is in charge, hand it that list so it saves them too.
  const handOver = () => {
    const urls = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.startsWith(location.origin));
    navigator.serviceWorker.controller?.postMessage({ type: 'save-used', urls });
  };
  if (navigator.serviceWorker.controller) setTimeout(handOver, 4000);
  navigator.serviceWorker.addEventListener('controllerchange', () => setTimeout(handOver, 1500));
  addEventListener('online', hideOffline);
}

let toast = null, timer = 0;
function showOffline() {
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'offline-toast'; toast.className = 'glass'; toast.setAttribute('role', 'status');
    toast.innerHTML = `<span aria-hidden="true">📡</span><p></p><button type="button" aria-label="Dismiss">✕</button>`;
    toast.querySelector('p').textContent = OFFLINE_MSG;
    toast.querySelector('button').onclick = hideOffline;
    document.body.appendChild(toast);
  }
  toast.classList.add('show');
  clearTimeout(timer); timer = setTimeout(hideOffline, 8000);
}
function hideOffline() { toast?.classList.remove('show'); }
