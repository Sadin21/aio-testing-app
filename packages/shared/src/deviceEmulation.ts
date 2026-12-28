export type DeviceCategory = 'desktop' | 'mobile' | 'tablet';
export type Orientation = 'portrait' | 'landscape';

export interface DeviceProfile {
  id: string;
  label: string;
  shortLabel: string;
  category: DeviceCategory;
  platform: string;
  width: number;
  height: number;
  deviceScaleFactor: number;
  isMobile: boolean;
  hasTouch: boolean;
  userAgent?: string;
}

export const RUNNER_DEVICE_PROFILES: DeviceProfile[] = [
  {
    id: 'desktop_1280',
    label: 'Desktop HD (1280 × 800)',
    shortLabel: 'Desktop HD',
    category: 'desktop',
    platform: 'Desktop',
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false
  },
  {
    id: 'desktop_1920',
    label: 'Desktop Full HD (1920 × 1080)',
    shortLabel: 'Desktop FHD',
    category: 'desktop',
    platform: 'Desktop',
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false
  },
  {
    id: 'desktop_1440',
    label: 'Desktop Wide (1440 × 900)',
    shortLabel: 'Desktop 1440p',
    category: 'desktop',
    platform: 'Desktop',
    width: 1440,
    height: 900,
    deviceScaleFactor: 2,
    isMobile: false,
    hasTouch: false
  },
  {
    id: 'iphone_15_pro',
    label: 'iPhone 15 Pro (393 × 852 • iOS 17)',
    shortLabel: 'iPhone 15 Pro',
    category: 'mobile',
    platform: 'iOS',
    width: 393,
    height: 852,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'
  },
  {
    id: 'iphone_15_pro_max',
    label: 'iPhone 15 Pro Max (430 × 932 • iOS 17)',
    shortLabel: 'iPhone 15 Pro Max',
    category: 'mobile',
    platform: 'iOS',
    width: 430,
    height: 932,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'
  },
  {
    id: 'iphone_se',
    label: 'iPhone SE (375 × 667 • Compact iOS)',
    shortLabel: 'iPhone SE',
    category: 'mobile',
    platform: 'iOS',
    width: 375,
    height: 667,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
  },
  {
    id: 'pixel_8_pro',
    label: 'Google Pixel 8 Pro (412 × 915 • Android 14)',
    shortLabel: 'Pixel 8 Pro',
    category: 'mobile',
    platform: 'Android',
    width: 412,
    height: 915,
    deviceScaleFactor: 2.625,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36'
  },
  {
    id: 'galaxy_s24',
    label: 'Samsung Galaxy S24 Ultra (384 × 854 • Android 14)',
    shortLabel: 'Galaxy S24',
    category: 'mobile',
    platform: 'Android',
    width: 384,
    height: 854,
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36'
  },
  {
    id: 'ipad_air',
    label: 'iPad Air (820 × 1180 • iPadOS Tablet)',
    shortLabel: 'iPad Air',
    category: 'tablet',
    platform: 'iPadOS',
    width: 820,
    height: 1180,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1'
  },
  {
    id: 'custom',
    label: 'Custom Viewport / Responsive Breakpoint',
    shortLabel: 'Custom Viewport',
    category: 'desktop',
    platform: 'Custom',
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    isMobile: false,
    hasTouch: false
  }
];

export interface DeviceEmulationSettings {
  deviceProfileId?: string;
  orientation?: Orientation;
  customViewportWidth?: number;
  customViewportHeight?: number;
  customIsMobile?: boolean;
  customHasTouch?: boolean;
  locale?: string;
  timezoneId?: string;
  ignoreHTTPSErrors?: boolean;
}

export function resolveDeviceEmulationContext(settings?: DeviceEmulationSettings) {
  const deviceProfileId = settings?.deviceProfileId ?? 'desktop_1280';
  const orientation = settings?.orientation ?? 'portrait';
  const found =
    RUNNER_DEVICE_PROFILES.find((p) => p.id === deviceProfileId) || RUNNER_DEVICE_PROFILES[0];

  let width = found.id === 'custom' ? settings?.customViewportWidth || 1440 : found.width;
  let height = found.id === 'custom' ? settings?.customViewportHeight || 900 : found.height;
  const isMobile =
    found.id === 'custom' ? Boolean(settings?.customIsMobile ?? false) : found.isMobile;
  const hasTouch =
    found.id === 'custom' ? Boolean(settings?.customHasTouch ?? false) : found.hasTouch;

  if (orientation === 'landscape' && isMobile && height > width) {
    const tmp = width;
    width = height;
    height = tmp;
  }

  return {
    profile: found,
    viewport: { width, height },
    isMobile,
    hasTouch,
    deviceScaleFactor: found.deviceScaleFactor,
    userAgent: found.userAgent,
    locale: settings?.locale || 'id-ID',
    timezoneId: settings?.timezoneId || 'Asia/Jakarta',
    ignoreHTTPSErrors: settings?.ignoreHTTPSErrors ?? false
  };
}
