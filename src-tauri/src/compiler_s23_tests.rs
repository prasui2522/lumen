//! S23 (FOLLOWUPS 93.3): a multi-page `site.css` writes the per-type shared rules (state `:focus-visible`,
//! `@keyframes`, `prefers-reduced-motion`, `forced-colors`) ONCE, at the first page that uses the type; later pages
//! leave them out. The result is the old per-page output minus the repeated rules (no other byte moves), so the
//! cascade of every page's own rules is unchanged. `src/lib/s23-site-css-dedupe.test.ts` renders the old and the new
//! file in Chromium (hover, focus, reduced-motion, forced-colors) and compares computed styles.
//! Regenerate the `after` golden with `S23_BLESS=1` (`.before.css` is the frozen pre-S23 output and is never blessed).
use super::*;

const MULTI: &str = include_str!("fixtures/s23/s23-multipage.json");
const BEFORE: &str = include_str!("fixtures/s23/s23-multipage.site.before.css");

fn doc(s: &str) -> PageDocument {
    parse_document(&serde_json::from_str(s).unwrap()).unwrap()
}

fn golden(name: &str) -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/fixtures/s23").join(name)
}

/// Top-level CSS rules (one `selector{...}` or `@at{...}` each), in order.
fn top_rules(css: &str) -> Vec<String> {
    let (mut out, mut depth, mut start) = (Vec::new(), 0i32, 0usize);
    for (i, c) in css.char_indices() {
        match c {
            '{' => depth += 1,
            '}' => {
                depth -= 1;
                if depth == 0 {
                    out.push(css[start..=i].to_string());
                    start = i + 1;
                }
            }
            _ => {}
        }
    }
    if !css[start..].trim().is_empty() {
        out.push(css[start..].to_string());
    }
    out
}

/// Every per-type shared rule of the kinds the fixture uses (switch, spinner, scrollArea, checkbox, table, carousel).
const SHARED: [&str; 10] = [
    ".t-switch input:focus-visible+.sw-track{outline:2px solid #0077c2;outline-offset:2px}",
    "@media (prefers-reduced-motion:reduce){.t-switch .sw-track,.t-switch .sw-thumb{transition:none}}",
    "@keyframes t-spin{to{transform:rotate(360deg)}}",
    "@media (prefers-reduced-motion:reduce){.t-spinner svg{animation:none}}",
    ".t-scrollArea:focus-visible{outline:2px solid #0077c2;outline-offset:2px}",
    ".t-checkbox input:focus-visible{outline:2px solid #0077c2;outline-offset:2px}",
    "@media (forced-colors:active){.t-checkbox input,.t-checkbox input:checked{-webkit-appearance:auto;appearance:auto;background-image:none}}",
    ".t-tablewrap:focus-visible{outline:2px solid #0077c2;outline-offset:2px}",
    ".t-carousel:focus-visible{outline:2px solid #0077c2;outline-offset:2px}",
    "@media (forced-colors:active){.t-switch .sw-track,.t-switch .sw-thumb{forced-color-adjust:none}",
];

fn site_css() -> String {
    crate::export::build_site_css(&doc(MULTI), &CompileOptions::default()).unwrap()
}

#[test]
fn s23_each_shared_rule_appears_exactly_once_in_site_css() {
    let css = site_css();
    for r in SHARED {
        assert_eq!(css.matches(r).count(), 1, "shared rule must appear exactly once: {r}");
    }
    // The old output repeated them (this is what S23 removes).
    assert_eq!(BEFORE.matches(SHARED[0]).count(), 3, "before: the switch focus rule was written once per page using a switch");
    assert_eq!(BEFORE.matches(SHARED[2]).count(), 2, "before: t-spin keyframes on the two spinner pages");
    // No non-hook top-level rule (type state / keyframes / at-rule on a `.t-x`) is written twice.
    let rules = top_rules(&css);
    let kind_rules: Vec<&String> = rules.iter().filter(|r| !r.contains("[data-wb-")).collect();
    let uniq: std::collections::HashSet<&&String> = kind_rules.iter().collect();
    assert_eq!(kind_rules.len(), uniq.len(), "a type-level rule repeats: {kind_rules:?}");
    assert!(kind_rules.len() >= SHARED.len() - 1, "the fixture exercises the shared rules");
}

#[test]
fn s23_golden_is_the_old_output_minus_the_repeated_rules() {
    let after = site_css();
    if std::env::var("S23_BLESS").is_ok() {
        std::fs::write(golden("s23-multipage.site.css"), &after).unwrap();
        return;
    }
    assert_eq!(after, std::fs::read_to_string(golden("s23-multipage.site.css")).unwrap(), "site.css golden");
    let (b, a) = (top_rules(BEFORE), top_rules(&after));
    // `after` is a subsequence of `before`: deletions only, nothing added, nothing moved or rewritten.
    let mut removed = Vec::new();
    let mut ai = 0;
    for r in &b {
        if ai < a.len() && &a[ai] == r {
            ai += 1;
        } else {
            removed.push(r.clone());
        }
    }
    assert_eq!(ai, a.len(), "an `after` rule is not in `before` in the same order (added or moved)");
    assert_eq!(b.len() - a.len(), removed.len());
    assert_eq!(removed.len(), 12, "12 repeated rules removed: {removed:#?}");
    for r in &removed {
        assert!(SHARED.iter().any(|s| r.starts_with(s)), "removed a rule that is not a shared type rule: {r}");
        assert!(!r.contains("[data-wb-"), "removed a page-scoped rule: {r}");
    }
    assert!(BEFORE.len() > after.len() && after.len() * 100 / BEFORE.len() <= 75, "{} -> {} bytes", BEFORE.len(), after.len());
}

