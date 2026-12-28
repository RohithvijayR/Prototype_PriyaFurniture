import * as THREE from 'three';

export type NailheadFinish = 'brass' | 'silver' | 'none';

export interface Pf001VariantProfile {
  imageUrl: string;
  /** Exact calibrated leather hex sampled from the real studio photo */
  fallbackHex: string;
  /** Normalized crop [x, y, w, h] over the clean flat center seat cushion in the photo */
  cropRect: [number, number, number, number];
  /** Specular leather finish calibrated to the photo's sheen */
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  sheen: number;
  nailheadFinish: NailheadFinish;
}

const PF001_VARIANT_PROFILES: Record<string, Pf001VariantProfile> = {
  'cognac-tan': {
    imageUrl: '/assets/catalogue/sofas/pf-001.jpg',
    fallbackHex: '#B26735',
    cropRect: [0.455, 0.525, 0.11, 0.042],
    roughness: 0.42,
    clearcoat: 0.28,
    clearcoatRoughness: 0.34,
    sheen: 0.14,
    nailheadFinish: 'brass',
  },
  'espresso-brown': {
    imageUrl: '/assets/catalogue/sofas/pf-007.jpg',
    fallbackHex: '#432A29',
    cropRect: [0.445, 0.528, 0.115, 0.044],
    roughness: 0.36,
    clearcoat: 0.38,
    clearcoatRoughness: 0.28,
    sheen: 0.12,
    nailheadFinish: 'silver',
  },
  'jet-black': {
    imageUrl: '/assets/catalogue/sofas/pf-008.jpg',
    fallbackHex: '#2B2C2F',
    cropRect: [0.445, 0.532, 0.115, 0.044],
    roughness: 0.44,
    clearcoat: 0.26,
    clearcoatRoughness: 0.35,
    sheen: 0.18,
    nailheadFinish: 'brass',
  },
  'aqua-blue': {
    imageUrl: '/assets/catalogue/sofas/pf-009.jpg',
    fallbackHex: '#3F96A8',
    cropRect: [0.445, 0.534, 0.115, 0.044],
    roughness: 0.4,
    clearcoat: 0.28,
    clearcoatRoughness: 0.34,
    sheen: 0.16,
    nailheadFinish: 'brass',
  },
  'deep-teal': {
    imageUrl: '/assets/catalogue/sofas/pf-010.jpg',
    fallbackHex: '#296963',
    cropRect: [0.438, 0.53, 0.11, 0.042],
    roughness: 0.44,
    clearcoat: 0.24,
    clearcoatRoughness: 0.38,
    sheen: 0.16,
    nailheadFinish: 'brass',
  },
  'petrol-blue': {
    imageUrl: '/assets/catalogue/sofas/pf-011.jpg',
    fallbackHex: '#286073',
    cropRect: [0.435, 0.53, 0.11, 0.042],
    roughness: 0.48,
    clearcoat: 0.2,
    clearcoatRoughness: 0.42,
    sheen: 0.18,
    nailheadFinish: 'none',
  },
  'wine-burgundy': {
    imageUrl: '/assets/catalogue/sofas/pf-012.jpg',
    fallbackHex: '#9C636B',
    cropRect: [0.445, 0.535, 0.115, 0.044],
    roughness: 0.42,
    clearcoat: 0.26,
    clearcoatRoughness: 0.36,
    sheen: 0.18,
    nailheadFinish: 'none',
  },
};

export function resolvePf001VariantProfile(
  variantId?: string,
  fallbackImageUrl?: string,
  fallbackHex?: string
): Pf001VariantProfile {
  if (variantId && PF001_VARIANT_PROFILES[variantId]) {
    return PF001_VARIANT_PROFILES[variantId];
  }
  return {
    ...PF001_VARIANT_PROFILES['cognac-tan'],
    imageUrl: fallbackImageUrl || PF001_VARIANT_PROFILES['cognac-tan'].imageUrl,
    fallbackHex: fallbackHex || PF001_VARIANT_PROFILES['cognac-tan'].fallbackHex,
  };
}

export function resolvePf001NailheadFinish(variantId?: string): NailheadFinish {
  return resolvePf001VariantProfile(variantId).nailheadFinish;
}

export interface ChesterfieldBuildResult {
  group: THREE.Group;
  applyVariant: (variantId?: string, imageUrl?: string, fallbackHex?: string, onTextureReady?: () => void) => void;
  dispose: () => void;
}

interface LeatherTextureSet {
  albedo: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
  dispose: () => void;
}

interface BaseTextures {
  woodAlbedo: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  pebbleHeight: Float32Array;
  pebbleSize: number;
}

/**
 * Generates deterministic fine pebbled leather grain height field (0..1)
 * used both for fallback leather maps and micro-pore detail overlaid onto photo-sampled textures.
 */
function createLeatherPebbleHeightField(size: number): Float32Array {
  const field = new Float32Array(size * size);
  let seed = 7919;
  const nextRand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const grid = 48;
  const cellX = new Float32Array(grid * grid);
  const cellY = new Float32Array(grid * grid);
  for (let i = 0; i < grid * grid; i++) {
    cellX[i] = nextRand();
    cellY[i] = nextRand();
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * grid;
      const gy = (y / size) * grid;
      const ix = Math.floor(gx);
      const iy = Math.floor(gy);

      let d1 = 10;
      let d2 = 10;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nx = (ix + ox + grid) % grid;
          const ny = (iy + oy + grid) % grid;
          const idx = ny * grid + nx;
          const px = ix + ox + cellX[idx];
          const py = iy + oy + cellY[idx];
          const dx = gx - px;
          const dy = gy - py;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }

      // Smooth pebble cell domes with thin crease valleys between pebbles
      const ridge = Math.min(1, Math.max(0, (d2 - d1) * 2.8));
      const macro =
        0.5 +
        0.25 * Math.sin((x / size) * Math.PI * 6) * Math.cos((y / size) * Math.PI * 6) +
        0.25 * Math.sin(((x * 1.5 - y) / size) * Math.PI * 4);
      field[y * size + x] = ridge * 0.72 + macro * 0.28;
    }
  }

  return field;
}

