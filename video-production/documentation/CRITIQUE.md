# Why the first preview was weak

Measured on `renders/my-day-preview.mp4`, 129.5 seconds long.

| What | Finding |
|---|---|
| Movement | The picture stood still for 85 of 129 seconds, in 38 separate moments. |
| Opening | Six seconds of plain cards. The product appeared after 10 seconds. |
| Sound | Voice only. 50 seconds of silence between sentences, no music, no effects. |
| Rhythm | Every scene had the same shape: a window in the middle, a line of text below. |
| Text | The whole narration was printed on the picture, so people read instead of watching. |
| Story | Features stood next to each other. Two limits were read out like a list in the middle. |
| Close-ups | The app stayed small. A lot of the picture was empty. |
| Voice | Each sentence was spoken alone, so the melody started again every time. |

# What the new film does

- It starts on the whole home page, then moves to one task: it is ticked and the number of the day changes.
- The real panels of the page fly apart for the problem, and come back together for the answer.
- The camera moves only to what the voice talks about. It never tilts: every zoom goes straight towards one point and ends on a whole panel. `v2/check-motion.mjs` measures this.
- Pages change only while the whole app is in view, so nothing jumps.
- The pointer is drawn from the recorded path, so it moves evenly.
- Only short phrases stand on the picture. The full text is in the subtitle files.
- Music grows with the story and steps back while the voice speaks. Effects belong to real actions.
