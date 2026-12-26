# Contributing to Agent Replay

Try the [interactive demo](https://guoxiaoming.com/agent-replay/) or start the viewer with `npm start`. Node.js 22+ and Git are required. Please keep the shipped CLI and local viewer free of runtime dependencies.

## Where to start

- **Translation**. Edit `public/locales.js`. The English source string is the key. Add a language to `languages` and supply a translation for every key. Check the layout at a 320 px viewport as well as a laptop width. Keep command output, paths and source code unchanged.
- **Agent support**. Add a synthetic start, finish and usage event to `test/replay.test.mjs` before extending the decoder in `lib/record.mjs`. Include an interrupted run. Keep unreported values distinct from zero.
- **Test runners**. Include successful, failed and empty results. Show how the same command appears inside a shell wrapper. Count individual tests separately from suites.
- **Player**. Exercise the timeline with the keyboard and a pointer. Check the current step, event selection and details after a filter change. Include before and after screenshots with synthetic data for visual changes.

## Run checks

```sh
npm test
node --check public/app.js
```

The optional browser suite uses Playwright Core with an installed Chrome. Set `CHROME_PATH` to your Chrome executable if it differs from `/usr/bin/google-chrome`.

```sh
npm install --no-save --ignore-scripts playwright-core@1.56.1
node test/browser.mjs
```

The public demo build also needs `zip`. Use a fresh output directory. Its input is the synthetic checkout example only.

```sh
node scripts/build-demo.mjs
python3 -m http.server 4322 --bind 127.0.0.1 --directory _site
# In a second terminal
DEMO_URL=http://127.0.0.1:4322/ node test/browser.mjs
```

## Pull requests

Start with the behavior that needs to change. Include minimal reproduction steps and the checks you ran. Use fabricated fixtures. Never attach real recordings, credential files, complete prompts, local paths or private code. Do not include generated site output or change another contributor's work outside the scope of the fix.

For a security problem, follow [SECURITY.md](SECURITY.md).
