// Step 4: a screen for a viewer. Writes libghostty's VT output into @xterm/headless at the same size and compares
// text, history, the screen behind the alternate screen, the cursor, modes and a few styled cells. Cases:
// synthetic (built here), rex (a real snapshot of vi from an oriel-test- session), reflow (raw bytes into both),
// wrapped (soft-wrapped lines through the formatter). See README.md.
import xtermHeadless from "@xterm/headless";
import { compileGhostty, EXTRAS_ALL, Ghostty, type Terminal } from "./ghostty.ts";

const { Terminal: XTerm } = xtermHeadless;
type XT = InstanceType<typeof XTerm>;

const [wasmPath, ...caseArgs] = process.argv.slice(2);
if (!wasmPath) throw new Error("usage: viewer.ts <path to ghostty-vt.wasm> [synthetic|rex|reflow|wrapped...]");
const mod = compileGhostty(wasmPath);
const cases = caseArgs.length ? caseArgs : ["synthetic", "rex", "reflow", "wrapped"];
const PALETTE = 1 << 0;

// What a joining viewer is sent. The formatter draws only the active screen, so while the alternate screen is up
// the primary is drawn first from a copy that left it (encoded and decoded through a snapshot). Soft-wrapped rows
// go out joined, so the viewer marks them wrapped itself and reflows them on a resize (the wrapped case).
export function viewerData(g: Ghostty, term: Terminal, extras = EXTRAS_ALL & ~PALETTE): Buffer {
  const options = { emit: "vt" as const, extras, trim: false, unwrap: true };
  if (!term.state().alternate) return term.format(options);
  const copy = g.decodeSnapshot(term.encodeSnapshot()).term;
  copy.write(Buffer.from("\x1b[?1049l"));
  const primary = copy.format(options);
  copy.free();
  return Buffer.concat([primary, term.format(options)]);
}

// Every row of a libghostty terminal's active screen, history first, padded to its total rows.
function ghosttyRows(term: Terminal): { history: string[]; screen: string[] } {
  const st = term.state();
  const rows = term.format().toString().split("\n").map((l) => l.trimEnd());
  const total = st.totalRows ?? rows.length;
  while (rows.length < total) rows.push("");
  return { history: rows.slice(0, total - st.rows), screen: rows.slice(total - st.rows) };
}

function xtermRows(x: XT, which: "active" | "normal"): { history: string[]; screen: string[] } {
  const b = which === "active" ? x.buffer.active : x.buffer.normal;
  const line = (y: number): string => (b.getLine(y)?.translateToString(true) ?? "").trimEnd();
  const history = Array.from({ length: b.baseY }, (_, y) => line(y));
  const screen = Array.from({ length: x.rows }, (_, y) => line(b.baseY + y));
  return { history, screen };
}

const differing = (a: string[], b: string[]): number => {
  let n = Math.abs(a.length - b.length);
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) n++;
  return n;
};

async function toXterm(data: Buffer, cols: number, rows: number): Promise<XT> {
  const x = new XTerm({ cols, rows, scrollback: 100_000, allowProposedApi: true });
  await new Promise<void>((resolve) => x.write(data, resolve));
  return x;
}

type Check = { check: string; ok: boolean; detail?: string };

