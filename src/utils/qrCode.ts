/**
 * Codificador QR 100 % local y sin dependencias externas (ISO/IEC 18004).
 * - Modo Byte (UTF-8), Corrección de errores Nivel M (~15 % de recuperación).
 * - Versiones 1 a 10 (hasta 213 bytes — sobrado para cualquier URL de producción o *.vercel.app).
 * - Cero llamadas de red, funciona offline en navegador y en pruebas Node.
 */

export interface QrMatrix {
  version: number;
  size: number;
  modules: boolean[][];
}

interface VersionSpecM {
  version: number;
  totalCodewords: number;
  ecPerBlock: number;
  groups: ReadonlyArray<{ count: number; dataCodewords: number }>;
  alignmentCenters: readonly number[];
}

// Tabla ISO/IEC 18004 (Nivel M) para Versiones 1–10
const VERSION_SPECS_M: readonly VersionSpecM[] = [
  { version: 1, totalCodewords: 26, ecPerBlock: 10, groups: [{ count: 1, dataCodewords: 16 }], alignmentCenters: [] },
  { version: 2, totalCodewords: 44, ecPerBlock: 16, groups: [{ count: 1, dataCodewords: 28 }], alignmentCenters: [6, 18] },
  { version: 3, totalCodewords: 70, ecPerBlock: 26, groups: [{ count: 1, dataCodewords: 44 }], alignmentCenters: [6, 22] },
  { version: 4, totalCodewords: 100, ecPerBlock: 18, groups: [{ count: 2, dataCodewords: 32 }], alignmentCenters: [6, 26] },
  { version: 5, totalCodewords: 134, ecPerBlock: 24, groups: [{ count: 2, dataCodewords: 43 }], alignmentCenters: [6, 30] },
  { version: 6, totalCodewords: 172, ecPerBlock: 16, groups: [{ count: 4, dataCodewords: 27 }], alignmentCenters: [6, 34] },
  { version: 7, totalCodewords: 196, ecPerBlock: 18, groups: [{ count: 4, dataCodewords: 31 }], alignmentCenters: [6, 22, 38] },
  {
    version: 8,
    totalCodewords: 242,
    ecPerBlock: 22,
    groups: [
      { count: 2, dataCodewords: 38 },
      { count: 2, dataCodewords: 39 },
    ],
    alignmentCenters: [6, 24, 42],
  },
  {
    version: 9,
    totalCodewords: 292,
    ecPerBlock: 22,
    groups: [
      { count: 3, dataCodewords: 36 },
      { count: 2, dataCodewords: 37 },
    ],
    alignmentCenters: [6, 26, 46],
  },
  {
    version: 10,
    totalCodewords: 346,
    ecPerBlock: 26,
    groups: [
      { count: 4, dataCodewords: 43 },
      { count: 1, dataCodewords: 44 },
    ],
    alignmentCenters: [6, 28, 50],
  },
];

// Aritmética GF(256) con polinomio primitivo 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildRsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function computeRsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = buildRsGenerator(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return rem;
}

function encodeUtf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function totalDataCapacity(spec: VersionSpecM): number {
  return spec.groups.reduce((acc, g) => acc + g.count * g.dataCodewords, 0);
}

function selectVersion(byteLength: number): VersionSpecM {
  for (const spec of VERSION_SPECS_M) {
    const countBits = spec.version >= 10 ? 16 : 8;
    const capacityBits = totalDataCapacity(spec) * 8;
    const neededBits = 4 + countBits + byteLength * 8;
    if (neededBits <= capacityBits) {
      return spec;
    }
  }
  throw new Error('Texto demasiado largo para el código QR local.');
}

function buildDataCodewords(bytes: Uint8Array, spec: VersionSpecM): Uint8Array {
  const dataCap = totalDataCapacity(spec);
  const bitBuf: number[] = [];

  const pushBits = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) {
      bitBuf.push((value >>> i) & 1);
    }
  };

  // Modo Byte (0100) + contador de longitud + bytes UTF-8
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version >= 10 ? 16 : 8);
  for (const b of bytes) {
    pushBits(b, 8);
  }

  // Terminador (hasta 4 ceros)
  const capBits = dataCap * 8;
  const terminatorLen = Math.min(4, capBits - bitBuf.length);
  pushBits(0, terminatorLen);

  // Relleno a frontera de byte
  while (bitBuf.length % 8 !== 0) {
    bitBuf.push(0);
  }

  const codewords = new Uint8Array(dataCap);
  let idx = 0;
  for (let i = 0; i < bitBuf.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      byte = (byte << 1) | bitBuf[i + b];
    }
    codewords[idx++] = byte;
  }

  // Bytes alternos de relleno 0xEC, 0x11
  let padToggle = 0;
  while (idx < dataCap) {
    codewords[idx++] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }

  return codewords;
}

