# fc2: the phone game

Loaded when working in `fc2/`; the root `CLAUDE.md` still applies.

- fc2 screens: `fc2/index.html?debug` lists scenes; `?debug=trial-listen` (etc.) opens a ready-made state in seconds, that NEVER SAVES (scenes replace the whole game; a `?debug` page that saved once wiped a player's progress, see docs/architecture.md). Tests load `?debug&persist` to exercise saving. Never send the owner to a `?debug` URL for real play.
  Scenes live in `fc2/debug.js`; `test/fc2_ui_test.js` renders every one in jsdom. A new fc2 screen gets a scene (with an `expect` selector) instead of a hand-built test setup or a phone check.
- A new script in `fc2/` must be added to `fc2/index.html`; `test/fc2_pages_test.js` (default suite, <1 s) fails if a tag is missing, duplicated or dangling, or if a `window.FC2*` global is used but never defined. A phone can cache a stale `index.html` next to a fresh `app.js`, so keep `app.js` tolerant of a missing optional module.
- fc2 game flow lives in `fc2/controller.js` (`FC2Core`); `app.js` is the view. New gameplay goes in the core with a `tools/fc2_sim.js`
  command and a `test/fc2_sim_test.js` case (speech, sound, visuals: stubs only). See `docs/architecture.md` section 4.
