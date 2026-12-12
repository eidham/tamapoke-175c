// Board auto-detection for the 175C installer: is this a 1.75C (32MB flash)
// or a plain 1.75 (16MB)? Flashing the 175C layout (storage image at
// 0x610000, 25.25MiB) onto a 16MB board must never happen, so the installer
// asks the chip itself before it will enable Install.
//
// Method: minimal ESP32-S3 ROM-loader client over WebSerial. The vendored
// esp-web-tools 10.4.0 bundles esptool-js inside its install dialog with no
// standalone export to reuse, so this replicates esptool-js's protocol and
// constants (checked against the vendored bundle): reset into download mode
// (USB-JTAG sequence, then classic DTR/RTS), SLIP-framed SYNC, chip magic
// register 0x40001000 (ESP32-S3 = 9), SPI_ATTACH, then JEDEC flash ID via
// SPI command 0x9F driven through the SPI peripheral registers
// (base 0x60002000 on ESP32-S3); capacity byte -> flash size.
// Read-only: nothing is written to flash. The board is left in download
// mode; esp-web-tools resets it again when the user installs, and a power
// cycle / RESET returns it to the game.

const SLIP_END = 0xc0, SLIP_ESC = 0xdb, SLIP_ESC_END = 0xdc, SLIP_ESC_ESC = 0xdd;
const OP_SYNC = 8, OP_WRITE_REG = 9, OP_READ_REG = 10, OP_SPI_ATTACH = 13;
const CHIP_MAGIC_REG = 0x40001000, CHIP_MAGIC_ESP32S3 = 9;
const SPI_BASE = 0x60002000; // ESP32-S3 SPI_REG_BASE (vendored esp32s3 chunk)
const SPI_CMD = SPI_BASE, SPI_USR = SPI_BASE + 24, SPI_USR2 = SPI_BASE + 32;
const SPI_MOSI_DLEN = SPI_BASE + 36, SPI_MISO_DLEN = SPI_BASE + 40, SPI_W0 = SPI_BASE + 88;
// JEDEC capacity byte -> size, same table as esptool-js DETECTED_FLASH_SIZES.
const FLASH_SIZES = { 24: '16MB', 25: '32MB', 56: '16MB', 57: '32MB' };

export function flashSizeFromId(id) {
  return FLASH_SIZES[(id >>> 16) & 0xff] || null;
}
export function boardFromFlashSize(size) {
  return size === '32MB' ? '175c' : size === '16MB' ? '175' : null;
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const u32le = (v) => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]);

function slipEncode(data) {
  const out = [SLIP_END];
  for (const b of data) {
    if (b === SLIP_END) out.push(SLIP_ESC, SLIP_ESC_END);
    else if (b === SLIP_ESC) out.push(SLIP_ESC, SLIP_ESC_ESC);
    else out.push(b);
  }
  out.push(SLIP_END);
  return new Uint8Array(out);
}

