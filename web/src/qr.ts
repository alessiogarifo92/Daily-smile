import qrcode from 'qrcode-generator';

/** Light modules a reader needs around the code. */
export const QUIET_ZONE = 4;

/** The modules of the QR code of a text, row by row; `true` is dark. */
export function qrMatrix(text: string): boolean[][] {
  const code = qrcode(0, 'M'); // the smallest version that fits; still readable with 15% of it damaged
  code.addData(text);
  code.make();
  const size = code.getModuleCount();
  return Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => code.isDark(y, x)));
}

/** The code as an SVG, always black on white whatever the theme, quiet zone included. */
export function qrSvg(text: string): string {
  const matrix = qrMatrix(text);
  const side = matrix.length + 2 * QUIET_ZONE;
  let path = '';
  matrix.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const start = x;
      while (row[x]) x++;
      if (x > start) path += `M${start + QUIET_ZONE} ${y + QUIET_ZONE}h${x - start}v1h-${x - start}z`;
    }
  });
  return `<svg viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges" aria-hidden="true"><path d="M0 0h${side}v${side}h-${side}z" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