function interleaveBlocks(dataCodewords: Uint8Array, spec: VersionSpecM): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];

  let offset = 0;
  for (const group of spec.groups) {
    for (let i = 0; i < group.count; i++) {
      const slice = dataCodewords.slice(offset, offset + group.dataCodewords);
      offset += group.dataCodewords;
      dataBlocks.push(slice);
      ecBlocks.push(computeRsRemainder(slice, spec.ecPerBlock));
    }
  }

  const result = new Uint8Array(spec.totalCodewords);
  let outIdx = 0;
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));

  for (let i = 0; i < maxDataLen; i++) {
    for (const block of dataBlocks) {
      if (i < block.length) {
        result[outIdx++] = block[i];
      }
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const block of ecBlocks) {
      result[outIdx++] = block[i];
    }
  }

  return result;
}

function computeFormatBitsLevelM(mask: number): number {
  // Nivel M = 00 en los 2 bits de formato
  const data = (0b00 << 3) | (mask & 0b111);
  let rem = data << 10;
  for (let i = 4; i >= 0; i--) {
    if ((rem >>> (i + 10)) & 1) {
      rem ^= 0x537 << i;
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 5; i >= 0; i--) {
    if ((rem >>> (i + 12)) & 1) {
      rem ^= 0x1f25 << i;
    }
  }
  return (version << 12) | rem;
}

function maskBit(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function createFunctionGrid(spec: VersionSpecM): {
  size: number;
  modules: boolean[][];
  isFunction: boolean[][];
} {
  const size = spec.version * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const isFunction: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r][c] = dark;
    isFunction[r][c] = true;
  };

  // Patrones de búsqueda (3 esquinas) + separadores blancos
  const drawFinder = (top: number, left: number) => {
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) {
        const r = top + dy;
        const c = left + dx;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inOuter = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
        const dark =
          inOuter &&
          (dy === 0 ||
            dy === 6 ||
            dx === 0 ||
            dx === 6 ||
            (dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4));
        setFn(r, c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Patrones de temporización (fila 6 y columna 6)
  for (let i = 8; i < size - 8; i++) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  // Patrones de alineación (Versiones 2+)
  const centers = spec.alignmentCenters;
  for (const rCenter of centers) {
    for (const cCenter of centers) {
      const overlapsFinder =
        (rCenter <= 8 && cCenter <= 8) ||
        (rCenter <= 8 && cCenter >= size - 9) ||
        (rCenter >= size - 9 && cCenter <= 8);
      if (overlapsFinder) continue;

      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const dist = Math.max(Math.abs(dy), Math.abs(dx));
          setFn(rCenter + dy, cCenter + dx, dist !== 1);
        }
      }
    }
  }

  // Reservar áreas de información de formato + módulo oscuro fijo
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFn(8, i, false);
      setFn(i, 8, false);
    }
  }
  for (let i = size - 8; i < size; i++) {
    setFn(8, i, false);
    setFn(i, 8, false);
  }
  setFn(size - 8, 8, true); // Módulo oscuro obligatorio

  // Información de versión (Versiones 7+)
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const bit = Boolean((vBits >>> i) & 1);
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(b, a, bit);
      setFn(a, b, bit);
    }
  }

  return { size, modules, isFunction };
}

