# Brief 01's spike scripts

Throwaway scripts that measured whether a container can use Rex's socket and how the format redraw races the
stream. Results: `corpus/wiki/spike-rex-from-a-container.md`.

## Re-running

Install the two packages in a scratch folder outside the repo (`npm install ws@8 @xterm/headless@6.0.0`), then
run each script in a stock Node container as your own uid, with Rex's socket folder and the packages mounted:

```sh
docker run --rm --user "$(id -u):$(id -g)" \
  -v "$XDG_RUNTIME_DIR/rex:/rex" \
  -v "$PWD:/work/spike:ro" -v "<scratch>/node_modules:/work/node_modules:ro" \
  node:24-slim node /work/spike/probe.mjs
```

- `probe.mjs`: fetches `/llms.txt` and opens the control connection.
- `stream.mjs <session label> <runs> lines|fidelity`: per run, opens a stream, ends the snapshot at the first
  nonce-marked resize, takes the format redraw, and counts duplicated and lost numbered lines (`lines`), or
  compares a headless xterm with Rex's text format (`fidelity`). The first run also tries a second stream.

Make the sessions with `rex new oriel-test-<name> -- <command>` (numbered lines:
`bash -c 'i=0; while :; do i=$((i+1)); printf "line-%06d\n" $i; sleep 0.005; done'`) and remove them with
`rex kill oriel-test-<name>` afterwards.
