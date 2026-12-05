//! S27 (FOLLOWUPS S23 Low): the entrance `@keyframes wb-in-*` and the led border's `@property --wb-angle` +
//! `@keyframes wb-led` are written ONCE in a multi-page `site.css`, at the first page that uses them (same shared
//! `emitted` set as the per-type rules of S23). The result is the old per-page output minus the repeats: deletions
//! only, nothing added or moved. (The led `.nN::after` rule itself is a static-page rule; in `site.css` the led
//! border's page-scoped trace is its reduced-motion `::after{animation:none}`.) `src/lib/s27-motion-keyframes-dedupe.test.ts` renders old and new in Chromium.
//! Bless: `S27_BLESS=1` writes the `after` golden and the Vite inputs; `.before.css` is the frozen pre-S27 output
//! (`S27_BLESS_BEFORE=1`, only ever run on the pre-S27 compiler).
use super::*;

const MULTI: &str = include_str!("fixtures/s27/s27-multipage.json");

fn doc(s: &str) -> PageDocument {
    parse_document(&serde_json::from_str(s).unwrap()).unwrap()
}

fn golden(name: &str) -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/fixtures/s27").join(name)
}

fn before() -> String {
    std::fs::read_to_string(golden("s27-multipage.site.before.css")).unwrap()
}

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

fn site_css() -> String {
    crate::export::build_site_css(&doc(MULTI), &CompileOptions::default()).unwrap()
}

/// (keyframe rule prefix, page that uses it first). The led border adds `@property --wb-angle` next to its keyframes.
const KEYS: [(&str, &str); 7] = [
    ("@keyframes wb-in-fade{", "home"),
    ("@keyframes wb-in-slideUp{", "home"),
    ("@keyframes wb-in-slideRight{", "home"),
    ("@keyframes wb-in-scaleIn{", "home"),
    ("@keyframes wb-led{", "home"),
    ("@keyframes wb-in-slideDown{", "two"),
    ("@keyframes wb-in-slideLeft{", "two"),
];
const PROP: &str = "@property --wb-angle{";

#[test]
fn s27_each_motion_keyframe_appears_exactly_once_in_site_css() {
    let css = site_css();
    let b = before();
    for (k, _) in KEYS {
        assert_eq!(css.matches(k).count(), 1, "keyframes must appear exactly once: {k}");
        assert!(b.matches(k).count() >= 1, "fixture uses {k}");
    }
    assert_eq!(css.matches(PROP).count(), 1, "@property --wb-angle once");
    // The old output repeated them (this is what S27 removes).
    assert_eq!(b.matches("@keyframes wb-in-fade{").count(), 3, "before: fade on all three pages");
    assert_eq!(b.matches("@keyframes wb-in-slideUp{").count(), 3);
    assert_eq!(b.matches("@keyframes wb-in-slideDown{").count(), 2, "before: slideDown on two and three");
    assert_eq!(b.matches("@keyframes wb-led{").count(), 3);
    assert_eq!(b.matches(PROP).count(), 3);
    // No top-level `@keyframes` / `@property` rule is written twice.
    let at: Vec<String> = top_rules(&css).into_iter().filter(|r| r.starts_with("@keyframes") || r.starts_with("@property")).collect();
    let uniq: std::collections::HashSet<&String> = at.iter().collect();
    assert_eq!(at.len(), uniq.len(), "a keyframes / @property rule repeats: {at:?}");
    // The animation rules that USE the keyframes are page-scoped and stay on every page.
    assert_eq!(css.matches("animation:wb-in-fade 300ms").count(), b.matches("animation:wb-in-fade 300ms").count());
    assert_eq!(css.matches("animation:none").count(), b.matches("animation:none").count(), "reduced-motion rules are untouched");
}

