import { readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { spritesVersion } from '../scripts/sprites/version';
import { FLOWER_TYPES } from '../shared/flowers';
import { LANGS, t } from '../shared/i18n';
import { FLOWER_STYLES } from '../web/src/prefs';
import { flowerThumbUrl, styleThumbUrl } from '../web/src/thumbs';

const DIR = 'web/public/sprites/thumbs';
const file = (url: string) => `web/public${url.replace(/\?.*/, '')}`;
const flowers = (style: (typeof FLOWER_STYLES)[number]) => FLOWER_TYPES.map((f) => flowerThumbUrl(f.id, style));
const bouquets = FLOWER_STYLES.map(styleThumbUrl);

/** Size and transparency of a WebP, from its extended header (the only kind with an alpha channel and lossy colours). */
function webp(path: string): { width: number; height: number; alpha: boolean } {
  const b = readFileSync(path);
  expect(b.toString('latin1', 12, 16), path).toBe('VP8X');
  return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1, alpha: (b[20]! & 0x10) !== 0 };
}

describe('pictures of Preferences', () => {
  it('exist for every flower and style, and nothing else is shipped', () => {
    const urls = [...new Set([...bouquets, ...FLOWER_STYLES.flatMap(flowers)])];
    expect(urls).toHaveLength(3 + 2 * FLOWER_TYPES.length);
    expect(readdirSync(DIR).sort()).toEqual(urls.map((u) => file(u).slice(DIR.length + 1)).sort());
  });
  it('show the flowers in the chosen style; 3D shows the photo ones', () => {
    expect(flowerThumbUrl('rosa', 'fotografico')).toContain('/rosa-fotografico.webp');
    expect(flowerThumbUrl('rosa', 'acquerello')).toContain('/rosa-acquerello.webp');
    expect(flowers('3d')).toEqual(flowers('fotografico'));
    expect(new Set(bouquets).size).toBe(3);
  });
  it('are transparent and all of one size, so no box shows behind them and nothing moves', () => {
    const sizes = (urls: string[]) => new Set(urls.map((u) => webp(file(u))).map((i) => `${i.width}x${i.height} ${i.alpha}`));
    expect([...sizes([...flowers('fotografico'), ...flowers('acquerello')])]).toEqual(['208x208 true']);
    expect([...sizes(bouquets)]).toEqual(['348x308 true']);
  });
  it('are light: at most 200 KB the first time Preferences is opened, whatever the style', () => {
    for (const style of FLOWER_STYLES) {
      const bytes = [...bouquets, ...flowers(style)].reduce((sum, u) => sum + statSync(file(u)).size, 0);
      expect(bytes, style).toBeLessThan(200 * 1024);
    }
  });
  it('carry a version in the address that changes with their content', () => {
    const version = spritesVersion(DIR);
    for (const url of [...bouquets, ...flowers('acquerello')]) expect(url).toMatch(new RegExp(`^/sprites/thumbs/[a-z0-9-]+\\.webp\\?v=${version}$`));
  });
  it('come with a short hint about the chosen style, in both languages', () => {
    for (const lang of LANGS) {
      const hints = FLOWER_STYLES.map((style) => t(lang, `styleHint.${style}`));
      expect(new Set(hints).size).toBe(3);
      for (const hint of hints) expect(hint.length, hint).toBeLessThanOrEqual(42); // one line on the narrowest phone
    }
  });
});

describe('version of the app', () => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

  it('is the one of package.json, put in the code by the build', () => {
    expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(__APP_VERSION__).toBe(version);
    expect(t('it', 'prefs.version', { v: __APP_VERSION__ })).toBe(`Versione ${version}`);
    expect(t('en', 'prefs.version', { v: __APP_VERSION__ })).toBe(`Version ${version}`);
  });
  it('is the same in the lockfile and has the newest section of the changelog', () => {
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
    expect([lock.version, lock.packages[''].version]).toEqual([version, version]);
    expect(readFileSync('CHANGELOG.md', 'utf8').match(/^## (.+)$/m)![1]).toBe(version);
  });
});
