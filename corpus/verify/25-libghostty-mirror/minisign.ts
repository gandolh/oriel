// Checks a minisign signature with Node alone (minisign isn't installed here): the file's signature, Ed25519 over
// its BLAKE2b-512 (minisign's prehashed form, algorithm "ED"), and the trusted comment's global signature, Ed25519
// over the file signature followed by the comment's text. Prints what it checked and exits 1 on any mismatch.
//
//   npx tsx corpus/verify/25-libghostty-mirror/minisign.ts <file> <file.minisig> <public key, base64>
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";

const [filePath, sigPath, publicKeyText] = process.argv.slice(2);
if (!filePath || !sigPath || !publicKeyText) {
  throw new Error("usage: minisign.ts <file> <file.minisig> <public key, base64>");
}

// An Ed25519 public key as DER SPKI: this fixed prefix, then the key's 32 bytes.
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

const publicKey = Buffer.from(publicKeyText, "base64");
if (publicKey.length !== 42 || publicKey.subarray(0, 2).toString("latin1") !== "Ed") {
  throw new Error("the public key is not a minisign Ed25519 key (42 bytes, starting Ed)");
}
const keyId = publicKey.subarray(2, 10);
const key = createPublicKey({ key: Buffer.concat([SPKI_PREFIX, publicKey.subarray(10)]), format: "der", type: "spki" });

// The signature file: an untrusted comment, the signature, the trusted comment, the global signature.
const lines = readFileSync(sigPath, "utf8").split("\n");
const [untrusted, sigLine, trustedLine, globalLine] = lines;
if (!untrusted?.startsWith("untrusted comment: ") || !sigLine || !trustedLine?.startsWith("trusted comment: ")) {
  throw new Error("the signature file is not in minisign's four-line form");
}
const signature = Buffer.from(sigLine, "base64");
const algorithm = signature.subarray(0, 2).toString("latin1");
if (signature.length !== 74) throw new Error(`the signature is ${signature.length} bytes, not 74`);
const signatureKeyId = signature.subarray(2, 10);
const fileSignature = signature.subarray(10);
const trusted = trustedLine.slice("trusted comment: ".length);
const globalSignature = Buffer.from(globalLine ?? "", "base64");

const file = readFileSync(filePath);
const signed = algorithm === "ED" ? createHash("blake2b512").update(file).digest() : file;

const checks: Array<[string, boolean]> = [
  [`algorithm ${algorithm} (ED is prehashed with BLAKE2b-512)`, algorithm === "ED" || algorithm === "Ed"],
  [`key id ${Buffer.from(keyId).reverse().toString("hex").toUpperCase()} in the key and the signature`, keyId.equals(signatureKeyId)],
  ["the file's signature", verify(null, signed, key, fileSignature)],
  [
    "the trusted comment's global signature",
    globalSignature.length === 64 && verify(null, Buffer.concat([fileSignature, Buffer.from(trusted, "utf8")]), key, globalSignature),
  ],
];

console.log(`file ${filePath}: ${file.length} bytes, sha256 ${createHash("sha256").update(file).digest("hex")}`);
console.log(`trusted comment: ${JSON.stringify(trusted)}`);
for (const [what, ok] of checks) console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
if (checks.some(([, ok]) => !ok)) process.exit(1);
