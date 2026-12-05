//! S21 #4 (FOLLOWUPS item 13): the static export's reset gives `input`, `select`, `textarea` and `button` the page's
//! font and the canvas placeholder colour (Tailwind's preflight rules, which the canvas renders under).
//! Golden: fixtures/s21/controls.{html,css}; regenerate with `S21_BLESS=1 cargo test s21_`.
//!
//! S21 #3: the editor's full-range-gradient warning (src/lib/gradient-ink.ts) is the predicate "the ink `a13_mark`
//! picks for these stops still misses 4.5:1 on some stop". `a13_ink_fails` below is the Rust side of it; the shared
//! fixture fixtures/s21/gradient-ink.json is run through it here and through the TS mirror in
//! src/lib/s21-gradient-ink.test.ts. The export is not touched.
use super::*;

const CONTROLS: &str = include_str!("fixtures/s21/controls.json");

/// The inherit rules S21 adds to the reset, byte for byte.
pub(super) const CONTROL_INHERIT: &str = "button,input,select,textarea{font:inherit;letter-spacing:inherit;color:inherit}\
::placeholder{opacity:1}@supports (not (-webkit-appearance:-apple-pay-button)) or (contain-intrinsic-size:1px){::placeholder{color:color-mix(in oklab,currentcolor 60%,transparent)}}";

fn export(src: &str) -> (String, String) {
    let doc = parse_document(&serde_json::from_str(src).unwrap()).unwrap();
    compile_export(&doc, &CompileOptions::default()).unwrap()
}

fn golden_path(ext: &str) -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("src/fixtures/s21/controls.{ext}"))
}

#[test]
fn s21_controls_golden() {
    let (html, css) = export(CONTROLS);
    if std::env::var("S21_BLESS").is_ok() {
        std::fs::write(golden_path("html"), &html).unwrap();
        std::fs::write(golden_path("css"), &css).unwrap();
        return;
    }
    assert_eq!(html, std::fs::read_to_string(golden_path("html")).unwrap(), "html");
    assert_eq!(css, std::fs::read_to_string(golden_path("css")).unwrap(), "css");
}

#[test]
fn s21_reset_carries_the_control_inherit_rules_right_after_the_old_reset() {
    let (_, css) = export(CONTROLS);
    assert!(css.starts_with(&format!("{PREFLIGHT_BEFORE_S21}{CONTROL_INHERIT}")), "{}", &css[..css.len().min(700)]);
    // exactly once, and only in the reset (not per node)
    assert_eq!(css.matches("font:inherit").count(), 1);
    // the inherit rules touch nothing else: no `line-height`, `display`, `vertical-align`, `height` or `padding`
    // declaration came with them (the inline-block line-box items stay as they were)
    for d in ["line-height", "display", "vertical-align", "height", "padding"] {
        assert!(!CONTROL_INHERIT.contains(d), "{d}");
    }
}

/// The reset as it was before S21.
pub(super) const PREFLIGHT_BEFORE_S21: &str = "*,::before,::after{box-sizing:border-box;margin:0;padding:0;border:0 solid currentColor}\
html{line-height:1.5;-webkit-text-size-adjust:100%}html,body{height:100%}body{margin:0}\
h1,h2,h3,h4,h5,h6{font-size:inherit;font-weight:inherit}a{color:inherit;text-decoration:inherit}\
img{display:block;max-width:100%}";

// ---------------------------------------------------------------------------------------------------------------
// S21 #3: the predicate behind the editor warning (test-only on the Rust side: the export never warns)
// ---------------------------------------------------------------------------------------------------------------

const INK_FIXTURE: &str = include_str!("fixtures/s21/gradient-ink.json");

fn ink_rgb(ink: &str) -> [f64; 3] {
    match ink {
        "slate" => [15.0, 23.0, 42.0],
        "white" => [255.0; 3],
        _ => [0.0; 3],
    }
}

/// The warning predicate for one surface: `a13_mark` gives an ink (the tone's link is under 4.5:1 on the worst stop)
/// and that ink is itself under 4.5:1 on some stop. `None` stops (unknown) never warn.
fn stops_ink_fail(stops: &[[f64; 3]]) -> bool {
    if stops.is_empty() {
        return false;
    }
    let (mark, _) = a13_mark(stops);
    match mark.ink {
        None => false,
        Some(ink) => stops.iter().map(|s| contrast(ink_rgb(ink), *s)).fold(f64::INFINITY, f64::min) < 4.5,
    }
}

/// One surface: a gradient background (with an optional colour under it) over `under`.
fn a13_ink_fails(bg: Option<&str>, grad: &GradientValue, under: Option<[f64; 3]>) -> bool {
    if gradient_css(grad).is_none() {
        return false;
    }
    matches!(surface_stops(bg, Some(grad), under), Some(Some(stops)) if stops_ink_fail(&stops))
}

