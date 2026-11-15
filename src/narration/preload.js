// Background preloading of narration clips so pressing Listen starts instantly.
import { buildScript } from './script.js';
import { preloadLines } from './clips.js';

/** The spoken lines of one event (same builder as the narrator, so the texts match the recordings). */
export const eventLines = (m, i) => (m?.events?.[i] ? buildScript(m, m.events[i], { isLast: i === m.events.length - 1 }).map((c) => c.text) : []);

/** The shown event first, then the next and previous ones. */
export const preloadAround = (m, i) => preloadLines(eventLines(m, i)).then(() => preloadLines([...eventLines(m, i + 1), ...eventLines(m, i - 1)]));

/** Quietly fetch a machine's first timeline event while its Cosmic Card is open. */
export function preloadFirstEvent(m) {
  const go = () => preloadLines(eventLines(m, 0));
  (window.requestIdleCallback || ((f) => setTimeout(f, 300)))(go, { timeout: 1500 });
}
