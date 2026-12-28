import { describe, expect, it } from "vitest";
import { cleanUpiId, qrMatrix, upiLink } from "../src/shop/upi.js";

// ---------------------------------------------------------------------------
// Independent QR decoder for round-trip verification (ISO/IEC 18004, Level M)
// Unmasks, de-interleaves, verifies all Reed-Solomon syndromes are 0, and
// decodes Byte-mode UTF-8 payload.
// ---------------------------------------------------------------------------

const DEC_VERSION_M: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [10, 1, 16, 0, 0], // V1
  [16, 1, 28, 0, 0], // V2
  [26, 1, 44, 0, 0], // V3
  [18, 2, 32, 0, 0], // V4
  [24, 2, 43, 0, 0], // V5
  [16, 4, 27, 0, 0], // V6
  [18, 4, 31, 0, 0], // V7
  [22, 2, 38, 2, 39], // V8
  [22, 3, 36, 2, 37], // V9
  [26, 4, 43, 1, 44], // V10
  [30, 1, 50, 4, 51], // V11
  [22, 6, 36, 2, 37], // V12
  [22, 8, 37, 1, 38], // V13
  [24, 4, 40, 5, 41], // V14
  [24, 5, 41, 5, 42], // V15
];

const DEC_ALIGN: ReadonlyArray<readonly number[]> = [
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

const DEC_GF_EXP = new Uint8Array(512);
const DEC_GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    DEC_GF_EXP[i] = x;
    DEC_GF_EXP[i + 255] = x;
    DEC_GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
}

function decGfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : DEC_GF_EXP[DEC_GF_LOG[a]! + DEC_GF_LOG[b]!]!;
}

/** Evaluates codeword polynomial c(alpha^i) in GF(256); must be 0 for valid RS block. */
function rsSyndromes(codeword: readonly number[], ecLen: number): number[] {
  const syndromes: number[] = [];
  for (let i = 0; i < ecLen; i += 1) {
    const root = DEC_GF_EXP[i]!;
    let acc = 0;
    for (const byte of codeword) {
      acc = decGfMul(acc, root) ^ byte;
    }
    syndromes.push(acc);
  }
  return syndromes;
}

