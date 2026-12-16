// Step 1: load the wasm, print its version and build, and drive the smallest terminal. See README.md.
import { compileGhostty, EXTRAS_ALL, Ghostty } from "./ghostty.ts";

const [wasmPath] = process.argv.slice(2);
if (!wasmPath) throw new Error("usage: load.ts <path to ghostty-vt.wasm>");

let t = performance.now();
const mod = compileGhostty(wasmPath);
const compileMs = performance.now() - t;
t = performance.now();
const g = new Ghostty(mod);
const instanceMs = performance.now() - t;

console.log("node", process.version);
console.log("wasm", mod.path.split("/").pop(), mod.bytes, "bytes, sha256", mod.sha256);
console.log("ghostty_version", g.version());
console.log("ghostty_build_info", JSON.stringify(g.buildInfo()));
console.log("type json", g.types.library_version, "commit", g.types.commit, JSON.stringify(g.types.abi));
console.log(`compile ${compileMs.toFixed(1)} ms, instance ${instanceMs.toFixed(2)} ms, memory ${g.memoryBytes()} bytes`);

const term = g.newTerminal(20, 4);
console.log("new terminal: memory", g.memoryBytes(), "bytes", JSON.stringify(term.memoryUsage()));
console.log("default scrollback limits: bytes", term.getSize("SCROLLBACK_MAX_BYTES"), "lines", term.getSize("SCROLLBACK_MAX_LINES"));
term.write(Buffer.from("hello\r\n\x1b[1;31mred\x1b[0m world\r\n日本 é \u{1F642}\r\n"));
console.log("plain:", JSON.stringify(term.format().toString()));
console.log("vt:", JSON.stringify(term.format({ emit: "vt", extras: EXTRAS_ALL, trim: false }).toString()));
term.resize(10, 3);
console.log("after resize to 10x3:", JSON.stringify(term.state()));
console.log("plain:", JSON.stringify(term.format().toString()));
term.write(Buffer.from(Array.from({ length: 50 }, (_, i) => `line ${i}`).join("\r\n")));
console.log("50 lines at the default limit:", JSON.stringify(term.state()));
term.setSize("SCROLLBACK_MAX_BYTES", Infinity);
term.setSize("SCROLLBACK_MAX_LINES", 5000);
term.write(Buffer.from("\r\n" + Array.from({ length: 50 }, (_, i) => `more ${i}`).join("\r\n")));
const plain = term.format().toString().split("\n");
console.log("50 more lines with 5,000 lines allowed:", JSON.stringify(term.state()), "plain format rows", plain.length);
term.free();
console.log("freed: memory", g.memoryBytes(), "bytes");
