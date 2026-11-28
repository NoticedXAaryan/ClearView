import { devices as playwrightDevices } from 'playwright';

const desktop = (label, width, height, deviceScaleFactor = 1) => ({
  label, category: 'Computer', viewport: { width, height }, deviceScaleFactor, isMobile: false, hasTouch: false,
});
const named = (label, category, width, height, deviceScaleFactor) => {
  const fallback = { viewport: { width, height }, deviceScaleFactor, isMobile: true, hasTouch: true };
  const { defaultBrowserType, ...descriptor } = playwrightDevices[label] ?? fallback;
  return { ...descriptor, label, category };
};

export const DEVICE_PRESETS = Object.freeze({
  'laptop-13': desktop('Laptop · 1366 × 768', 1366, 768),
  'macbook-air': desktop('MacBook Air · 13-inch', 1440, 900, 2),
  'macbook-pro': desktop('MacBook Pro · 14-inch', 1512, 982, 2),
  'desktop-hd': desktop('Desktop · 1920 × 1080', 1920, 1080),
  'iphone-16': named('iPhone 16', 'Phone', 393, 659, 3),
  'iphone-16-pro': named('iPhone 16 Pro', 'Phone', 402, 681, 3),
  'iphone-13-mini': named('iPhone 13 Mini', 'Phone', 375, 629, 3),
  'galaxy-s24': named('Galaxy S24', 'Phone', 360, 780, 3),
  'galaxy-a55': named('Galaxy A55', 'Phone', 480, 1040, 2.25),
  'pixel-7': named('Pixel 7', 'Phone', 412, 839, 2.625),
  'galaxy-fold': named('Galaxy Z Fold 6', 'Foldable', 928, 1004, 2),
  'ipad-pro': named('iPad Pro 11', 'Tablet', 834, 1194, 2),
  'galaxy-tab': named('Galaxy Tab S9', 'Tablet', 640, 1024, 2.5),
});

/** Explicitly selected presets extend the config for one capture. */
export function forCaptureDevice(config, id) {
  if (!id || Object.hasOwn(config.devices, id)) return config;
  if (!Object.hasOwn(DEVICE_PRESETS, id)) throw new Error(`Unknown device "${id}". Run clearview devices to see the presets.`);
  return { ...config, devices: { ...config.devices, [id]: DEVICE_PRESETS[id] } };
}
