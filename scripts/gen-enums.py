import re
from pathlib import Path
text = Path("prisma/schema.prisma").read_text(encoding="utf-8")
enums = []
for m in re.finditer(r"enum\s+(\w+)\s*\{([^}]*)\}", text):
    vals = [ln.strip().split()[0] for ln in m.group(2).splitlines() if ln.strip() and not ln.strip().startswith("//")]
    enums.append((m.group(1), vals))
out = ["// GENERATED from the enum definitions in prisma/schema.prisma.",
       "// SQLite has no enum types, so the desktop (SQLite) build cannot import enums from",
       "// @prisma/client. These const objects mirror the PostgreSQL enums value-for-value and",
       "// are used by DTO validation and services in BOTH builds, keeping behavior identical.",
       "// Regenerate after schema enum changes: py scripts/gen-enums.py", ""]
for name, vals in enums:
    out.append(f"export const {name} = {{")
    for v in vals:
        out.append(f"  {v}: '{v}',")
    out.append("} as const;")
    out.append(f"export type {name} = (typeof {name})[keyof typeof {name}];")
    out.append("")
Path("apps/api/src/common/enums.ts").write_text("\n".join(out), encoding="utf-8")
print("enums:", len(enums))