function buildNormalAndRoughnessFromHeight(
  heightField: Float32Array,
  size: number,
  normalStrength: number,
  maxAnisotropy: number
): { normal: THREE.CanvasTexture; roughness: THREE.CanvasTexture } {
  const normCanvas = document.createElement('canvas');
  normCanvas.width = size;
  normCanvas.height = size;
  const normCtx = normCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d');

  if (normCtx && roughCtx) {
    const normImg = normCtx.createImageData(size, size);
    const roughImg = roughCtx.createImageData(size, size);

    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;

        const hL = heightField[y * size + xm];
        const hR = heightField[y * size + xp];
        const hU = heightField[ym * size + x];
        const hD = heightField[yp * size + x];
        const hC = heightField[y * size + x];

        const dx = (hL - hR) * normalStrength;
        const dy = (hU - hD) * normalStrength;
        const dz = 1.0;
        const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);

        const p = (y * size + x) * 4;
        normImg.data[p] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
        normImg.data[p + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
        normImg.data[p + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
        normImg.data[p + 3] = 255;

        // Raised pebble crowns are smoother/glossier, pores/valleys slightly rougher
        const rVal = Math.round(145 + (1 - hC) * 78);
        roughImg.data[p] = rVal;
        roughImg.data[p + 1] = rVal;
        roughImg.data[p + 2] = rVal;
        roughImg.data[p + 3] = 255;
      }
    }

    normCtx.putImageData(normImg, 0, 0);
    roughCtx.putImageData(roughImg, 0, 0);
  }

  const normal = new THREE.CanvasTexture(normCanvas);
  normal.wrapS = THREE.RepeatWrapping;
  normal.wrapT = THREE.RepeatWrapping;
  normal.repeat.set(4.5, 4.5);
  normal.anisotropy = maxAnisotropy;

  const roughness = new THREE.CanvasTexture(roughCanvas);
  roughness.wrapS = THREE.RepeatWrapping;
  roughness.wrapT = THREE.RepeatWrapping;
  roughness.repeat.set(4.5, 4.5);
  roughness.anisotropy = maxAnisotropy;

  return { normal, roughness };
}

/**
 * Builds an instant calibrated mottled pull-up leather texture set (used immediately before the photo finishes loading).
 */