async function compare(g: Ghostty, term: Terminal, label: string, extras?: number): Promise<{ checks: Check[]; x: XT; data: Buffer }> {
  const st = term.state();
  const data = viewerData(g, term, extras);
  const x = await toXterm(data, st.cols, st.rows);
  const checks: Check[] = [];
  const g1 = ghosttyRows(term);
  const x1 = xtermRows(x, "active");
  checks.push({ check: "screen rows", ok: differing(g1.screen, x1.screen) === 0, detail: `${differing(g1.screen, x1.screen)} of ${st.rows} differ` });
  checks.push({ check: "alternate screen", ok: st.alternate === (x.buffer.active.type === "alternate"), detail: `ghostty ${st.alternate}` });
  if (st.alternate) {
    const copy = g.decodeSnapshot(term.encodeSnapshot()).term;
    copy.write(Buffer.from("\x1b[?1049l"));
    const behind = ghosttyRows(copy);
    copy.free();
    const xn = xtermRows(x, "normal");
    checks.push({ check: "primary screen behind it", ok: differing(behind.screen, xn.screen) === 0, detail: `${differing(behind.screen, xn.screen)} differ` });
    checks.push({ check: "history behind it", ok: differing(behind.history, xn.history) === 0, detail: `${behind.history.length} rows in ghostty, ${xn.history.length} in xterm` });
  } else {
    checks.push({ check: "history", ok: differing(g1.history, x1.history) === 0, detail: `${g1.history.length} rows in ghostty, ${x1.history.length} in xterm` });
  }
  const b = x.buffer.active;
  checks.push({ check: "cursor", ok: st.cursorX === b.cursorX && st.cursorY === b.cursorY, detail: `ghostty ${st.cursorX},${st.cursorY} xterm ${b.cursorX},${b.cursorY}` });
  const hidden = (x as unknown as { _core: { coreService: { isCursorHidden: boolean } } })._core.coreService.isCursorHidden;
  checks.push({ check: "cursor visible", ok: st.cursorVisible === !hidden, detail: `ghostty ${st.cursorVisible}` });
  const m = x.modes;
  const mouse = term.mode(1003) ? "any" : term.mode(1002) ? "drag" : term.mode(1000) ? "vt200" : term.mode(9) ? "x10" : "none";
  const modePairs: [string, boolean | string, boolean | string][] = [
    ["bracketed paste (2004)", term.mode(2004), m.bracketedPasteMode],
    ["mouse tracking", mouse, m.mouseTrackingMode],
    ["focus events (1004)", term.mode(1004), m.sendFocusMode],
    ["application cursor keys (1)", term.mode(1), m.applicationCursorKeysMode],
    ["application keypad (66)", term.mode(66), m.applicationKeypadMode],
    ["origin (6)", term.mode(6), m.originMode],
    ["wraparound (7)", term.mode(7), m.wraparoundMode],
    ["insert (4)", term.mode(4, true), m.insertMode],
  ];
  for (const [name, gv, xv] of modePairs) checks.push({ check: `mode ${name}`, ok: gv === xv, detail: `ghostty ${gv} xterm ${xv}` });
  console.log(`${label}: ${data.length} bytes of VT for ${st.cols}x${st.rows}, ${st.scrollbackRows} history rows`);
  return { checks, x, data };
}

function report(checks: Check[]): void {
  for (const c of checks) console.log(`  ${c.ok ? "same" : "DIFFERS"}  ${c.check}${c.detail ? ` (${c.detail})` : ""}`);
}

