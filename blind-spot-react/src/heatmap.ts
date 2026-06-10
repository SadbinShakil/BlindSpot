// Gaussian heatmap rendered onto a canvas overlay positioned over each PDF page

interface HeatPoint {
  x: number; // page-relative pixels
  y: number;
  weight: number; // dwell duration ms
}

const RADIUS = 60; // gaussian kernel radius in pixels

function buildKernel(radius: number): Float32Array {
  const size = radius * 2 + 1;
  const kernel = new Float32Array(size * size);
  const sigma = radius / 3;
  let sum = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const val = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
      kernel[(dy + radius) * size + (dx + radius)] = val;
      sum += val;
    }
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  return kernel;
}

const KERNEL = buildKernel(RADIUS);
const KERNEL_SIZE = RADIUS * 2 + 1;

// Color: blue(cold) → cyan → green → yellow → red(hot)
function heatColor(t: number): [number, number, number] {
  // t in [0,1]
  const stops: [number, number, number, number][] = [
    [0,     0,   0, 255],  // blue
    [0.25, 0, 255, 255],   // cyan
    [0.5,  0, 255,   0],   // green
    [0.75,255, 255,  0],   // yellow
    [1,   255,   0,  0],   // red
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, r0, g0, b0] = stops[i];
    const [t1, r1, g1, b1] = stops[i + 1];
    if (t <= t1) {
      const f = (t - t0) / (t1 - t0);
      return [
        Math.round(r0 + f * (r1 - r0)),
        Math.round(g0 + f * (g1 - g0)),
        Math.round(b0 + f * (b1 - b0)),
      ];
    }
  }
  return [255, 0, 0];
}

export function renderHeatmap(
  canvas: HTMLCanvasElement,
  points: HeatPoint[],
  width: number,
  height: number,
) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, width, height);

  if (points.length === 0) return;

  // Accumulate weighted density
  const density = new Float32Array(width * height);
  let maxVal = 0;

  for (const pt of points) {
    const px = Math.round(pt.x);
    const py = Math.round(pt.y);

    for (let ky = 0; ky < KERNEL_SIZE; ky++) {
      const iy = py - RADIUS + ky;
      if (iy < 0 || iy >= height) continue;
      for (let kx = 0; kx < KERNEL_SIZE; kx++) {
        const ix = px - RADIUS + kx;
        if (ix < 0 || ix >= width) continue;
        const v = density[iy * width + ix] + KERNEL[ky * KERNEL_SIZE + kx] * pt.weight;
        density[iy * width + ix] = v;
        if (v > maxVal) maxVal = v;
      }
    }
  }

  if (maxVal === 0) return;

  const imgData = ctx.createImageData(width, height);
  const data = imgData.data;

  for (let i = 0; i < density.length; i++) {
    const t = density[i] / maxVal;
    if (t < 0.01) continue; // leave transparent
    const [r, g, b] = heatColor(t);
    data[i * 4]     = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = Math.round(t * 160); // max 160/255 opacity — semi-transparent
  }

  ctx.putImageData(imgData, 0, 0);
}

export type { HeatPoint };