function decMaskBit(mask: number, r: number, c: number): boolean {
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

function bchRemainder(bits: number, poly: number, dataBits: number, totalBits: number): number {
  let rem = bits;
  const shiftMax = dataBits - 1;
  const eccBits = totalBits - dataBits;
  for (let i = shiftMax; i >= 0; i -= 1) {
    if (rem & (1 << (i + eccBits))) {
      rem ^= poly << i;
    }
  }
  return rem;
}

interface DecodedQr {
  version: number;
  ecLevel: number;
  mask: number;
  text: string;
  byteLength: number;
  allSyndromesZero: boolean;
}

function decodeQrMatrix(grid: boolean[][]): DecodedQr {
  const size = grid.length;
  expect(size).toBeGreaterThanOrEqual(21);
  expect((size - 17) % 4).toBe(0);
  const version = (size - 17) / 4;
  expect(version).toBeGreaterThanOrEqual(1);
  expect(version).toBeLessThanOrEqual(15);
  for (const row of grid) expect(row.length).toBe(size);

  // 1. Read both copies of 15-bit format info and verify equality & BCH(15,5)
  const readBit = (r: number, c: number) => (grid[r]![c] ? 1 : 0);
  let fmt1 = 0;
  const fmt1Coords: Array<[number, number]> = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (const [r, c] of fmt1Coords) fmt1 = (fmt1 << 1) | readBit(r, c);

  let fmt2 = 0;
  for (let i = 0; i < 7; i += 1) fmt2 = (fmt2 << 1) | readBit(size - 1 - i, 8);
  for (let i = 0; i < 8; i += 1) fmt2 = (fmt2 << 1) | readBit(8, size - 8 + i);
  expect(fmt1).toBe(fmt2);

  const unmaskedFmt = fmt1 ^ 0x5412;
  expect(bchRemainder(unmaskedFmt, 0x537, 5, 15)).toBe(0);
  const ecLevel = (unmaskedFmt >>> 13) & 0b11;
  const mask = (unmaskedFmt >>> 10) & 0b111;
  expect(ecLevel).toBe(0b00); // Level M

  // 2. Verify dark module
  expect(grid[size - 8]![8]).toBe(true);

  // 3. Verify version info if version >= 7
  if (version >= 7) {
    let ver1 = 0;
    let ver2 = 0;
    for (let i = 17; i >= 0; i -= 1) {
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      ver1 = (ver1 << 1) | readBit(a, b);
      ver2 = (ver2 << 1) | readBit(b, a);
    }
    expect(ver1).toBe(ver2);
    expect(bchRemainder(ver1, 0x1f25, 6, 18)).toBe(0);
    expect(ver1 >>> 12).toBe(version);
  }

  // 4. Mark function modules
  const isFunc: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );
  const markRect = (r0: number, c0: number, h: number, w: number) => {
    for (let r = r0; r < r0 + h; r += 1) {
      for (let c = c0; c < c0 + w; c += 1) {
        if (r >= 0 && r < size && c >= 0 && c < size) isFunc[r]![c] = true;
      }
    }
  };
  markRect(0, 0, 9, 9); // top-left finder + sep + format
  markRect(0, size - 8, 9, 8); // top-right finder + sep + format
  markRect(size - 8, 0, 8, 9); // bottom-left finder + sep + format + dark
  for (let i = 0; i < size; i += 1) {
    isFunc[6]![i] = true;
    isFunc[i]![6] = true;
  }
  for (const cr of DEC_ALIGN[version - 1]!) {
    for (const cc of DEC_ALIGN[version - 1]!) {
      if (
        (cr === 6 && cc === 6) ||
        (cr === 6 && cc === size - 7) ||
        (cr === size - 7 && cc === 6)
      ) {
        continue;
      }
      markRect(cr - 2, cc - 2, 5, 5);
    }
  }
  if (version >= 7) {
    markRect(0, size - 11, 6, 3);
    markRect(size - 11, 0, 3, 6);
  }

  // 5. Read unmasked bits in zigzag order
  const rawBits: number[] = [];
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx;
        if (isFunc[r]![c]) continue;
        const unmasked = grid[r]![c]! !== decMaskBit(mask, r, c);
        rawBits.push(unmasked ? 1 : 0);
      }
    }
    upward = !upward;
  }

  const [ecLen, g1b, g1d, g2b, g2d] = DEC_VERSION_M[version - 1]!;
  const totalBlocks = g1b + g2b;
  const totalDataCw = g1b * g1d + g2b * g2d;
  const totalCw = totalDataCw + totalBlocks * ecLen;

  const codewords: number[] = [];
  for (let i = 0; i < totalCw; i += 1) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) byte = (byte << 1) | rawBits[i * 8 + b]!;
    codewords.push(byte);
  }

  // 6. De-interleave data and EC blocks
  const blockData: number[][] = [];
  const blockEc: number[][] = [];
  const blockLens: number[] = [];
  for (let i = 0; i < g1b; i += 1) {
    blockData.push([]);
    blockEc.push([]);
    blockLens.push(g1d);
  }
  for (let i = 0; i < g2b; i += 1) {
    blockData.push([]);
    blockEc.push([]);
    blockLens.push(g2d);
  }

  let idx = 0;
  const maxData = Math.max(g1d, g2d);
  for (let col = 0; col < maxData; col += 1) {
    for (let b = 0; b < totalBlocks; b += 1) {
      if (col < blockLens[b]!) {
        blockData[b]!.push(codewords[idx++]!);
      }
    }
  }
  for (let col = 0; col < ecLen; col += 1) {
    for (let b = 0; b < totalBlocks; b += 1) {
      blockEc[b]!.push(codewords[idx++]!);
    }
  }

  // 7. Verify all Reed-Solomon syndromes are zero for every block
  let allSyndromesZero = true;
  const flatData: number[] = [];
  for (let b = 0; b < totalBlocks; b += 1) {
    const fullBlock = [...blockData[b]!, ...blockEc[b]!];
    const syn = rsSyndromes(fullBlock, ecLen);
    if (syn.some((s) => s !== 0)) allSyndromesZero = false;
    flatData.push(...blockData[b]!);
  }

  // 8. Parse Byte-mode bitstream
  const dataBits: number[] = [];
  for (const byte of flatData) {
    for (let i = 7; i >= 0; i -= 1) dataBits.push((byte >>> i) & 1);
  }
  let pos = 0;
  const take = (n: number) => {
    let val = 0;
    for (let i = 0; i < n; i += 1) val = (val << 1) | dataBits[pos++]!;
    return val;
  };
  const mode = take(4);
  expect(mode).toBe(0b0100); // Byte mode
  const countBits = version <= 9 ? 8 : 16;
  const byteLength = take(countBits);
  const outBytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i += 1) outBytes[i] = take(8);
  const text = new TextDecoder("utf-8", { fatal: true }).decode(outBytes);

  return { version, ecLevel, mask, text, byteLength, allSyndromesZero };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("cleanUpiId", () => {
  it("trims, removes spaces around @, and lowercases the handle", () => {
    expect(cleanUpiId("rahul@okaxis")).toBe("rahul@okaxis");
    expect(cleanUpiId("  Rahul.Shop-1_2 @ OKHDFCBANK  ")).toBe("Rahul.Shop-1_2@okhdfcbank");
    expect(cleanUpiId("9876543210@ YBL")).toBe("9876543210@ybl");
    expect(cleanUpiId("\u200Bshop_01 @\tPaytm\n")).toBe("shop_01@paytm");
  });

  it("enforces UPI length and character rules", () => {
    expect(cleanUpiId("ab@ok")).toBe("ab@ok");
    expect(cleanUpiId(`${"a".repeat(256)}@${"b".repeat(64)}`)).toBe(
      `${"a".repeat(256)}@${"b".repeat(64)}`,
    );
    expect(cleanUpiId("a@okaxis")).toBeNull(); // local too short
    expect(cleanUpiId(`${"a".repeat(257)}@okaxis`)).toBeNull(); // local too long
    expect(cleanUpiId("rahul@a")).toBeNull(); // handle too short
    expect(cleanUpiId(`rahul@${"a".repeat(65)}`)).toBeNull(); // handle too long
    expect(cleanUpiId("rahul@ok123")).toBeNull(); // digits not allowed in handle
    expect(cleanUpiId("rahul@ok-axis")).toBeNull(); // hyphen not allowed in handle
    expect(cleanUpiId("rahul sharma@okaxis")).toBeNull(); // space inside local
    expect(cleanUpiId("rahul@ok axis")).toBeNull(); // space inside handle
    expect(cleanUpiId("rahul@@okaxis")).toBeNull();
    expect(cleanUpiId("rahulokaxis")).toBeNull();
    expect(cleanUpiId("")).toBeNull();
  });

  it("rejects email addresses with a dot after @", () => {
    expect(cleanUpiId("rahul@gmail.com")).toBeNull();
    expect(cleanUpiId("shop@example.co.in")).toBeNull();
    expect(cleanUpiId("rahul@ok.axis")).toBeNull();
  });
});

