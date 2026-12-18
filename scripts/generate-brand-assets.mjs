// Generates PNG app icons from the SVG brand sources and copies icons into both apps.
// Usage: npm run brand:assets
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const brandDir = join(root, 'brand');
const markSvg = join(brandDir, 'logo-mark.svg');
const faviconSvg = join(brandDir, 'favicon.svg');

const targets = [
  { dir: brandDir, name: 'logo-mark-192.png', size: 192, source: markSvg },
  { dir: brandDir, name: 'logo-mark-512.png', size: 512, source: markSvg },
  { dir: brandDir, name: 'logo-mark-1024.png', size: 1024, source: markSvg },
];

const publicTargets = [
  { name: 'favicon-16.png', size: 16, source: faviconSvg },
  { name: 'favicon-32.png', size: 32, source: faviconSvg },
  { name: 'favicon-48.png', size: 48, source: faviconSvg },
  { name: 'apple-touch-icon.png', size: 180, source: markSvg },
  { name: 'icon-192.png', size: 192, source: markSvg },
  { name: 'icon-512.png', size: 512, source: markSvg },
];

for (const target of targets) {
  await sharp(target.source)
    .resize(target.size, target.size)
    .png()
    .toFile(join(target.dir, target.name));
  console.log(`brand/${target.name}`);
}

for (const app of ['web', 'admin']) {
  const publicDir = join(root, 'apps', app, 'public');
  mkdirSync(publicDir, { recursive: true });
  copyFileSync(faviconSvg, join(publicDir, 'favicon.svg'));
  for (const target of publicTargets) {
    await sharp(target.source)
      .resize(target.size, target.size)
      .png()
      .toFile(join(publicDir, target.name));
  }
  console.log(`apps/${app}/public icons written`);
}
