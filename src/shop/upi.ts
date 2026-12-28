export interface UpiLinkInput {
  id: string;
  name?: string | null;
  amount?: number | null;
  note?: string | null;
}

const LOCAL_RE = /^[A-Za-z0-9._-]{2,256}$/;
const HANDLE_RE = /^[a-z]{2,64}$/;
const INVISIBLE_RE = /[\u200B-\u200D\uFEFF]/g;

/**
 * Cleans and validates a UPI ID (`name@handle`).
 * Trims, removes spoken/pasted spaces around `@`, lowercases the handle,
 * and rejects emails (dots after `@`) or invalid characters/lengths.
 */
export function cleanUpiId(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .replace(INVISIBLE_RE, "")
    .trim()
    .replace(/\s*@\s*/g, "@");
  const parts = cleaned.split("@");
  if (parts.length !== 2) return null;
  const local = parts[0]!;
  const handle = parts[1]!.toLowerCase();
  if (!LOCAL_RE.test(local) || !HANDLE_RE.test(handle)) return null;
  return `${local}@${handle}`;
}

/**
 * Builds an encoded UPI deep link (`upi://pay?pa=...&pn=...&am=9500.00&cu=INR&tn=...`).
 * Throws on an invalid UPI ID or an amount that is not > 0 and <= 100000.
 */
export function upiLink(input: UpiLinkInput): string {
  const pa = cleanUpiId(input.id);
  if (!pa) {
    throw new Error("Invalid UPI ID");
  }

  const params: string[] = [`pa=${pa}`];

  const pn = typeof input.name === "string" ? input.name.trim() : "";
  if (pn) {
    params.push(`pn=${encodeURIComponent(pn)}`);
  }

  if (input.amount !== undefined && input.amount !== null) {
    const amt = input.amount;
    if (typeof amt !== "number" || !Number.isFinite(amt) || amt <= 0 || amt > 100_000) {
      throw new RangeError("UPI amount must be above 0 and at most 100000");
    }
    const paise = Math.round(amt * 100);
    if (paise <= 0 || paise > 10_000_000) {
      throw new RangeError("UPI amount must be above 0 and at most 100000");
    }
    params.push(`am=${(paise / 100).toFixed(2)}`);
  }

  params.push("cu=INR");

  const tn = typeof input.note === "string" ? input.note.trim() : "";
  if (tn) {
    params.push(`tn=${encodeURIComponent(tn)}`);
  }

  return `upi://pay?${params.join("&")}`;
}

// ---------------------------------------------------------------------------
// QR Code encoder: Byte mode, Error Correction Level M, Versions 1..15
// ISO/IEC 18004 compliant, written by hand with zero dependencies.
// ---------------------------------------------------------------------------

/** [ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] for EC level M, versions 1..15 */
const VERSION_M: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [10, 1, 16, 0, 0], // V1  (21x21, max 14 bytes)
  [16, 1, 28, 0, 0], // V2  (25x25, max 26 bytes)
  [26, 1, 44, 0, 0], // V3  (29x29, max 42 bytes)
  [18, 2, 32, 0, 0], // V4  (33x33, max 62 bytes)
  [24, 2, 43, 0, 0], // V5  (37x37, max 84 bytes)
  [16, 4, 27, 0, 0], // V6  (41x41, max 106 bytes)
  [18, 4, 31, 0, 0], // V7  (45x45, max 122 bytes)
  [22, 2, 38, 2, 39], // V8  (49x49, max 152 bytes)
  [22, 3, 36, 2, 37], // V9  (53x53, max 180 bytes)
  [26, 4, 43, 1, 44], // V10 (57x57, max 213 bytes)
  [30, 1, 50, 4, 51], // V11 (61x61, max 251 bytes)
  [22, 6, 36, 2, 37], // V12 (65x65, max 287 bytes)
  [22, 8, 37, 1, 38], // V13 (69x69, max 331 bytes)
  [24, 4, 40, 5, 41], // V14 (73x73, max 362 bytes)
  [24, 5, 41, 5, 42], // V15 (77x77, max 412 bytes)
];

