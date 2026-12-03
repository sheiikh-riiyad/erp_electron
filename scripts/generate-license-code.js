const crypto = require('node:crypto');
const fs = require('node:fs');

function toBase64Url(buffer) {
  return Buffer.from(buffer)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

const [privateKeyPath, productCode, expiresAtInput, customer = 'Customer'] = process.argv.slice(2);
if (!privateKeyPath || !productCode || !expiresAtInput) {
  console.error('Usage: node scripts/generate-license-code.js <private-key-path> <device-code> <expires-at-ISO> [customer]');
  process.exit(1);
}

if (!/^(?:[A-F0-9]{6}-){3}[A-F0-9]{6}$/i.test(productCode)) {
  console.error('Device code must contain four groups of six letters or numbers.');
  process.exit(1);
}

const expiresAt = new Date(expiresAtInput);
if (Number.isNaN(expiresAt.getTime())) {
  console.error('Expiry must be a valid date or ISO timestamp.');
  process.exit(1);
}

const privateKey = fs.readFileSync(privateKeyPath, 'utf8');
const payload = {
  licenseId: crypto.randomUUID(),
  productCode: productCode.toUpperCase(),
  expiresAt: expiresAt.toISOString(),
  customer,
  issuedAt: new Date().toISOString(),
  features: ['core'],
};
const payloadB64 = toBase64Url(Buffer.from(JSON.stringify(payload), 'utf8'));
const signature = crypto.sign(null, Buffer.from(payloadB64, 'utf8'), privateKey);
console.log(`${payloadB64}.${toBase64Url(signature)}`);
