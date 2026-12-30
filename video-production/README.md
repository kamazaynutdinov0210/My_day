# My Day product video

Everything needed to make the My Day product film again. The video itself, the sound, the recordings and the voice model are not in Git, because they are large. They are made on your computer by the steps below.

| Folder | What is inside |
|---|---|
| `v2/` | The current film: script, voice, recorder, timeline, film page, sound, subtitles, thumbnail and renderer |
| `subtitles/` | `my-day-film.srt` and `my-day-film.vtt` |
| `thumbnails/` | The YouTube thumbnail |
| `documentation/` | Critique, sources and licences, checks, texts for YouTube |
| `scripts/`, `compositions/`, `PROMPT.md` | The first preview (`renders/my-day-preview.mp4`), kept as it was, and the tools both versions share |
| `renders/`, `audio/`, `recordings/`, `models/`, `node_modules/` | Made on your computer, ignored by Git |

## Make the film again

You need Node.js, Google Chrome, FFmpeg, the voice model (see `documentation/SOURCES.md`) and a built copy of My Day that uses the desktop (SQLite) database.

1. `npm ci --ignore-scripts` in this folder installs the voice program.
2. `node v2/voice.mjs` speaks `v2/narration.json` and measures every sentence. About 95 seconds.
3. `node scripts/serve.mjs <built copy of My Day>` starts the app with a new, empty database and made-up data. Leave it running.
4. `node v2/record.mjs` records the app. Start step 3 again before you repeat this step: the film begins with an unfinished task.
5. `node v2/sound.mjs` makes the music and the effects and mixes them with the voice.
6. `node v2/captions.mjs` writes the subtitles.
7. `node v2/thumbnail.mjs` draws the thumbnail.
8. `node v2/render.mjs preview` makes a small video. `node v2/render.mjs final` makes the Full HD video in `renders/v2/my-day-film-final.mp4`.

`node v2/render.mjs still 12.5 40` draws single pictures at those seconds.

`node v2/voice.mjs --pauses` keeps the spoken sounds and only applies new pauses (`lead` and `tail`) from `v2/narration.json`.

`node v2/check-motion.mjs` measures how straight and even the zooms are. About one minute.

To change a camera move, a text on the picture or a sound, edit `v2/timeline.mjs`. All times follow the spoken sentences.
