# History rewrite, 2026-12-05

The repository's history was rewritten on 2026-12-05, at the owner's decision, to take private details out of
every commit: a machine name, the names of private repositories and tools, other services' Tailscale Serve
ports, a deployment command, details of where signing and upload keys are kept, and a screenshot whose
address bar had been blurred. The text was replaced with neutral wording; code and tests were not changed.
Nobody else had forked or vendored the repository.

What that means:

- **Every commit ID changed.** IDs quoted in older notes, issues or other repositories no longer resolve here.
- **The tags were moved** to the rewritten commits; each tag's name and message are as before:

| Tag | Commit before | Commit now |
|---|---|---|
| `v0.1.1` | `1846885b36798ec71efaafaa9f94493f5ea66822` | `0bee1e15703f277e0c37608039d37abd0f735cad` |
| `v0.2.0` | `010e057157c5cb3cdc7cb465231436d90d96ded9` | `2c7eceb160631d9e54fc9fbdef9e4f6a0075e475` |
| `v0.3.0` | `38f4a3fbb31c478c08fac3347828e03a8df690a7` | `c72835cbefd7081e40de664ab882880d39498659` |
| `v0.3.1` | `4fbe92856bc983addc000679cbb903dce72a178a` | `996ebfd8a41057eff3db459d39a77bf6c6872a3c` |
| `v0.4.0` | `c4f752062a45b4a0dba5ff30265418d5b6b81885` | `6c9b5e2f9bee66161227ab27eebde2a49537fdbf` |
| `v0.4.1` | `9dddd5889481af610f0ded3213cd3c75cb4482bc` | `6d6d59a9753ab0475019ac0d20a0111b629d214f` |
| `v0.5.0` | `915b82ba01fd47c16c5c83ad7a9ea6dfba0377d6` | `3ba663626d1a651a7cb9a8957589f30c7c669579` |

- **Release archives were not rebuilt.** Their signatures, checksums and the packages built from them
  (Homebrew, AUR, winget) are unchanged. Their binaries still report the commit they were built from (the
  "before" column), and so does each release's `BUILDINFO`. That commit's source differs from the tag's only
  in the replaced documentation text, so a rebuild from the tag gives the same program with a different
  commit string. `BUILDINFO` files no longer name the path of the Zig used.
- **Clones made before the rewrite** must be replaced, or reset: `git fetch --force --tags origin` and then
  `git reset --hard origin/main` on a clean `main`.

To keep private details out from now on, `tools/private-terms-check.sh` checks each commit's added lines
and message against the maintainer's private-term list, which is kept outside the repository.
