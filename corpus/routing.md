# Routing profile: Oriel

Read by the `orchestrate` skill at the start of a work request.

## Skill choices

| Purpose | Skill |
|---|---|
| Implement | `plan-split-dispatch` |
| Capture | `corpus-flow` |
| Query knowledge | `corpus-flow` §5 |
| Settle a design before briefs | `grill-me`, one question at a time |
| Design / UI | Rex for Mac's layout ([wiki/decisions.md](wiki/decisions.md)); `base-ui` for components, `impeccable` only for polish |
| Server code | `code-structure`, `house-style` |
| Browser checks | `ui-test-plans` once the page exists |
| Review | inline (no project reviewer yet) |
| Pre-PR | none (work lands on main) |

## Intent table

| The user says | Route to |
|---|---|
| "add a todo", "note this for later" | `corpus-flow` §1 |
| "write the briefs", "promote X" | `corpus-flow` §2 |
| "let's build brief NN" | `corpus-flow` §3, then `plan-split-dispatch` |
| "what does the wiki say about X" | `corpus-flow` §5 |
| "grill me", "stress-test this design" | `grill-me` |
| "how does Rex do X" | [wiki/rex-api.md](wiki/rex-api.md), then Rex's own `/llms.txt` |

## READ / SKIP / SKILLS

| Always READ | Always SKIP | Load SKILL |
|---|---|---|
| [index.md](index.md) | `node_modules/`, `dist/` | `corpus-flow` for any capture or completion |
| [wiki/status.md](wiki/status.md) | `vendor/`, `web/vendor/` (vendored, never edited) | `plan-split-dispatch` for 3 or more independent chunks |
| [wiki/decisions.md](wiki/decisions.md) | the `upstream-reference` tag unless a brief names a file | `base-ui` for any page component |
| [wiki/glossary.md](wiki/glossary.md) | `briefs/` and `todos/` wholesale | `code-structure` for any server route |
| [wiki/rex-api.md](wiki/rex-api.md) before touching the Rex client | | `grill-me` before a new subsystem |

## Knowledge routing

| Question shape | Layer | Why |
|---|---|---|
| "Why is it built this way?" | `wiki/` | The corpus is the why. |
| "What does Rex send or accept?" | [wiki/rex-api.md](wiki/rex-api.md), then `/llms.txt` | Rex's document is the source of truth. |
| "How did upstream solve X?" | [wiki/upstream.md](wiki/upstream.md) points to the doc or Zig file | Upstream is reference, not a spec. |
| "Where does feature Y live?" | `grep` | Structural. Never ask the wiki. |
| "Did I get every usage?" | `grep -rnw` | Completeness needs exhaustive search. |
| "Does it do what the brief says?" | the tests | Behaviour is verified, not remembered. |

**Code graph:** not installed. The rewrite passed a few thousand lines on 2026-12-06 (5,794 lines of
TypeScript, tests included), the point this page set for revisiting it.
