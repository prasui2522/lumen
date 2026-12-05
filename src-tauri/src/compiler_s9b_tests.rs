//! S9b / A13 (docs/A13-DEFAULT-COLOURS.md, Option A): AA default button / link colours for projects created with
//! `meta.defaultColors = "a13"` only. Saved projects (no flag) keep the original defaults byte for byte.
use super::*;
use crate::defaults::{A13_BUTTON_ACTIVE_BG, A13_BUTTON_BG, A13_BUTTON_HOVER_BG, A13_FOCUS_RING, A13_LINK, A13_LINK_HOVER};

fn doc(a13: bool, button_style: &str, link_style: &str) -> PageDocument {
    let meta = if a13 { r#"{"title":"t","lang":"th","defaultColors":"a13"}"# } else { r#"{"title":"t","lang":"th"}"# };
    let json = format!(
        r##"{{"version":1,"meta":{meta},"root":"r","nodes":{{
        "r":{{"id":"r","type":"page","props":{{"type":"page","children":["b","l"]}},"style":{{}}}},
        "b":{{"id":"b","type":"button","props":{{"type":"button","label":"ปุ่ม"}},"style":{button_style}}},
        "l":{{"id":"l","type":"link","props":{{"type":"link","label":"ลิงก์","href":"#"}},"style":{link_style}}}}}}}"##
    );
    parse_document(&serde_json::from_str(&json).unwrap()).unwrap()
}

fn css(d: &PageDocument) -> String {
    compile(d, &CompileOptions::default()).unwrap()
}

/// The `.t-x{…}` rule body of a type.
fn type_body(css: &str, t: &str) -> String {
    let start = css.find(&format!(".t-{t}{{")).unwrap_or_else(|| panic!(".t-{t} missing"));
    let rest = &css[start + t.len() + 4..];
    rest[..rest.find('}').unwrap()].to_string()
}

/// WCAG 2.x contrast ratio of two `#rrggbb` colours.
fn ratio(a: &str, b: &str) -> f64 {
    let lum = |h: &str| {
        let c = |i: usize| {
            let v = u8::from_str_radix(&h[i..i + 2], 16).unwrap() as f64 / 255.0;
            if v <= 0.03928 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
        };
        0.2126 * c(1) + 0.7152 * c(3) + 0.0722 * c(5)
    };
    let (x, y) = (lum(a), lum(b));
    (x.max(y) + 0.05) / (x.min(y) + 0.05)
}

#[test]
fn a13_project_button_and_link_defaults() {
    let c = css(&doc(true, "{}", "{}"));
    let b = type_body(&c, "button");
    assert!(b.contains(&format!("background-color:{A13_BUTTON_BG}")), "{b}");
    assert!(b.contains("color:#ffffff"), "{b}");
    let l = type_body(&c, "link");
    assert!(l.contains(&format!("color:{A13_LINK}")), "{l}");
    assert!(l.contains("text-decoration:underline"), "{l}");
    assert!(c.contains(&format!("@media (hover:hover){{:where(.t-button):hover{{background-color:{A13_BUTTON_HOVER_BG}}}}}")));
    assert!(c.contains(&format!(":where(.t-button):active{{background-color:{A13_BUTTON_ACTIVE_BG}}}")));
    assert!(c.contains(&format!(":where(.t-button):focus-visible{{outline:2px solid {A13_FOCUS_RING};outline-offset:2px}}")));
    assert!(c.contains(&format!("@media (hover:hover){{:where(.t-link):hover{{color:{A13_LINK_HOVER}}}}}")));
    assert!(c.contains(&format!(":where(.t-link):focus-visible{{outline:2px solid {A13_FOCUS_RING};outline-offset:2px}}")));
    assert!(!c.contains("#0ea5e9") && !c.contains("#0284c7"), "old defaults in an A13 project");
}

#[test]
fn saved_project_without_the_flag_keeps_the_original_defaults() {
    let c = css(&doc(false, "{}", "{}"));
    assert!(type_body(&c, "button").contains("background-color:#0ea5e9"));
    assert!(type_body(&c, "link").contains("color:#0284c7"));
    // Links were already underlined (kind-looks `link.extras`); A13 keeps that for every project (WCAG 1.4.1).
    assert!(type_body(&c, "link").contains("text-decoration:underline"));
    for a13 in ["#0369a1", "#075985", "#0c4a6e", ":where(.t-button)", ":where(.t-link)"] {
        assert!(!c.contains(a13), "{a13} in a project without defaultColors");
    }
}

