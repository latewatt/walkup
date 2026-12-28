/**
 * Reads the true duration in seconds directly from audio container bytes:
 * - WAV (RIFF/WAVE fmt + data)
 * - WebM / Matroska (EBML Segment Info + Cluster/SimpleBlock/BlockGroup timecodes, including streaming WebM with no Duration header)
 * - MP4 / M4A / fragmented MP4 (mvhd/mdhd, plus moof/traf tfdt+trun with trex/tfhd defaults for streaming fMP4)
 * - Ogg (Opus / Vorbis / FLAC BOS header + last granule position)
 *
 * Returns `null` when the container cannot be parsed; callers fall back conservatively to 30 s.
 */

const MAX_REASONABLE_SECONDS = 24 * 3600;

function isValidDuration(sec: number | null): sec is number {
  return (
    sec !== null &&
    Number.isFinite(sec) &&
    sec > 0 &&
    sec < MAX_REASONABLE_SECONDS
  );
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  if (offset < 0 || offset + length > bytes.byteLength) return "";
  let s = "";
  for (let i = 0; i < length; i += 1) {
    s += String.fromCharCode(bytes[offset + i]!);
  }
  return s;
}

// ==================== WAV (RIFF/WAVE) ====================

export function parseWavDurationSeconds(bytes: Uint8Array): number | null {
  if (bytes.byteLength < 44) return null;
  if (readAscii(bytes, 0, 4) !== "RIFF" || readAscii(bytes, 8, 4) !== "WAVE") {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let byteRate = 0;
  let dataSize = 0;
  let offset = 12;

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;

    if (chunkId === "fmt " && dataStart + 12 <= bytes.byteLength) {
      byteRate = view.getUint32(dataStart + 8, true);
    } else if (chunkId === "data") {
      const remaining = bytes.byteLength - dataStart;
      // Streaming WAV writers may write 0 or 0xFFFFFFFF for unknown data size
      if (
        chunkSize === 0 ||
        chunkSize === 0xffffffff ||
        chunkSize > remaining
      ) {
        dataSize = remaining;
      } else {
        dataSize = chunkSize;
      }
      break;
    }

    const padded = chunkSize + (chunkSize % 2);
    const next = dataStart + padded;
    if (next <= offset) break;
    offset = next;
  }

  if (byteRate <= 0 || dataSize <= 0) return null;
  const sec = dataSize / byteRate;
  return isValidDuration(sec) ? sec : null;
}

// ==================== WebM / Matroska (EBML) ====================

const EBML_HEADER_ID = 0x1a45dfa3;
const EBML_SEGMENT_ID = 0x18538067;
const EBML_INFO_ID = 0x1549a966;
const EBML_TIMECODE_SCALE_ID = 0x2ad7b1;
const EBML_DURATION_ID = 0x4489;
const EBML_CLUSTER_ID = 0x1f43b675;
const EBML_CLUSTER_TIMESTAMP_ID = 0xe7;
const EBML_SIMPLE_BLOCK_ID = 0xa3;
const EBML_BLOCK_GROUP_ID = 0xa0;
const EBML_BLOCK_ID = 0xa1;
const EBML_BLOCK_DURATION_ID = 0x9b;

const SEGMENT_LEVEL_IDS = new Set<number>([
  EBML_HEADER_ID,
  EBML_SEGMENT_ID,
  EBML_INFO_ID,
  EBML_CLUSTER_ID,
  0x114d9b74, // SeekHead
  0x1654ae6b, // Tracks
  0x1c53bb6b, // Cues
  0x1254c367, // Tags
  0x1043a770, // Chapters
  0x1941a469, // Attachments
]);

function readEbmlId(
  bytes: Uint8Array,
  pos: number,
  end: number,
): { id: number; nextPos: number } | null {
  if (pos >= end) return null;
  const first = bytes[pos]!;
  if (first === 0) return null;

  let len = 1;
  let mask = 0x80;
  while (len <= 4 && (first & mask) === 0) {
    len += 1;
    mask >>= 1;
  }
  if (len > 4 || pos + len > end) return null;

  let id = 0;
  for (let i = 0; i < len; i += 1) {
    id = id * 256 + bytes[pos + i]!;
  }
  return { id, nextPos: pos + len };
}