#[test]
fn s27_golden_is_the_old_output_minus_the_repeated_keyframes() {
    let after = site_css();
    if std::env::var("S27_BLESS").is_ok() {
        std::fs::write(golden("s27-multipage.site.css"), &after).unwrap();
        return;
    }
    assert_eq!(after, std::fs::read_to_string(golden("s27-multipage.site.css")).unwrap(), "site.css golden");
    let b = before();
    let (br, ar) = (top_rules(&b), top_rules(&after));
    // `after` is a subsequence of `before`: deletions only, nothing added, nothing moved or rewritten.
    let mut removed = Vec::new();
    let mut ai = 0;
    for r in &br {
        if ai < ar.len() && &ar[ai] == r {
            ai += 1;
        } else {
            removed.push(r.clone());
        }
    }
    assert_eq!(ai, ar.len(), "an `after` rule is not in `before` in the same order (added or moved)");
    assert_eq!(br.len() - ar.len(), removed.len());
    let expect_removed: usize = KEYS.iter().map(|(k, _)| b.matches(k).count() - 1).sum::<usize>() + (b.matches(PROP).count() - 1);
    assert_eq!(removed.len(), expect_removed, "every repeat removed, nothing else: {removed:#?}");
    assert_eq!(removed.len(), 9, "{removed:#?}");
    for r in &removed {
        assert!(r.starts_with("@keyframes wb-") || r.starts_with(PROP), "removed something that is not a motion keyframe: {r}");
        assert!(!r.contains("[data-wb-"), "removed a page-scoped rule: {r}");
    }
    // Byte level too: `before` with those exact repeats cut out is `after`.
    let removed_bytes: usize = removed.iter().map(|r| r.len()).sum();
    assert_eq!(b.len() - removed_bytes, after.len(), "byte accounting: {} - {} != {}", b.len(), removed_bytes, after.len());
    assert!(after.len() < b.len());
}

#[test]
fn s27_keyframes_sit_in_the_first_using_pages_chunk_before_their_use() {
    let css = site_css();
    let page_of = |pos: usize| -> String {
        let head = &css[..pos];
        let i = head.rfind("[data-wb-page=\"").expect("a page hook before the rule");
        let rest = &head[i + "[data-wb-page=\"".len()..];
        rest[..rest.find('"').unwrap()].to_string()
    };
    for (k, page) in KEYS {
        let pos = css.find(k).unwrap_or_else(|| panic!("missing {k}"));
        assert_eq!(page_of(pos), page, "{k} is written in the chunk of the first page that uses it");
        let name = k.trim_start_matches("@keyframes ").trim_end_matches('{');
        let use_at = [format!("animation:{name} "), format!("animation-name:{name};"), "::after{animation:none}".to_string()]
            .iter()
            .filter(|n| (name == "wb-led") == n.starts_with("::after"))
            .filter_map(|n| css.find(n.as_str()))
            .min()
            .unwrap_or_else(|| panic!("no use of {name}"));
        assert!(pos < use_at, "{k} must come before its first use");
    }
    // `three` repeats only keyframes that earlier pages wrote: its chunk has none.
    let three = &css[css.find("[data-wb-page=\"three\"]").unwrap()..];
    assert!(!three.contains("@keyframes"), "page three still writes keyframes");
    assert!(!three.contains("@property"), "page three still writes @property");
    assert!(three.contains("animation:wb-in-fade 300ms"), "page three keeps the rules that use them");
}

#[test]
fn s27_dedup_api_empty_set_equals_style_css_and_second_call_drops_the_keyframes() {
    let d = doc(MULTI);
    let pd = PageDocument { version: d.version, meta: d.meta.clone(), root: d.pages[0].root.clone(), nodes: d.pages[0].nodes.clone(), pages: Vec::new() };
    let o = CompileOptions { page_id: Some("home".into()), ..CompileOptions::default() };
    let plain = style_css(&pd, &o).unwrap();
    let mut seen = HashSet::new();
    assert_eq!(style_css_dedup(&pd, &o, &mut seen).unwrap(), plain, "an empty `emitted` set is exactly style_css");
    for (k, page) in KEYS {
        if page == "home" {
            assert!(plain.contains(k), "page one writes {k}");
        }
    }
    let again = style_css_dedup(&pd, &o, &mut seen).unwrap();
    for (k, _) in KEYS {
        assert!(!again.contains(k), "second call still emits {k}");
    }
    assert!(!again.contains(PROP));
    assert!(again.contains("animation:wb-in-fade 300ms"), "the animation rules are page-scoped, never deduped");
    assert!(again.contains("@media (prefers-reduced-motion:reduce)"), "reduced-motion rules stay");
    assert!(again.len() < plain.len());
}

