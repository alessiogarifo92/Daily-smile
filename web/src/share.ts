export const APP_NAME = 'Daily Smile';
/** How long a copy is confirmed (ms). */
export const COPIED_MS = 3000;

/** The link to pass on: the home of this site, never the path, query or hash that is open. */
export function shareUrl(location: Pick<Location, 'origin'>): string {
  return `${location.origin}/`;
}

/** The address to show: a long host name loses its middle, such as an account's subdomain. */
export function shortAddress(url: string): string {
  const { host } = new URL(url);
  const labels = host.split('.');
  return labels.length > 3 && host.length > 30 ? `${labels[0]}…${labels.slice(-2).join('.')}` : host;
}

export type ShareStatus = 'idle' | 'copied' | 'failed';

export interface Sharer {
  /** False where the browser has no share sheet: only the copy is offered. */
  canShare: boolean;
  share(): Promise<void>;
  copy(): Promise<void>;
  reset(): void;
}

/** Passes the link on with the device's share sheet, or copies it where there is none or it fails. */
export function createSharer(opts: {
  nav: { share?: (data: ShareData) => Promise<void>; clipboard?: Pick<Clipboard, 'writeText'> };
  url: string;
  onStatus: (status: ShareStatus) => void;
  /** The link was handed over: shared, or copied. */
  onShared: () => void;
}): Sharer {
  const { nav, url, onStatus, onShared } = opts;
  const canShare = typeof nav.share === 'function';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sharing = false;

  function set(status: ShareStatus): void {
    clearTimeout(timer);
    onStatus(status);
    if (status === 'copied') timer = setTimeout(() => onStatus('idle'), COPIED_MS);
  }

  async function copy(): Promise<void> {
    try {
      if (!nav.clipboard) throw new Error('no clipboard'); // not HTTPS
      await nav.clipboard.writeText(url);
    } catch {
      return set('failed');
    }
    set('copied');
    onShared();
  }

  async function share(): Promise<void> {
    if (!canShare) return copy();
    if (sharing) return; // a second tap while the sheet opens is an error for the browser
    sharing = true;
    try {
      await nav.share!({ title: APP_NAME, url });
    } catch (err) {
      // Closed without choosing: nothing to say.
      if ((err as Error | undefined)?.name !== 'AbortError') await copy();
      return;
    } finally {
      sharing = false;
    }
    onShared();
  }

  return { canShare, share, copy, reset: () => set('idle') };
}