function readEbmlVint(
  bytes: Uint8Array,
  pos: number,
  end: number,
): { value: number; unknown: boolean; nextPos: number } | null {
  if (pos >= end) return null;
  const first = bytes[pos]!;
  if (first === 0) return null;

  let len = 1;
  let mask = 0x80;
  while (len <= 8 && (first & mask) === 0) {
    len += 1;
    mask >>= 1;
  }
  if (len > 8 || pos + len > end) return null;

  const valueMask = mask - 1;
  const firstVal = first & valueMask;
  let allOnes = firstVal === valueMask;
  let val = firstVal;

  for (let i = 1; i < len; i += 1) {
    const b = bytes[pos + i]!;
    if (b !== 0xff) allOnes = false;
    val = val * 256 + b;
  }

  return {
    value: allOnes ? 0 : val,
    unknown: allOnes,
    nextPos: pos + len,
  };
}

function readEbmlUint(bytes: Uint8Array, pos: number, size: number): number {
  if (size <= 0 || size > 8 || pos + size > bytes.byteLength) return 0;
  let val = 0;
  for (let i = 0; i < size; i += 1) {
    val = val * 256 + bytes[pos + i]!;
  }
  return val;
}

function readEbmlFloat(
  bytes: Uint8Array,
  pos: number,
  size: number,
): number | null {
  if (pos + size > bytes.byteLength) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (size === 4) return view.getFloat32(pos, false);
  if (size === 8) return view.getFloat64(pos, false);
  return null;
}

function readBlockRelativeTimecode(
  bytes: Uint8Array,
  pos: number,
  end: number,
): number | null {
  const track = readEbmlVint(bytes, pos, end);
  if (!track) return null;
  if (track.nextPos + 2 > end) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getInt16(track.nextPos, false);
}

