// Run once:  node scripts/gen-license-keys.js
// Put LICENSE_PRIVATE_KEY on the server only. The public key is built into the Barid-IN app.
const c = require('node:crypto');
const { publicKey, privateKey } = c.generateKeyPairSync('ed25519');
console.log('LICENSE_PRIVATE_KEY=' + privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'));
console.log('PUBLIC_KEY=' + publicKey.export({ type: 'spki', format: 'der' }).toString('base64'));
