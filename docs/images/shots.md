# README images

How each image was made, so the next refresh is a re-run. Re-take an image when the screen it shows changes.

| File | Shows | How to reach that state | Viewport | Data | Taken |
|---|---|---|---|---|---|
| hero.webp | The garden session in dark mode, with four sessions and their characters | demo sessions below, theme Dark, open garden | 1440×640 @2x | made-up project | 2026-12-25 |
| message-box.webp | The tests session in light mode, with a command typed in the message box | same, theme Light, open tests, type `node --test` in the box | 1440×640 @2x | same | 2026-12-25 |

## Demo sessions

Never use your own Rex for these. Take a separate one with its own home:

1. Set `HOME` and `XDG_RUNTIME_DIR` to folders in a scratch place (the second with mode 0700), and `REX_SOCKET`, `ORIEL_SECRET_FILE` under them. Put a neutral prompt in the scratch `.bashrc` and `.bash_profile`, so no machine or account name shows.
2. Make a small folder called `garden` with a made-up script, a test file and a README.
3. `rex new garden --cwd <folder>` starts that Rex server and the first session. Make `tests`, `docs` and `watering` the same way.
4. Run something in each with `rex send -s <label> '...'`. A program reports its status with OSC 7501, so this marks a session as working: `printf '\033]7501;state=working:app=demo\033\\'`. The other states are `idle`, `blocked`, `done` and `error`.
5. `npm run dev`, then sign in with `npm run link -- --dev`.

## Capture

Playwright with Chromium and `--disable-3d-apis`. xterm.js draws with WebGL when it can, and a headless screenshot leaves that canvas blank; without WebGL it uses its DOM renderer. Then `ffmpeg -i shot.png -c:v libwebp -quality 82 shot.webp`. The characters walk, so take another shot if two of them overlap.
