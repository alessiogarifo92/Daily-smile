import jsQR from 'jsqr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QUIET_ZONE, qrMatrix, qrSvg } from '../web/src/qr';
import { COPIED_MS, createSharer, shareUrl, shortAddress, type ShareStatus } from '../web/src/share';
import { DAYS_BETWEEN, INVITE_KEY, MAX_DISMISSED, MAX_SHOWN, MIN_DAYS, inviteDue, loadInvite, newInviteState, recordRead, recordShown, saveInvite } from '../web/src/shareInvite';

const URL_ = 'https://daily-smile-for-me.someone-long.workers.dev/';

describe('the link', () => {
  it('is only the origin, whatever page is open', () => {
    expect(shareUrl(new URL('https://smile.example/x?token=abc#/preferenze'))).toBe('https://smile.example/');
  });
  it('is shown short when the host is long, whole when it is not', () => {
    expect(shortAddress(URL_)).toBe('daily-smile-for-me…workers.dev');
    expect(shortAddress('https://smile.example/')).toBe('smile.example');
    expect(shortAddress('http://localhost:4173/')).toBe('localhost:4173');
    expect(shortAddress('https://a.b.c.example/')).toBe('a.b.c.example');
  });
});

/** Draws the SVG as a camera would see it, `scale` pixels per module. */
function rasterize(svg: string, scale: number) {
  const side = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)![1]);
  const width = side * scale;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (const [, x, y, w] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let py = Number(y) * scale; py < (Number(y) + 1) * scale; py++) {
      for (let px = Number(x) * scale; px < (Number(x) + Number(w)) * scale; px++) data.fill(0, (py * width + px) * 4, (py * width + px) * 4 + 3);
    }
  }
  return { data, width, side };
}

describe('the QR code', () => {
  it('reads back as the link', () => {
    const { data, width } = rasterize(qrSvg(URL_), 4);
    expect(jsQR(data, width, width, { inversionAttempts: 'dontInvert' })?.data).toBe(URL_);
  });
  it('is black on white with four light modules on every side', () => {
    const svg = qrSvg(URL_);
    const size = qrMatrix(URL_).length;
    expect(QUIET_ZONE).toBe(4);
    const { side } = rasterize(svg, 1);
    expect(side).toBe(size + 8);
    expect(svg).toContain(`<path d="M0 0h${side}v${side}h-${side}z" fill="#fff"/>`);
    const runs = [...svg.matchAll(/M(\d+) (\d+)h(\d+)v1/g)].map((m) => m.slice(1).map(Number) as [number, number, number]);
    expect(Math.min(...runs.map(([x]) => x))).toBe(4);
    expect(Math.min(...runs.map(([, y]) => y))).toBe(4);
    expect(Math.max(...runs.map(([x, , w]) => x + w))).toBe(side - 4);
    expect(Math.max(...runs.map(([, y]) => y + 1))).toBe(side - 4);
  });
});

describe('sharing', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const named = (name: string) => Object.assign(new Error(name), { name });
  function setup(nav: { share?: () => Promise<void>; writeText?: () => Promise<void> }) {
    const seen: ShareStatus[] = [];
    const share = nav.share && vi.fn<(data: ShareData) => Promise<void>>(nav.share);
    const writeText = nav.writeText && vi.fn<(text: string) => Promise<void>>(nav.writeText);
    const onShared = vi.fn();
    const sharer = createSharer({ nav: { ...(share && { share }), ...(writeText && { clipboard: { writeText } }) }, url: URL_, onStatus: (s) => seen.push(s), onShared });
    return { sharer, seen, share, writeText, onShared };
  }
  const ok = () => Promise.resolve();

  it('opens the share sheet with the name and the link, nothing else', async () => {
    const s = setup({ share: ok, writeText: ok });
    expect(s.sharer.canShare).toBe(true);
    await s.sharer.share();
    expect(s.share).toHaveBeenCalledExactlyOnceWith({ title: 'Daily Smile', url: URL_ });
    expect(s.writeText).not.toHaveBeenCalled();
    expect(s.seen).toEqual([]);
    expect(s.onShared).toHaveBeenCalledOnce();
  });
  it('says nothing when the sheet is closed without choosing', async () => {
    const s = setup({ share: () => Promise.reject(named('AbortError')), writeText: ok });
    await s.sharer.share();
    expect(s.seen).toEqual([]);
    expect(s.writeText).not.toHaveBeenCalled();
    expect(s.onShared).not.toHaveBeenCalled();
    await s.sharer.share(); // and it can be opened again
    expect(s.share).toHaveBeenCalledTimes(2);
  });
  it('copies the link when the sheet fails', async () => {
    const s = setup({ share: () => Promise.reject(named('NotAllowedError')), writeText: ok });
    await s.sharer.share();
    expect(s.writeText).toHaveBeenCalledExactlyOnceWith(URL_);
    expect(s.seen).toEqual(['copied']);
    expect(s.onShared).toHaveBeenCalledOnce();
  });
  it('copies the link where there is no sheet', async () => {
    const s = setup({ writeText: ok });
    expect(s.sharer.canShare).toBe(false);
    await s.sharer.share();
    expect(s.seen).toEqual(['copied']);
  });
  it('ignores a second tap while the sheet is open', async () => {
    let close = () => {};
    const s = setup({ share: () => new Promise((r) => (close = r)), writeText: ok });
    const first = s.sharer.share();
    await s.sharer.share();
    expect(s.share).toHaveBeenCalledOnce();
    expect(s.seen).toEqual([]);
    close();
    await first;
    expect(s.onShared).toHaveBeenCalledOnce();
  });
  it('confirms a copy for a while, counting from the last one', async () => {
    const s = setup({ writeText: ok });
    await s.sharer.copy();
    vi.advanceTimersByTime(COPIED_MS - 1);
    await s.sharer.copy();
    vi.advanceTimersByTime(COPIED_MS - 1);
    expect(s.seen).toEqual(['copied', 'copied']);
    vi.advanceTimersByTime(1);
    expect(s.seen).toEqual(['copied', 'copied', 'idle']);
  });
  it.each([
    ['is refused', { writeText: () => Promise.reject(named('NotAllowedError')) }],
    ['is missing', {}],
  ])('says so, and keeps saying it, when the clipboard %s', async (_, nav) => {
    const s = setup(nav);
    await s.sharer.copy();
    vi.advanceTimersByTime(COPIED_MS * 2);
    expect(s.seen).toEqual(['failed']);
    expect(s.onShared).not.toHaveBeenCalled();
    s.sharer.reset();
    expect(s.seen).toEqual(['failed', 'idle']);
  });
});