// Which state the VT output carries, by the sequences in it.
function carried(data: Buffer): string[] {
  const s = data.toString("latin1");
  const seen: [string, RegExp][] = [
    ["palette (OSC 4)", /\x1b\]4;/],
    ["working directory (OSC 7)", /\x1b\]7;/],
    ["hyperlink (OSC 8)", /\x1b\]8;/],
    ["title (OSC 0/2)", /\x1b\][02];/],
    ["default colours (OSC 10/11/12)", /\x1b\]1[012];/],
    ["tab stops (HTS)", /\x1bH/],
    ["scrolling region (DECSTBM)", /\x1b\[\d+;\d+r/],
    ["Kitty keyboard flags (CSI = u / CSI > u)", /\x1b\[[=>]\d*(;\d+)?u/],
    ["modifyOtherKeys (CSI > 4 ; n m)", /\x1b\[>4;\d+m/],
    ["character sets (ESC ) 0)", /\x1b[()*+]0/],
    ["SGR mouse encoding (1006)", /\x1b\[\?1006h/],
    ["cursor shape (DECSCUSR)", /\x1b\[\d? q/],
    ["protection (DECSCA)", /\x1b\[\d"q/],
    ["alternate screen (1049/1047/47)", /\x1b\[\?(1049|1047|47)h/],
    ["synchronized output (2026)", /\x1b\[\?2026h/],
    ["grapheme clusters (2027)", /\x1b\[\?2027h/],
  ];
  return seen.map(([name, re]) => `${re.test(s) ? "yes" : "no "} ${name}`);
  // The synthetic case sets every one of these but the palette (left out on purpose), the default colours and
  // synchronized output, so a "no" for the others means the formatter drops it.
}

async function synthetic(): Promise<void> {
  const g = new Ghostty(mod);
  const term = g.newTerminal(100, 30);
  term.setSize("SCROLLBACK_MAX_BYTES", Infinity);
  term.setSize("SCROLLBACK_MAX_LINES", 5000);
  const lines = Array.from({ length: 300 }, (_, i) => `\x1b[3${i % 8}mhistory ${i}\x1b[0m`).join("\r\n");
  const styled =
    "\x1b[1;31mR\x1b[0m \x1b[38;5;208;48;5;19mP\x1b[0m \x1b[38;2;10;20;30mT\x1b[0m \x1b[3mI\x1b[0m \x1b[4mU\x1b[0m " +
    "\x1b[9mS\x1b[0m \x1b[7mV\x1b[0m 日本 é \u{1F642} \u{1F468}‍\u{1F469}‍\u{1F467} " +
    "\x1b]8;;https://example.invalid/\x1b\\link\x1b]8;;\x1b\\ end";
  const state =
    "\x1b]2;a title\x1b\\\x1b]7;file://host/tmp\x1b\\\x1b[?2004h\x1b[?1002h\x1b[?1006h\x1b[?1004h\x1b[?1h\x1b=" +
    "\x1b[>1u\x1b[>4;2m\x1b[5 q\x1b[3g\x1b[1;5H\x1bH\x1b[1;13H\x1bH\x1b[5;25r\x1b[?25l\x1b)0\x1b[?2027h";
  term.write(Buffer.from(`${lines}\r\n${styled}\r\n${state}\x1b[20;7Hcursor here\x1b[1"q`));
  const primary = await compare(g, term, "synthetic, primary screen");
  report(primary.checks);
  // Hand-written expectations for styled cells on the row that holds them.
  const x = primary.x;
  const rowY = Array.from({ length: x.buffer.active.length }, (_, y) => y).find((y) => x.buffer.active.getLine(y)?.translateToString(true).startsWith("R P T"));
  const cells = rowY === undefined ? null : x.buffer.active.getLine(rowY)!;
  const cell = (col: number) => cells!.getCell(col)!;
  const styleChecks: Check[] = cells
    ? [
        { check: "bold red", ok: cell(0).isBold() !== 0 && cell(0).isFgPalette() && cell(0).getFgColor() === 1 },
        { check: "256-colour fg and bg", ok: cell(2).getFgColor() === 208 && cell(2).getBgColor() === 19 },
        { check: "truecolour fg", ok: cell(4).isFgRGB() && cell(4).getFgColor() === ((10 << 16) | (20 << 8) | 30) },
        { check: "italic", ok: cell(6).isItalic() !== 0 },
        { check: "underline", ok: cell(8).isUnderline() !== 0 },
        { check: "strikethrough", ok: cell(10).isStrikethrough() !== 0 },
        { check: "inverse", ok: cell(12).isInverse() !== 0 },
        { check: "wide character", ok: cell(14).getWidth() === 2 && cell(14).getChars() === "日" },
        { check: "combining mark", ok: cell(19).getChars() === "é" },
      ]
    : [{ check: "styled row found", ok: false }];
  report(styleChecks);
  // What xterm holds afterwards, read from its internals (no public API for these).
  const core = (x as unknown as { _core: Record<string, any> })._core;
  // String offsets and columns part at the wide characters, so the link's first column is found by its cells.
  const linkCol = Array.from({ length: cells!.length }, (_, c) => c).find((c) =>
    [0, 1, 2, 3].every((i) => cells!.getCell(c + i)?.getChars() === "link"[i]),
  );
  const linkCell = cells!.getCell(linkCol ?? 0) as unknown as { extended?: { urlId?: number } };
  report([
    { check: "xterm: scrolling region 5;25", ok: core.buffer.scrollTop === 4 && core.buffer.scrollBottom === 24 },
    { check: "xterm: tab stops at 5 and 13 only", ok: Object.keys(core.buffer.tabs).join(",") === "4,12" },
    { check: "xterm: SGR mouse encoding (1006)", ok: core.coreMouseService.activeEncoding === "SGR" },
    { check: "xterm: G1 is the line-drawing set", ok: Boolean(core._charsetService._charsets[1]?.["q"]) },
    { check: "xterm: the hyperlink on its cells", ok: (linkCell.extended?.urlId ?? 0) > 0 },
    { check: "xterm: protected attribute for new text", ok: core._inputHandler._curAttrData.isProtected() !== 0 },
  ]);
  console.log("  carried in the VT output:");
  for (const line of carried(primary.data)) console.log(`    ${line}`);
  const withPalette = term.format({ emit: "vt", extras: EXTRAS_ALL, trim: false }).length;
  console.log(`  the palette extra alone adds ${withPalette - primary.data.length} bytes (all 256 entries)`);

  term.write(Buffer.from("\x1b[?1049h\x1b[H\x1b[2Jfull-screen program\r\n\x1b[1;32mline two\x1b[0m\x1b[10;10H"));
  const alt = await compare(g, term, "synthetic, alternate screen up");
  report(alt.checks);
  console.log("  carried in the VT output:");
  for (const line of carried(alt.data)) console.log(`    ${line}`);
  term.free();
}

async function rex(): Promise<void> {
  const { attach, control, formatText, killSessions, leftover, newSession, openStream, quiet, sleep, type } = await import("./rex.ts");
  const c = await control();
  try {
    const s = newSession("viewer");
    await attach(c, s);
    await sleep(500);
    type(s, "seq 1 60");
    await sleep(300);
    type(s, "vi -u NONE -N -n");
    await sleep(800);
    type(s, "ihello from vi 日本", false);
    type(s, "\x1b", false);
    const watch = await openStream(c, s);
    await watch.snapshot;
    await quiet(watch, 1000);
    watch.close();
    const stream = await openStream(c, s);
    const { bytes } = await stream.snapshot;
    stream.close();
    const g = new Ghostty(mod);
    const term = g.decodeSnapshot(bytes).term;
    const result = await compare(g, term, "rex vi snapshot");
    report(result.checks);
    const rexRows = (await formatText(c, s)).split("\n").map((l) => l.trimEnd());
    const xs = xtermRows(result.x, "active").screen;
    while (rexRows.length < xs.length) rexRows.push("");
    console.log(`  xterm screen against Rex's own text: ${differing(rexRows.slice(0, xs.length), xs)} rows differ`);
    term.free();
  } finally {
    killSessions();
    c.close();
    console.log("oriel-test-18 sessions left:", JSON.stringify(leftover()));
  }
}

// Reflow: the same wrapped lines in libghostty and in xterm, resized narrower and wider.
async function reflow(): Promise<void> {
  const g = new Ghostty(mod);
  const term = g.newTerminal(40, 10);
  term.setSize("SCROLLBACK_MAX_BYTES", Infinity);
  const x = new XTerm({ cols: 40, rows: 10, scrollback: 1000, allowProposedApi: true });
  const text = Buffer.from(
    Array.from({ length: 12 }, (_, i) => `${i}: ${"word ".repeat(3 + (i % 5) * 4)}日本語`).join("\r\n") + "\r\n$ ",
  );
  term.write(text);
  await new Promise<void>((resolve) => x.write(text, resolve));
  for (const [cols, rows] of [
    [25, 10],
    [60, 12],
    [33, 8],
  ] as const) {
    term.resize(cols, rows);
    x.resize(cols, rows);
    await new Promise<void>((resolve) => x.write("", resolve));
    const gr = ghosttyRows(term);
    const xr = xtermRows(x, "active");
    const st = term.state();
    console.log(
      `reflow to ${cols}x${rows}: screen ${differing(gr.screen, xr.screen)} rows differ, history ${gr.history.length} vs ${xr.history.length} rows (${differing(gr.history, xr.history)} differ), cursor ghostty ${st.cursorX},${st.cursorY} xterm ${x.buffer.active.cursorX},${x.buffer.active.cursorY}`,
    );
  }
  term.free();
}

// Soft-wrapped lines through the formatter, written out with and without UNWRAP: does xterm get the wrap marks
// that let it reflow on a resize the way libghostty does? Checked against an xterm fed the raw bytes.
async function wrapped(): Promise<void> {
  const text = Buffer.from(
    Array.from({ length: 30 }, (_, i) => `${i}: ${"word ".repeat(2 + (i % 7) * 6)}end`).join("\r\n") + "\r\n$ ",
  );
  const flags = (x: XT): string =>
    Array.from({ length: x.buffer.active.length }, (_, y) => (x.buffer.active.getLine(y)?.isWrapped ? "1" : "0")).join("");
  for (const unwrap of [false, true]) {
    const g = new Ghostty(mod);
    const term = g.newTerminal(40, 10);
    term.setSize("SCROLLBACK_MAX_BYTES", Infinity);
    term.write(text);
    const raw = new XTerm({ cols: 40, rows: 10, scrollback: 1000, allowProposedApi: true });
    await new Promise<void>((resolve) => raw.write(text, resolve));
    const data = term.format({ emit: "vt", extras: EXTRAS_ALL & ~PALETTE, trim: false, unwrap });
    const x = await toXterm(data, 40, 10);
    const at = (label: string): void => {
      const gr = ghosttyRows(term);
      const xr = xtermRows(x, "active");
      const st = term.state();
      console.log(
        `wrapped, unwrap ${unwrap}, ${label}: screen ${differing(gr.screen, xr.screen)} rows differ, history ${gr.history.length} vs ${xr.history.length} rows (${differing(gr.history, xr.history)} differ), cursor ghostty ${st.cursorX},${st.cursorY} xterm ${x.buffer.active.cursorX},${x.buffer.active.cursorY}, wrap marks ${flags(x) === flags(raw) ? "same as" : "DIFFER from"} an xterm fed the raw bytes`,
      );
    };
    at("40x10");
    for (const [cols, rows] of [
      [25, 10],
      [60, 12],
    ] as const) {
      term.resize(cols, rows);
      x.resize(cols, rows);
      raw.resize(cols, rows);
      await new Promise<void>((resolve) => x.write("", resolve));
      at(`resized to ${cols}x${rows}`);
    }
    term.free();
  }
}

for (const name of cases) {
  if (name === "synthetic") await synthetic();
  else if (name === "rex") await rex();
  else if (name === "reflow") await reflow();
  else if (name === "wrapped") await wrapped();
}
