import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addAttachment, loadReview, MAX_ATTACHMENT_BYTES } from '../review/store.mjs';

export function attachAndroidScreen(config, id, options, meta) {
  return attachMobileScreen(config, id, 'android', options, meta);
}

export function attachMobileScreen(config, id, platform, { png, serial } = {}, meta = {}) {
  if (!['android', 'ios'].includes(platform)) throw new Error('Choose ios or android.');
  if (!id || !loadReview(config.review.dir).comments.some((note) => note.id === id)) {
    throw new Error('Choose an existing review task ID.');
  }
  if (png && serial) throw new Error('Choose a PNG file or a device.');
  let bytes;
  if (png) {
    const stat = fs.statSync(png);
    if (!stat.isFile() || stat.size > MAX_ATTACHMENT_BYTES) throw new Error('Choose a PNG file up to 8 MB.');
    bytes = fs.readFileSync(png);
  } else if (platform === 'ios') {
    if (process.platform !== 'darwin') throw new Error('Live iOS capture requires Xcode Simulator on macOS. Use --png to import a capture here.');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearview-ios-'));
    const file = path.join(dir, 'screen.png');
    try {
      const result = spawnSync('xcrun', ['simctl', 'io', serial || 'booted', 'screenshot', file], { timeout: 15000 });
      if (result.status !== 0 || result.error) throw new Error('Simulator capture failed. Select a booted simulator with --serial <UDID>.');
      if (fs.statSync(file).size > MAX_ATTACHMENT_BYTES) throw new Error('Screenshot exceeds 8 MB.');
      bytes = fs.readFileSync(file);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  } else {
    const args = [...(serial ? ['-s', serial] : []), 'exec-out', 'screencap', '-p'];
    const result = spawnSync('adb', args, { maxBuffer: MAX_ATTACHMENT_BYTES, timeout: 15000, windowsHide: true });
    if (result.error || result.status !== 0) {
      throw new Error('Android capture failed. Check adb devices, select an authorized device with --serial, or import --png.');
    }
    bytes = result.stdout;
  }
  if (!bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
      bytes.toString('ascii', 12, 16) !== 'IHDR' || bytes.subarray(-8, -4).toString('ascii') !== 'IEND') {
    throw new Error('Expected a complete PNG screenshot.');
  }
  return addAttachment(config.review.dir, id, bytes, 'image/png', meta);
}
