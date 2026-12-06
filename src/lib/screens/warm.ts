// Small enough to import anywhere: whether this browser already has the text reader's files, and a
// way to start the reader loading in the background before a screenshot is picked.

const READY_KEY = "sxs.readerReady";

/** True once a reader has loaded in this browser: its files are cached, so nothing downloads again. */
export function readerCached(): boolean {
  try {
    return !!localStorage.getItem(READY_KEY);
  } catch {
    return false;
  }
}

export function markReaderCached() {
  try {
    localStorage.setItem(READY_KEY, "1");
  } catch {
    /* storage off: the first-time note just keeps showing */
  }
}

/**
 * Loads the readers shortly after a screen that reads screenshots opens, so the first read doesn't
 * wait for them. Only where the files are already cached, so nobody downloads them unasked.
 * Returns a cleanup for useEffect.
 */
export function warmReadersSoon(delay = 800): () => void {
  if (!readerCached()) return () => undefined;
  const id = setTimeout(() => void import("./read").then((m) => m.warmReaders()).catch(() => undefined), delay);
  return () => clearTimeout(id);
}