function createCalibratedFallbackLeatherSet(
  hex: string,
  pebbleHeight: Float32Array,
  size: number,
  maxAnisotropy: number
): LeatherTextureSet {
  const baseColor = new THREE.Color(hex);
  const rBase = Math.round(baseColor.r * 255);
  const gBase = Math.round(baseColor.g * 255);
  const bBase = Math.round(baseColor.b * 255);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const h = pebbleHeight[y * size + x];
        // Subtle natural pull-up leather cloud mottling
        const cloud =
          0.5 +
          0.25 * Math.sin((x / size) * Math.PI * 2 + Math.cos((y / size) * Math.PI * 2)) +
          0.25 * Math.cos((y / size) * Math.PI * 4 - (x / size) * Math.PI * 2);
        const mod = 0.89 + h * 0.14 + (cloud - 0.5) * 0.1;
        const p = (y * size + x) * 4;
        img.data[p] = Math.min(255, Math.max(0, Math.round(rBase * mod)));
        img.data[p + 1] = Math.min(255, Math.max(0, Math.round(gBase * mod)));
        img.data[p + 2] = Math.min(255, Math.max(0, Math.round(bBase * mod)));
        img.data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const albedo = new THREE.CanvasTexture(canvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(3.2, 3.2);
  albedo.anisotropy = maxAnisotropy;

  const { normal, roughness } = buildNormalAndRoughnessFromHeight(
    pebbleHeight,
    size,
    1.9,
    maxAnisotropy
  );

  return {
    albedo,
    normal,
    roughness,
    dispose: () => {
      albedo.dispose();
      normal.dispose();
      roughness.dispose();
    },
  };
}

/**
 * Extracts a real seamless tileable leather diffuse + matched normal + roughness texture set
 * directly from the flat center seat cushion of the actual PF 001 studio photograph!
 */
function synthesizeLeatherTextureFromPhoto(
  imgEl: HTMLImageElement,
  profile: Pf001VariantProfile,
  pebbleHeight: Float32Array,
  tileSize: number,
  maxAnisotropy: number
): LeatherTextureSet {
  const half = tileSize / 2;
  const [nx, ny, nw, nh] = profile.cropRect;
  const sx = Math.floor(nx * imgEl.naturalWidth);
  const sy = Math.floor(ny * imgEl.naturalHeight);
  const sw = Math.max(24, Math.floor(nw * imgEl.naturalWidth));
  const sh = Math.max(16, Math.floor(nh * imgEl.naturalHeight));

  // Step 1: Draw raw cropped leather patch into a half-size working canvas
  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = half;
  patchCanvas.height = half;
  const patchCtx = patchCanvas.getContext('2d');

  if (patchCtx) {
    patchCtx.drawImage(imgEl, sx, sy, sw, sh, 0, 0, half, half);

    // Detrend linear lighting gradient across the crop while preserving 100% of true colour, mottling & grain
    const patchData = patchCtx.getImageData(0, 0, half, half);
    const d = patchData.data;

    // Compute per-row and per-column average luminance to remove directional studio light falloff
    const rowAvg = new Float32Array(half);
    const colAvg = new Float32Array(half);
    let totalLum = 0;

    for (let y = 0; y < half; y++) {
      let rSum = 0;
      for (let x = 0; x < half; x++) {
        const p = (y * half + x) * 4;
        const lum = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
        rSum += lum;
        colAvg[x] += lum;
      }
      rowAvg[y] = rSum / half;
      totalLum += rSum;
    }
    const meanLum = Math.max(12, totalLum / (half * half));
    for (let x = 0; x < half; x++) {
      colAvg[x] /= half;
    }

    // Gentle detrending factor (keeps authentic leather mottling & exact hue, flattens large light gradient)
    for (let y = 0; y < half; y++) {
      for (let x = 0; x < half; x++) {
        const p = (y * half + x) * 4;
        const localTrend = (rowAvg[y] + colAvg[x]) * 0.5;
        const gain = Math.min(1.22, Math.max(0.82, meanLum / Math.max(10, localTrend)));
        const blendedGain = 1 + (gain - 1) * 0.65;
        // Slight warm/neutral tone preservation
        d[p] = Math.min(255, Math.max(0, Math.round(d[p] * blendedGain)));
        d[p + 1] = Math.min(255, Math.max(0, Math.round(d[p + 1] * blendedGain)));
        d[p + 2] = Math.min(255, Math.max(0, Math.round(d[p + 2] * blendedGain)));
      }
    }
    patchCtx.putImageData(patchData, 0, 0);
  }

  // Step 2: Assemble 2x2 mirrored quilt for 100% seamless edge continuity in U and V
  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = tileSize;
  tileCanvas.height = tileSize;
  const tileCtx = tileCanvas.getContext('2d');
  const combinedHeight = new Float32Array(tileSize * tileSize);

  if (tileCtx) {
    // Top-left: normal
    tileCtx.drawImage(patchCanvas, 0, 0);
    // Top-right: flip X
    tileCtx.save();
    tileCtx.translate(tileSize, 0);
    tileCtx.scale(-1, 1);
    tileCtx.drawImage(patchCanvas, 0, 0);
    tileCtx.restore();
    // Bottom-left: flip Y
    tileCtx.save();
    tileCtx.translate(0, tileSize);
    tileCtx.scale(1, -1);
    tileCtx.drawImage(patchCanvas, 0, 0);
    tileCtx.restore();
    // Bottom-right: flip X & Y
    tileCtx.save();
    tileCtx.translate(tileSize, tileSize);
    tileCtx.scale(-1, -1);
    tileCtx.drawImage(patchCanvas, 0, 0);
    tileCtx.restore();

    // Extract micro-luminance relief from the real photo and blend with fine leather pebble grain
    const tileImg = tileCtx.getImageData(0, 0, tileSize, tileSize);
    const td = tileImg.data;
    let sumL = 0;
    const lumArr = new Float32Array(tileSize * tileSize);
    for (let i = 0; i < tileSize * tileSize; i++) {
      const p = i * 4;
      const lum = (0.299 * td[p] + 0.587 * td[p + 1] + 0.114 * td[p + 2]) / 255;
      lumArr[i] = lum;
      sumL += lum;
    }
    const avgL = sumL / (tileSize * tileSize);

    for (let i = 0; i < tileSize * tileSize; i++) {
      const photoRelief = Math.min(1, Math.max(0, 0.5 + (lumArr[i] - avgL) * 4.2));
      const pebble = pebbleHeight[i];
      combinedHeight[i] = photoRelief * 0.45 + pebble * 0.55;

      // Subtly imprint fine micro-pore shading into albedo so close-up grain looks tactile
      const p = i * 4;
      const microTone = 0.96 + pebble * 0.08;
      td[p] = Math.min(255, Math.max(0, Math.round(td[p] * microTone)));
      td[p + 1] = Math.min(255, Math.max(0, Math.round(td[p + 1] * microTone)));
      td[p + 2] = Math.min(255, Math.max(0, Math.round(td[p + 2] * microTone)));
    }
    tileCtx.putImageData(tileImg, 0, 0);
  }

  const albedo = new THREE.CanvasTexture(tileCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(3.2, 3.2);
  albedo.anisotropy = maxAnisotropy;

  const { normal, roughness } = buildNormalAndRoughnessFromHeight(
    combinedHeight,
    tileSize,
    2.1,
    maxAnisotropy
  );

  return {
    albedo,
    normal,
    roughness,
    dispose: () => {
      albedo.dispose();
      normal.dispose();
      roughness.dispose();
    },
  };
}

function createBaseTextures(): BaseTextures {
  const pebbleSize = 256;
  const pebbleHeight = createLeatherPebbleHeightField(pebbleSize);

  // Dark espresso walnut wood texture for feet
  const woodCanvas = document.createElement('canvas');
  woodCanvas.width = 128;
  woodCanvas.height = 128;
  const woodCtx = woodCanvas.getContext('2d');
  if (woodCtx) {
    woodCtx.fillStyle = '#1D130E';
    woodCtx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y++) {
      const shade = Math.round(20 + Math.sin(y * 0.5) * 6 + Math.cos(y * 0.2) * 4);
      woodCtx.fillStyle = `rgb(${shade + 10}, ${shade + 2}, ${Math.max(6, shade - 4)})`;
      woodCtx.fillRect(0, y, 128, 1);
    }
  }
  const woodAlbedo = new THREE.CanvasTexture(woodCanvas);
  woodAlbedo.colorSpace = THREE.SRGBColorSpace;
  woodAlbedo.wrapS = THREE.RepeatWrapping;
  woodAlbedo.wrapT = THREE.RepeatWrapping;

  // Grounded soft studio contact shadow matching the white-studio photos
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 512;
  shadowCanvas.height = 256;
  const shadowCtx = shadowCanvas.getContext('2d');
  if (shadowCtx) {
    shadowCtx.clearRect(0, 0, 512, 256);

    const bodyGrad = shadowCtx.createRadialGradient(256, 128, 30, 256, 128, 236);
    bodyGrad.addColorStop(0, 'rgba(18, 20, 26, 0.36)');
    bodyGrad.addColorStop(0.55, 'rgba(18, 20, 26, 0.18)');
    bodyGrad.addColorStop(0.84, 'rgba(18, 20, 26, 0.05)');
    bodyGrad.addColorStop(1, 'rgba(18, 20, 26, 0)');
    shadowCtx.save();
    shadowCtx.scale(1, 0.52);
    shadowCtx.fillStyle = bodyGrad;
    shadowCtx.fillRect(0, 0, 512, 492);
    shadowCtx.restore();

    const feetCoords = [
      [82, 170],
      [430, 170],
      [82, 86],
      [430, 86],
    ];
    for (const [fx, fy] of feetCoords) {
      const footGrad = shadowCtx.createRadialGradient(fx, fy, 4, fx, fy, 32);
      footGrad.addColorStop(0, 'rgba(12, 14, 18, 0.46)');
      footGrad.addColorStop(0.5, 'rgba(12, 14, 18, 0.16)');
      footGrad.addColorStop(1, 'rgba(12, 14, 18, 0)');
      shadowCtx.fillStyle = footGrad;
      shadowCtx.beginPath();
      shadowCtx.arc(fx, fy, 32, 0, Math.PI * 2);
      shadowCtx.fill();
    }
  }
  const contactShadow = new THREE.CanvasTexture(shadowCanvas);

  return { woodAlbedo, contactShadow, pebbleHeight, pebbleSize };
}

/**
 * Evaluates deep Chesterfield diamond tufting relief (plump diamond pillows + sharp diagonal star folds + vertex AO).
 */
function evaluateChesterfieldTuftField(
  u: number,
  v: number,
  buttons: Array<{ u: number; v: number }>,
  radiusU: number,
  radiusV: number,
  includeDiamondCreases: boolean
): { depth: number; ao: number } {
  let dimple = 0;
  let crease = 0;

  for (let i = 0; i < buttons.length; i++) {
    const du = (u - buttons[i].u) / radiusU;
    const dv = (v - buttons[i].v) / radiusV;
    const distSq = du * du + dv * dv;
    if (distSq < 2.8) {
      // Deep sharp button pull surrounded by plump pillowed shoulders
      const pull = Math.exp(-distSq * 2.75);
      if (pull > dimple) dimple = pull;
    }

    if (includeDiamondCreases) {
      // Crisp 45° star-fold creases connecting neighbouring diamond buttons
      const diag1 = Math.abs(du - dv);
      const diag2 = Math.abs(du + dv);
      const span = Math.abs(du) + Math.abs(dv);
      if (span < 1.5) {
        const fold1 = Math.exp(-diag1 * diag1 * 24) * Math.exp(-span * 0.95);
        const fold2 = Math.exp(-diag2 * diag2 * 24) * Math.exp(-span * 0.95);
        crease = Math.max(crease, Math.max(fold1, fold2) * 0.34);
      }
    }
  }

  const totalDepth = Math.min(1, dimple + crease * (1 - dimple * 0.55));
  // Rich deep crevice shadow inside button holes & leather folds
  const ao = 1.0 - dimple * 0.54 - crease * 0.2;
  return { depth: totalDepth, ao };
}

/**
 * Builds a tailored boxed Chesterfield seat cushion with crisp flat crown and slight waterfall rounding.
 */
function buildSeatCushionGeometry(
  width: number,
  height: number,
  depth: number
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(width, height, depth, 24, 10, 24);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const halfD = depth * 0.5;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const nx = x / halfW;
    const ny = y / halfH;
    const nz = z / halfD;

    const edgeFactorX = Math.max(0, 1 - nx * nx);
    const edgeFactorZ = Math.max(0, 1 - nz * nz);
    const crown = Math.pow(edgeFactorX * edgeFactorZ, 0.45);

    if (ny > 0) {
      y += crown * 0.018 * ny;
    } else {
      y -= crown * 0.006 * Math.abs(ny);
    }

    const cornerPull = Math.max(0, nx * nx + nz * nz - 1.45);
    if (cornerPull > 0) {
      const shrink = 1 - cornerPull * 0.045;
      x *= shrink;
      z *= shrink;
    }

    const midBand = Math.max(0, 1 - ny * ny);
    x += Math.sign(nx) * midBand * 0.006 * Math.abs(nx);
    z += Math.sign(nz) * midBand * 0.008 * Math.abs(nz);

    pos.setXYZ(i, x, y, z);

    // Subtle natural seam AO near bottom/back edge while keeping top cushion bright and true to photo
    const backShadow = nz < -0.55 ? (nz + 0.55) * 0.16 : 0;
    const shade = Math.min(1, Math.max(0.76, 0.92 + 0.08 * (0.5 + 0.5 * ny) + backShadow));
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildPipingLoopGeometry(
  width: number,
  depth: number,
  cornerRadius: number,
  tubeRadius: number
): THREE.TubeGeometry {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const r = Math.min(cornerRadius, hw * 0.3, hd * 0.3);
  const pts: THREE.Vector3[] = [];
  const steps = 4;

  const corners: Array<{ cx: number; cz: number; start: number }> = [
    { cx: hw - r, cz: hd - r, start: 0 },
    { cx: -hw + r, cz: hd - r, start: Math.PI * 0.5 },
    { cx: -hw + r, cz: -hd + r, start: Math.PI },
    { cx: hw - r, cz: -hd + r, start: Math.PI * 1.5 },
  ];

  for (const c of corners) {
    for (let s = 0; s <= steps; s++) {
      const a = c.start + (s / steps) * (Math.PI * 0.5);
      pts.push(new THREE.Vector3(c.cx + Math.cos(a) * r, 0, c.cz + Math.sin(a) * r));
    }
  }

  const curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.2);
  return new THREE.TubeGeometry(curve, 64, tubeRadius, 8, true);
}

/**
 * Iconic Chesterfield scrolled arm cross-section calibrated to the low-slung proportions of PF 001.
 */
function createRightScrollArmShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0.86, 0.062);
  s.lineTo(1.015, 0.062);
  // Subtle outward lean up the side wall
  s.bezierCurveTo(1.032, 0.28, 1.045, 0.44, 1.072, 0.53);
  // Generous classic Chesterfield outward scroll curl
  s.bezierCurveTo(1.148, 0.545, 1.182, 0.625, 1.17, 0.702);
  // Broad rounded rolled top crest matching backrest height (~0.775m)
  s.bezierCurveTo(1.152, 0.785, 1.048, 0.805, 0.96, 0.79);
  // Smooth inward wrap down toward seat cavity
  s.bezierCurveTo(0.892, 0.775, 0.86, 0.715, 0.86, 0.61);
  s.lineTo(0.86, 0.062);
  return s;
}