#[test]
fn stored_colours_win_in_both_kinds_of_project() {
    // A colour a user stored is emitted as the node's own rule, after the type rules, in an A13 project too —
    // even the old default value (it differs from the A13 base, so it is not dropped as "default").
    for a13 in [false, true] {
        let c = css(&doc(a13, r##"{"backgroundColor":"#0ea5e9"}"##, r##"{"color":"#0284c7"}"##));
        let type_at = c.find(".t-button{").unwrap();
        if a13 {
            let own = c.find("{background-color:#0ea5e9}").expect("own button colour rule");
            assert!(own > type_at, "node rule must follow the type rule");
            assert!(c.contains("{color:#0284c7}"), "own link colour rule");
        }
        let c2 = css(&doc(a13, r##"{"backgroundColor":"#dc2626"}"##, "{}"));
        let own = c2.find("{background-color:#dc2626}").expect("own colour");
        assert!(own > c2.find(".t-button{").unwrap());
    }
}

#[test]
fn a13_meta_round_trips_and_is_absent_otherwise() {
    let a = serde_json::to_string(&doc(true, "{}", "{}")).unwrap();
    assert!(a.contains("\"defaultColors\":\"a13\""), "{a}");
    let o = serde_json::to_string(&doc(false, "{}", "{}")).unwrap();
    assert!(!o.contains("defaultColors"), "{o}");
    // An unknown value is not A13 and is not written back.
    let mut d = doc(false, "{}", "{}");
    d.meta.default_colors = Some("other".into());
    assert!(!d.meta.a13_colors());
    assert!(!serde_json::to_string(&d).unwrap().contains("defaultColors"));
}

#[test]
fn a13_contrast_ratios_meet_aa() {
    // Spec table (WCAG 2.x relative luminance).
    let cases = [
        (A13_BUTTON_BG, "#ffffff", 5.93),
        (A13_BUTTON_HOVER_BG, "#ffffff", 7.56),
        (A13_BUTTON_ACTIVE_BG, "#ffffff", 9.46),
        (A13_LINK, "#ffffff", 5.93),
        (A13_LINK, "#f8fafc", 5.67),
        (A13_LINK, "#e2e8f0", 4.81),
        (A13_LINK_HOVER, "#ffffff", 7.56),
        (A13_FOCUS_RING, "#ffffff", 5.93),
    ];
    for (fg, bg, want) in cases {
        let r = ratio(fg, bg);
        assert!((r - want).abs() < 0.01, "{fg} on {bg}: {r:.2} (spec {want})");
        assert!(r >= 4.5, "{fg} on {bg}: {r:.2}");
    }
    // The old pairs fail AA (why A13 exists).
    assert!(ratio("#0ea5e9", "#ffffff") < 4.5);
    assert!(ratio("#0284c7", "#ffffff") < 4.5);
    // S9b.2: the dark values on a dark page (#0f172a): button text on its fill at rest / hover / press, the link
    // and its hover on the page, and the ring (non-text, 3:1) on the page.
    use crate::compiler::{A13_DARK_ACTIVE, A13_DARK_BG, A13_DARK_FG, A13_DARK_HOVER};
    for (fg, bg, want, min) in [
        (A13_DARK_FG, A13_DARK_BG, 8.33, 4.5),
        (A13_DARK_FG, A13_DARK_HOVER, 10.71, 4.5),
        (A13_DARK_FG, A13_DARK_ACTIVE, 13.45, 4.5),
        (A13_DARK_BG, "#0f172a", 8.33, 4.5),
        (A13_DARK_HOVER, "#0f172a", 10.71, 4.5),
        (A13_DARK_BG, "#0f172a", 8.33, 3.0),
    ] {
        let r = ratio(fg, bg);
        assert!((r - want).abs() < 0.01 && r >= min, "{fg} on {bg}: {r:.2} (want {want})");
    }
    // Ruling (b): a press differs from hover; Designer M2: why the dark values never go on a white page, and the
    // light ones never on a dark page.
    assert_ne!(A13_DARK_ACTIVE, A13_DARK_HOVER);
    assert_eq!(A13_DARK_ACTIVE, "#bae6fd");
    assert!(ratio(A13_DARK_BG, "#ffffff") < 3.0, "2.14:1");
    assert!(ratio(A13_LINK, "#0f172a") < 4.5, "3.01:1");
}

/* ---------------- S9b.1: A13 in the Vite export (Designer M1) ---------------- */

const A13_DOC: &str = include_str!("fixtures/s9b/a13.json");
const LEGACY_DOC: &str = include_str!("fixtures/s9b/legacy.json");
/// S9b.2: darkMode auto, three pages: `day` (white, the default), `night` (`#0f172a`), `clear` (transparent).
const A13_DARK_DOC: &str = include_str!("fixtures/s9b/a13-dark.json");
/// S9c: white page; a dark section (`#0f172a`) holding a white card and a dark `#1e293b` box; a page-level link.
const A13_SECTIONS_DOC: &str = include_str!("fixtures/s9b/a13-sections.json");
/// S9d: white page; an rgba(15,23,42,0.9) overlay, a #0f172a → #1e293b gradient, and #808080 / #6b7280 / #7a7a7a boxes.
const A13_SURFACES_DOC: &str = include_str!("fixtures/s9b/a13-surfaces.json");
const FIX_DIR: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/src/fixtures/s9b");

fn fixture(src: &str) -> PageDocument {
    parse_document(&serde_json::from_str(src).unwrap()).unwrap()
}

fn export_zip(d: &PageDocument) -> Vec<u8> {
    crate::export::build_zip(d, &CompileOptions::default(), &[]).unwrap()
}

fn zip_entry(zip: &[u8], name: &str) -> String {
    use std::io::Read;
    let mut z = zip::ZipArchive::new(std::io::Cursor::new(zip)).unwrap();
    let mut s = String::new();
    z.by_name(name).unwrap().read_to_string(&mut s).unwrap();
    s
}

/// sha256 of every zip entry (in zip order) and of the whole zip. The legacy file was written by the a291af5 code
/// (same function, run on an untouched `git archive a291af5` copy), so equality = byte-identical to before S9b.
pub(crate) fn zip_manifest(zip: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    use std::io::Read;
    let hex = |b: &[u8]| Sha256::digest(b).iter().map(|x| format!("{x:02x}")).collect::<String>();
    let mut z = zip::ZipArchive::new(std::io::Cursor::new(zip)).unwrap();
    let mut out = String::new();
    for i in 0..z.len() {
        let mut f = z.by_index(i).unwrap();
        let mut b = Vec::new();
        f.read_to_end(&mut b).unwrap();
        out.push_str(&format!("{}  {}\n", hex(&b), f.name()));
    }
    out.push_str(&format!("{}  <zip>\n", hex(zip)));
    out
}

/// Goldens for the served-export Chromium test (`src/lib/s9b1-export-browser.test.ts`): the zip's generated files,
/// read back from the zip itself. Re-bless with `S9B_BLESS=1` (the zip files for a13 only: the legacy ones came from the a291af5 zip and are never
/// re-blessed; the compile() `static.*` files for both).
#[test]
fn s9b1_export_zip_goldens() {
    let bless = |name: &str| std::env::var("S9B_BLESS").is_ok() && name != "legacy";
    for (name, src) in [("a13", A13_DOC), ("legacy", LEGACY_DOC), ("a13-dark", A13_DARK_DOC), ("a13-sections", A13_SECTIONS_DOC), ("a13-surfaces", A13_SURFACES_DOC)] {
        let zip = export_zip(&fixture(src));
        // darkMode auto patches index.html (theme toggle): kept so the golden build matches the zip
        let entries: &[&str] = if name == "a13-dark" {
            &["src/data/site.json", "src/styles/site.css", "src/styles/kinds.css", "index.html"]
        } else {
            &["src/data/site.json", "src/styles/site.css", "src/styles/kinds.css"]
        };
        for &entry in entries {
            let got = zip_entry(&zip, entry);
            let leaf = entry.rsplit('/').next().unwrap();
            let path = format!("{FIX_DIR}/{name}.{leaf}");
            if bless(name) {
                std::fs::write(&path, &got).unwrap();
            } else {
                assert_eq!(std::fs::read_to_string(&path).unwrap(), got, "{name} {entry} drifted");
            }
        }
        // compile() (canvas / in-app static render) for the same doc: the Chromium test checks the Vite export
        // against it, and shows the legacy compile() colours (#0ea5e9 / #0284c7)
        let opts = CompileOptions { preview: false, asset_base_url: Some("assets".into()), ..CompileOptions::default() };
        let d = fixture(src);
        let mut statics = Vec::new();
        if name == "a13-dark" {
            for i in 0..d.pages.len() {
                let (pd, o) = page_doc(&d, i, &opts);
                let (html, css) = compile_export(&pd, &o).unwrap();
                statics.push((format!("{}.static.html", d.pages[i].id), html));
                statics.push((format!("{}.static.css", d.pages[i].id), css));
            }
        } else {
            let (html, css) = compile_export(&d, &opts).unwrap();
            statics.push(("static.html".to_string(), html));
            statics.push(("static.css".to_string(), css));
        }
        for (leaf, got) in statics {
            let path = format!("{FIX_DIR}/{name}.{leaf}");
            if std::env::var("S9B_BLESS").is_ok() {
                std::fs::write(&path, &got).unwrap();
            } else {
                assert_eq!(std::fs::read_to_string(&path).unwrap(), got, "{name} {leaf} drifted");
            }
        }
    }
}

/// Evidence / mutant runs only (`S9B1_ZIP_OUT=<dir>`): write the real zips (and the compile() renders) for the
/// served-export Chromium test (`S9B1_ZIP_DIR`). Asserts nothing, so a mutated generator still writes what it produces.
#[test]
fn s9b1_write_zips_for_chromium() {
    if let Ok(dir) = std::env::var("S9B1_ZIP_OUT") {
        let opts = CompileOptions { preview: false, asset_base_url: Some("assets".into()), ..CompileOptions::default() };
        for (name, src) in [("a13", A13_DOC), ("legacy", LEGACY_DOC), ("a13-dark", A13_DARK_DOC), ("a13-sections", A13_SECTIONS_DOC), ("a13-surfaces", A13_SURFACES_DOC)] {
            let d = fixture(src);
            std::fs::write(format!("{dir}/{name}.zip"), export_zip(&d)).unwrap();
            // the compile() renders too, so a mutated compile() is judged in Chromium as well
            let pages: Vec<(String, PageDocument, CompileOptions)> = if name == "a13-dark" {
                (0..d.pages.len()).map(|i| { let (pd, o) = page_doc(&d, i, &opts); (format!("{name}.{}", d.pages[i].id), pd, o) }).collect()
            } else {
                vec![(name.to_string(), d.clone(), opts.clone())]
            };
            for (key, pd, o) in pages {
                let (html, css) = compile_export(&pd, &o).unwrap();
                std::fs::write(format!("{dir}/{key}.static.html"), html).unwrap();
                std::fs::write(format!("{dir}/{key}.static.css"), css).unwrap();
            }
        }
    }
}

#[test]
fn s9b1_legacy_export_is_byte_identical_to_a291af5() {
    let zip = export_zip(&fixture(LEGACY_DOC));
    let want = std::fs::read_to_string(format!("{FIX_DIR}/legacy.a291af5.manifest")).unwrap();
    // S9c: the shared template gained `data-wb-tone` (render-node.tsx, site-types.ts); every zip carries the template,
    // so those two entries (and so the whole-zip hash) follow it. Every other entry, the generated files included,
    // is byte-identical to a291af5 / 6a0c598, and the two template entries are exactly the template files.
    // S21.1: the template's src/index.css gained the 60% placeholder rule (Designer L4), so it follows the template too.
    let template = ["src/lib/render-node.tsx", "src/lib/site-types.ts", "src/index.css", "<zip>"];
    let keep = |m: &str| m.lines().filter(|l| !template.iter().any(|t| l.ends_with(&format!("  {t}")))).map(String::from).collect::<Vec<_>>();
    assert_eq!(keep(&zip_manifest(&zip)), keep(&want));
    assert_eq!(zip_manifest(&zip).lines().count(), want.lines().count());
    for t in &template[..3] {
        let on_disk = std::fs::read_to_string(format!("{}/../export-templates/vite-react/{t}", env!("CARGO_MANIFEST_DIR"))).unwrap();
        assert_eq!(zip_entry(&zip, t), on_disk);
    }
    assert_eq!(zip_entry(&zip, "src/styles/kinds.css"), "\n");
}

#[test]
fn s9b1_a13_export_carries_the_defaults() {
    let d = fixture(A13_DOC);
    let zip = export_zip(&d);
    let kinds = zip_entry(&zip, "src/styles/kinds.css");
    for rule in [
        ".t-button{background-color:#0369a1;color:#ffffff}",
        "@media (hover:hover){.t-button:hover{background-color:#075985}.t-button:hover:not(:disabled){opacity:1}}",
        ".t-button:active{background-color:#0c4a6e}",
        ".t-button:focus-visible{outline:2px solid #0369a1;outline-offset:2px}",
        ".t-link{color:#0369a1;text-decoration:underline}",
        "@media (hover:hover){.t-link:hover{color:#075985}}",
        ".t-link:focus-visible{outline:2px solid #0369a1;outline-offset:2px}",
    ] {
        assert!(kinds.contains(rule), "kinds.css lacks {rule}: {kinds}");
    }
    assert!(!kinds.contains("#38bdf8"), "a white page never gets the dark values");
    // Every other entry is the template file itself (the template is unchanged by S9b.1).
    let legacy = export_zip(&fixture(LEGACY_DOC));
    let lines = |z: &[u8]| {
        zip_manifest(z)
            .lines()
            .filter(|l| !["src/data/site.json", "src/styles/site.css", "src/styles/kinds.css", "<zip>"].iter().any(|e| l.ends_with(e)))
            .map(|l| l.split("  ").nth(1).unwrap().to_string() + "|" + l.split("  ").next().unwrap())
            .collect::<Vec<_>>()
    };
    assert_eq!(lines(&zip), lines(&legacy));
    // Tier 1 / Tier 2 Preview use the same generator.
    let bundle = crate::export::build_preview_bundle(&d, &CompileOptions::default(), Default::default()).unwrap();
    assert_eq!(bundle.kinds_css, kinds);
}

/// One page of a multi-page doc as compile() sees it (the app compiles the open page).
fn page_doc(d: &PageDocument, i: usize, opts: &CompileOptions) -> (PageDocument, CompileOptions) {
    let p = &d.pages[i];
    let pd = PageDocument { version: d.version, meta: d.meta.clone(), root: p.root.clone(), nodes: p.nodes.clone(), pages: vec![p.clone()] };
    (pd, CompileOptions { page_id: Some(p.id.clone()), ..opts.clone() })
}

/* ---------------- S9b.2: the dark A13 values follow the page, not the OS (Designer M2) ---------------- */

#[test]
fn s9b2_page_surface() {
    use crate::compiler::{page_surface, PageSurface};
    let node = |bg: Option<&str>| {
        let mut v: serde_json::Value = serde_json::from_str(A13_DOC).unwrap();
        if let Some(bg) = bg {
            v["nodes"]["root"]["style"]["backgroundColor"] = serde_json::json!(bg);
        }
        let d = parse_document(&v).unwrap();
        d.nodes[&d.root].clone()
    };
    for (bg, want) in [
        (None, PageSurface::Light), // the default white .t-page
        (Some("#ffffff"), PageSurface::Light),
        (Some("#f8fafc"), PageSurface::Light),
        (Some("#e2e8f0"), PageSurface::Light),
        (Some("#0f172a"), PageSurface::Dark),
        (Some("#1e293b"), PageSurface::Dark),
        (Some("rgb(15, 23, 42)"), PageSurface::Dark),
        (Some("#000"), PageSurface::Dark),
        (Some("transparent"), PageSurface::SeeThrough),
        (Some("#0f172a00"), PageSurface::SeeThrough),
        (Some("rgba(0,0,0,0)"), PageSurface::SeeThrough),
        (Some("var(--background)"), PageSurface::SeeThrough),
        (Some("not-a-colour"), PageSurface::Light),
    ] {
        assert_eq!(page_surface(&node(bg)), want, "{bg:?}");
    }
}

#[test]
fn s9b2_export_dark_rules_are_scoped_to_dark_pages() {
    let d = fixture(A13_DARK_DOC);
    let kinds = crate::export::build_kinds_css(&d, &CompileOptions::default()).unwrap();
    // night (#0f172a): always dark, no OS condition
    for rule in [
        r#":where([data-wb-page="night"]) .t-button{background-color:#38bdf8;color:#0f172a}"#,
        r#":where([data-wb-page="night"]) .t-link{color:#38bdf8}"#,
        r#"@media (hover:hover){:where([data-wb-page="night"]) .t-button:hover{background-color:#7dd3fc}:where([data-wb-page="night"]) .t-link:hover{color:#7dd3fc}}"#,
        r#":where([data-wb-page="night"]) .t-button:active{background-color:#bae6fd}"#,
        r#":where([data-wb-page="night"]) .t-button:focus-visible{outline-color:#38bdf8}"#,
        r#":where([data-wb-page="night"]) .t-link:focus-visible{outline-color:#38bdf8}"#,
    ] {
        assert!(kinds.contains(rule), "lacks {rule}: {kinds}");
    }
    // clear (transparent): only where the body is dark
    assert!(kinds.contains(r#"@media (prefers-color-scheme: dark){:where(:root:not(.light) [data-wb-page="clear"]) .t-button{background-color:#38bdf8;color:#0f172a}"#));
    assert!(kinds.contains(r#":where(html.dark [data-wb-page="clear"]) .t-link{color:#38bdf8}"#));
    // day (white): nothing; and no dark rule anywhere that is not scoped to a page
    assert!(!kinds.contains(r#"[data-wb-page="day"]"#), "{kinds}");
    let dark_rules: Vec<&str> = kinds.split('}').filter(|r| r.contains("#38bdf8") || r.contains("#7dd3fc") || r.contains("#bae6fd")).collect();
    assert!(!dark_rules.is_empty());
    for r in dark_rules {
        assert!(r.contains("[data-wb-page=\"night\"]") || r.contains("[data-wb-page=\"clear\"]"), "unscoped dark rule: {r}");
    }
    // hover is emitted before active (equal specificity: a press must show the active colour)
    let night_hover = kinds.find(r#":where([data-wb-page="night"]) .t-button:hover"#).unwrap();
    let night_active = kinds.find(r#":where([data-wb-page="night"]) .t-button:active"#).unwrap();
    assert!(night_hover < night_active);
    // the white single-page project with darkMode auto: no dark values at all (Designer M2's case)
    let mut white = fixture(A13_DOC);
    white.meta.dark_mode = Some("auto".into());
    let k = crate::export::build_kinds_css(&white, &CompileOptions::default()).unwrap();
    assert!(!k.contains("#38bdf8") && !k.contains("prefers-color-scheme"), "{k}");
    // without darkMode auto: the dark page is still dark, the see-through page shows the white body (light)
    let mut off = fixture(A13_DARK_DOC);
    off.meta.dark_mode = None;
    let k = crate::export::build_kinds_css(&off, &CompileOptions::default()).unwrap();
    assert!(k.contains(r#":where([data-wb-page="night"]) .t-button{background-color:#38bdf8"#));
    assert!(!k.contains("clear") && !k.contains("prefers-color-scheme"), "{k}");
    // Preview: Tier 1 (bundle) and Tier 2 (the workspace tree, also the Vite design canvas) carry the same kinds.css
    let bundle = crate::export::build_preview_bundle(&d, &CompileOptions::default(), Default::default()).unwrap();
    assert_eq!(bundle.kinds_css, kinds);
    let tree = std::env::temp_dir().join(format!("s9b2-tier2-{}", std::process::id()));
    crate::export::write_export_tree(&tree, &d, &CompileOptions::default(), &[]).unwrap();
    let written = std::fs::read_to_string(tree.join("src/styles/kinds.css"));
    std::fs::remove_dir_all(&tree).unwrap();
    assert_eq!(written.unwrap(), kinds);
    // Only the kinds a page uses.
    let mut v: serde_json::Value = serde_json::from_str(A13_DOC).unwrap();
    let nodes = v["nodes"].as_object_mut().unwrap();
    nodes.remove("b1");
    nodes.remove("b2");
    v["nodes"]["root"]["props"]["children"] = serde_json::json!(["l1", "l2"]);
    v["nodes"]["root"]["style"]["backgroundColor"] = serde_json::json!("#0f172a");
    let only_link = parse_document(&v).unwrap();
    let k = crate::export::build_kinds_css(&only_link, &CompileOptions::default()).unwrap();
    assert!(k.contains(".t-link{") && k.contains(".t-link{color:#38bdf8}") && !k.contains(".t-button"), "{k}");
}

#[test]
fn s9b2_compile_dark_rules_follow_the_page() {
    let d = fixture(A13_DARK_DOC);
    let opts = CompileOptions::default();
    let css_of = |i: usize| {
        let (pd, o) = page_doc(&d, i, &opts);
        let html = compile(&pd, &o).unwrap();
        assert!(html.contains(&format!(r#"data-wb-page="{}""#, d.pages[i].id)), "page root carries its scope");
        html
    };
    let day = css_of(0);
    let night = css_of(1);
    let clear = css_of(2);
    assert!(!day.contains("#38bdf8"), "white page: light values only");
    assert!(!clear.contains("#38bdf8"), "compile() has no dark body: a see-through page is light");
    for rule in [
        r#":where([data-wb-page="night"]) .t-button{background-color:#38bdf8;color:#0f172a}"#,
        r#":where([data-wb-page="night"]) .t-link{color:#38bdf8}"#,
        r#"@media (hover:hover){:where([data-wb-page="night"] .t-button):hover{background-color:#7dd3fc}:where([data-wb-page="night"] .t-link):hover{color:#7dd3fc}}"#,
        r#":where([data-wb-page="night"] .t-button):active{background-color:#bae6fd}"#,
        r#":where([data-wb-page="night"] .t-link):focus-visible{outline-color:#38bdf8}"#,
    ] {
        assert!(night.contains(rule), "lacks {rule}");
    }
    assert!(!night.contains("prefers-color-scheme"), "compile(): never the OS setting");
    // the in-app Preview (compile() with preview on) renders the same dark rules
    let (pd, o) = page_doc(&d, 1, &CompileOptions { preview: true, ..opts.clone() });
    assert!(compile(&pd, &o).unwrap().contains(r#":where([data-wb-page="night"]) .t-link{color:#38bdf8}"#));
    // own colours still win: the dark block sits before the node rules (same one-class specificity, earlier)
    let own_bg = night.find("{background-color:#dc2626").expect("own button rule");
    assert!(night.find(r#":where([data-wb-page="night"]) .t-button{"#).unwrap() < own_bg);
    // legacy: a dark page in a project without the flag is untouched (no dark A13 values)
    let mut v: serde_json::Value = serde_json::from_str(LEGACY_DOC).unwrap();
    v["nodes"]["root"]["style"]["backgroundColor"] = serde_json::json!("#0f172a");
    let legacy_dark = compile(&parse_document(&v).unwrap(), &opts).unwrap();
    assert!(!legacy_dark.contains("#38bdf8"));
}

/* ---------------- S9c: the nearest solid surface decides the A13 tone (FOLLOWUPS 11 (i)) ---------------- */

#[test]
fn s9c_tones_follow_the_nearest_solid_surface() {
    let d = fixture(A13_SECTIONS_DOC);
    // dark section → dark; white card inside → light; #1e293b box inside the dark section: same tone, no attribute
    assert_eq!(marks(&d, pm(false), WHITE), vec![m("card", "light", None), m("dark", "dark", None)]);
    // on a dark page the section needs nothing and the card flips to light
    let with_root = |bg: &str| {
        let mut v: serde_json::Value = serde_json::from_str(A13_SECTIONS_DOC).unwrap();
        v["nodes"]["root"]["style"]["backgroundColor"] = serde_json::json!(bg);
        parse_document(&v).unwrap()
    };
    assert_eq!(marks(&with_root("#0f172a"), pm(true), WHITE), vec![m("card", "light", None)]);
    // unknown start (see-through page, darkMode auto): both get one
    assert_eq!(marks(&with_root("transparent"), None, None), vec![m("card", "light", None), m("dark", "dark", None)]);
    // no colour of its own → no tone: transparent, a token; leaves (no children) never get one
    for bg in ["transparent", "var(--background)"] {
        let mut v: serde_json::Value = serde_json::from_str(A13_SECTIONS_DOC).unwrap();
        v["nodes"]["dark"]["style"]["backgroundColor"] = serde_json::json!(bg);
        let d2 = parse_document(&v).unwrap();
        let t = marks(&d2, pm(false), WHITE);
        assert!(t.iter().all(|x| x.0 != "dark" && x.0 != "card"), "{bg}: {t:?}");
    }
}

#[test]
fn s9c_compile_marks_toned_surfaces_and_scopes_the_values() {
    let html = compile(&fixture(A13_SECTIONS_DOC), &CompileOptions::default()).unwrap();
    assert_eq!(html.matches(r#" data-wb-tone="dark">"#).count(), 1);
    assert_eq!(html.matches(r#" data-wb-tone="light">"#).count(), 1);
    for rule in [
        r#"[data-wb-tone="dark"]{--wb-a13-bg:#38bdf8;--wb-a13-fg:#0f172a;--wb-a13-hover:#7dd3fc;--wb-a13-active:#bae6fd;--wb-a13-link:#38bdf8;--wb-a13-link-hover:#7dd3fc}"#,
        r#"[data-wb-tone="light"]{--wb-a13-bg:#0369a1;--wb-a13-fg:#ffffff;--wb-a13-hover:#075985;--wb-a13-active:#0c4a6e;--wb-a13-link:#0369a1;--wb-a13-link-hover:#075985}"#,
        ":where([data-wb-tone]) .t-link{color:var(--wb-a13-link)}",
        "@media (hover:hover){:where([data-wb-tone] .t-button):hover{background-color:var(--wb-a13-hover)}:where([data-wb-tone] .t-link):hover{color:var(--wb-a13-link-hover)}}",
        ":where([data-wb-tone] .t-button):active{background-color:var(--wb-a13-active)}",
        ":where([data-wb-tone] .t-link):focus-visible{outline-color:var(--wb-a13-link)}",
    ] {
        assert!(html.contains(rule), "lacks {rule}");
    }
    // own colours still win: the tone rules come before the node rules
    assert!(html.find(":where([data-wb-tone]) .t-button{").unwrap() < html.find("{background-color:#dc2626").unwrap());
    // a page without toned surfaces: nothing (a13.json compile is pinned by its golden)
    assert!(!compile(&fixture(A13_DOC), &CompileOptions::default()).unwrap().contains("data-wb-tone"));
    // legacy: the same dark section adds nothing
    let mut v: serde_json::Value = serde_json::from_str(A13_SECTIONS_DOC).unwrap();
    v["meta"].as_object_mut().unwrap().remove("defaultColors");
    let legacy = parse_document(&v).unwrap();
    let lh = compile(&legacy, &CompileOptions::default()).unwrap();
    assert!(!lh.contains("data-wb-tone") && !lh.contains("--wb-a13"));
    let lz = export_zip(&legacy);
    assert!(!zip_entry(&lz, "src/data/site.json").contains("a13Tone"));
    assert_eq!(zip_entry(&lz, "src/styles/kinds.css"), "\n");
}

#[test]
fn s9c_export_carries_tones_to_the_template_and_preview() {
    let d = fixture(A13_SECTIONS_DOC);
    let zip = export_zip(&d);
    let site: serde_json::Value = serde_json::from_str(&zip_entry(&zip, "src/data/site.json")).unwrap();
    for nodes in [&site["nodes"], &site["pages"][0]["nodes"]] {
        assert_eq!(nodes["dark"]["a13Tone"], "dark");
        assert_eq!(nodes["card"]["a13Tone"], "light");
        assert!(nodes["inner"].get("a13Tone").is_none() && nodes["root"].get("a13Tone").is_none());
    }
    let kinds = zip_entry(&zip, "src/styles/kinds.css");
    assert!(kinds.contains(r#"[data-wb-tone="dark"]{--wb-a13-bg:#38bdf8"#));
    assert!(kinds.contains("@media (hover:hover){:where([data-wb-tone]) .t-button:hover{background-color:var(--wb-a13-hover)}:where([data-wb-tone]) .t-link:hover{color:var(--wb-a13-link-hover)}}"));
    assert!(kinds.contains(":where([data-wb-tone]) .t-button:focus-visible{outline-color:var(--wb-a13-link)}"));
    // the template renders the attribute (and the Tier 1 runtime is built from it)
    let rn = zip_entry(&zip, "src/lib/render-node.tsx");
    assert!(rn.contains(r#"extra["data-wb-tone"] = node.a13Tone"#));
    // Preview: Tier 1 bundle and Tier 2 tree carry the same files
    let bundle = crate::export::build_preview_bundle(&d, &CompileOptions::default(), Default::default()).unwrap();
    assert_eq!(bundle.kinds_css, kinds);
    let tree = std::env::temp_dir().join(format!("s9c-tier2-{}", std::process::id()));
    crate::export::write_export_tree(&tree, &d, &CompileOptions::default(), &[]).unwrap();
    let written = (std::fs::read_to_string(tree.join("src/styles/kinds.css")), std::fs::read_to_string(tree.join("src/data/site.json")));
    std::fs::remove_dir_all(&tree).unwrap();
    assert_eq!(written.0.unwrap(), kinds);
    assert_eq!(written.1.unwrap(), zip_entry(&zip, "src/data/site.json"));
}

/// `(node, tone, ink)` sorted, for the tone assertions.
fn marks(d: &PageDocument, applied: Option<crate::compiler::A13Mark>, under: Option<[f64; 3]>) -> Vec<(String, &'static str, Option<&'static str>)> {
    let mut v: Vec<_> = crate::compiler::a13_tones(&d.nodes, &d.root, applied, under).into_iter().map(|(k, m)| (k, m.tone, m.ink)).collect();
    v.sort();
    v
}
const WHITE: Option<[f64; 3]> = Some([255.0; 3]);
fn pm(dark: bool) -> Option<crate::compiler::A13Mark> {
    Some(crate::compiler::page_mark(dark))
}
fn m(id: &str, tone: &'static str, ink: Option<&'static str>) -> (String, &'static str, Option<&'static str>) {
    (id.to_string(), tone, ink)
}

/* ---------------- S9d: translucent / gradient surfaces, mid-grey link + ring ink ---------------- */

#[test]
fn s9d_marks_composite_gradient_and_mid_grey() {
    let d = fixture(A13_SURFACES_DOC);
    assert_eq!(marks(&d, pm(false), WHITE), vec![
        m("g6b", "dark", Some("white")), // #6b7280: L 0.167 → #ffffff (4.83) beats #0f172a (3.66)
        m("g7a", "dark", Some("black")), // #7a7a7a: L 0.195, in the band
        m("g80", "dark", Some("black")), // #808080: L 0.216, in the band
        m("gr", "dark", None),           // worst stop #1e293b: #38bdf8 7.0:1
        m("ov", "dark", None),           // rgba(15,23,42,0.9) over white → #272e3f
    ]);
    // (a) the composite needs the surface behind it: over unknown (darkMode auto see-through) → no mark
    let mut v: serde_json::Value = serde_json::from_str(A13_SURFACES_DOC).unwrap();
    v["nodes"]["root"]["style"]["backgroundColor"] = serde_json::json!("transparent");
    let clear = marks(&parse_document(&v).unwrap(), None, None);
    assert!(clear.iter().all(|x| x.0 != "ov") && clear.contains(&m("g80", "dark", Some("black"))), "{clear:?}");
    // (a) and over a dark surface 0.9 navy stays dark: on a dark page nothing to mark
    let mut v: serde_json::Value = serde_json::from_str(A13_SURFACES_DOC).unwrap();
    v["nodes"]["root"]["style"]["backgroundColor"] = serde_json::json!("#0f172a");
    let dark_page = parse_document(&v).unwrap();
    assert!(marks(&dark_page, pm(true), WHITE).iter().all(|x| x.0 != "ov" && x.0 != "gr"));
    // a light overlay (rgba(255,255,255,0.1)) on that dark page stays dark: no mark either
    v["nodes"]["ov"]["style"]["backgroundColor"] = serde_json::json!("rgba(255,255,255,0.1)");
    assert!(marks(&parse_document(&v).unwrap(), pm(true), WHITE).iter().all(|x| x.0 != "ov"));
    // (b) worst-case stop: a gradient white → #0f172a: the light blue gets 1.32:1 at the navy end, the dark one 1.8:1
    // at the white end → dark, and under 4.5:1 → ink (slate 1.0 vs white 1.0 at the far ends: the higher wins)
    let mut v: serde_json::Value = serde_json::from_str(A13_SURFACES_DOC).unwrap();
    v["nodes"]["gr"]["style"]["backgroundGradient"]["stops"][1]["color"] = serde_json::json!("#ffffff");
    let mixed = marks(&parse_document(&v).unwrap(), pm(false), WHITE);
    assert!(mixed.iter().any(|x| x.0 == "gr" && x.2.is_some()), "{mixed:?}");
    // (c) a mid-grey page root gets the mark itself (its page block gives no ink)
    let mut v: serde_json::Value = serde_json::from_str(A13_SECTIONS_DOC).unwrap();
    v["nodes"]["root"]["style"]["backgroundColor"] = serde_json::json!("#808080");
    let grey = parse_document(&v).unwrap();
    assert!(marks(&grey, pm(true), WHITE).contains(&m("root", "dark", Some("black"))));
    // band edges: #757575 (L 0.178) → white; #7f7f7f (L 0.212) → black; #858585 (L 0.235) → slate
    for (bg, ink) in [("#757575", "white"), ("#7f7f7f", "black"), ("#858585", "slate")] {
        let mut v: serde_json::Value = serde_json::from_str(A13_SURFACES_DOC).unwrap();
        v["nodes"]["g80"]["style"]["backgroundColor"] = serde_json::json!(bg);
        let t = marks(&parse_document(&v).unwrap(), pm(false), WHITE);
        assert!(t.iter().any(|x| x.0 == "g80" && x.2 == Some(ink)), "{bg}: {t:?}");
    }
}

#[test]
fn s9d_compile_and_export_carry_the_ink() {
    let d = fixture(A13_SURFACES_DOC);
    let html = compile(&d, &CompileOptions::default()).unwrap();
    assert_eq!(html.matches(r#" data-wb-tone="dark" data-wb-ink="black">"#).count(), 2);
    assert_eq!(html.matches(r#" data-wb-tone="dark" data-wb-ink="white">"#).count(), 1);
    let ink_css = r#"[data-wb-ink="slate"]{--wb-a13-link:#0f172a;--wb-a13-link-hover:#0f172a}[data-wb-ink="white"]{--wb-a13-link:#ffffff;--wb-a13-link-hover:#ffffff}[data-wb-ink="black"]{--wb-a13-link:#000000;--wb-a13-link-hover:#000000}"#;
    assert!(html.contains(ink_css));
    // the ink rules come after the tone values (same element: ink wins) and before the rules that read them
    assert!(html.find(r#"[data-wb-tone="light"]{"#).unwrap() < html.find(ink_css).unwrap());
    assert!(html.find(ink_css).unwrap() < html.find(":where([data-wb-tone]) .t-link{").unwrap());
    let zip = export_zip(&d);
    let site: serde_json::Value = serde_json::from_str(&zip_entry(&zip, "src/data/site.json")).unwrap();
    assert_eq!(site["nodes"]["g80"]["a13Ink"], "black");
    assert_eq!(site["pages"][0]["nodes"]["g6b"]["a13Ink"], "white");
    assert!(site["nodes"]["ov"].get("a13Ink").is_none() && site["nodes"]["ov"]["a13Tone"] == "dark");
    assert!(zip_entry(&zip, "src/styles/kinds.css").contains(ink_css));
    assert!(zip_entry(&zip, "src/lib/render-node.tsx").contains(r#"extra["data-wb-ink"] = node.a13Ink"#));
    // S9c sections (no ink anywhere): no ink rules
    assert!(!zip_entry(&export_zip(&fixture(A13_SECTIONS_DOC)), "src/styles/kinds.css").contains("data-wb-ink"));
}

#[test]
fn s18_ink_hover_decoration_and_button_edge_only_with_ink() {
    // S18 / S18.1 (S9d Low (a), (b)): the new rules, only in output that carries an ink
    let hover = r#"@media (hover:hover){[data-wb-ink] .t-link:hover{text-decoration-thickness:2px;text-underline-offset:3px}}"#;
    let edge = concat!(
        r#"[data-wb-ink] .t-button{border-color:var(--wb-a13-link)}"#,
        r#"[data-wb-ink] .t-button:not(:focus-visible){outline:1px solid var(--wb-a13-link);outline-offset:-1px}"#,
    );
    let d = fixture(A13_SURFACES_DOC);
    let html = compile(&d, &CompileOptions::default()).unwrap();
    let zip = export_zip(&d);
    let kinds = zip_entry(&zip, "src/styles/kinds.css");
    for css in [&html, &kinds] {
        assert!(css.contains(&format!("{hover}{edge}")), "ink hover decoration + border-color/outline edge, right after the ink values");
        // after the ink values (which set --wb-a13-link), before the tone rules that read them
        assert!(css.find(r#"[data-wb-ink="black"]{"#).unwrap() < css.find(hover).unwrap());
    }
    // no ink anywhere (A13 sections, A13 defaults, legacy): neither rule
    for doc in [A13_SECTIONS_DOC, A13_DOC, LEGACY_DOC] {
        let d = fixture(doc);
        let html = compile(&d, &CompileOptions::default()).unwrap();
        let kinds = zip_entry(&export_zip(&d), "src/styles/kinds.css");
        for css in [&html, &kinds] {
            assert!(!css.contains("text-decoration-thickness") && !css.contains(edge));
        }
    }
    // 3b: the edge is the ink on the mid-grey surfaces: >= 3:1 (non-text contrast)
    assert!(ratio("#000000", "#808080") >= 3.0);
    assert!(ratio("#ffffff", "#6b7280") >= 3.0);
    assert!(ratio("#000000", "#7a7a7a") >= 3.0);
}