describe("upiLink", () => {
  it("builds a properly encoded UPI payment link with 2-decimal amount", () => {
    const link = upiLink({
      id: "  sharma.store @ OKAXIS ",
      name: "Sharma & Sons",
      amount: 9500,
      note: "Rent & Water",
    });
    expect(link).toBe(
      "upi://pay?pa=sharma.store@okaxis&pn=Sharma%20%26%20Sons&am=9500.00&cu=INR&tn=Rent%20%26%20Water",
    );

    const parsed = new URL(link);
    expect(parsed.searchParams.get("pa")).toBe("sharma.store@okaxis");
    expect(parsed.searchParams.get("pn")).toBe("Sharma & Sons");
    expect(parsed.searchParams.get("am")).toBe("9500.00");
    expect(parsed.searchParams.get("cu")).toBe("INR");
    expect(parsed.searchParams.get("tn")).toBe("Rent & Water");
  });

  it("handles fractional amounts, boundary amounts, UTF-8 notes, and open-amount QRs", () => {
    expect(upiLink({ id: "shop@ybl", name: "Tea", amount: 12.5 })).toBe(
      "upi://pay?pa=shop@ybl&pn=Tea&am=12.50&cu=INR",
    );
    expect(upiLink({ id: "shop@ybl", amount: 0.01 })).toBe(
      "upi://pay?pa=shop@ybl&am=0.01&cu=INR",
    );
    expect(upiLink({ id: "shop@ybl", amount: 100000 })).toBe(
      "upi://pay?pa=shop@ybl&am=100000.00&cu=INR",
    );
    expect(upiLink({ id: "shop@ybl", name: "दुकान", note: "किराया" })).toBe(
      `upi://pay?pa=shop@ybl&pn=${encodeURIComponent("दुकान")}&cu=INR&tn=${encodeURIComponent("किराया")}`,
    );
  });

  it("throws on invalid amounts or invalid UPI IDs", () => {
    expect(() => upiLink({ id: "shop@ybl", amount: 0 })).toThrow();
    expect(() => upiLink({ id: "shop@ybl", amount: -50 })).toThrow();
    expect(() => upiLink({ id: "shop@ybl", amount: 0.001 })).toThrow();
    expect(() => upiLink({ id: "shop@ybl", amount: 100000.01 })).toThrow();
    expect(() => upiLink({ id: "shop@ybl", amount: 250000 })).toThrow();
    expect(() => upiLink({ id: "shop@ybl", amount: Number.NaN })).toThrow();
    expect(() => upiLink({ id: "shop@ybl", amount: Number.POSITIVE_INFINITY })).toThrow();
    expect(() => upiLink({ id: "shop@gmail.com", amount: 100 })).toThrow();
  });
});

