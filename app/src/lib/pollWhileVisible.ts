// Keep one timer per visible subscriber, and refresh immediately on return.
export function pollWhileVisible(refresh: () => void, intervalMs = 2000) {
  let timer: number | undefined;
  const stop = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };
  const sync = () => {
    stop();
    if (document.hidden) return;
    timer = window.setInterval(refresh, intervalMs);
    refresh();
  };
  document.addEventListener('visibilitychange', sync);
  sync();
  return () => {
    document.removeEventListener('visibilitychange', sync);
    stop();
  };
}