export function parseWebmDurationSeconds(bytes: Uint8Array): number | null {
  if (bytes.byteLength < 12) return null;
  if (
    bytes[0] !== 0x1a ||
    bytes[1] !== 0x45 ||
    bytes[2] !== 0xdf ||
    bytes[3] !== 0xa3
  ) {
    return null;
  }

  const len = bytes.byteLength;
  let pos = 0;
  let timecodeScale = 1_000_000; // default 1 ms per tick
  let infoDurationTicks: number | null = null;

  let blockCount = 0;
  let minBlockTs = Number.POSITIVE_INFINITY;
  let maxBlockTs = Number.NEGATIVE_INFINITY;
  let prevBlockTs: number | null = null;
  let observedDelta: number | null = null;
  let lastBlockDurTicks: number | null = null;

  const recordBlock = (ts: number, explicitDur: number | null) => {
    if (prevBlockTs !== null && ts > prevBlockTs) {
      const delta = ts - prevBlockTs;
      if (delta > 0 && delta <= 2000) {
        observedDelta = delta;
      }
    }
    prevBlockTs = ts;
    if (ts < minBlockTs) minBlockTs = ts;
    if (ts > maxBlockTs) {
      maxBlockTs = ts;
      lastBlockDurTicks = explicitDur;
    } else if (ts === maxBlockTs && explicitDur !== null) {
      lastBlockDurTicks = Math.max(lastBlockDurTicks ?? 0, explicitDur);
    }
    blockCount += 1;
  };

  while (pos < len) {
    const idRes = readEbmlId(bytes, pos, len);
    if (!idRes) break;
    const sizeRes = readEbmlVint(bytes, idRes.nextPos, len);
    if (!sizeRes) break;

    const dataStart = sizeRes.nextPos;
    const elemEnd = sizeRes.unknown
      ? len
      : Math.min(len, dataStart + sizeRes.value);

    if (idRes.id === EBML_SEGMENT_ID) {
      let sPos = dataStart;
      while (sPos < elemEnd) {
        const cId = readEbmlId(bytes, sPos, elemEnd);
        if (!cId) break;
        if (cId.id === EBML_HEADER_ID || cId.id === EBML_SEGMENT_ID) {
          break;
        }
        const cSize = readEbmlVint(bytes, cId.nextPos, elemEnd);
        if (!cSize) break;
        const cDataStart = cSize.nextPos;
        const cEnd = cSize.unknown
          ? elemEnd
          : Math.min(elemEnd, cDataStart + cSize.value);

        if (cId.id === EBML_INFO_ID) {
          let iPos = cDataStart;
          while (iPos < cEnd) {
            const fId = readEbmlId(bytes, iPos, cEnd);
            if (!fId) break;
            const fSize = readEbmlVint(bytes, fId.nextPos, cEnd);
            if (!fSize || fSize.unknown) break;
            const fDataStart = fSize.nextPos;
            const fEnd = Math.min(cEnd, fDataStart + fSize.value);

            if (fId.id === EBML_TIMECODE_SCALE_ID) {
              const scale = readEbmlUint(bytes, fDataStart, fEnd - fDataStart);
              if (scale > 0) timecodeScale = scale;
            } else if (fId.id === EBML_DURATION_ID) {
              const dur = readEbmlFloat(bytes, fDataStart, fEnd - fDataStart);
              if (dur !== null && Number.isFinite(dur) && dur > 0) {
                infoDurationTicks = dur;
              }
            }
            if (fEnd <= iPos) break;
            iPos = fEnd;
          }
          sPos = cEnd;
        } else if (cId.id === EBML_CLUSTER_ID) {
          let clPos = cDataStart;
          let clusterTs = 0;
          while (clPos < cEnd) {
            const peek = readEbmlId(bytes, clPos, cEnd);
            if (!peek) break;
            // Unknown-size Cluster ends when a Segment-level sibling starts
            if (cSize.unknown && SEGMENT_LEVEL_IDS.has(peek.id)) {
              break;
            }
            const mSize = readEbmlVint(bytes, peek.nextPos, cEnd);
            if (!mSize) break;
            const mDataStart = mSize.nextPos;
            if (mSize.unknown) {
              // Unexpected unknown-size element inside cluster: stop walking this cluster
              clPos = mDataStart;
              break;
            }
            const mEnd = Math.min(cEnd, mDataStart + mSize.value);

            if (peek.id === EBML_CLUSTER_TIMESTAMP_ID) {
              clusterTs = readEbmlUint(bytes, mDataStart, mEnd - mDataStart);
            } else if (peek.id === EBML_SIMPLE_BLOCK_ID) {
              const rel = readBlockRelativeTimecode(bytes, mDataStart, mEnd);
              if (rel !== null) {
                recordBlock(clusterTs + rel, null);
              }
            } else if (peek.id === EBML_BLOCK_GROUP_ID) {
              let bgPos = mDataStart;
              let bgRel: number | null = null;
              let bgDur: number | null = null;
              while (bgPos < mEnd) {
                const bgId = readEbmlId(bytes, bgPos, mEnd);
                if (!bgId) break;
                const bgSize = readEbmlVint(bytes, bgId.nextPos, mEnd);
                if (!bgSize || bgSize.unknown) break;
                const bgData = bgSize.nextPos;
                const bgNext = Math.min(mEnd, bgData + bgSize.value);
                if (bgId.id === EBML_BLOCK_ID) {
                  bgRel = readBlockRelativeTimecode(bytes, bgData, bgNext);
                } else if (bgId.id === EBML_BLOCK_DURATION_ID) {
                  const d = readEbmlUint(bytes, bgData, bgNext - bgData);
                  if (d > 0) bgDur = d;
                }
                if (bgNext <= bgPos) break;
                bgPos = bgNext;
              }
              if (bgRel !== null) {
                recordBlock(clusterTs + bgRel, bgDur);
              }
            }

            if (mEnd <= clPos) break;
            clPos = mEnd;
          }
          if (clPos <= sPos) break;
          sPos = cSize.unknown ? clPos : cEnd;
        } else {
          if (cSize.unknown || cEnd <= sPos) break;
          sPos = cEnd;
        }
      }
      if (sizeRes.unknown || elemEnd <= pos) break;
      pos = elemEnd;
    } else {
      if (sizeRes.unknown || elemEnd <= pos) break;
      pos = elemEnd;
    }
  }

  const tickSec = timecodeScale / 1_000_000_000;
  const infoSec =
    infoDurationTicks !== null && infoDurationTicks > 0
      ? infoDurationTicks * tickSec
      : null;

  if (blockCount >= 1) {
    const defaultFrameTicks = Math.max(1, Math.round(20_000_000 / timecodeScale));
    const tailTicks = lastBlockDurTicks ?? observedDelta ?? defaultFrameTicks;
    const spanSec = (maxBlockTs - minBlockTs + tailTicks) * tickSec;
    if (
      isValidDuration(infoSec) &&
      minBlockTs * tickSec < 1
    ) {
      return Math.max(spanSec, infoSec);
    }
    if (isValidDuration(spanSec)) {
      return spanSec;
    }
  }

  return isValidDuration(infoSec) ? infoSec : null;
}