/// Every key is its own entry in the shared set: a page still writes a keyframes rule when only the OTHER keys are
/// already in `emitted` (a wrong or colliding key, e.g. led recorded as `wb-in-fade`, would drop it).
#[test]
fn s27_each_key_is_independent_in_the_emitted_set() {
    const ALL: [&str; 7] = ["wb-in-fade", "wb-in-slideUp", "wb-in-slideDown", "wb-in-slideLeft", "wb-in-slideRight", "wb-in-scaleIn", "wb-led"];
    let d = doc(MULTI);
    let pd = PageDocument { version: d.version, meta: d.meta.clone(), root: d.pages[0].root.clone(), nodes: d.pages[0].nodes.clone(), pages: Vec::new() };
    let o = CompileOptions { page_id: Some("home".into()), ..CompileOptions::default() };
    for (k, page) in KEYS {
        if page != "home" {
            continue;
        }
        let name = k.trim_start_matches("@keyframes ").trim_end_matches('{');
        let mut seen: HashSet<&'static str> = ALL.iter().copied().filter(|a| *a != name).collect();
        let css = style_css_dedup(&pd, &o, &mut seen).unwrap();
        assert!(css.contains(k), "{k} must still be written when only the other keys are in `emitted`");
        assert_eq!(css.contains(PROP), name == "wb-led", "@property travels with wb-led only ({name})");
        for (other, _) in KEYS {
            assert!(other == k || !css.contains(other), "{other} must stay skipped while {k} is written");
        }
    }
}

#[test]
fn s27_one_page_site_css_is_unchanged_and_keeps_every_keyframe() {
    let d = doc(MULTI);
    let one = PageDocument { version: d.version, meta: d.meta.clone(), root: d.pages[0].root.clone(), nodes: d.pages[0].nodes.clone(), pages: Vec::new() };
    let o = CompileOptions::default();
    let site = crate::export::build_site_css(&one, &o).unwrap();
    let (_, css) = compile_export(&one, &o).unwrap();
    assert_eq!(site, format!("{}\n", style_css(&one, &o).unwrap()));
    assert!(css.ends_with(&site), "static styles.css still ends with the one-page site.css");
    for k in ["@keyframes wb-in-fade{", "@keyframes wb-in-slideUp{", "@keyframes wb-led{", PROP] {
        assert_eq!(site.matches(k).count(), 1, "{k}");
    }
}

#[test]
fn s27_vite_inputs_golden() {
    let d = doc(MULTI);
    let site = crate::export::build_site_json(&d, &std::collections::HashMap::new()).unwrap();
    let kinds = crate::export::build_kinds_css(&d, &CompileOptions::default()).unwrap();
    if std::env::var("S27_BLESS").is_ok() {
        std::fs::write(golden("s27-multipage.site.json"), &site).unwrap();
        std::fs::write(golden("s27-multipage.kinds.css"), &kinds).unwrap();
        return;
    }
    assert_eq!(site, std::fs::read_to_string(golden("s27-multipage.site.json")).unwrap());
    assert_eq!(kinds, std::fs::read_to_string(golden("s27-multipage.kinds.css")).unwrap());
}

/// Writes the frozen pre-S27 output. Only meaningful on the pre-S27 compiler; guarded so a normal run never touches it.
#[test]
fn s27_bless_before_only_on_pre_s27_compiler() {
    if std::env::var("S27_BLESS_BEFORE").is_err() {
        return;
    }
    std::fs::write(golden("s27-multipage.site.before.css"), site_css()).unwrap();
}
