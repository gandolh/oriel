# ghostty-vt.wasm

Ghostty's terminal emulator library, libghostty-vt, built for WebAssembly by the Ghostty project. Oriel's server
keeps its copy of every open terminal, the mirror, in it (`server/src/domain/mirror/`). Ghostty is MIT licensed:
[LICENSE](LICENSE) is its licence at the vendored commit.

## What is here

| File | What |
| --- | --- |
| `ghostty-vt.wasm` | The `ghostty-vt.wasm` asset of the `tip` release of ghostty-org/ghostty on GitHub, as fetched on 2026-12-16 |
| `ghostty-vt.wasm.minisig` | Its minisign signature, from the same release |
| `manifest.json` | The commit, version, size and sha256 the server checks |
| `LICENSE` | Ghostty's MIT licence, from the repository at the same commit |

The build: commit `5d1dc62`, `ghostty_version()` 1.1.1-dev+5d1dc62, 1,275,288 bytes, sha256
`baf1c9f68f103f082979470e5009715e8c0fcf0d798a990bb0aeb70d8eb453bf`, ReleaseFast, Kitty graphics off. No tagged
Ghostty release ships the wasm, and `tip` is rebuilt in place on every commit, so this file can't be fetched again by
URL: today's `tip` is another file. GitHub's asset digest for it, read from the release on 2026-12-16, was the same
sha256.

## Checks

- **When the server starts**, it reads `manifest.json`, compares the file's size and sha256 with it, then compiles the
  module and compares `ghostty_version()` and the commit in `ghostty_type_json()`. Any mismatch and it refuses to
  start.
- **When it was vendored**, on 2026-12-17, the signature was checked with
  `corpus/verify/25-libghostty-mirror/minisign.ts` (minisign isn't installed here): Ed25519 over the file's BLAKE2b-512,
  minisign's prehashed form, and the trusted comment's global signature, both good. The public key,
  `RWQlAjJC23149WL2sEpT/l0QKy7hMIFhYdQOFy0Z7z7PbneUgvlsnYcV` (key id `F5787DDB42320225`), is the one Ghostty's
  documentation publishes on its "Build from Source" page, under "Signature files are signed with minisign using the
  following public key", read on 2026-12-17. That page names it for Ghostty's source tarballs; the `tip` release's
  wasm signature carries the same key id and verifies with it. The trusted comment reads
  `timestamp:1797395012 file:ghostty-vt.wasm hashed` (2026-12-16).

## Updating

A new wasm is its own brief: fetch it into a scratch folder, check its signature as above, run brief 18's scripts
(`corpus/verify/18-libghostty-mirror/`) and brief 25's cost script against it, then replace the file and the manifest
together. Rex's snapshot format is outside Ghostty's ABI promise, so `npm run test:rex` decodes a live snapshot and
compares it with Rex's own text: run it too.
