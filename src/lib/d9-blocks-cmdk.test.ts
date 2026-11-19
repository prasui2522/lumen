/**
 * Phase 11 D9: Ctrl+K lists registry blocks; old template/block dropdowns gone.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { text } from "@/lib/messages";

const ROOT = join(import.meta.dir, "..", "..");

describe("D9 command palette + palette deprecation", () => {
  test("CommandPalette lazy-loads registry; no TEMPLATES/BLOCKS duplicates", () => {
    const src = readFileSync(
      join(ROOT, "src/components/editor/CommandPalette.tsx"),
      "utf8",
    );
    expect(src).toContain("loadBlocksRegistry");
    expect(src).toContain("insertRegistryStyleBlock");
    expect(src).not.toContain('from "@/lib/templates"');
    expect(src).not.toContain('from "@/lib/blocks"');
    expect(src).not.toContain("heading=\"เทมเพลต\"");
    expect(src).not.toContain('tr("templates")');
    // Single บล็อก group: the heading is the message key "blocks" (Thai บล็อก, English Blocks), used exactly once
    expect(src.match(/heading=\{tr\("blocks"\)\}/g)?.length).toBe(1);
    expect(src).toContain("const tr = useT();");
    expect(text("th", "blocks")).toBe("บล็อก");
    expect(text("en", "blocks")).toBe("Blocks");
  });

  test("ElementPalette keeps บล็อก opener; drops เทมเพลต dropdown", () => {
    const src = readFileSync(
      join(ROOT, "src/components/editor/ElementPalette.tsx"),
      "utf8",
    );
    expect(src).toContain('id="blocks-flyout-opener"');
    expect(src).not.toContain("TEMPLATES");
    expect(src).not.toContain("insertTemplate");
    expect(src).not.toContain(">เทมเพลต<");
  });
});
