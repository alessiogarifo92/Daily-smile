import { t, type Lang, type MessageKey } from '../../shared/i18n';
import { qrSvg } from './qr';
import { APP_NAME, createSharer, shareUrl, shortAddress, type ShareStatus } from './share';
import { MAX_DISMISSED, inviteDue, loadInvite, recordRead, recordShown, saveInvite } from './shareInvite';

/** Sharing the app itself: the view with the QR code, and the card that suggests it on Today. */

/** Full screen from Preferences, to show to somebody; a sheet from the card. */
type Look = 'full' | 'sheet';
/** The message counts as read after this many quiet seconds with it on screen. */
const READ_SECONDS = 5;
/** Dragged down this far (px), the sheet closes. */
const DRAG_CLOSE = 60;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export interface ShareApp {
  /** After a change of language. */
  translate(): void;
  /** After a change of tab. */
  route(): void;
}

export function initShareApp(opts: { storage: Storage | undefined; lang: () => Lang; today: () => string; onToday: () => boolean }): ShareApp {
  const { storage, lang, today, onToday } = opts;
  const dialog = $<HTMLDialogElement>('share-app');
  const card = $('share-card');
  const url = shareUrl(location);
  let invite = loadInvite(storage);

  // ---- The view ----

  const say = (key: MessageKey) => t(lang(), key);
  let status: ShareStatus = 'idle';
  const sharer = createSharer({
    nav: navigator,
    url,
    onStatus: (s) => {
      status = s;
      translate();
    },
    onShared: () => {
      invite = { ...loadInvite(storage), shared: true };
      saveInvite(storage, invite);
    },
  });

  function translate(): void {
    $('share-app-title').textContent = dialog.dataset.look === 'sheet' ? say('app.share') : APP_NAME;
    $('share-copy').textContent = say(status === 'copied' ? 'app.copied' : 'app.copy');
    $('share-copied').textContent = status === 'copied' ? say('app.copied') : '';
    $('share-failed').textContent = status === 'failed' ? say('app.copyFailed') : '';
    $('share-scan').hidden = status === 'failed'; // its room goes to the whole link, on the smallest phones too
    $('share-link').hidden = status !== 'failed';
  }

  $('share-address').textContent = shortAddress(url);
  $('share-link').textContent = url;
  $('share-send').hidden = !sharer.canShare;
  $('share-copy').classList.toggle('main', !sharer.canShare);
  $('share-send').addEventListener('click', () => void sharer.share());
  $('share-copy').addEventListener('click', () => void sharer.copy());

  const shareEntry = (): Look | undefined => (history.state as { share?: Look } | null)?.share;

  function show(look: Look): void {
    dialog.dataset.look = look;
    if (!$('share-qr').hasChildNodes()) $('share-qr').innerHTML = qrSvg(url);
    sharer.reset();
    if (!dialog.open) dialog.showModal();
  }

  /** The view has its own step in the history, so the phone's Back button closes it. */
  function open(look: Look): void {
    history.pushState({ share: look }, '');
    show(look);
  }

  window.addEventListener('popstate', () => {
    const look = shareEntry();
    if (look) show(look);
    else if (dialog.open) dialog.close();
  });
  dialog.addEventListener('close', () => {
    sharer.reset();
    if (shareEntry()) history.back(); // closed from the page: its step goes too
    if (invite.shared) card.hidden = true;
  });
  // Outside the sheet: its content fills it, so only the backdrop answers as the dialog itself.
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && dialog.dataset.look === 'sheet') dialog.close();
  });

  // The handle of the sheet: tapped or dragged down, it closes. Full screen it is a plain close button.
  const handle = $('share-close');
  let from: number | null = null;
  let dragged = 0;
  handle.addEventListener('pointerdown', (e) => {
    dragged = 0;
    if (dialog.dataset.look !== 'sheet') return;
    from = e.clientY;
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (from === null) return;
    dragged = Math.max(0, e.clientY - from);
    dialog.style.translate = `0 ${dragged}px`;
  });
  const release = () => {
    from = null;
    dialog.style.translate = '';
  };
  handle.addEventListener('pointerup', () => {
    if (from !== null && dragged > DRAG_CLOSE) dialog.close();
    release();
  });
  handle.addEventListener('pointercancel', release);
  handle.addEventListener('click', () => {
    if (dragged < 6) dialog.close(); // not at the end of a short drag
    dragged = 0;
  });

  $('share-row').addEventListener('click', () => open('full'));
  $('share-card-open').addEventListener('click', () => open('sheet'));

  // ---- The card ----

  let quiet = 0;
  let readOn: string | null = null;
  for (const event of ['pointerdown', 'pointermove', 'keydown', 'scroll'] as const) window.addEventListener(event, () => (quiet = 0), { passive: true });

  const top = () => document.querySelector('.tabs')!.getBoundingClientRect().top;

  /** All of the message is on screen and nothing else is asking for attention. */
  function reading(): boolean {
    if (document.visibilityState !== 'visible' || !onToday() || dialog.open) return false;
    const message = $('message').getBoundingClientRect();
    return message.height > 0 && message.top >= 0 && message.bottom <= top();
  }

  function onRead(day: string): void {
    readOn = day;
    invite = recordRead(loadInvite(storage), day);
    const due = card.hidden && inviteDue(invite, day);
    if (due) invite = recordShown(invite, day);
    if (!saveInvite(storage, invite) || !due) return;
    $('share-card-qr').innerHTML = qrSvg(url);
    card.hidden = false;
    // It comes after everything else on the page: slide up to it, as far as the message stays on screen.
    const below = card.getBoundingClientRect().bottom + 12 - top();
    const room = $('message').getBoundingClientRect().top - 12;
    const by = Math.min(below, room);
    if (by > 0) window.scrollBy({ top: by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  setInterval(() => {
    const day = today();
    if (readOn === day) return;
    quiet = reading() ? quiet + 1 : 0;
    if (quiet >= READ_SECONDS) onRead(day);
  }, 1000);

  $('share-card-close').addEventListener('click', () => {
    card.hidden = true;
    const before = loadInvite(storage);
    invite = { ...before, dismissed: Math.min(before.dismissed + 1, MAX_DISMISSED) };
    saveInvite(storage, invite);
  });

  translate();
  const reopen = shareEntry();
  if (reopen) show(reopen); // the page was reloaded with the view open

  return {
    translate,
    route: () => {
      $('share-card-slot').hidden = !onToday();
    },
  };
}