/**
 * Dense teardrop scroll path for PF 001 nailhead stud trim on the front arm facings.
 */
function sampleRightArmStudPath(): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];

  // 1. Vertical run up outer edge
  const outerSteps = 16;
  for (let i = 0; i <= outerSteps; i++) {
    const t = i / outerSteps;
    const y = 0.088 + t * 0.455;
    const x = 0.996 + Math.pow(t, 1.55) * 0.052;
    pts.push({ x, y });
  }

  // 2. Curved teardrop scroll loop around rolled arm cap
  const scrollSteps = 16;
  const cx = 1.015;
  const cy = 0.652;
  const rx = 0.122;
  const ry = 0.106;
  for (let i = 1; i <= scrollSteps; i++) {
    const t = i / scrollSteps;
    const angle = -Math.PI * 0.36 + t * Math.PI * 1.38;
    pts.push({
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
    });
  }

  // 3. Vertical run down inner edge to bottom rail
  const innerSteps = 15;
  for (let i = 1; i <= innerSteps; i++) {
    const t = i / innerSteps;
    const y = 0.595 - t * 0.505;
    const x = 0.896 - Math.sin(t * Math.PI) * 0.008;
    pts.push({ x, y });
  }

  return pts;
}

/**
 * Normalizes UV coordinates on ExtrudeGeometry (which uses raw world-unit coords)
 * so the real photo-sampled leather texture renders at consistent realistic scale across arms & body.
 */
function normalizeExtrudeUVs(geo: THREE.BufferGeometry, uvScale: number) {
  const uv = geo.attributes.uv;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * uvScale, uv.getY(i) * uvScale);
  }
  uv.needsUpdate = true;
}

/**
 * Builds the photorealistic procedural 3D model of Priya Furniture PF 001
 * using real leather colour and seamless texture sampled directly from each variant's actual photograph.
 */