class RomLink {
  constructor(port) {
    this.port = port;
    this.reader = port.readable.getReader();
    this.writer = port.writable.getWriter();
    this.buf = [];      // raw bytes not yet framed
    this.frames = [];   // complete SLIP frames (Uint8Array)
    this.waiters = [];
    this.pump();
  }
  async pump() {
    try {
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        for (const b of value) this.buf.push(b);
        this.extract();
      }
    } catch { /* port closed under us */ }
    for (const w of this.waiters.splice(0)) w(null);
  }
  extract() {
    for (;;) {
      const start = this.buf.indexOf(SLIP_END);
      if (start < 0) { this.buf = []; return; }
      const end = this.buf.indexOf(SLIP_END, start + 1);
      if (end < 0) { this.buf = this.buf.slice(start); return; }
      const raw = this.buf.slice(start + 1, end);
      this.buf = this.buf.slice(end); // keep the closing END as next opener
      if (!raw.length) continue;
      const frame = [];
      for (let i = 0; i < raw.length; i++) {
        if (raw[i] === SLIP_ESC && raw[i + 1] === SLIP_ESC_END) { frame.push(SLIP_END); i++; }
        else if (raw[i] === SLIP_ESC && raw[i + 1] === SLIP_ESC_ESC) { frame.push(SLIP_ESC); i++; }
        else frame.push(raw[i]);
      }
      const waiter = this.waiters.shift();
      if (waiter) waiter(new Uint8Array(frame)); else this.frames.push(new Uint8Array(frame));
    }
  }
  nextFrame(timeoutMs) {
    if (this.frames.length) return Promise.resolve(this.frames.shift());
    return new Promise((resolve) => {
      const waiter = (frame) => { clearTimeout(timer); resolve(frame); };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter);
        resolve(null);
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }
  flush() { this.frames = []; this.buf = []; }
  async command(op, data = new Uint8Array(0), timeoutMs = 3000) {
    const packet = new Uint8Array(8 + data.length);
    packet[1] = op;
    packet[2] = data.length & 255; packet[3] = (data.length >>> 8) & 255;
    packet.set(data, 8);
    await this.writer.write(slipEncode(packet));
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const frame = await this.nextFrame(deadline - Date.now());
      if (!frame) break;
      if (frame.length < 8 || frame[0] !== 1 || frame[1] !== op) continue;
      const value = (frame[4] | (frame[5] << 8) | (frame[6] << 16) | (frame[7] << 24)) >>> 0;
      const payload = frame.slice(8);
      if (payload.length && payload[0] !== 0) {
        throw new Error(`ROM command 0x${op.toString(16)} failed (status ${payload[0]}, error ${payload[1] ?? '?'})`);
      }
      return value;
    }
    throw new Error(`no ROM reply to command 0x${op.toString(16)}`);
  }
  readReg(addr) { return this.command(OP_READ_REG, u32le(addr)); }
  async writeReg(addr, value) {
    const data = new Uint8Array(16);
    data.set(u32le(addr), 0); data.set(u32le(value >>> 0), 4); data.set(u32le(0xffffffff), 8);
    await this.command(OP_WRITE_REG, data);
  }
  async sync() {
    const data = new Uint8Array(36).fill(0x55);
    data.set([7, 7, 0x12, 0x20], 0);
    await this.command(OP_SYNC, data, 500);
    // ROM answers SYNC with 8 packets; drain the rest so they cannot be
    // mistaken for the next command's reply.
    for (let i = 0; i < 7; i++) await this.nextFrame(100);
  }
  async flashId() {
    await this.command(OP_SPI_ATTACH, u32le(0)); // default SPI pins
    const oldUsr = await this.readReg(SPI_USR);
    const oldUsr2 = await this.readReg(SPI_USR2);
    await this.writeReg(SPI_MISO_DLEN, 24 - 1);
    await this.writeReg(SPI_USR, (1 << 31) | (1 << 28)); // command + MISO
    await this.writeReg(SPI_USR2, (7 << 28) | 0x9f);     // 8-bit JEDEC ID command
    await this.writeReg(SPI_W0, 0);
    await this.writeReg(SPI_CMD, 1 << 18);                // SPI_CMD_USR
    for (let i = 0; i < 10 && (await this.readReg(SPI_CMD)) & (1 << 18); i++) { /* poll */ }
    const id = await this.readReg(SPI_W0);
    await this.writeReg(SPI_USR, oldUsr);
    await this.writeReg(SPI_USR2, oldUsr2);
    return id >>> 0;
  }
  async close() {
    try { await this.reader.cancel(); } catch { /* gone */ }
    try { this.reader.releaseLock(); } catch { /* gone */ }
    try { this.writer.releaseLock(); } catch { /* gone */ }
    try { await this.port.close(); } catch { /* gone */ }
  }
}

// esptool-js reset sequences, verbatim timings.
async function usbJtagReset(port) {
  const s = (dtr, rts) => port.setSignals({ dataTerminalReady: dtr, requestToSend: rts });
  await s(false, false); await pause(100);
  await s(true, false); await pause(100);
  await s(false, true);
  await s(false, true); await pause(100);
  await s(false, false);
}
async function classicReset(port) {
  const s = (dtr, rts) => port.setSignals({ dataTerminalReady: dtr, requestToSend: rts });
  await s(false, true); await pause(100);
  await s(true, false); await pause(550);
  await s(false, false);
}

// Returns { chip:'ESP32-S3', flashId, flashSize:'32MB'|'16MB'|null, board:'175c'|'175'|null }.
// Throws with a player-readable message when detection is unavailable.
export async function detectBoard() {
  if (!('serial' in navigator)) throw new Error('Web Serial is not available in this browser.');
  const port = await navigator.serial.requestPort();
  await port.open({ baudRate: 115200, bufferSize: 8192 });
  const link = new RomLink(port);
  try {
    let synced = false, lastError = null;
    for (const reset of [usbJtagReset, classicReset, usbJtagReset]) {
      try {
        await reset(port);
        await pause(50);
        link.flush();
        await link.sync();
        synced = true;
        break;
      } catch (error) { lastError = error; }
    }
    if (!synced) {
      throw new Error('the board did not answer in download mode '
        + `(${lastError?.message || 'no reply'}). Hold BOOT, tap RESET, release BOOT, then detect again.`);
    }
    const magic = await link.readReg(CHIP_MAGIC_REG);
    if (magic !== CHIP_MAGIC_ESP32S3) {
      throw new Error(`unexpected chip magic 0x${magic.toString(16)} - not an ESP32-S3 TamaPoke board.`);
    }
    const flashId = await link.flashId();
    const flashSize = flashSizeFromId(flashId);
    return { chip: 'ESP32-S3', flashId, flashSize, board: boardFromFlashSize(flashSize) };
  } finally {
    await link.close();
  }
}
