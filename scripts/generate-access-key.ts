// Generates an Ed25519 keypair for offline access-code verification.
// Run: npm run key:generate   (Node 22 strips TS types natively)
const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
const toBase64Url = (bytes: ArrayBuffer) => Buffer.from(bytes).toString("base64url");

console.log("Add these lines to .env:");
console.log(`ACCESS_CODE_PRIVATE_KEY=${toBase64Url(await crypto.subtle.exportKey("pkcs8", pair.privateKey))}`);
console.log(`ACCESS_CODE_PUBLIC_KEY=${toBase64Url(await crypto.subtle.exportKey("raw", pair.publicKey))}`);

export {};
