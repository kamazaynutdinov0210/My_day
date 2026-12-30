"use client";

import { usePathname } from "next/navigation";
import { memo, useEffect, useLayoutEffect, type CSSProperties } from "react";
import { startMotion } from "@/lib/motion";
import { aimSun, followScroll, lightPanes } from "@/lib/scene";

/** One hill line, 2400 wide and made of whole waves, so sliding it by half its width closes the loop. */
function hill(waves: number): string {
  let d = "";
  for (let x = 0; x <= 2400; x += 20) {
    const a = (x / 1200) * 2 * Math.PI;
    const y = 60 + 34 * Math.sin(a * waves) + 15 * Math.sin(a * (waves + 1) + waves * 2);
    d += `${x ? "L" : "M"}${x} ${y.toFixed(1)}`;
  }
  return d;
}

const DUNES = [
  { line: hill(1), top: 150, phone: 150, loop: 70, swell: 9 },
  { line: hill(2), top: 240, phone: 215, loop: 46, swell: 7 },
  { line: hill(1), top: 330, phone: 275, loop: 30, swell: 5.5 },
];

const MOTES = Array.from({ length: 22 }, (_, i) => ({
  "--x": `${(i * 37 + 9) % 97}%`,
  "--y": `${24 + ((i * 53) % 46)}%`,
  "--s": `${9 + ((i * 7) % 11)}s`,
  "--z": `${2 + (i % 3)}px`,
  "--d": `-${(i * 29) % 17}s`,
}));

const Land = memo(function Land() {
  return (
    <>
      {DUNES.map((d, i) => (
        <div
          key={i}
          className="dune"
          style={{ "--top": `${d.top}px`, "--top-phone": `${d.phone}px`, "--s": `${d.loop}s`, "--w": `${d.swell}s`, "--d": `${-i * 13}s` } as CSSProperties}
        >
          <svg viewBox="0 0 2400 1100" preserveAspectRatio="none">
            <path d={`${d.line}V1100H0Z`} fill={`var(--dune-${i + 1})`} />
            <path d={d.line} fill="none" stroke="var(--edge)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          </svg>
        </div>
      ))}
      {MOTES.map((m, i) => (
        <i key={i} className="mote" style={m as CSSProperties} />
      ))}
    </>
  );
});

/**
 * The scene behind every page: a sun, three slow dunes and some dust. It is mounted once for the
 * whole visit and never restarts; a page only decides how high the land stands and where the sun is.
 * It also starts the movement of everything on top of it (lib/motion.ts).
 */
export function Scene() {
  const home = usePathname() === "/";

  useLayoutEffect(() => startMotion(document.body), []);

  useEffect(() => {
    let frame = 0;
    const settle = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        aimSun();
        lightPanes();
      });
    };
    window.addEventListener("resize", settle);
    window.addEventListener("scrollend", lightPanes);
    window.addEventListener("scroll", followScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", settle);
      window.removeEventListener("scrollend", lightPanes);
      window.removeEventListener("scroll", followScroll);
    };
  }, []);

  return (
    <div className="scene" data-mode={home ? "home" : "low"} aria-hidden>
      <div className="sun">
        <b>
          <i />
        </b>
      </div>
      <div className="land">
        <Land />
      </div>
    </div>
  );
}
