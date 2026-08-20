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

export function decodeVarint(buf: Buffer, offset: number): { value: number; bytesRead: number } {
  let value = 0;
  let multiplier = 1;
  let bytesRead = 0;
  while (true) {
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