function drawFormatInfo(modules: boolean[][], size: number, mask: number): void {
  const bits = computeFormatBitsLevelM(mask);
  const bitAt = (idxFromMsb: number) => Boolean((bits >>> (14 - idxFromMsb)) & 1);

  // Copia 1: alrededor del patrón de búsqueda superior izquierdo (b14 -> b0)
  for (let i = 0; i <= 5; i++) modules[8][i] = bitAt(i);
  modules[8][7] = bitAt(6);
  modules[8][8] = bitAt(7);
  modules[7][8] = bitAt(8);
  for (let i = 9; i < 15; i++) modules[14 - i][8] = bitAt(i);

  // Copia 2: inferior izquierdo (7 bits: b14..b8) + módulo oscuro fijo + superior derecho (8 bits: b7..b0)
  for (let i = 0; i < 7; i++) modules[size - 1 - i][8] = bitAt(i);
  modules[size - 8][8] = true; // Módulo oscuro obligatorio ISO/IEC 18004
  for (let i = 7; i < 15; i++) modules[8][size - 15 + i] = bitAt(i);
}

function placeDataBits(
  modules: boolean[][],
  isFunction: boolean[][],
  codewords: Uint8Array,
  size: number
): void {
  const totalBits = codewords.length * 8;
  let bitIdx = 0;
  let upward = true;

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5; // Saltar columna de temporización
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const col = rightCol - dx;
        if (isFunction[row][col]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          const byte = codewords[bitIdx >>> 3];
          dark = Boolean((byte >>> (7 - (bitIdx & 7))) & 1);
          bitIdx++;
        }
        modules[row][col] = dark;
      }
    }
    upward = !upward;
  }
}

function computePenalty(modules: boolean[][], size: number): number {
  let penalty = 0;

  // Regla 1: filas y columnas consecutivas del mismo color
  for (let r = 0; r < size; r++) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  for (let c = 0; c < size; c++) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      if (modules[r][c] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Regla 2: bloques 2x2 del mismo color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Regla 3: patrón tipo buscador 1:1:3:1:1 con 4 módulos claros adyacentes
  const matchFinderLike = (line: boolean[]): number => {
    let count = 0;
    for (let i = 0; i <= line.length - 11; i++) {
      const p1 =
        line[i] &&
        !line[i + 1] &&
        line[i + 2] &&
        line[i + 3] &&
        line[i + 4] &&
        !line[i + 5] &&
        line[i + 6] &&
        !line[i + 7] &&
        !line[i + 8] &&
        !line[i + 9] &&
        !line[i + 10];
      const p2 =
        !line[i] &&
        !line[i + 1] &&
        !line[i + 2] &&
        !line[i + 3] &&
        line[i + 4] &&
        !line[i + 5] &&
        line[i + 6] &&
        line[i + 7] &&
        line[i + 8] &&
        !line[i + 9] &&
        line[i + 10];
      if (p1 || p2) count += 40;
    }
    return count;
  };

  for (let r = 0; r < size; r++) {
    penalty += matchFinderLike(modules[r]);
  }
  for (let c = 0; c < size; c++) {
    const colArr = Array.from({ length: size }, (_, r) => modules[r][c]);
    penalty += matchFinderLike(colArr);
  }

  // Regla 4: proporción de módulos oscuros cercana al 50 %
  let darkCount = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) darkCount++;
    }
  }
  const total = size * size;
  const k = Math.floor(Math.abs(darkCount * 20 - total * 10) / total);
  penalty += k * 10;

  return penalty;
}

/**
 * Genera una matriz QR estándar (Nivel M) 100 % local para cualquier texto/URL UTF-8.
 */
export function generateQrMatrix(text: string): QrMatrix {
  const cleanText = text.trim();
  if (!cleanText) {
    throw new Error('No se puede generar un código QR vacío.');
  }

  const bytes = encodeUtf8Bytes(cleanText);
  const spec = selectVersion(bytes.length);
  const dataCodewords = buildDataCodewords(bytes, spec);
  const interleaved = interleaveBlocks(dataCodewords, spec);

  const { size, modules: baseModules, isFunction } = createFunctionGrid(spec);
  placeDataBits(baseModules, isFunction, interleaved, size);

  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestModules = baseModules;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.map((row, r) =>
      row.map((val, c) => (isFunction[r][c] ? val : maskBit(mask, r, c) ? !val : val))
    );
    drawFormatInfo(candidate, size, mask);
    const penalty = computePenalty(candidate, size);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  // Confirmar que los bits de formato del mejor mask quedan escritos
  drawFormatInfo(bestModules, size, bestMask);

  return {
    version: spec.version,
    size,
    modules: bestModules,
  };
}
