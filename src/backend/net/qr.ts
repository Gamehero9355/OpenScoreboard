/**
 * QR codes are rendered locally by the bundled `qrcode` library -- never by an
 * internet service -- so scanning works with the network cable unplugged.
 *
 * The module loads on first use rather than at boot: it costs ~75 ms of every
 * server start, and the only caller is the QR endpoint, which the first
 * dashboard load reaches a moment later anyway. The lazy `import()` works in
 * both shapes this file is compiled to: the dynamic import in the CJS server
 * build, and a real ESM import under the test runner.
 */
type QrcodeModule = typeof import('qrcode');

let loaded: Promise<QrcodeModule> | null = null;

function loadQrcode(): Promise<QrcodeModule> {
  loaded ??= import('qrcode').then((mod) => mod.default);

  return loaded;
}

const svgCache = new Map<string, string>();

const pngCache = new Map<string, string>();

const MAX_CACHE = 64;

function remember(cache: Map<string, string>, key: string, value: string): string {
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;

    if (oldest !== undefined) cache.delete(oldest);
  }

  cache.set(key, value);

  return value;
}

export interface QrOptions {
  /** Quiet zone in modules. */
  margin?: number;
  /** Error correction level. */
  level?: 'L' | 'M' | 'Q' | 'H';
}

export async function qrSvg(text: string, options: QrOptions = {}): Promise<string> {
  const key = `${text}|${options.margin ?? 1}|${options.level ?? 'M'}`;
  const cached = svgCache.get(key);

  if (cached) return cached;
  const QR = await loadQrcode();

  const svg = await QR.toString(text, {
    type: 'svg',
    errorCorrectionLevel: options.level ?? 'M',
    margin: options.margin ?? 1,
    width: 512,
    color: { dark: '#000000', light: '#ffffff' },
  });

  return remember(svgCache, key, svg);
}

export async function qrPngDataUrl(text: string, width = 512, options: QrOptions = {}): Promise<string> {
  const key = `${text}|${width}|${options.margin ?? 1}|${options.level ?? 'M'}`;
  const cached = pngCache.get(key);

  if (cached) return cached;
  const QR = await loadQrcode();

  const dataUrl = await QR.toDataURL(text, {
    errorCorrectionLevel: options.level ?? 'M',
    margin: options.margin ?? 1,
    width,
    color: { dark: '#000000', light: '#ffffff' },
  });

  return remember(pngCache, key, dataUrl);
}