const ALIGN_CENTERS: ReadonlyArray<readonly number[]> = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_EXP[i + 255] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
}

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j += 1) {
      next[j] = next[j]! ^ poly[j]!;
      next[j + 1] = next[j + 1]! ^ gfMul(poly[j]!, root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGenerator(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i]! ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j += 1) {
        rem[j] = rem[j]! ^ gfMul(gen[j + 1]!, factor);
      }
    }
  }
  return rem;
}

function formatBitsM(mask: number): number {
  // EC Level M indicator is 00; 5-bit data = (0b00 << 3) | mask = mask
  let rem = mask << 10;
  for (let i = 4; i >= 0; i -= 1) {
    if (rem & (1 << (i + 10))) rem ^= 0x537 << i;
  }
  return ((mask << 10) | rem) ^ 0x5412;
}

function versionBits(version: number): number {
  let rem = version << 12;
  for (let i = 5; i >= 0; i -= 1) {
    if (rem & (1 << (i + 12))) rem ^= 0x1f25 << i;
  }
  return (version << 12) | rem;
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function writeFormat(grid: boolean[][], size: number, mask: number): void {
  const bits = formatBitsM(mask);
  for (let i = 0; i <= 5; i += 1) {
    const v = ((bits >>> (14 - i)) & 1) !== 0;
    grid[8]![i] = v;
    grid[size - 1 - i]![8] = v;
  }
  grid[8]![7] = ((bits >>> 8) & 1) !== 0;
  grid[size - 7]![8] = ((bits >>> 8) & 1) !== 0;
  grid[8]![8] = ((bits >>> 7) & 1) !== 0;
  grid[7]![8] = ((bits >>> 6) & 1) !== 0;
  for (let i = 0; i <= 5; i += 1) {
    grid[5 - i]![8] = ((bits >>> (5 - i)) & 1) !== 0;
  }
  for (let i = 0; i <= 7; i += 1) {
    grid[8]![size - 8 + i] = ((bits >>> (7 - i)) & 1) !== 0;
  }
}

function penaltyScore(grid: boolean[][]): number {
  const n = grid.length;
  let score = 0;

  // N1 (runs of 5+) & N3 (finder-like 11-module patterns) in rows and columns
  const checkLine = (get: (i: number) => boolean) => {
    let runColor = get(0);
    let runLen = 1;
    let window = runColor ? 1 : 0;
    for (let i = 1; i < n; i += 1) {
      const bit = get(i);
      if (bit === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = bit;
        runLen = 1;
      }
      window = ((window << 1) | (bit ? 1 : 0)) & 0x7ff;
      if (i >= 10 && (window === 0x5d0 || window === 0x05d)) score += 40;
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  };

  for (let i = 0; i < n; i += 1) {
    checkLine((c) => grid[i]![c]!);
    checkLine((r) => grid[r]![i]!);
  }

  // N2 (2x2 same-color blocks) & dark count for N4
  let dark = 0;
  for (let r = 0; r < n; r += 1) {
    const row = grid[r]!;
    for (let c = 0; c < n; c += 1) {
      const v = row[c]!;
      if (v) dark += 1;
      if (
        r + 1 < n &&
        c + 1 < n &&
        v === row[c + 1] &&
        v === grid[r + 1]![c] &&
        v === grid[r + 1]![c + 1]
      ) {
        score += 3;
      }
    }
  }

  // N4 (dark/light balance around 50%)
  const total = n * n;
  const k = Math.max(0, Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1);
  return score + k * 10;
}

/**
 * Generates a QR code matrix (`boolean[][]`, true = dark) for UTF-8 text
 * using Byte mode, Error Correction Level M, Versions 1..15, and optimal mask.
 */
export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);

  let version = 0;
  let totalData = 0;
  for (let v = 1; v <= VERSION_M.length; v += 1) {
    const [, g1b, g1d, g2b, g2d] = VERSION_M[v - 1]!;
    const dataCw = g1b * g1d + g2b * g2d;
    const headerBits = 4 + (v <= 9 ? 8 : 16);
    if (headerBits + bytes.length * 8 <= dataCw * 8) {
      version = v;
      totalData = dataCw;
      break;
    }
  }
  if (version === 0) {
    throw new RangeError(`Text too long for QR version 15-M (${bytes.length} UTF-8 bytes)`);
  }

  const [ecLen, g1b, g1d, g2b, g2d] = VERSION_M[version - 1]!;

  // Pack Byte-mode bitstream: mode (0100) + length + payload + terminator + pad bytes
  const bitBuf: number[] = [];
  const pushBits = (val: number, count: number) => {
    for (let i = count - 1; i >= 0; i -= 1) bitBuf.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);
  const term = Math.min(4, totalData * 8 - bitBuf.length);
  pushBits(0, term);
  while (bitBuf.length % 8 !== 0) bitBuf.push(0);

  const dataCw = new Uint8Array(totalData);
  const usedBytes = bitBuf.length / 8;
  for (let i = 0; i < usedBytes; i += 1) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) byte = (byte << 1) | bitBuf[i * 8 + b]!;
    dataCw[i] = byte;
  }
  for (let i = usedBytes; i < totalData; i += 1) {
    dataCw[i] = (i - usedBytes) % 2 === 0 ? 0xec : 0x11;
  }

  // Split into RS blocks and interleave data then EC codewords
  const blocks: Array<{ data: Uint8Array; ec: Uint8Array }> = [];
  let offset = 0;
  for (let i = 0; i < g1b; i += 1) {
    const slice = dataCw.subarray(offset, offset + g1d);
    blocks.push({ data: slice, ec: rsRemainder(slice, ecLen) });
    offset += g1d;
  }
  for (let i = 0; i < g2b; i += 1) {
    const slice = dataCw.subarray(offset, offset + g2d);
    blocks.push({ data: slice, ec: rsRemainder(slice, ecLen) });
    offset += g2d;
  }

  const codewords: number[] = [];
  const maxData = Math.max(g1d, g2d);
  for (let i = 0; i < maxData; i += 1) {
    for (const blk of blocks) {
      if (i < blk.data.length) codewords.push(blk.data[i]!);
    }
  }
  for (let i = 0; i < ecLen; i += 1) {
    for (const blk of blocks) codewords.push(blk.ec[i]!);
  }

  // Build function-pattern canvas
  const size = 17 + 4 * version;
  const base: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const isFunc: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    base[r]![c] = dark;
    isFunc[r]![c] = true;
  };

  // Finder patterns + 1-module white separators
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        setFunc(r, c, dist !== 2 && dist !== 4);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns (skip only the 3 corners occupied by finder patterns)
  const centers = ALIGN_CENTERS[version - 1]!;
  for (const cr of centers) {
    for (const cc of centers) {
      if (
        (cr === 6 && cc === 6) ||
        (cr === 6 && cc === size - 7) ||
        (cr === size - 7 && cc === 6)
      ) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          setFunc(cr + dr, cc + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }
    }
  }

  // Reserve format areas + dark module
  for (let i = 0; i <= 8; i += 1) {
    if (!isFunc[8]![i]) setFunc(8, i, false);
    if (!isFunc[i]![8]) setFunc(i, 8, false);
  }
  for (let i = size - 8; i < size; i += 1) {
    setFunc(8, i, false);
    setFunc(i, 8, false);
  }
  setFunc(size - 8, 8, true);

  // Version info blocks (versions 7..15)
  if (version >= 7) {
    const vBits = versionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((vBits >>> i) & 1) !== 0;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  // Place interleaved codeword bits in zigzag scan
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx;
        if (isFunc[r]![c]) continue;
        const dark =
          bitIdx < totalBits
            ? ((codewords[bitIdx >>> 3]! >>> (7 - (bitIdx & 7))) & 1) !== 0
            : false;
        base[r]![c] = dark;
        bitIdx += 1;
      }
    }
    upward = !upward;
  }

  // Try all 8 masks and keep the one with the lowest penalty
  let bestGrid: boolean[][] | null = null;
  let bestPenalty = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    const cand = base.map((row, r) =>
      row.map((val, c) => (isFunc[r]![c] ? val : val !== maskBit(mask, r, c))),
    );
    writeFormat(cand, size, mask);
    const p = penaltyScore(cand);
    if (p < bestPenalty) {
      bestPenalty = p;
      bestGrid = cand;
    }
  }

  return bestGrid!;
}
