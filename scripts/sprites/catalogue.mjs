// What gets rendered: every sprite variant and every colour, for both styles.

/**
 * Variants of a head, 1 to 3 (web/src/sprites.ts picks one per flower): 1 open and facing the viewer,
 * 2 a little turned, 3 small, half closed or turned away. `tilt` is the angle between the flower's axis and
 * the view: 0 looks straight into it, 90 sees it from the side.
 */
export const HEADS = {
  rosa: [{ seed: 3, open: 0.8, tilt: 35 }, { seed: 8, open: 0.62, tilt: 40 }, { seed: 21, open: 0.35, tilt: 50 }],
  peonia: [{ seed: 5, open: 0.9, tilt: 34, hearted: true }, { seed: 9, open: 0.6, tilt: 38, hearted: false }, { seed: 14, open: 0.75, tilt: 54, hearted: true }],
  ranuncolo: [{ seed: 2, open: 0.85, tilt: 36 }, { seed: 4, open: 0.7, tilt: 42 }, { seed: 18, open: 0.45, tilt: 52 }],
  tulipano: [{ seed: 3, open: 0.6, tilt: 68 }, { seed: 11, open: 0.35, tilt: 74 }, { seed: 6, open: 0.1, tilt: 80 }],
  margherita: [{ seed: 4, open: 0.95, tilt: 24 }, { seed: 7, open: 0.75, tilt: 44 }, { seed: 12, open: 0.6, tilt: 60 }],
  gerbera: [{ seed: 5, open: 0.95, tilt: 22 }, { seed: 10, open: 0.75, tilt: 42 }, { seed: 15, open: 0.6, tilt: 58 }],
  girasole: [{ seed: 2, open: 0.9, tilt: 22 }, { seed: 9, open: 0.75, tilt: 40 }, { seed: 13, open: 0.55, tilt: 58 }],
  lavanda: [{ seed: 4, open: 1, tilt: 88 }, { seed: 9, open: 0.5, tilt: 88 }, { seed: 16, open: 0, tilt: 88 }],
};

/** Height of the point each flower turns around: the middle of the frame. */
export const PIVOT = { rosa: 0.45, peonia: 0.45, ranuncolo: 0.45, tulipano: 0.6, margherita: 0.45, gerbera: 0.45, girasole: 0.45, lavanda: 0 };
/** Scene width framed by a head sprite: the constant HEAD_FRAME of web/src/sprites.ts. */
export const HEAD_FRAME = 2.7;

export const SPRIGS = { euca: [7, 14, 21], ruscus: [5, 10, 15] };

/** Exact colours the median petal should have on screen (shared/flowers.ts). */
export const PALETTE = {
  corallo: '#FF7A59', sole: '#FFC845', magenta: '#E0457B', cipria: '#F2B8C2', rosso: '#C0283C',
  lilla: '#A88BEB', pesca: '#F8B98B', panna: '#FFF6E5', azzurro: '#7FB5F0',
};
/** Lavender only comes in its natural shades (NATURAL_COLORS in shared/flowers.ts). */
export const LAVENDER = { chiara: '#9D86D1', media: '#8E7CC3', scura: '#7E6BB5' };
export const hexOf = (color) => PALETTE[color] ?? LAVENDER[color];
export const colorsOf = (type) => Object.keys(type === 'lavanda' ? LAVENDER : PALETTE);

/** Photo style, albedo of a petal: [base, body, edge, heart]. Fine-tuned per flower by photo/calibration.json. */
export const PHOTO = {
  corallo: ['#D8402F', '#FA6F52', '#FF9C80', '#E2452F'],
  sole: ['#E8901A', '#FFC02E', '#FFDD73', '#E39A22'],
  magenta: ['#A81850', '#DE3872', '#F57FA6', '#B01F58'],
  cipria: ['#DB6484', '#F3A6B8', '#FFDDE2', '#E8809A'],
  rosso: ['#7E0F1E', '#BE2236', '#DB4A58', '#8C1424'],
  lilla: ['#7350C8', '#A384E8', '#CDB9F7', '#7F5FCF'],
  pesca: ['#E88A50', '#F8B184', '#FFDCBE', '#EE9A62'],
  panna: ['#E3C878', '#FBE8BF', '#FFFAEC', '#CDCF7E'],
  azzurro: ['#3F7FCB', '#74ADEE', '#B3D6FB', '#5590D8'],
  chiara: ['#6F55AE', '#9D86D1', '#C9B8EC', '#7C63BA'],
  media: ['#5F4A9E', '#8B76C4', '#B9A8E2', '#6E58AC'],
  scura: ['#4F3B8C', '#7A65B4', '#A997D6', '#5D489A'],
};

/** Watercolour style: [light wash, body wash, dark wash, ink]. */
export const PAINT = {
  corallo: ['#FFC9B4', '#FF7E5C', '#C9352B', '#6E2320'],
  sole: ['#FFEFB8', '#FFC843', '#D98A1C', '#7A4A1A'],
  magenta: ['#FBC4D6', '#E4507F', '#A61C50', '#5C1733'],
  cipria: ['#FFF0EE', '#F9BCC2', '#D9647C', '#7C3644'],
  rosso: ['#F3AEB0', '#CC2F42', '#86141F', '#4A0F16'],
  lilla: ['#E6DCFB', '#AE93EC', '#6F4FBE', '#3F2F70'],
  pesca: ['#FFE9D6', '#FABB8E', '#DB7F45', '#774322'],
  panna: ['#FFFBF0', '#F9E7BE', '#CFA04C', '#6F5233'],
  azzurro: ['#DCEBFB', '#86B9F0', '#3F7BC4', '#27466F'],
  chiara: ['#E3D9F5', '#A48DD8', '#6A50A8', '#3C2F63'],
  media: ['#DAD0F0', '#9480CA', '#5C4699', '#352A5A'],
  scura: ['#CFC4EA', '#8470BC', '#4D3988', '#2E2450'],
  // Parts that keep their own colours.
  gold: ['#FFE3A0', '#EFB23A', '#A8641A', '#6E4416'],
  green: ['#E4EBB0', '#A9BC58', '#5F7A33', '#3F4F22'],
  disc: ['#B98A54', '#7A4E28', '#3F2412', '#2A170C'],
  dark: ['#A8705C', '#6B3A30', '#33170F', '#24100C'],
  stem: ['#C9DDA4', '#7FA65C', '#3C6B3C', '#233F2C'],
  euca: ['#DCE8DC', '#9FBDA9', '#54796A', '#33493F'],
  ruscus: ['#CFE0A8', '#7DA65E', '#2F6440', '#233F2C'],
  paper: ['#FFFAF0', '#F6E4CC', '#D0A07E', '#75523C'],
};

/** Paper of the photo style: brown kraft outside, pale tissue inside. */
export const KRAFT = { outside: '#B4895C', tissue: '#F1E3CC' };

/** Colour each flower wears in the picker of Preferences: one it has in nature, all different from their neighbours'. */
export const THUMB_COLORS = {
  rosa: 'rosso', tulipano: 'corallo', margherita: 'panna', girasole: 'sole',
  peonia: 'cipria', lavanda: 'media', ranuncolo: 'pesca', gerbera: 'magenta',
};
/** The bouquet that shows each style in Preferences: what the app makes of these choices on this day. */
export const THUMB_BOUQUET = { flowers: ['peonia', 'rosa', 'lavanda'], colors: ['cipria', 'corallo', 'panna'], day: '2026-12-20' };
