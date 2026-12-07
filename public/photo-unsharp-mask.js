// CPU adaptation of glfx.js unsharpMask and triangleBlur (Evan Wallace, MIT).
// https://github.com/evanw/glfx.js/tree/86ae72acfffcd50774507eb7b69887ba2493dc35/src/filters
// License: GLFX-LICENSE.txt. Use a separable triangular kernel with radius two,
// sharpen luminance, and cap edge amplification for scans of printed photos.
export const sharpenRadius = 2;
const weights = [1, 2, 3, 2, 1];

export function sharpenPixels({data, width, height}, strength) {
  if (strength <= 0 || width < 1 || height < 1) return;
  const rows = weights.map(() => new Float32Array(width));
  const luminance = new Float32Array(width);

  function readRow(y, horizontal) {
    let offset = Math.max(0, Math.min(height - 1, y)) * width * 4;
    for (let x = 0; x < width; x++, offset += 4) {
      luminance[x] = .2126 * data[offset] + .7152 * data[offset + 1] + .0722 * data[offset + 2];
    }
    for (let x = 0; x < width; x++) {
      horizontal[x] = (
        luminance[Math.max(0, x - 2)] + 2 * luminance[Math.max(0, x - 1)] +
        3 * luminance[x] + 2 * luminance[Math.min(width - 1, x + 1)] +
        luminance[Math.min(width - 1, x + 2)]
      ) / 9;
    }
  }

  // Keep the blurred rows before touching the source so nearby pixels never
  // sample sharpened data, including at the bottom edge.
  for (let index = 0; index < rows.length; index++) readRow(index - sharpenRadius, rows[index]);
  const lastBlurred = new Float32Array(width);
  if (height <= sharpenRadius + 1) lastBlurred.set(rows.at(-1));
  for (let y = 0; y < height; y++) {
    for (let x = 0, offset = y * width * 4; x < width; x++, offset += 4) {
      if (data[offset + 3] !== 255) continue;
      const blurred = (rows[0][x] + 2 * rows[1][x] + 3 * rows[2][x] + 2 * rows[3][x] + rows[4][x]) / 9;
      const original = .2126 * data[offset] + .7152 * data[offset + 1] + .0722 * data[offset + 2];
      const edge = original - blurred;
      const delta = Math.sign(edge) * Math.min(32, Math.max(0, Math.abs(edge) - 1.5) * strength);
      data[offset] += delta;
      data[offset + 1] += delta;
      data[offset + 2] += delta;
    }
    const row = rows.shift();
    const next = y + sharpenRadius + 1;
    if (next < height) {
      readRow(next, row);
      if (next === height - 1) lastBlurred.set(row);
    } else row.set(lastBlurred);
    rows.push(row);
  }
}
