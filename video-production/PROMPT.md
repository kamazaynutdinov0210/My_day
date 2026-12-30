# My Day demo video: production prompt

Make a polished demo video of the real My Day app and add it to the repository README.
It must be a genuine demonstration, not a generic advert.

## 0. Project details

| | |
|---|---|
| Project name | My Day |
| Project folder | this repository; everything for the video is in `video-production/` |
| GitHub repository | https://github.com/kamazaynutdinov0210/My_day |
| Live demo | none |
| One-line pitch | A calm day planner for Windows that works offline and keeps your data on your own computer |
| Main workflow | Open the day, tick a task, focus on it, plan a meeting with one sentence, see it in the calendar |
| Best "wow" moment | Type "Add a meeting tomorrow at 10: project review". My Day prepares the event without internet or an AI key, and saves it only after you confirm |
| Viewers | People who want a simple private planner; then developers who open the repository |
| Length | 3:00 maximum, 2:00 planned |
| Vertical Short | open: owner decides |
| Deadline | none given |
| Reference video | none |
| Voice | open: owner decides (licensed stock voice or own recording) |
| Colours | The app's own: background `#0B0A08` and `#F5E9CF`, accent `#FFCB33`, text `#F8F4E9` and `#33291D`, warning `#F4A460`. No green and no pure white |
| Font | Inter, as in the app |
| Computer | Windows 11, Intel i5-12500H, 16 GB RAM, RTX 3050 Laptop |
| Do not show | Real accounts, e-mail addresses, the Windows desktop, `.env`, other programs, folder paths |

## 1. Rules

- Show only features that work today. Do not invent screens, numbers, integrations or guarantees.
- Every number on screen or in the voice comes from a file or a test run that can be named.
- Say what is simulated, recorded, planned or not tested. If a feature fails, report it and leave it out.
- Demo data only (`scripts/seed.mjs`). Never show keys, passwords or private windows.
- Licensed stock voice, music, fonts and images only. Never clone a voice.
- Do not change application code. Do not remove anything from the README.
- Do not commit, push, deploy or upload. Give the owner the commands.
- Ask before downloading or installing. State source, size and licence.

### Claims that need care in My Day

- **No release is published.** The video must not say "download now".
- **Without a key the assistant follows fixed rules.** Call it "understands simple sentences", not "AI".
- **Rust is not used by the app yet.** Leave it out, or call it "in progress".
- **There is no phone app**, and integrations are switched off in the Windows app.
- **Reminders arrive only while the app is open.**
- The recording shows the same screens in a browser. Say so if the Windows window itself is not recorded.
- My Day is free to use, but **not open source**.

## 2. Inspect, then stop

Read the repository, run the product, complete the main workflow, check tools, disk and memory.
**Stop 1:** show the feature list, tools, story outline and problems. Wait for a yes.

## 3. Story (2:00)

| Part | Time | Content |
|---|---|---|
| Hook | 0:00-0:12 | Tasks, calendar and habits in different places; then My Day |
| Problem | 0:12-0:18 | Many planners need an account and internet |
| How it works | 0:18-0:30 | One diagram: app, local server, one file on your computer |
| Live demo | 0:30-1:24 | The main workflow, then the one-sentence meeting |
| Safety and limits | 1:24-1:36 | Nothing is saved before you confirm; reminders need the app open |
| Under the hood | 1:36-1:48 | The stack; the server checks a confirmed proposal again |
| Results | 1:48-1:56 | Measured tests, with the date and what was not tested |
| Closing | 1:56-2:00 | Name, repository link |

Write the whole script first: about 140 words a minute, short sentences, plain words, no advertising phrases.
If the voice is too long, cut content. Never speed it up by more than 5%.
**Stop 2:** show script and storyboard. Wait for a yes.

## 4. Produce

- Record the real app in high resolution, in a clean browser, with a script that can repeat it. Label shortened waits.
- Voice in sections with natural pauses. Quiet music. -14 LUFS, true peak below -1 dBFS.
- Captions: at most two lines, timed to the words, names corrected by hand. Export SRT and VTT.
- 1920 x 1080, 30 fps, H.264, AAC, yuv420p. A Short is 1080 x 1920.
- Smooth camera moves, clear highlights, readable app text. No random transitions, particles or stock footage.
- Thumbnail 1280 x 720, one idea, few words, a real screen, under 2 MB.

## 5. Preview, then render

Low-resolution preview, look at stills of every scene. **Stop 3:** show it. Wait for a yes.
Then render the final video, with parallel workers limited by free memory.

## 6. Check the final file

Length, size, frame rate, codecs, equal picture and sound length, voice matches captions, no black, frozen or
damaged frames (one frame per second of the whole video), loudness and peak, no long silence, captions do not
overlap, names are right, nothing private is visible, every claim is true. Report each as passed, failed or not run.

## 7. Files and README

`README.md`, `scripts/`, `subtitles/`, `compositions/`, `thumbnails/`, `documentation/`, `renders/` (git-ignored).
Add a "Product demo" section near the top of the main README: thumbnail linking to `YOUTUBE_VIDEO_URL`, length,
format, subtitle links, what is shown and what is not. Keep the placeholder until the owner sends the link.

## 8. Deliver

Video, Short if chosen, thumbnail, check results, YouTube title, description and chapters, changed files, and exact
git commands. After the owner sends the link: check that the video is public, put it in the README, give commands again.