export function buildChesterfieldPf001(
  initialVariantId: string | undefined,
  initialImageUrl: string | undefined,
  initialFallbackHex: string,
  maxAnisotropy: number,
  onInitialTextureReady?: () => void
): ChesterfieldBuildResult {
  const group = new THREE.Group();
  group.name = 'PF_001_Classic_Chesterfield_Sofa';

  const disposableGeometries: THREE.BufferGeometry[] = [];
  const disposableMaterials: THREE.Material[] = [];
  const disposableTextures: THREE.Texture[] = [];

  const baseTex = createBaseTextures();
  disposableTextures.push(baseTex.woodAlbedo, baseTex.contactShadow);

  // Cache photo-synthesized texture sets per imageUrl so switching back & forth between swatches is instant
  const textureCache = new Map<string, LeatherTextureSet>();
  let currentFallbackSet: LeatherTextureSet | null = null;
  let activeRequestToken = 0;
  let isDisposed = false;

  const initialProfile = resolvePf001VariantProfile(
    initialVariantId,
    initialImageUrl,
    initialFallbackHex
  );

  // Primary tufted leather material: white color multiplier so exact photo-sampled `map` drives true colour + vertex AO for dimples
  const leatherTuftedMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#FFFFFF'),
    vertexColors: true,
    roughness: initialProfile.roughness,
    metalness: 0.03,
    normalScale: new THREE.Vector2(0.45, 0.45),
    clearcoat: initialProfile.clearcoat,
    clearcoatRoughness: initialProfile.clearcoatRoughness,
    sheen: initialProfile.sheen,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color('#FFFFFF'),
    envMapIntensity: 0.9,
  });

  // Smooth leather material (arms, rolled crest, piping, rear shell)
  const leatherSolidMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#FFFFFF'),
    roughness: initialProfile.roughness,
    metalness: 0.03,
    normalScale: new THREE.Vector2(0.42, 0.42),
    clearcoat: initialProfile.clearcoat,
    clearcoatRoughness: initialProfile.clearcoatRoughness,
    sheen: initialProfile.sheen,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color('#FFFFFF'),
    envMapIntensity: 0.9,
  });

  // Upholstered buttons nestled inside dimples (slightly deeper tone to ground each tuft)
  const buttonMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#D4D4D4'),
    roughness: Math.max(0.28, initialProfile.roughness - 0.06),
    metalness: 0.04,
    clearcoat: initialProfile.clearcoat + 0.08,
    clearcoatRoughness: 0.3,
    envMapIntensity: 0.85,
  });

  const woodMat = new THREE.MeshStandardMaterial({
    map: baseTex.woodAlbedo,
    color: new THREE.Color('#211510'),
    roughness: 0.44,
    metalness: 0.05,
  });

  const studMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#C89D54'),
    roughness: 0.25,
    metalness: 0.9,
  });

  const shadowFloorMat = new THREE.MeshBasicMaterial({
    map: baseTex.contactShadow,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });

  disposableMaterials.push(
    leatherTuftedMat,
    leatherSolidMat,
    buttonMat,
    woodMat,
    studMat,
    shadowFloorMat
  );

  // --- 0. Grounded Studio Contact Shadow Plane ---
  const shadowPlaneGeo = new THREE.PlaneGeometry(2.8, 1.46);
  shadowPlaneGeo.rotateX(-Math.PI / 2);
  disposableGeometries.push(shadowPlaneGeo);
  const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowFloorMat);
  shadowPlane.position.set(0, 0.002, 0.02);
  group.add(shadowPlane);

  // --- 1. Low-Slung Dark Tapered Wood Feet (flush at y = 0, height = 0.064m matching photos) ---
  const footGeo = new THREE.CylinderGeometry(0.036, 0.025, 0.066, 16);
  footGeo.translate(0, 0.033, 0);
  disposableGeometries.push(footGeo);

  const footPositions: Array<[number, number, number]> = [
    [-0.95, 0, 0.35],
    [0.95, 0, 0.35],
    [-0.95, 0, -0.35],
    [0.95, 0, -0.35],
  ];
  for (const [fx, fy, fz] of footPositions) {
    const foot = new THREE.Mesh(footGeo, woodMat);
    foot.position.set(fx, fy, fz);
    foot.castShadow = true;
    foot.receiveShadow = true;
    group.add(foot);
  }

  // --- 2. Base Hardwood Chassis Deck & Upholstered Rear Enclosure ---
  const deckGeo = new THREE.BoxGeometry(1.78, 0.22, 0.84);
  disposableGeometries.push(deckGeo);
  const deckMesh = new THREE.Mesh(deckGeo, leatherSolidMat);
  deckMesh.position.set(0, 0.172, -0.01);
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  group.add(deckMesh);

  const outerBackGeo = new THREE.BoxGeometry(1.9, 0.65, 0.14);
  disposableGeometries.push(outerBackGeo);
  const outerBackMesh = new THREE.Mesh(outerBackGeo, leatherSolidMat);
  outerBackMesh.position.set(0, 0.39, -0.4);
  outerBackMesh.castShadow = true;
  outerBackMesh.receiveShadow = true;
  group.add(outerBackMesh);

  // Deeply pleated rolled top crest matching the undulating hand-pulled top edge in all 7 photos
  const topCrestGeo = new THREE.CylinderGeometry(0.098, 0.098, 1.82, 28, 84);
  topCrestGeo.rotateZ(Math.PI / 2);
  const crestPos = topCrestGeo.attributes.position;
  const crestColors = new Float32Array(crestPos.count * 3);
  for (let i = 0; i < crestPos.count; i++) {
    const x = crestPos.getX(i);
    const y = crestPos.getY(i);
    const z = crestPos.getZ(i);
    // 9 plump tufted crest lobes aligned with the top row of backrest buttons
    const phase = (x / 0.87) * Math.PI * 8;
    const pleatValley = Math.pow(Math.abs(Math.sin(phase)), 0.6);
    const radialScale = 0.89 + pleatValley * 0.14;
    const topMask = y > -0.03 ? 1 : 0.35;
    const effScale = 1 + (radialScale - 1) * topMask;
    crestPos.setXYZ(i, x, y * effScale, z * effScale);

    const shade = 0.78 + pleatValley * 0.22;
    crestColors[i * 3] = shade;
    crestColors[i * 3 + 1] = shade;
    crestColors[i * 3 + 2] = shade;
  }
  topCrestGeo.setAttribute('color', new THREE.BufferAttribute(crestColors, 3));
  topCrestGeo.computeVertexNormals();
  disposableGeometries.push(topCrestGeo);
  const topCrestMesh = new THREE.Mesh(topCrestGeo, leatherTuftedMat);
  topCrestMesh.position.set(0, 0.695, -0.355);
  topCrestMesh.castShadow = true;
  topCrestMesh.receiveShadow = true;
  group.add(topCrestMesh);

  // --- 3. Tufted Lower Front Apron Rail (vertical channel seams + 9 recessed buttons) ---
  const apronW = 1.76;
  const apronH = 0.22;
  const apronGeo = new THREE.PlaneGeometry(apronW, apronH, 84, 16);
  const apronPos = apronGeo.attributes.position;
  const apronColors = new Float32Array(apronPos.count * 3);

  const apronButtons: Array<{ u: number; v: number }> = [];
  const apronButtonCount = 9;
  for (let i = 0; i < apronButtonCount; i++) {
    const u = -0.88 + (i / (apronButtonCount - 1)) * 1.76;
    apronButtons.push({ u, v: 0.0 });
  }

  const allButtonMatrices: THREE.Matrix4[] = [];
  const tmpObj = new THREE.Object3D();

  for (let i = 0; i < apronPos.count; i++) {
    const x = apronPos.getX(i);
    const y = apronPos.getY(i);
    const u = x / (apronW * 0.5);
    const v = y / (apronH * 0.5);

    const { depth, ao } = evaluateChesterfieldTuftField(u, v, apronButtons, 0.1, 0.52, false);

    // Crisp vertical stitched channel creases running top-to-bottom through every button
    let vertCrease = 0;
    for (let b = 0; b < apronButtons.length; b++) {
      const du = Math.abs(u - apronButtons[b].u);
      vertCrease = Math.max(vertCrease, Math.exp(-(du * du) * 1100) * 0.48);
    }

    const edgeRound = Math.max(0, 1 - v * v * 0.68);
    const z = edgeRound * 0.032 - depth * 0.025 - vertCrease * 0.013;
    apronPos.setZ(i, z);

    const shade = Math.max(0.4, ao - vertCrease * 0.18);
    apronColors[i * 3] = shade;
    apronColors[i * 3 + 1] = shade;
    apronColors[i * 3 + 2] = shade;
  }
  apronGeo.setAttribute('color', new THREE.BufferAttribute(apronColors, 3));
  apronGeo.computeVertexNormals();
  disposableGeometries.push(apronGeo);

  const apronMesh = new THREE.Mesh(apronGeo, leatherTuftedMat);
  apronMesh.position.set(0, 0.172, 0.41);
  apronMesh.castShadow = true;
  apronMesh.receiveShadow = true;
  group.add(apronMesh);

  for (const b of apronButtons) {
    tmpObj.position.set(b.u * (apronW * 0.5), 0.172 + b.v * (apronH * 0.5), 0.418);
    tmpObj.rotation.set(Math.PI / 2, 0, 0);
    tmpObj.scale.set(0.95, 0.48, 0.95);
    tmpObj.updateMatrix();
    allButtonMatrices.push(tmpObj.matrix.clone());
  }

  // --- 4. Deep 3-Row Diamond-Tufted Backrest (26 real buttons matching pf-001..pf-012) ---
  const backW = 1.76;
  const backH = 0.46;
  const backGeo = new THREE.PlaneGeometry(backW, backH, 112, 42);
  const backPos = backGeo.attributes.position;
  const backColors = new Float32Array(backPos.count * 3);

  // Authentic 3 staggered rows: 9 top, 8 middle, 9 lower
  const backButtons: Array<{ u: number; v: number }> = [];
  for (let i = 0; i < 9; i++) {
    backButtons.push({ u: -0.86 + (i / 8) * 1.72, v: 0.54 });
  }
  for (let i = 0; i < 8; i++) {
    backButtons.push({ u: -0.752 + (i / 7) * 1.504, v: 0.02 });
  }
  for (let i = 0; i < 9; i++) {
    backButtons.push({ u: -0.86 + (i / 8) * 1.72, v: -0.5 });
  }

  const evalBackPoint = (x: number, y: number) => {
    const u = x / (backW * 0.5);
    const v = y / (backH * 0.5);
    const { depth, ao } = evaluateChesterfieldTuftField(u, v, backButtons, 0.11, 0.34, true);

    const reclineZ = -v * 0.055;
    const topRollZ = v > 0.55 ? -Math.pow((v - 0.55) / 0.45, 2) * 0.06 : 0;
    const pillow = 0.054 * (1 - depth * 0.92);
    const z = reclineZ + topRollZ + pillow;
    return { z, ao };
  };

  for (let i = 0; i < backPos.count; i++) {
    const x = backPos.getX(i);
    const y = backPos.getY(i);
    const { z, ao } = evalBackPoint(x, y);
    backPos.setZ(i, z);

    const shade = Math.max(0.36, ao);
    backColors[i * 3] = shade;
    backColors[i * 3 + 1] = shade;
    backColors[i * 3 + 2] = shade;
  }
  backGeo.setAttribute('color', new THREE.BufferAttribute(backColors, 3));
  backGeo.computeVertexNormals();
  disposableGeometries.push(backGeo);

  const backCenterY = 0.515;
  const backCenterZ = -0.305;
  const backMesh = new THREE.Mesh(backGeo, leatherTuftedMat);
  backMesh.position.set(0, backCenterY, backCenterZ);
  backMesh.castShadow = true;
  backMesh.receiveShadow = true;
  group.add(backMesh);

  for (const b of backButtons) {
    const bx = b.u * (backW * 0.5);
    const by = b.v * (backH * 0.5);
    const { z } = evalBackPoint(bx, by);
    tmpObj.position.set(bx, backCenterY + by, backCenterZ + z + 0.005);
    tmpObj.rotation.set(Math.PI / 2 - 0.12, 0, 0);
    tmpObj.scale.set(1.0, 0.52, 1.0);
    tmpObj.updateMatrix();
    allButtonMatrices.push(tmpObj.matrix.clone());
  }

  // --- 5. Left & Right Scrolled Rolled Armrests + Pleated Top Roll + Tufted Inner Arm Pads ---
  const rightArmShape = createRightScrollArmShape();
  const armExtrudeSettings: THREE.ExtrudeGeometryOptions = {
    depth: 0.85,
    bevelEnabled: true,
    bevelSegments: 6,
    steps: 4,
    bevelSize: 0.025,
    bevelThickness: 0.032,
  };
  const rightArmGeo = new THREE.ExtrudeGeometry(rightArmShape, armExtrudeSettings);
  rightArmGeo.translate(0, 0, -0.445);
  normalizeExtrudeUVs(rightArmGeo, 1.15);
  disposableGeometries.push(rightArmGeo);

  const rightArmMesh = new THREE.Mesh(rightArmGeo, leatherSolidMat);
  rightArmMesh.castShadow = true;
  rightArmMesh.receiveShadow = true;
  group.add(rightArmMesh);

  const leftArmGeo = rightArmGeo.clone();
  leftArmGeo.scale(-1, 1, 1);
  const leftIdx = leftArmGeo.index;
  if (leftIdx) {
    const arr = leftIdx.array as Uint16Array | Uint32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1];
      arr[i + 1] = arr[i + 2];
      arr[i + 2] = tmp;
    }
    leftIdx.needsUpdate = true;
  } else {
    const p = leftArmGeo.attributes.position;
    for (let i = 0; i < p.count; i += 3) {
      const x1 = p.getX(i + 1),
        y1 = p.getY(i + 1),
        z1 = p.getZ(i + 1);
      const x2 = p.getX(i + 2),
        y2 = p.getY(i + 2),
        z2 = p.getZ(i + 2);
      p.setXYZ(i + 1, x2, y2, z2);
      p.setXYZ(i + 2, x1, y1, z1);
    }
    p.needsUpdate = true;
  }
  leftArmGeo.computeVertexNormals();
  disposableGeometries.push(leftArmGeo);

  const leftArmMesh = new THREE.Mesh(leftArmGeo, leatherSolidMat);
  leftArmMesh.castShadow = true;
  leftArmMesh.receiveShadow = true;
  group.add(leftArmMesh);

  // Pleated top bolster rolls on left & right arms (captures hand-pulled top arm pleats from photos)
  const buildArmTopPleatedRoll = (side: 1 | -1) => {
    const rollGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.84, 24, 48);
    rollGeo.rotateX(Math.PI / 2);
    const rPos = rollGeo.attributes.position;
    const rCols = new Float32Array(rPos.count * 3);
    for (let i = 0; i < rPos.count; i++) {
      const x = rPos.getX(i);
      const y = rPos.getY(i);
      const z = rPos.getZ(i);
      const pleatPhase = (z / 0.42) * Math.PI * 4.5;
      const lobe = Math.pow(Math.abs(Math.cos(pleatPhase)), 0.55);
      const scale = 0.91 + lobe * 0.115;
      rPos.setXYZ(i, x * scale, y * scale, z);
      const shade = 0.78 + lobe * 0.22;
      rCols[i * 3] = shade;
      rCols[i * 3 + 1] = shade;
      rCols[i * 3 + 2] = shade;
    }
    rollGeo.setAttribute('color', new THREE.BufferAttribute(rCols, 3));
    rollGeo.computeVertexNormals();
    disposableGeometries.push(rollGeo);

    const mesh = new THREE.Mesh(rollGeo, leatherTuftedMat);
    mesh.position.set(side * 1.032, 0.692, -0.02);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  buildArmTopPleatedRoll(1);
  buildArmTopPleatedRoll(-1);

  // Deeply Diamond-Tufted Inner Arm Pads (Left & Right — 3 staggered rows matching backrest)
  const innerArmW = 0.68;
  const innerArmH = 0.36;
  const innerArmButtons: Array<{ u: number; v: number }> = [
    { u: -0.64, v: 0.48 },
    { u: 0.0, v: 0.48 },
    { u: 0.64, v: 0.48 },
    { u: -0.32, v: 0.0 },
    { u: 0.32, v: 0.0 },
    { u: -0.64, v: -0.48 },
    { u: 0.0, v: -0.48 },
    { u: 0.64, v: -0.48 },
  ];

  const buildInnerArmPad = (side: 1 | -1) => {
    const geo = new THREE.PlaneGeometry(innerArmW, innerArmH, 48, 28);
    const pos = geo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const u = px / (innerArmW * 0.5);
      const v = py / (innerArmH * 0.5);
      const { depth, ao } = evaluateChesterfieldTuftField(u, v, innerArmButtons, 0.3, 0.4, true);
      const puff = 0.038 * (1 - depth * 0.9) * Math.max(0.22, 1 - u * u * 0.42);
      pos.setZ(i, puff);
      const shade = Math.max(0.38, ao);
      cols[i * 3] = shade;
      cols[i * 3 + 1] = shade;
      cols[i * 3 + 2] = shade;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    geo.computeVertexNormals();
    disposableGeometries.push(geo);

    const mesh = new THREE.Mesh(geo, leatherTuftedMat);
    mesh.position.set(side * 0.858, 0.52, 0.045);
    mesh.rotation.y = side === 1 ? -Math.PI / 2 : Math.PI / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    for (const b of innerArmButtons) {
      const localX = b.u * (innerArmW * 0.5);
      const localY = b.v * (innerArmH * 0.5);
      const worldZ = side === 1 ? 0.045 + localX : 0.045 - localX;
      tmpObj.position.set(side * 0.844, 0.52 + localY, worldZ);
      tmpObj.rotation.set(0, 0, side === 1 ? Math.PI / 2 : -Math.PI / 2);
      tmpObj.scale.set(0.95, 0.5, 0.95);
      tmpObj.updateMatrix();
      allButtonMatrices.push(tmpObj.matrix.clone());
    }
  };
  buildInnerArmPad(1);
  buildInnerArmPad(-1);

  // Front Scrolled Arm Tailored Piping Border
  const rightStudPoints = sampleRightArmStudPath();
  const buildArmFrontPiping = (side: 1 | -1) => {
    const curvePts = rightStudPoints.map((p) => new THREE.Vector3(side * p.x, p.y, 0.442));
    const curve = new THREE.CatmullRomCurve3(curvePts, false);
    const pipeGeo = new THREE.TubeGeometry(curve, 64, 0.0085, 8, false);
    disposableGeometries.push(pipeGeo);
    const pipeMesh = new THREE.Mesh(pipeGeo, leatherSolidMat);
    group.add(pipeMesh);
  };
  buildArmFrontPiping(1);
  buildArmFrontPiping(-1);

  // --- 6. Three Snug Boxed Seat Cushions + Crisp Perimeter Welting ---
  const cushionWidth = 0.562;
  const cushionHeight = 0.138;
  const cushionDepth = 0.665;
  const cushionGeo = buildSeatCushionGeometry(cushionWidth, cushionHeight, cushionDepth);
  const pipingGeo = buildPipingLoopGeometry(
    cushionWidth - 0.005,
    cushionDepth - 0.005,
    0.036,
    0.007
  );
  disposableGeometries.push(cushionGeo, pipingGeo);

  const cushionXs = [-0.576, 0, 0.576];
  for (const cx of cushionXs) {
    const cushion = new THREE.Mesh(cushionGeo, leatherTuftedMat);
    cushion.position.set(cx, 0.348, 0.095);
    cushion.castShadow = true;
    cushion.receiveShadow = true;
    group.add(cushion);

    const topPipe = new THREE.Mesh(pipingGeo, leatherSolidMat);
    topPipe.position.set(cx, 0.348 + cushionHeight * 0.47, 0.095);
    group.add(topPipe);

    const bottomPipe = new THREE.Mesh(pipingGeo, leatherSolidMat);
    bottomPipe.position.set(cx, 0.348 - cushionHeight * 0.47, 0.095);
    group.add(bottomPipe);
  }

  // --- 7. Instanced Leather-Covered Tuft Buttons (26 backrest + 16 inner arms + 9 apron = 51 buttons) ---
  const buttonGeo = new THREE.SphereGeometry(0.014, 14, 10);
  disposableGeometries.push(buttonGeo);
  const buttonInstanced = new THREE.InstancedMesh(buttonGeo, buttonMat, allButtonMatrices.length);
  for (let i = 0; i < allButtonMatrices.length; i++) {
    buttonInstanced.setMatrixAt(i, allButtonMatrices[i]);
  }
  buttonInstanced.instanceMatrix.needsUpdate = true;
  group.add(buttonInstanced);

  // --- 8. Instanced Metallic Nailhead Stud Trim (96 domed brass/silver studs) ---
  const studGeo = new THREE.SphereGeometry(0.0064, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6);
  disposableGeometries.push(studGeo);

  const totalStuds = rightStudPoints.length * 2;
  const studInstanced = new THREE.InstancedMesh(studGeo, studMat, totalStuds);
  let studIndex = 0;

  for (const side of [1, -1] as const) {
    for (const pt of rightStudPoints) {
      tmpObj.position.set(side * pt.x, pt.y, 0.443);
      tmpObj.rotation.set(Math.PI / 2, 0, 0);
      tmpObj.scale.set(1, 0.65, 1);
      tmpObj.updateMatrix();
      studInstanced.setMatrixAt(studIndex++, tmpObj.matrix);
    }
  }
  studInstanced.instanceMatrix.needsUpdate = true;
  group.add(studInstanced);

  const bindTextureSet = (texSet: LeatherTextureSet, profile: Pf001VariantProfile) => {
    leatherTuftedMat.map = texSet.albedo;
    leatherTuftedMat.normalMap = texSet.normal;
    leatherTuftedMat.roughnessMap = texSet.roughness;
    leatherTuftedMat.roughness = profile.roughness;
    leatherTuftedMat.clearcoat = profile.clearcoat;
    leatherTuftedMat.clearcoatRoughness = profile.clearcoatRoughness;
    leatherTuftedMat.sheen = profile.sheen;
    leatherTuftedMat.needsUpdate = true;

    leatherSolidMat.map = texSet.albedo;
    leatherSolidMat.normalMap = texSet.normal;
    leatherSolidMat.roughnessMap = texSet.roughness;
    leatherSolidMat.roughness = profile.roughness;
    leatherSolidMat.clearcoat = profile.clearcoat;
    leatherSolidMat.clearcoatRoughness = profile.clearcoatRoughness;
    leatherSolidMat.sheen = profile.sheen;
    leatherSolidMat.needsUpdate = true;

    buttonMat.map = texSet.albedo;
    buttonMat.normalMap = texSet.normal;
    buttonMat.roughness = Math.max(0.28, profile.roughness - 0.06);
    buttonMat.clearcoat = profile.clearcoat + 0.08;
    buttonMat.needsUpdate = true;
  };

  const applyNailheadFinish = (finish: NailheadFinish) => {
    if (finish === 'none') {
      studInstanced.visible = false;
    } else if (finish === 'silver') {
      studInstanced.visible = true;
      studMat.color.set('#D2D7DD');
      studMat.metalness = 0.92;
      studMat.roughness = 0.22;
    } else {
      studInstanced.visible = true;
      studMat.color.set('#C89D54');
      studMat.metalness = 0.9;
      studMat.roughness = 0.25;
    }
  };

  const applyVariant = (
    variantId?: string,
    imageUrl?: string,
    fallbackHex?: string,
    onTextureReady?: () => void
  ) => {
    const profile = resolvePf001VariantProfile(variantId, imageUrl, fallbackHex);
    const targetUrl = imageUrl || profile.imageUrl;
    const reqToken = ++activeRequestToken;

    applyNailheadFinish(profile.nailheadFinish);

    // If we already synthesized the seamless texture from this real photo, bind it instantly
    const cached = textureCache.get(targetUrl);
    if (cached) {
      bindTextureSet(cached, profile);
      onTextureReady?.();
      return;
    }

    // Immediately show exact calibrated colour + mottled leather texture while the JPEG loads
    const nextFallback = createCalibratedFallbackLeatherSet(
      profile.fallbackHex,
      baseTex.pebbleHeight,
      baseTex.pebbleSize,
      maxAnisotropy
    );
    bindTextureSet(nextFallback, profile);
    if (currentFallbackSet) {
      currentFallbackSet.dispose();
    }
    currentFallbackSet = nextFallback;
    onTextureReady?.();

    // Load actual studio photo and synthesize exact colour + leather texture directly from the cushion
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (isDisposed) return;
      try {
        const photoSet = synthesizeLeatherTextureFromPhoto(
          img,
          profile,
          baseTex.pebbleHeight,
          baseTex.pebbleSize,
          maxAnisotropy
        );
        textureCache.set(targetUrl, photoSet);
        if (reqToken === activeRequestToken) {
          bindTextureSet(photoSet, profile);
          onTextureReady?.();
        }
      } catch {
        // Keep calibrated fallback silently if canvas read fails
      }
    };
    img.src = targetUrl;
  };

  applyVariant(initialVariantId, initialImageUrl, initialFallbackHex, onInitialTextureReady);

  const dispose = () => {
    isDisposed = true;
    for (const g of disposableGeometries) g.dispose();
    for (const m of disposableMaterials) m.dispose();
    for (const t of disposableTextures) t.dispose();
    if (currentFallbackSet) {
      currentFallbackSet.dispose();
      currentFallbackSet = null;
    }
    for (const set of textureCache.values()) {
      set.dispose();
    }
    textureCache.clear();
  };

  return {
    group,
    applyVariant,
    dispose,
  };
}