// ==================== MP4 / Fragmented MP4 (ISO BMFF) ====================

const MP4_TOP_BOXES = new Set([
  "ftyp",
  "styp",
  "moov",
  "moof",
  "mdat",
  "free",
  "skip",
  "wide",
  "sidx",
  "meta",
]);

interface Mp4Box {
  type: string;
  headerSize: number;
  start: number;
  dataStart: number;
  end: number;
}

function readMp4Box(
  bytes: Uint8Array,
  view: DataView,
  pos: number,
  containerEnd: number,
): Mp4Box | null {
  if (pos + 8 > containerEnd) return null;
  const size32 = view.getUint32(pos, false);
  const type = readAscii(bytes, pos + 4, 4);
  if (!type) return null;

  let headerSize = 8;
  let boxSize = size32;

  if (size32 === 1) {
    if (pos + 16 > containerEnd) return null;
    const hi = view.getUint32(pos + 8, false);
    const lo = view.getUint32(pos + 12, false);
    boxSize = hi * 4294967296 + lo;
    headerSize = 16;
  } else if (size32 === 0) {
    boxSize = containerEnd - pos;
  }

  if (boxSize < headerSize) return null;
  const end = Math.min(containerEnd, pos + boxSize);
  if (end <= pos) return null;

  return {
    type,
    headerSize,
    start: pos,
    dataStart: pos + headerSize,
    end,
  };
}

function readUint64Be(view: DataView, offset: number): number {
  const hi = view.getUint32(offset, false);
  const lo = view.getUint32(offset + 4, false);
  return hi * 4294967296 + lo;
}