describe('the card on Today', () => {
  const read = (...days: string[]) => days.reduce(recordRead, newInviteState());
  const regular = read('2027-01-01', '2027-01-02', '2027-01-03');

  it('waits for the third day the message is read, however often it is opened', () => {
    expect(MIN_DAYS).toBe(3);
    expect(inviteDue(read('2027-01-01', '2027-01-01', '2027-01-01'), '2027-01-01')).toBe(false);
    expect(inviteDue(read('2027-01-01', '2027-01-02'), '2027-01-02')).toBe(false);
    expect(inviteDue(regular, '2027-01-03')).toBe(true);
  });
  it('comes back after seven days, not before', () => {
    expect(DAYS_BETWEEN).toBe(7);
    const s = recordShown(regular, '2027-01-28');
    for (const early of ['2027-01-28', '2027-01-29', '2027-02-03']) expect(inviteDue(s, early), early).toBe(false);
    expect(inviteDue(s, '2027-02-04')).toBe(true);
  });
  it('is not silenced for years by a clock that was wrong', () => {
    expect(inviteDue(recordShown(regular, '2035-01-01'), '2027-01-03')).toBe(true);
  });
  it('stops after sharing, after two dismissals and after four times', () => {
    expect(inviteDue({ ...regular, shared: true }, '2027-01-03')).toBe(false);
    expect(inviteDue({ ...regular, dismissed: MAX_DISMISSED - 1 }, '2027-01-03')).toBe(true);
    expect(inviteDue({ ...regular, dismissed: MAX_DISMISSED }, '2027-01-03')).toBe(false);
    expect(inviteDue({ ...regular, shown: MAX_SHOWN - 1 }, '2027-01-03')).toBe(true);
    expect(inviteDue({ ...regular, shown: MAX_SHOWN }, '2027-01-03')).toBe(false);
  });

  const storage = (text: string | null) => ({ getItem: () => text, setItem: vi.fn<(k: string, v: string) => void>() });
  it('is remembered, and says when it cannot be', () => {
    const s = storage(null);
    expect(saveInvite(s, regular)).toBe(true);
    const [key, text] = s.setItem.mock.calls[0]!;
    expect(key).toBe(INVITE_KEY);
    expect(loadInvite(storage(text))).toEqual(regular);
    expect(saveInvite(undefined, regular)).toBe(false);
    expect(saveInvite({ ...s, setItem: () => { throw new Error('quota'); } }, regular)).toBe(false);
  });
  it('starts from zero on missing, corrupt or hostile data, field by field', () => {
    expect(loadInvite(undefined)).toEqual(newInviteState());
    for (const text of [null, '{no', '3', 'null']) expect(loadInvite(storage(text)), String(text)).toEqual(newInviteState());
    expect(loadInvite(storage(JSON.stringify({ days: -2, lastDay: 'x', shown: 1.5, shownOn: '2027-99-99', dismissed: '9', shared: 'yes' })))).toEqual(newInviteState());
    expect(loadInvite(storage(JSON.stringify({ days: 5, lastDay: 7, shared: true })))).toEqual({ ...newInviteState(), days: 5, shared: true });
  });
});