describe("qrMatrix", () => {
  function assertFinderAt(grid: boolean[][], top: number, left: number) {
    const expected = [
      [1, 1, 1, 1, 1, 1, 1],
      [1, 0, 0, 0, 0, 0, 1],
      [1, 0, 1, 1, 1, 0, 1],
      [1, 0, 1, 1, 1, 0, 1],
      [1, 0, 1, 1, 1, 0, 1],
      [1, 0, 0, 0, 0, 0, 1],
      [1, 1, 1, 1, 1, 1, 1],
    ];
    for (let r = 0; r < 7; r += 1) {
      for (let c = 0; c < 7; c += 1) {
        expect(grid[top + r]![left + c]).toBe(expected[r]![c] === 1);
      }
    }
  }

  function assertAlignmentAt(grid: boolean[][], cr: number, cc: number) {
    for (let dr = -2; dr <= 2; dr += 1) {
      for (let dc = -2; dc <= 2; dc += 1) {
        const shouldBeDark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
        expect(grid[cr + dr]![cc + dc]).toBe(shouldBeDark);
      }
    }
  }

  it("places exact finder, separator, timing, alignment, dark module, and format patterns", () => {
    // Version 1 (21x21)
    const v1 = qrMatrix("HELLO12345");
    expect(v1.length).toBe(21);
    assertFinderAt(v1, 0, 0);
    assertFinderAt(v1, 0, 14);
    assertFinderAt(v1, 14, 0);
    // Separators around top-left finder
    for (let i = 0; i <= 7; i += 1) {
      expect(v1[7]![i]).toBe(false);
      expect(v1[i]![7]).toBe(false);
    }
    // Timing patterns
    for (let i = 8; i < 13; i += 1) {
      expect(v1[6]![i]).toBe(i % 2 === 0);
      expect(v1[i]![6]).toBe(i % 2 === 0);
    }
    // Dark module
    expect(v1[13]![8]).toBe(true);

    // Version 2 (25x25) has one alignment pattern at (18, 18)
    const v2 = qrMatrix("A".repeat(20));
    expect(v2.length).toBe(25);
    assertAlignmentAt(v2, 18, 18);

    // Version 7 (45x45) has 6 alignment patterns, including (6, 22) and (22, 6) on timing lines
    const v7 = qrMatrix("B".repeat(120));
    expect(v7.length).toBe(45);
    assertFinderAt(v7, 0, 0);
    assertFinderAt(v7, 0, 38);
    assertFinderAt(v7, 38, 0);
    for (const [r, c] of [
      [6, 22],
      [22, 6],
      [22, 22],
      [22, 38],
      [38, 22],
      [38, 38],
    ] as const) {
      assertAlignmentAt(v7, r, c);
    }
  });

  it("round-trips through an independent decoder with zero RS syndromes for lengths 10, 60, 120, and 300", () => {
    const cases = [
      { len: 10, expectedVersion: 1, text: "0123456789" },
      { len: 60, expectedVersion: 4, text: "upi://pay?pa=sharma@okaxis&pn=Sharma&am=9500.00&cu=INR&tn=Ok" },
      { len: 120, expectedVersion: 7, text: "shopkeeper-qr-payload-".repeat(6).slice(0, 120) },
      { len: 300, expectedVersion: 13, text: "walkup-payment-note-0123456789-".repeat(10).slice(0, 300) },
    ];

    for (const c of cases) {
      expect(new TextEncoder().encode(c.text).length).toBe(c.len);
      const grid = qrMatrix(c.text);
      const decoded = decodeQrMatrix(grid);
      expect(decoded.version).toBe(c.expectedVersion);
      expect(decoded.ecLevel).toBe(0b00);
      expect(decoded.allSyndromesZero).toBe(true);
      expect(decoded.byteLength).toBe(c.len);
      expect(decoded.text).toBe(c.text);
    }
  });

  it("round-trips UTF-8 text, real UPI links, empty string, and max Version 15-M payload", () => {
    const samples = [
      "",
      "नमस्ते विशाल जी",
      "விஷால் ₹9,500",
      upiLink({
        id: "kirana.shop@oksbi",
        name: "किराना दुकान",
        amount: 9500,
        note: "किराया",
      }),
      "X".repeat(362), // V14 max
      "Y".repeat(412), // V15 max
    ];

    for (const sample of samples) {
      const grid = qrMatrix(sample);
      const decoded = decodeQrMatrix(grid);
      expect(decoded.allSyndromesZero).toBe(true);
      expect(decoded.text).toBe(sample);
    }

    expect(qrMatrix("Y".repeat(412)).length).toBe(77); // 17 + 4*15
    expect(() => qrMatrix("Z".repeat(413))).toThrow();
  });
});