export function parseMp4DurationSeconds(bytes: Uint8Array): number | null {
  if (bytes.byteLength < 12) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const firstType = readAscii(bytes, 4, 4);
  if (!MP4_TOP_BOXES.has(firstType)) return null;

  const len = bytes.byteLength;
  let mvhdTimescale = 0;
  let mvhdDuration = 0;
  let maxMdhdSec = 0;
  let firstMdhdTimescale = 0;

  const trackTimescales = new Map<number, number>();
  const trexDefaultDuration = new Map<number, number>();

  interface FragTrackStats {
    summedDur: number;
    hasTfdt: boolean;
    minTfdt: number;
    maxEnd: number;
  }
  const fragStats = new Map<number, FragTrackStats>();

  const parseMoov = (start: number, end: number) => {
    let pos = start;
    while (pos < end) {
      const box = readMp4Box(bytes, view, pos, end);
      if (!box) break;

      if (box.type === "mvhd" && box.dataStart + 20 <= box.end) {
        const version = bytes[box.dataStart]!;
        if (version === 0 && box.dataStart + 20 <= box.end) {
          mvhdTimescale = view.getUint32(box.dataStart + 12, false);
          mvhdDuration = view.getUint32(box.dataStart + 16, false);
        } else if (version === 1 && box.dataStart + 32 <= box.end) {
          mvhdTimescale = view.getUint32(box.dataStart + 20, false);
          mvhdDuration = readUint64Be(view, box.dataStart + 24);
        }
      } else if (box.type === "trak") {
        let tPos = box.dataStart;
        let trackId = 0;
        let mdhdTs = 0;
        let mdhdDur = 0;

        while (tPos < box.end) {
          const tBox = readMp4Box(bytes, view, tPos, box.end);
          if (!tBox) break;
          if (tBox.type === "tkhd" && tBox.dataStart + 20 <= tBox.end) {
            const ver = bytes[tBox.dataStart]!;
            if (ver === 0 && tBox.dataStart + 16 <= tBox.end) {
              trackId = view.getUint32(tBox.dataStart + 12, false);
            } else if (ver === 1 && tBox.dataStart + 24 <= tBox.end) {
              trackId = view.getUint32(tBox.dataStart + 20, false);
            }
          } else if (tBox.type === "mdia") {
            let mPos = tBox.dataStart;
            while (mPos < tBox.end) {
              const mBox = readMp4Box(bytes, view, mPos, tBox.end);
              if (!mBox) break;
              if (mBox.type === "mdhd" && mBox.dataStart + 20 <= mBox.end) {
                const ver = bytes[mBox.dataStart]!;
                if (ver === 0 && mBox.dataStart + 20 <= mBox.end) {
                  mdhdTs = view.getUint32(mBox.dataStart + 12, false);
                  mdhdDur = view.getUint32(mBox.dataStart + 16, false);
                } else if (ver === 1 && mBox.dataStart + 32 <= mBox.end) {
                  mdhdTs = view.getUint32(mBox.dataStart + 20, false);
                  mdhdDur = readUint64Be(view, mBox.dataStart + 24);
                }
              }
              mPos = mBox.end;
            }
          }
          tPos = tBox.end;
        }

        if (mdhdTs > 0) {
          if (firstMdhdTimescale === 0) firstMdhdTimescale = mdhdTs;
          if (trackId > 0) trackTimescales.set(trackId, mdhdTs);
          if (mdhdDur > 0 && mdhdDur !== 0xffffffff) {
            maxMdhdSec = Math.max(maxMdhdSec, mdhdDur / mdhdTs);
          }
        }
      } else if (box.type === "mvex") {
        let ePos = box.dataStart;
        while (ePos < box.end) {
          const eBox = readMp4Box(bytes, view, ePos, box.end);
          if (!eBox) break;
          if (eBox.type === "trex" && eBox.dataStart + 24 <= eBox.end) {
            const tid = view.getUint32(eBox.dataStart + 4, false);
            const defDur = view.getUint32(eBox.dataStart + 12, false);
            if (tid > 0 && defDur > 0) {
              trexDefaultDuration.set(tid, defDur);
            }
          }
          ePos = eBox.end;
        }
      }

      pos = box.end;
    }
  };

  const parseMoof = (start: number, end: number) => {
    let pos = start;
    while (pos < end) {
      const box = readMp4Box(bytes, view, pos, end);
      if (!box) break;

      if (box.type === "traf") {
        let trackId = 0;
        let tfhdDefaultDur: number | null = null;
        let tfdtTime: number | null = null;
        let trafTrunDur = 0;

        let tPos = box.dataStart;
        while (tPos < box.end) {
          const tBox = readMp4Box(bytes, view, tPos, box.end);
          if (!tBox) break;

          if (tBox.type === "tfhd" && tBox.dataStart + 8 <= tBox.end) {
            const flags =
              (bytes[tBox.dataStart + 1]! << 16) |
              (bytes[tBox.dataStart + 2]! << 8) |
              bytes[tBox.dataStart + 3]!;
            trackId = view.getUint32(tBox.dataStart + 4, false);
            let p = tBox.dataStart + 8;
            if (flags & 0x000001) p += 8; // base-data-offset
            if (flags & 0x000002) p += 4; // sample-description-index
            if (flags & 0x000008 && p + 4 <= tBox.end) {
              tfhdDefaultDur = view.getUint32(p, false);
            }
          } else if (tBox.type === "tfdt" && tBox.dataStart + 8 <= tBox.end) {
            const ver = bytes[tBox.dataStart]!;
            if (ver === 0 && tBox.dataStart + 8 <= tBox.end) {
              tfdtTime = view.getUint32(tBox.dataStart + 4, false);
            } else if (ver === 1 && tBox.dataStart + 12 <= tBox.end) {
              tfdtTime = readUint64Be(view, tBox.dataStart + 4);
            }
          } else if (tBox.type === "trun" && tBox.dataStart + 8 <= tBox.end) {
            const flags =
              (bytes[tBox.dataStart + 1]! << 16) |
              (bytes[tBox.dataStart + 2]! << 8) |
              bytes[tBox.dataStart + 3]!;
            const sampleCount = view.getUint32(tBox.dataStart + 4, false);
            let p = tBox.dataStart + 8;
            if (flags & 0x000001) p += 4; // data-offset
            if (flags & 0x000004) p += 4; // first-sample-flags

            const hasDur = Boolean(flags & 0x000100);
            const hasSize = Boolean(flags & 0x000200);
            const hasFlags = Boolean(flags & 0x000400);
            const hasCto = Boolean(flags & 0x000800);
            const entryBytes =
              (hasDur ? 4 : 0) +
              (hasSize ? 4 : 0) +
              (hasFlags ? 4 : 0) +
              (hasCto ? 4 : 0);

            if (hasDur) {
              const maxEntries =
                entryBytes > 0
                  ? Math.min(sampleCount, Math.floor((tBox.end - p) / entryBytes))
                  : 0;
              for (let i = 0; i < maxEntries; i += 1) {
                trafTrunDur += view.getUint32(p + i * entryBytes, false);
              }
            } else {
              const defDur =
                tfhdDefaultDur ?? trexDefaultDuration.get(trackId) ?? 0;
              trafTrunDur += sampleCount * defDur;
            }
          }

          tPos = tBox.end;
        }

        if (trackId > 0 && (trafTrunDur > 0 || tfdtTime !== null)) {
          let st = fragStats.get(trackId);
          if (!st) {
            st = {
              summedDur: 0,
              hasTfdt: false,
              minTfdt: Number.POSITIVE_INFINITY,
              maxEnd: 0,
            };
            fragStats.set(trackId, st);
          }
          st.summedDur += trafTrunDur;
          if (tfdtTime !== null) {
            st.hasTfdt = true;
            if (tfdtTime < st.minTfdt) st.minTfdt = tfdtTime;
            const fragEnd = tfdtTime + trafTrunDur;
            if (fragEnd > st.maxEnd) st.maxEnd = fragEnd;
          }
        }
      }

      pos = box.end;
    }
  };

  let pos = 0;
  while (pos < len) {
    const box = readMp4Box(bytes, view, pos, len);
    if (!box) break;
    if (box.type === "moov") {
      parseMoov(box.dataStart, box.end);
    } else if (box.type === "moof") {
      parseMoof(box.dataStart, box.end);
    }
    pos = box.end;
  }

  let fragMaxSec = 0;
  for (const [tid, st] of fragStats.entries()) {
    const ts =
      trackTimescales.get(tid) ??
      (firstMdhdTimescale > 0 ? firstMdhdTimescale : mvhdTimescale);
    if (ts > 0) {
      const spanTicks = st.hasTfdt
        ? Math.max(st.maxEnd - st.minTfdt, st.summedDur)
        : st.summedDur;
      if (spanTicks > 0) {
        fragMaxSec = Math.max(fragMaxSec, spanTicks / ts);
      }
    }
  }

  const mvhdSec =
    mvhdTimescale > 0 && mvhdDuration > 0 && mvhdDuration !== 0xffffffff
      ? mvhdDuration / mvhdTimescale
      : 0;
  const headerSec = maxMdhdSec > 0 ? maxMdhdSec : mvhdSec;
  const best = Math.max(fragMaxSec, headerSec);
  return isValidDuration(best) ? best : null;
}

