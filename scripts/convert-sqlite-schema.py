#!/usr/bin/env python3
"""Generate prisma/desktop/schema.prisma (SQLite) from prisma/schema.prisma (PostgreSQL).

Transformations (SQLite has no enums or scalar lists):
  - enum blocks removed; enum-typed fields become String, @default(VALUE) -> @default("VALUE")
  - scalar lists (Int[], String[]) become Json
  - @db.Date removed (PostgreSQL-only native type)
  - datasource provider postgresql -> sqlite
Everything else (models, @@map names, uniques, indexes, relations) is preserved verbatim,
so table/column names match the PostgreSQL schema 1:1 for the data-migration scripts.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "prisma" / "schema.prisma"
DST = ROOT / "prisma" / "desktop" / "schema.prisma"

text = SRC.read_text(encoding="utf-8")

# --- collect enums ---
enums: dict[str, list[str]] = {}
for m in re.finditer(r"enum\s+(\w+)\s*\{([^}]*)\}", text):
    name, body = m.group(1), m.group(2)
    values = [ln.strip().split()[0] for ln in body.splitlines()
              if ln.strip() and not ln.strip().startswith("//")]
    enums[name] = values
all_values = {v for vals in enums.values() for v in vals}

# --- remove enum blocks (replace with a note) ---
text = re.sub(r"enum\s+\w+\s*\{[^}]*\}\n*", "", text)
text = text.replace(
    "// ─────────────────────────────────────────────────────────────────────────\n// ENUMS\n// ─────────────────────────────────────────────────────────────────────────\n",
    "// ─────────────────────────────────────────────────────────────────────────\n"
    "// ENUMS — removed for SQLite (no enum types). Enum-typed fields are String\n"
    "// columns whose values are the same literals; allowed values are enforced by\n"
    "// DTO validation (@IsEnum against apps/api/src/common/enums.ts).\n"
    "// Generated from prisma/schema.prisma by scripts/convert-sqlite-schema.py — do not edit by hand.\n"
    "// ─────────────────────────────────────────────────────────────────────────\n",
)

# --- datasource provider ---
text = text.replace('provider = "postgresql"', 'provider = "sqlite"')

# --- enum field types -> String ; scalar lists -> Json ---
# field lines look like:  name  Type  ...  or  name  Type?  / name Type[]
def conv_field(m: re.Match) -> str:
    indent, fname, ftype, bracket, opt, rest = m.groups()
    if bracket:  # scalar list
        return f"{indent}{fname} Json{opt or ''} {rest}" if rest else f"{indent}{fname} Json{opt or ''}"
    return f"{indent}{fname} String{opt or ''} {rest}" if rest else f"{indent}{fname} String{opt or ''}"

enum_alt = "|".join(enums.keys())
text = re.sub(
    r"^([ \t]*)(\w+)[ \t]+(" + enum_alt + r")(\[\])?(\?)?(?:[ \t]+(.*?))?[ \t]*$",
    conv_field, text, flags=re.M,
)
# scalar lists of Int/String -> String (JSON-encoded; SQLite connector has no Json type)
text = re.sub(
    r"^([ \t]*)(\w+)[ \t]+(?:Int|String)\[\](\?)?(?:[ \t]+(.*?))?[ \t]*$",
    lambda m: (f"{m.group(1)}{m.group(2)} String{m.group(3) or ''} {m.group(4)}".rstrip()
               if m.group(4) else f"{m.group(1)}{m.group(2)} String{m.group(3) or ''}"),
    text, flags=re.M,
)
# Json fields -> String (JSON-encoded text; Prisma SQLite connector does not support Json)
text = re.sub(
    r"^([ \t]*)(\w+)[ \t]+Json(\?)?([ \t].*?)?[ \t]*$",
    lambda m: f"{m.group(1)}{m.group(2)} String{m.group(3) or ''}{(' ' + m.group(4).strip()) if m.group(4) else ''}",
    text, flags=re.M,
)

# --- defaults: @default(VALUE) for enum values -> @default("VALUE") ---
def conv_default(m: re.Match) -> str:
    val = m.group(1)
    return f'@default("{val}")' if val in all_values else m.group(0)

text = re.sub(r"@default\(([A-Z][A-Z0-9_]*)\)", conv_default, text)

# --- drop PostgreSQL-only @db.Date ---
text = text.replace(" @db.Date", "")

DST.parent.mkdir(parents=True, exist_ok=True)
DST.write_text(text, encoding="utf-8")
print(f"wrote {DST} ({len(enums)} enums converted, {len(all_values)} values)")
# sanity: no enum type names remain as field types
leftovers = re.findall(r"^\s*\w+\s+(" + enum_alt + r")\b", text, flags=re.M)
if leftovers:
    print("LEFTOVER enum field types:", sorted(set(leftovers)), file=sys.stderr)
    sys.exit(1)
print("OK: no enum field types remain")
