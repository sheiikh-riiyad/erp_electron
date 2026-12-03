const crypto = require('node:crypto');
const os = require('node:os');

const LICENSE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAwhQvel/uRhG2yAWMvL0rhU1t8LzEj4thHA5qfQell1Y=
-----END PUBLIC KEY-----`;

function getMachineFingerprint() {
  let accountName = process.env.USERNAME || process.env.USER || '';
  try {
    accountName = os.userInfo().username || accountName;
  } catch {
    // Environment username is used when the OS account lookup is unavailable.
  }

  return crypto.createHash('sha256')
    .update([os.hostname(), process.platform, process.arch, accountName].join('|'))
    .digest('hex');
}

function getProductCode() {
  const raw = crypto.createHash('sha256')
    .update(`ERP-WORKSPACE|${getMachineFingerprint()}`)
    .digest('hex')
    .toUpperCase();
  return [raw.slice(0, 6), raw.slice(6, 12), raw.slice(12, 18), raw.slice(18, 24)].join('-');
}

function fromBase64Url(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 ? '='.repeat(4 - (normalized.length % 4)) : '';
  return Buffer.from(normalized + padding, 'base64');
}

function verifyLicenseCode(licenseCode) {
  const normalizedCode = String(licenseCode || '').trim();
  const pieces = normalizedCode.split('.');
  if (pieces.length !== 2 || pieces.some((part) => !part) || normalizedCode.length > 12000) {
    return { ok: false, message: 'Enter a valid license code.' };
  }

  const [payloadB64, signatureB64] = pieces;
  const payloadBuffer = fromBase64Url(payloadB64);
  const signature = fromBase64Url(signatureB64);
  if (!payloadBuffer || !signature) return { ok: false, message: 'The license code format is invalid.' };

  let payload;
  try {
    payload = JSON.parse(payloadBuffer.toString('utf8'));
  } catch {
    return { ok: false, message: 'The license code payload is invalid.' };
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, message: 'The license code payload is invalid.' };
  }

  let signatureIsValid = false;
  try {
    signatureIsValid = crypto.verify(null, Buffer.from(payloadB64, 'utf8'), LICENSE_PUBLIC_KEY, signature);
  } catch {
    return { ok: false, message: 'The license signature could not be checked.' };
  }
  if (!signatureIsValid) return { ok: false, message: 'The license signature is invalid.' };
  if (payload.productCode !== getProductCode()) {
    return { ok: false, message: 'This license was created for a different device.' };
  }

  const expiresAt = typeof payload.expiresAt === 'string' ? new Date(payload.expiresAt) : null;
  if (!expiresAt || Number.isNaN(expiresAt.getTime())) {
    return { ok: false, message: 'The license expiry date is invalid.' };
  }
  if (expiresAt.getTime() < Date.now()) {
    return { ok: false, message: 'This license has expired.' };
  }

  return { ok: true, payload, expiresAt: expiresAt.toISOString() };
}

function getLicenseStatus(database) {
  const productCode = getProductCode();
  const row = database.getLicenseState();
  if (!row?.license_code) {
    return { active: false, message: 'Activate your license to continue.', productCode, expiresAt: null };
  }

  const verification = verifyLicenseCode(row.license_code);
  if (!verification.ok) {
    return { active: false, message: verification.message, productCode, expiresAt: null };
  }

  return {
    active: true,
    message: 'License active.',
    productCode,
    expiresAt: verification.expiresAt,
    customer: typeof verification.payload.customer === 'string' ? verification.payload.customer : '',
  };
}

function activateLicense(database, licenseCode) {
  const normalizedCode = typeof licenseCode === 'string' ? licenseCode.trim() : '';
  if (!normalizedCode) return { ok: false, message: 'Enter your license code.' };

  const verification = verifyLicenseCode(normalizedCode);
  if (!verification.ok) return { ok: false, message: verification.message };

  database.saveLicenseState({
    licenseCode: normalizedCode,
    payload: JSON.stringify(verification.payload),
    activatedAt: new Date().toISOString(),
    expiresAt: verification.expiresAt,
  });

  return { ok: true, status: getLicenseStatus(database) };
}

module.exports = { activateLicense, getLicenseStatus, getProductCode, verifyLicenseCode };