/// Every surface of an a13 document whose gradient background gets no passing ink (same walk as `a13_tones`).
fn a13_ink_failing_surfaces(doc: &PageDocument) -> Vec<String> {
    fn visit(nodes: &std::collections::HashMap<String, Node>, id: &str, is_root: bool, under: Option<[f64; 3]>, out: &mut Vec<String>, seen: &mut std::collections::HashSet<String>) {
        let Some(n) = nodes.get(id) else { return };
        if !seen.insert(id.to_string()) {
            return;
        }
        let mut under = under;
        if is_root || !n.children().is_empty() {
            let st = if is_root { resolved_style_for(n, true) } else { n.style.clone() };
            match surface_stops(st.background_color.as_deref(), st.background_gradient.as_ref(), under) {
                None => {}
                Some(None) => under = None,
                Some(Some(stops)) => {
                    if st.background_gradient.as_ref().is_some_and(|g| gradient_css(g).is_some()) && stops_ink_fail(&stops) {
                        out.push(id.to_string());
                    }
                    under = Some(a13_mark(&stops).1);
                }
            }
        }
        for c in n.children() {
            visit(nodes, c, false, under, out, seen);
        }
    }
    let mut out = Vec::new();
    if doc.meta.a13_colors() {
        visit(&doc.nodes, &doc.root, true, Some([255.0; 3]), &mut out, &mut std::collections::HashSet::new());
    }
    out
}

fn ink_fixture() -> serde_json::Value {
    serde_json::from_str(INK_FIXTURE).unwrap()
}

#[test]
fn s21_gradient_ink_cases_match_the_shared_fixture() {
    let fx = ink_fixture();
    let cases = fx["cases"].as_array().unwrap();
    assert!(cases.len() >= 12);
    for c in cases {
        let grad: GradientValue = serde_json::from_value(serde_json::json!({
            "kind": "linear",
            "stops": c["stops"].as_array().unwrap().iter().enumerate().map(|(i, col)| serde_json::json!({"color": col, "at": i * 10})).collect::<Vec<_>>(),
        })).unwrap();
        let under = if c["under"] == "unknown" { None } else { Some([255.0; 3]) };
        let got = a13_ink_fails(c["bg"].as_str(), &grad, under);
        assert_eq!(got, c["warn"].as_bool().unwrap(), "{}", c["name"]);
    }
    // both outcomes are exercised
    assert!(cases.iter().any(|c| c["warn"] == true) && cases.iter().any(|c| c["warn"] == false));
}

#[test]
fn s21_gradient_ink_documents_match_the_shared_fixture() {
    let fx = ink_fixture();
    for d in fx["docs"].as_array().unwrap() {
        let doc = parse_document(&d["doc"]).unwrap();
        let want: Vec<String> = d["warn"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect();
        assert_eq!(a13_ink_failing_surfaces(&doc), want, "{}", d["name"]);
        // The warned documents really do get an ink in the export (the warning is about what the export does) and
        // the export itself is the same with or without this feature: compile twice, byte-equal.
        let (html, css) = compile_export(&doc, &CompileOptions::default()).unwrap();
        if !want.is_empty() {
            assert!(html.contains("data-wb-ink=") || css.contains("data-wb-ink"), "{}: a warned surface carries an ink", d["name"]);
        }
        let again = compile_export(&doc, &CompileOptions::default()).unwrap();
        assert_eq!((html, css), again);
    }
}

/// The same colour-reader cases as `s21-gradient-ink.test.ts` (the TS reader mirrors `rgba_of`).
#[test]
fn s21_colour_reader_gives_the_cases_the_ts_mirror_is_tested_on() {
    let close = |a: f64, b: f64| (a - b).abs() < 1e-9;
    assert!(close(rgba_of("#ffffff80").unwrap().1, 128.0 / 255.0));
    assert!(close(rgba_of("#0008").unwrap().1, 8.0 * 17.0 / 255.0));
    assert_eq!(rgba_of("transparent"), Some(([0.0; 3], 0.0)));
    assert_eq!(rgba_of("var(--x)"), None);
    assert_eq!(rgba_of("rgba(1, 2, 3, 0.5)"), Some(([1.0, 2.0, 3.0], 0.5)));
    assert_eq!(rgba_of("rgb(1 2 3 / 0.25)"), Some(([1.0, 2.0, 3.0], 0.25)));
    assert_eq!(rgba_of("rgb(1 2 3 / 25%)"), None);
    assert_eq!(rgba_of("#12"), None);
    assert_eq!(a13_mark(&[[128.0; 3]]).0.ink, Some("black"));
    assert_eq!(a13_mark(&[[255.0; 3]]).0.ink, None);
    assert!(close(contrast([0.0; 3], [255.0; 3]), 21.0));
}
