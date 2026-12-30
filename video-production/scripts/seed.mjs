// Fills an empty My Day server with made-up demo data. Usage: node seed.mjs <folder for demo-account.json> [api url]
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";

const [folder, base = "http://127.0.0.1:3001"] = process.argv.slice(2);
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(base)) throw new Error("Demo data goes to this computer only.");
const user = { email: "alex@example.com", password: randomBytes(12).toString("hex"), name: "Alex", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
let cookie = "";
let csrf = "";
async function call(method, url, body) {
  const res = await fetch(`${base}/api${url}`, { method, headers: { "content-type": "application/json", cookie, "x-csrf-token": csrf }, body: body && JSON.stringify(body) });
  const set = res.headers.getSetCookie();
  if (set.length) {
    cookie = set.map((c) => c.split(";")[0]).join("; ");
    csrf = decodeURIComponent(cookie.match(/my_day_csrf=([^;]+)/)?.[1] ?? "");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${url} ${res.status} ${JSON.stringify(json)}`);
  return json?.data;
}
const at = (days, hour, minute = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, minute, 0, 0); return d.toISOString(); };
const date = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

await call("POST", "/auth/register", user);
await call("POST", "/auth/login", { email: user.email, password: user.password });
const website = await call("POST", "/projects", { name: "Website", priority: "HIGH", deadline: at(12, 18) });
const kitchen = await call("POST", "/projects", { name: "Kitchen renovation", priority: "MEDIUM", deadline: at(30, 18) });
const tasks = [
  ["Send the invoice", "HIGH", 0], ["Finish the landing page draft", "HIGH", 0, website.id], ["Book the dentist", "MEDIUM", 0],
  ["Reply to the tile supplier", "MEDIUM", 0, kitchen.id], ["Buy groceries for the weekend", "LOW", 1], ["Choose the photos", "MEDIUM", 3, website.id],
  ["Measure the kitchen wall", "LOW", 4, kitchen.id], ["Write the About page", "MEDIUM", 5, website.id],
];
const ids = [];
for (const [title, priority, days, projectId] of tasks) ids.push((await call("POST", "/tasks", { title, priority, dueDate: at(days, 18), projectId })).id);
await call("POST", `/tasks/${ids[2]}/complete`);
for (const [title, days, from, to, category] of [["Team stand-up", 0, 10, 10.25, "MEETING"], ["Client workshop", 0, 14, 16, "MEETING"], ["Gym", 0, 19, 20, "PERSONAL"], ["Lunch with Sam", 1, 13, 14, "PERSONAL"]])
  await call("POST", "/calendar/events", { title, startAt: at(days, Math.floor(from), (from % 1) * 60), endAt: at(days, Math.floor(to), (to % 1) * 60), timezone: user.timezone, category });
for (const [name, icon, streak] of [["Drink water", "water", 12], ["Read 20 pages", "book", 8], ["Sleep before 11", "moon", 5]]) {
  const habit = await call("POST", "/habits", { name, icon, startDate: date(-20) });
  for (let i = 1; i <= streak; i++) await call("PUT", `/habits/${habit.id}/logs/${date(-i)}`, { status: "COMPLETED" });
}
await call("POST", "/notes", { title: "Workshop ideas", content: "Start with the problem.\nShow the new page.\nAsk for one decision." });
await call("POST", "/reminders", { title: "Call the electrician", remindAt: at(1, 11) });
writeFileSync(path.join(folder, "demo-account.json"), JSON.stringify(user));
console.log("demo data ready");
