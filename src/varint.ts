export function encodeVarint(value: number): Buffer {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`encodeVarint requires a non-negative integer, got ${value}`);
  }
  const bytes: number[] = [];
  let remaining = value;
  while (true) {
    const low7 = remaining % 128;
    remaining = Math.floor(remaining / 128);
    if (remaining > 0) {
      bytes.push(low7 + 128);
    } else {
      bytes.push(low7);
      break;
    }
  }
  return Buffer.from(bytes);
}

// Every value this format encodes is a deltaMs or a title byte length, so five
// bytes (35 bits, ~397 days of gap) is far more than any real record needs.
// Without a cap, a corrupt continuation bit runs the loop unbounded and yields
// a value past Number.MAX_SAFE_INTEGER with no error — which sessionReader
// would then add to cumulativeMs, silently poisoning the timestamp of that
// event and every event after it. RangeError is deliberate: sessionReader
// already treats it as a truncated trailing record, so corruption degrades to
// "stop reading here" instead of wrong-but-plausible data.
const MAX_VARINT_BYTES = 5;

export function decodeVarint(buf: Buffer, offset: number): { value: number; bytesRead: number } {
  let value = 0;
  let multiplier = 1;
  let bytesRead = 0;
  while (true) {
    if (bytesRead >= MAX_VARINT_BYTES) {
      throw new RangeError(`Varint at offset ${offset} exceeds ${MAX_VARINT_BYTES} bytes — corrupt record`);
    }
    const byte = buf.readUInt8(offset + bytesRead);
    value += (byte % 128) * multiplier;
    bytesRead++;
    if (byte < 128) {
      break;
    }
    multiplier *= 128;
  }
  return { value, bytesRead };
}
