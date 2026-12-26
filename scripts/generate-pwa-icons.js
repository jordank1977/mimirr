const sharp = require('sharp');
const path = require('path');

const outputDir = path.join(__dirname, '..', 'public');

const BOOK_PATHS = `
  <path d="M12 7v14" />
  <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
`;

// Standard app icon: brass book mark on warm graphite
function buildIconSvg(size) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512" fill="none">
      <rect width="512" height="512" fill="#161513" />
      <g transform="translate(112 112) scale(12)" stroke="#d98a3c" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
        ${BOOK_PATHS}
      </g>
    </svg>`
  );
}

// Maskable icon: same mark inside the 80% safe zone so Android/iOS masks never clip it
function buildMaskableSvg(size) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512" fill="none">
      <rect width="512" height="512" fill="#161513" />
      <g transform="translate(160 160) scale(8)" stroke="#d98a3c" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
        ${BOOK_PATHS}
      </g>
    </svg>`
  );
}

// Android status-bar badge: white silhouette on transparency (Android ignores colour)
function buildBadgeSvg(size) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none">
      <g stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        ${BOOK_PATHS}
      </g>
    </svg>`
  );
}

const outputs = [
  { name: 'icon-192.png', size: 192, build: buildIconSvg },
  { name: 'icon-512.png', size: 512, build: buildIconSvg },
  { name: 'icon-maskable-512.png', size: 512, build: buildMaskableSvg },
  { name: 'badge-96.png', size: 96, build: buildBadgeSvg },
];

async function generateIcons() {
  for (const { name, size, build } of outputs) {
    await sharp(build(size)).resize(size, size).png().toFile(path.join(outputDir, name));
    console.log(`Generated ${name} (${size}x${size})`); // Build script, logger isn't available/compatible here
  }
}

generateIcons().catch((err) => {
  console.error(err);
  process.exit(1);
});