// ==================== Ogg (Opus / Vorbis / FLAC) ====================

export function parseOggDurationSeconds(bytes: Uint8Array): number | null {
  if (bytes.byteLength < 28) return null;
  if (readAscii(bytes, 0, 4) !== "OggS") return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = bytes.byteLength;

  interface OggStream {
    sampleRate: number;
    preSkip: number;
    maxGranule: number;
  }
  const streams = new Map<number, OggStream>();

  let pos = 0;
  while (pos + 27 <= len) {
    if (readAscii(bytes, pos, 4) !== "OggS") break;
    const headerType = bytes[pos + 5]!;
    const granLo = view.getUint32(pos + 6, true);
    const granHi = view.getInt32(pos + 10, true);
    const serial = view.getUint32(pos + 14, true);
    const segCount = bytes[pos + 26]!;

    const segStart = pos + 27;
    if (segStart + segCount > len) break;

    let bodyLen = 0;
    for (let i = 0; i < segCount; i += 1) {
      bodyLen += bytes[segStart + i]!;
    }
    const bodyStart = segStart + segCount;
    const nextPos = bodyStart + bodyLen;
    if (nextPos > len || nextPos <= pos) break;

    let st = streams.get(serial);
    if (!st) {
      st = { sampleRate: 0, preSkip: 0, maxGranule: 0 };
      streams.set(serial, st);
    }

    if ((headerType & 0x02) !== 0 && bodyLen >= 8) {
      const head8 = readAscii(bytes, bodyStart, 8);
      if (head8 === "OpusHead") {
        // RFC 7845: Opus granule positions are always measured at 48 kHz
        st.sampleRate = 48_000;
        if (bodyLen >= 12) {
          st.preSkip = view.getUint16(bodyStart + 10, true);
        }
      } else if (
        bytes[bodyStart] === 0x01 &&
        readAscii(bytes, bodyStart + 1, 6) === "vorbis" &&
        bodyLen >= 16
      ) {
        st.sampleRate = view.getUint32(bodyStart + 12, true);
        st.preSkip = 0;
      } else if (
        bytes[bodyStart] === 0x7f &&
        readAscii(bytes, bodyStart + 1, 4) === "FLAC" &&
        bodyLen >= 27
      ) {
        // Ogg FLAC mapping: 9-byte header + 4-byte metadata block header + 10 bytes before 20-bit sample rate
        const srOffset = bodyStart + 23;
        st.sampleRate =
          (bytes[srOffset]! << 12) |
          (bytes[srOffset + 1]! << 4) |
          (bytes[srOffset + 2]! >> 4);
      }
    }

    const isUnsetGranule = granHi === -1 && granLo === 0xffffffff;
    if (!isUnsetGranule && granHi >= 0) {
      const granule = granHi * 4294967296 + granLo;
      if (granule > st.maxGranule) {
        st.maxGranule = granule;
      }
    }

    pos = nextPos;
  }

  let best = 0;
  for (const st of streams.values()) {
    if (st.sampleRate > 0 && st.maxGranule > st.preSkip) {
      const sec = (st.maxGranule - st.preSkip) / st.sampleRate;
      if (sec > best) best = sec;
    }
  }
  return isValidDuration(best) ? best : null;
}

// ==================== Unified probe ====================

/**
 * Inspects audio container bytes and returns true duration in seconds, or `null`
 * if the container cannot be read. Never trusts client-provided durations.
 */
export function probeAudioDurationSeconds(
  audio: Uint8Array,
  _mime?: string,
): number | null {
  if (audio.byteLength < 12) return null;

  // WAV: "RIFF....WAVE"
  if (readAscii(audio, 0, 4) === "RIFF" && readAscii(audio, 8, 4) === "WAVE") {
    return parseWavDurationSeconds(audio);
  }

  // WebM / Matroska: EBML magic 0x1A 0x45 0xDF 0xA3
  if (
    audio[0] === 0x1a &&
    audio[1] === 0x45 &&
    audio[2] === 0xdf &&
    audio[3] === 0xa3
  ) {
    return parseWebmDurationSeconds(audio);
  }

  // Ogg: "OggS"
  if (readAscii(audio, 0, 4) === "OggS") {
    return parseOggDurationSeconds(audio);
  }

  // MP4 / fragmented MP4: ISO BMFF box type at offset 4
  const boxType = readAscii(audio, 4, 4);
  if (MP4_TOP_BOXES.has(boxType)) {
    return parseMp4DurationSeconds(audio);
  }

  return null;
}
