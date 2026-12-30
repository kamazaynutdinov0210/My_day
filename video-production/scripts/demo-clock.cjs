// Loaded into the demo server only: moves its clock by the milliseconds in recordings/clock.txt, so that
// the server and the recorded browser agree on the time of day.
const fs = require("node:fs");
const file = require("node:path").join(__dirname, "../recordings/clock.txt");
const Real = Date;
let shift = 0;
const read = () => { try { shift = Number(fs.readFileSync(file, "utf8")) || 0; } catch { shift = 0; } };
read();
setInterval(read, 100).unref();
globalThis.Date = class Date extends Real {
  constructor(...args) { if (args.length) super(...args); else super(Real.now() + shift); }
  static now() { return Real.now() + shift; }
};
