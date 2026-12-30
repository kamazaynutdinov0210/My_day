// Writes STORYBOARD.md from narration.json, the measured voice times and the pictures planned below.
import { readFileSync, writeFileSync } from "node:fs";
const script = JSON.parse(readFileSync(new URL("./narration.json", import.meta.url), "utf8"));
const times = JSON.parse(readFileSync(new URL(`../audio/${script.voice}/times.json`, import.meta.url), "utf8"));
const picture = {
  hook: ["Black background. Three simple cards, tasks, calendar and habits, slide together and become the My Day page.", "Drawn; ends on the real screen"],
  problem: ["The My Day sign and the words \"No online account\". Small line: \"A local account on your computer\".", "Drawn"],
  how: ["One simple picture: screens, small server and database file, all inside the outline of one computer.", "Drawn"],
  day: ["Real day page. Slow zoom to the arc, then down to tasks, schedule and habits. One task is ticked and the count changes.", "Recorded"],
  focus: ["Real focus page. Start, then hold the button. Label: \"Wait cut from the recording\".", "Recorded"],
  sentence: ["Real assistant. The sentence is typed, the event card appears, Add to calendar is pressed, the calendar shows the meeting.", "Recorded"],
  look: ["The same day page changes from black to cream.", "Recorded"],
  limits: ["The event card with \"Nothing is saved until you confirm\" marked, then two short lines of text.", "Recorded, then drawn"],
  hood: ["Four names in a row. A line shows: your yes, the server checks, the database saves.", "Drawn"],
  results: ["\"814 tests passed, 2 skipped, December 31, 2026\". Below: \"Not tested: real phones\".", "Drawn"],
  closing: ["The My Day sign and github.com/kamazaynutdinov0210/My_day.", "Drawn"],
};
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const rows = script.scenes.map((scene, i) => {
  const mine = times.filter((t) => t.scene === scene.id);
  const [show, kind] = picture[scene.id];
  return `### ${i + 1}. ${clock(mine[0].start)} to ${clock(mine.at(-1).end)}\n\n**Voice:** ${scene.lines.join(" ")}\n\n**Picture:** ${show}\n\n**Kind:** ${kind}\n`;
});
writeFileSync(new URL("./STORYBOARD.md", import.meta.url), `# Script and storyboard\n\nLength: ${clock(times.at(-1).end + 1)}. Voice: Kokoro \`${script.voice}\`, a stock voice. No music.\nOn every recorded scene: "Example data". On the first one also: "Recorded in a browser, clock set to 1:40 PM".\n\n${rows.join("\n")}`);
