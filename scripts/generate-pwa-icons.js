const sharp = require('sharp');
const path = require('path');

const sizes = [
  { size: 192, name: 'icon-192.png' },
  { size: 512, name: 'icon-512.png' },
];

const outputDir = path.join(__dirname, '..', 'public');

function buildIconSvg(size) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512" fill="none">
      <rect width="512" height="512" fill="#161513" />
      <g transform="translate(112 112) scale(12)" stroke="#d98a3c" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 7v14" />
        <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" />
      </g>
    </svg>`
  );
}

async function generateIcons() {
  for (const { size, name } of sizes) {
    const outputPath = path.join(outputDir, name);

    await sharp(buildIconSvg(size))
      .resize(size, size)
      .png()
      .toFile(outputPath);

    console.log(`✓ Generated ${name} (${size}x${size})`); // Build script, logger isn't available/compatible here
  }

  console.log('\n✓ All PWA icons generated successfully!');
}

generateIcons().catch((err) => {
  console.error(err);
  process.exit(1);
});
