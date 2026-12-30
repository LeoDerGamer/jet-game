/* Grafikstufen. "mittel" ist der Maßstab, "hoch" und "ultra" verfeinern jeden Effekt.
   defines landen als #define in allen Shadern, der Rest steuert Gitter, Auflösung und Tabellen. */
'use strict';

const GFX = {
  niedrig: {
    name: 'Niedrig', ratio: 1, slow: .024, radius: 4, fog: .0006, seg: 32, erosion: 2, trees: 600, treeDist: 1, budget: 2,
    water: [60, 80], sky: [48, 36, 16], cloudRes: .27, shadow: 0, noise: 48,
    defines: { PBR_N: 0, ERO_N: 0, WAVE_N: 2, CLOUD_STEPS: 44, CLOUD_DT: '1.4', LIGHT_N: 3, CLOUD_FINE: 0, BLUR_N: 6, RAYS_N: 0, BLOOM: 0 },
  },
  mittel: {
    name: 'Mittel', ratio: 1.75, slow: .024, radius: 5, fog: .00049, seg: 40, erosion: 2, trees: 900, treeDist: 2, budget: 2,
    water: [84, 112], sky: [72, 56, 22], cloudRes: .42, shadow: 0, noise: 48,
    defines: { PBR_N: 1, ERO_N: 1, WAVE_N: 4, CLOUD_STEPS: 64, CLOUD_DT: '1.0', LIGHT_N: 3, CLOUD_FINE: 0, BLUR_N: 10, RAYS_N: 0, BLOOM: 0 },
  },
  hoch: {
    name: 'Hoch', ratio: 2.25, slow: .036, radius: 6, fog: .00041, seg: 50, erosion: 3, trees: 1300, treeDist: 3, budget: 2,
    water: [120, 160], sky: [108, 84, 24], cloudRes: .42, shadow: 2048, noise: 64,
    defines: { PBR_N: 2, ERO_N: 2, WAVE_N: 6, CLOUD_STEPS: 112, CLOUD_DT: '0.7', LIGHT_N: 5, CLOUD_FINE: 1, BLUR_N: 16, RAYS_N: 20, BLOOM: 1 },
  },
  ultra: {
    name: 'Ultra', ratio: 3, slow: .036, radius: 7, fog: .00035, seg: 64, erosion: 3, trees: 1700, treeDist: 4, budget: 1,
    water: [170, 224], sky: [144, 108, 28], cloudRes: .45, shadow: 4096, noise: 64,
    defines: { PBR_N: 3, ERO_N: 3, WAVE_N: 8, CLOUD_STEPS: 150, CLOUD_DT: '0.5', LIGHT_N: 5, CLOUD_FINE: 1, BLUR_N: 24, RAYS_N: 40, BLOOM: 2 },
  },
};
const MATS = [];                             // alle eigenen Materialien, damit ein Stufenwechsel sie neu übersetzen kann
const managed = m => { m.defines = Object.assign({}, GFX.mittel.defines); MATS.push(m); return m; };
function applyDefines(d) { for (const m of MATS) { m.defines = Object.assign({}, MATS.defines = d); m.needsUpdate = true; } }
