import * as THREE from 'three';

export interface ToyBoxTextures {
  safePlatformMap: THREE.CanvasTexture;
  safeBumpMap: THREE.CanvasTexture;
  checkpointMap: THREE.CanvasTexture;
  hazardChevronMap: THREE.CanvasTexture;
  iceMap: THREE.CanvasTexture;
  woodCrateMap: THREE.CanvasTexture;
  trampolineMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createToyBoxTextures(maxAnisotropy: number): ToyBoxTextures {
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));

  // 1. Safe Platform Studded Toy-Box Tile (warm cream + sky-blue border grid)
  const [safeCanvas, sctx] = makeCanvas(256, 256);
  sctx.fillStyle = '#F8FAFC';
  sctx.fillRect(0, 0, 256, 256);
  // Subtle alternating checkerboard cells
  sctx.fillStyle = '#EFF6FF';
  sctx.fillRect(0, 0, 128, 128);
  sctx.fillRect(128, 128, 128, 128);
  // Crisp tile seams
  sctx.strokeStyle = '#CBD5E1';
  sctx.lineWidth = 4;
  sctx.strokeRect(2, 2, 124, 124);
  sctx.strokeRect(130, 2, 124, 124);
  sctx.strokeRect(2, 130, 124, 124);
  sctx.strokeRect(130, 130, 124, 124);
  // Toy-block subtle studs
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      const cx = gx * 64 + 32;
      const cy = gy * 64 + 32;
      sctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
      sctx.beginPath();
      sctx.arc(cx, cy + 2, 11, 0, Math.PI * 2);
      sctx.fill();
      sctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      sctx.beginPath();
      sctx.arc(cx, cy, 10, 0, Math.PI * 2);
      sctx.fill();
    }
  }
  const safePlatformMap = configureTexture(safeCanvas, true, aniso, 1, 1);

  // 2. Bump Map matching toy studs (linear space)
  const [bumpCanvas, bctx] = makeCanvas(256, 256);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 256, 256);
  bctx.strokeStyle = '#404040';
  bctx.lineWidth = 4;
  bctx.strokeRect(2, 2, 124, 124);
  bctx.strokeRect(130, 2, 124, 124);
  bctx.strokeRect(2, 130, 124, 124);
  bctx.strokeRect(130, 130, 124, 124);
  for (let gx = 0; gx < 4; gx++) {
    for (let gy = 0; gy < 4; gy++) {
      const cx = gx * 64 + 32;
      const cy = gy * 64 + 32;
      bctx.fillStyle = '#C8C8C8';
      bctx.beginPath();
      bctx.arc(cx, cy, 10, 0, Math.PI * 2);
      bctx.fill();
    }
  }
  const safeBumpMap = configureTexture(bumpCanvas, false, aniso, 1, 1);

  // 3. Checkpoint Mint & Gold Tile
  const [cpCanvas, cctx] = makeCanvas(256, 256);
  cctx.fillStyle = '#D1FAE5';
  cctx.fillRect(0, 0, 256, 256);
  cctx.fillStyle = '#A7F3D0';
  cctx.fillRect(0, 0, 128, 128);
  cctx.fillRect(128, 128, 128, 128);
  cctx.strokeStyle = '#10B981';
  cctx.lineWidth = 6;
  cctx.strokeRect(4, 4, 248, 248);
  cctx.fillStyle = '#FBBF24';
  cctx.beginPath();
  cctx.arc(128, 128, 28, 0, Math.PI * 2);
  cctx.fill();
  const checkpointMap = configureTexture(cpCanvas, true, aniso, 1, 1);

  // 4. Hazard Red & Yellow Chevron Stripes
  const [hazCanvas, hctx] = makeCanvas(256, 256);
  hctx.fillStyle = '#EF4444';
  hctx.fillRect(0, 0, 256, 256);
  hctx.fillStyle = '#FACC15';
  for (let i = -256; i < 512; i += 64) {
    hctx.beginPath();
    hctx.moveTo(i, 0);
    hctx.lineTo(i + 28, 0);
    hctx.lineTo(i + 28 + 256, 256);
    hctx.lineTo(i + 256, 256);
    hctx.closePath();
    hctx.fill();
  }
  const hazardChevronMap = configureTexture(hazCanvas, true, aniso, 2, 1);

  // 5. Ice Slide Glossy Frosted Surface
  const [iceCanvas, ictx] = makeCanvas(256, 256);
  const iceGrad = ictx.createLinearGradient(0, 0, 256, 256);
  iceGrad.addColorStop(0, '#BAE6FD');
  iceGrad.addColorStop(0.5, '#E0F2FE');
  iceGrad.addColorStop(1, '#7DD3FC');
  ictx.fillStyle = iceGrad;
  ictx.fillRect(0, 0, 256, 256);
  ictx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
  ictx.lineWidth = 4;
  for (let i = 0; i < 6; i++) {
    const x = 20 + i * 42;
    ictx.beginPath();
    ictx.moveTo(x, 0);
    ictx.lineTo(x - 30, 256);
    ictx.stroke();
  }
  const iceMap = configureTexture(iceCanvas, true, aniso, 2, 4);

  // 6. Toy Wood Crate Texture
  const [woodCanvas, wctx] = makeCanvas(256, 256);
  wctx.fillStyle = '#F59E0B';
  wctx.fillRect(0, 0, 256, 256);
  wctx.fillStyle = '#D97706';
  wctx.fillRect(24, 24, 208, 208);
  wctx.fillStyle = '#FBBF24';
  wctx.fillRect(36, 36, 184, 184);
  wctx.strokeStyle = '#92400E';
  wctx.lineWidth = 10;
  wctx.strokeRect(10, 10, 236, 236);
  wctx.beginPath();
  wctx.moveTo(28, 28);
  wctx.lineTo(228, 228);
  wctx.moveTo(228, 28);
  wctx.lineTo(28, 228);
  wctx.stroke();
  const woodCrateMap = configureTexture(woodCanvas, true, aniso, 1, 1);

  // 7. Trampoline Target Rings
  const [trampCanvas, tctx] = makeCanvas(256, 256);
  tctx.fillStyle = '#06B6D4';
  tctx.fillRect(0, 0, 256, 256);
  tctx.fillStyle = '#FACC15';
  tctx.beginPath();
  tctx.arc(128, 128, 96, 0, Math.PI * 2);
  tctx.fill();
  tctx.fillStyle = '#0EA5E9';
  tctx.beginPath();
  tctx.arc(128, 128, 62, 0, Math.PI * 2);
  tctx.fill();
  tctx.fillStyle = '#FFFFFF';
  tctx.beginPath();
  tctx.arc(128, 128, 28, 0, Math.PI * 2);
  tctx.fill();
  const trampolineMap = configureTexture(trampCanvas, true, aniso, 1, 1);

  // 8. Soft Radial Contact Shadow Disc
  const [shadCanvas, shctx] = makeCanvas(128, 128);
  const rad = shctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  rad.addColorStop(0, 'rgba(15, 23, 42, 0.55)');
  rad.addColorStop(0.55, 'rgba(15, 23, 42, 0.25)');
  rad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  shctx.fillStyle = rad;
  shctx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;
  contactShadowMap.needsUpdate = true;

  return {
    safePlatformMap,
    safeBumpMap,
    checkpointMap,
    hazardChevronMap,
    iceMap,
    woodCrateMap,
    trampolineMap,
    contactShadowMap,
    dispose: () => {
      safePlatformMap.dispose();
      safeBumpMap.dispose();
      checkpointMap.dispose();
      hazardChevronMap.dispose();
      iceMap.dispose();
      woodCrateMap.dispose();
      trampolineMap.dispose();
      contactShadowMap.dispose();
    },
  };
}