#[test]
fn s23_shared_rules_sit_in_the_first_using_pages_chunk_in_cascade_order() {
    let css = site_css();
    let at = |needle: &str| css.find(needle).unwrap_or_else(|| panic!("missing {needle}"));
    let hook = |page: &str, id: &str| format!("[data-wb-page=\"{page}\"] [data-wb-id=\"{id}\"]");
    // Page `home` (first switch / carousel / spinner): hook base < type state < node state < keyframes < breakpoint
    // < reduced-motion (type, then node) < forced-colors (type, then node), exactly the single-page §7.2 order.
    let order_home = [
        format!("{}{{background-color", hook("home", "b1")),
        SHARED[0].to_string(),
        SHARED[8].to_string(),
        format!("@media (hover:hover){{{}:hover", hook("home", "b1")),
        SHARED[2].to_string(),
        "@keyframes wb-in-fade".to_string(),
        "@media (max-width:719px){[data-wb-page=\"home\"]".to_string(),
        SHARED[1].to_string(),
        SHARED[3].to_string(),
        format!("@media (prefers-reduced-motion:reduce){{{}{{animation:none", hook("home", "h1")),
        SHARED[9].to_string(),
        format!("@media (forced-colors:active){{{}:focus-visible", hook("home", "b1")),
    ];
    let pos: Vec<usize> = order_home.iter().map(|n| at(n)).collect();
    assert!(pos.windows(2).all(|w| w[0] < w[1]), "home chunk order: {pos:?}");
    // Rules first used by `two` (scrollArea, checkbox) sit in its chunk in the same §7.2 order; `three` (table) too.
    let order_two = [
        format!("{}{{background-color", hook("two", "b2")),
        SHARED[4].to_string(),
        SHARED[5].to_string(),
        format!("@media (hover:hover){{{}:hover", hook("two", "b2")),
        "@media (max-width:719px){[data-wb-page=\"two\"]".to_string(),
        format!("@media (prefers-reduced-motion:reduce){{{}{{transition:none", hook("two", "b2")),
        SHARED[6].to_string(),
        format!("@media (forced-colors:active){{{}:focus-visible", hook("two", "b2")),
        format!("{}{{background-color", hook("three", "b3")),
        SHARED[7].to_string(),
        format!("@media (hover:hover){{{}:hover", hook("three", "b3")),
    ];
    let pos: Vec<usize> = order_two.iter().map(|n| at(n)).collect();
    assert!(pos.windows(2).all(|w| w[0] < w[1]), "two / three chunk order: {pos:?}");
    // Pages that repeat only shared types (three: switch, spinner again) keep none of those copies.
    let three = &css[at("[data-wb-page=\"three\"]")..];
    for r in [SHARED[0], SHARED[1], SHARED[2], SHARED[3], SHARED[8], SHARED[5], SHARED[6], SHARED[9]] {
        assert!(!three.contains(r), "page three repeats {r}");
    }
}

#[test]
fn s23_dedup_api_empty_set_equals_style_css_and_second_call_drops_all_shared() {
    let d = doc(MULTI);
    let pd = PageDocument { version: d.version, meta: d.meta.clone(), root: d.pages[0].root.clone(), nodes: d.pages[0].nodes.clone(), pages: Vec::new() };
    let o = CompileOptions { page_id: Some("home".into()), ..CompileOptions::default() };
    let plain = style_css(&pd, &o).unwrap();
    let mut seen = HashSet::new();
    assert_eq!(style_css_dedup(&pd, &o, &mut seen).unwrap(), plain, "an empty `emitted` set is exactly style_css");
    assert!(plain.contains(SHARED[0]) && plain.contains(SHARED[2]));
    let again = style_css_dedup(&pd, &o, &mut seen).unwrap();
    for r in SHARED {
        assert!(!again.contains(r), "second call still emits {r}");
    }
    assert!(again.contains("[data-wb-page=\"home\"] [data-wb-id=\"b1\"]"), "page-scoped rules are never deduped");
    assert!(again.len() < plain.len());
}

#[test]
fn s23_one_page_site_css_is_unchanged_and_closes_the_static_styles_css() {
    let d = doc(MULTI);
    let one = PageDocument { version: d.version, meta: d.meta.clone(), root: d.pages[0].root.clone(), nodes: d.pages[0].nodes.clone(), pages: Vec::new() };
    let o = CompileOptions::default();
    let site = crate::export::build_site_css(&one, &o).unwrap();
    let (_, css) = compile_export(&one, &o).unwrap();
    assert_eq!(site, format!("{}\n", style_css(&one, &o).unwrap()));
    assert!(css.ends_with(&site), "static styles.css still ends with the one-page site.css");
    assert_eq!(site.matches(SHARED[0]).count(), 1);
}

#[test]
fn s23_vite_inputs_golden() {
    let d = doc(MULTI);
    let site = crate::export::build_site_json(&d, &std::collections::HashMap::new()).unwrap();
    let kinds = crate::export::build_kinds_css(&d, &CompileOptions::default()).unwrap();
    if std::env::var("S23_BLESS").is_ok() {
        std::fs::write(golden("s23-multipage.site.json"), &site).unwrap();
        std::fs::write(golden("s23-multipage.kinds.css"), &kinds).unwrap();
        return;
    }
    assert_eq!(site, std::fs::read_to_string(golden("s23-multipage.site.json")).unwrap());
    assert_eq!(kinds, std::fs::read_to_string(golden("s23-multipage.kinds.css")).unwrap());
}
