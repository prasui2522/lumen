//! S10a: main-process / WebView RAM trims. Linux (WebKitGTK, glibc) only; on macOS / Windows every function here
//! is a no-op (WKWebView / WebView2 manage their own caches and the CRT heap differs).

#[cfg(all(target_os = "linux", target_env = "gnu"))]
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::atomic::AtomicUsize;

/// WebKit memory-pressure settings for the web processes (WebKitGTK ≥ 2.34).
///
/// Why these numbers: WebKit's own default limit is derived from the machine's RAM (up to 3 GB), so on a 16 GB box
/// the conservative / strict releases (caches, JIT code, GC) only start at ~1 GB / ~1.5 GB per web process — never in
/// this app. A 1 GiB limit keeps WebKit's default fractions (conservative 0.33, strict 0.5) but makes them reachable:
/// caches start to be dropped at ~340 MB and a full release at ~512 MB, both above the editor's steady state
/// (~240 MB PSS on a medium project, S10), so normal editing never pays for it. The kill threshold stays disabled
/// (0): a big project must never lose its web process. Poll interval 30 s = WebKit's default.
pub struct PressureConfig {
    pub memory_limit_mb: u32,
    pub conservative: f64,
    pub strict: f64,
    pub kill: f64,
    pub poll_interval_s: f64,
}
pub const WEB_PRESSURE: PressureConfig =
    PressureConfig { memory_limit_mb: 1024, conservative: 0.33, strict: 0.5, kill: 0.0, poll_interval_s: 30.0 };

/// Process-global: applies to every web process created afterwards, so it is installed from a plugin's setup: plugins
/// are initialised after GTK (the binding asserts it) and before Tauri builds the config windows (first web process).
pub fn plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("lumen-memory")
        .setup(|_app, _api| {
            install_web_memory_pressure();
            Ok(())
        })
        .build()
}

fn install_web_memory_pressure() {
    #[cfg(target_os = "linux")]
    {
        let c = &WEB_PRESSURE;
        let mut s = webkit2gtk::MemoryPressureSettings::new();
        s.set_memory_limit(c.memory_limit_mb);
        s.set_conservative_threshold(c.conservative);
        s.set_strict_threshold(c.strict);
        s.set_kill_threshold(c.kill);
        s.set_poll_interval(c.poll_interval_s);
        webkit2gtk::WebsiteDataManager::set_memory_pressure_settings(&mut s);
    }
}

// Not used: WebKit cache model `DocumentViewer`. Measured in S10a (same harness, same session) it adds ~1.4 MB web
// PSS at idle / project open and saves nothing at Preview / export over the pressure settings alone.

/// How many heap releases were scheduled (tests).
pub static TRIMS_SCHEDULED: AtomicUsize = AtomicUsize::new(0);
#[cfg(all(target_os = "linux", target_env = "gnu"))]
static TRIM_PENDING: AtomicBool = AtomicBool::new(false);

/// Give freed heap back to the OS shortly after a big one-off buffer (Preview bundle, export zip) was delivered or
/// written. The buffers themselves are dropped when the command returns, but glibc keeps the pages in its arenas
/// (S10: +6 MB main-process PSS after a Preview, +6 MB after an export, never released). `malloc_trim(0)` runs on a
/// short-lived thread 2 s later, after Tauri has serialised and sent the command's response; calls that arrive
/// while one is pending share it.
pub fn release_heap_soon() {
    TRIMS_SCHEDULED.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    {
        if TRIM_PENDING.swap(true, Ordering::SeqCst) {
            return;
        }
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_secs(2));
            TRIM_PENDING.store(false, Ordering::SeqCst);
            // SAFETY: malloc_trim only returns free pages to the OS; it touches no live allocation.
            unsafe {
                libc::malloc_trim(0);
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn s10a_pressure_thresholds_are_conservative() {
        let c = &WEB_PRESSURE;
        assert_eq!(c.memory_limit_mb, 1024);
        assert!(c.conservative > 0.0 && c.conservative < c.strict && c.strict < 1.0);
        // nothing is released below ~300 MB per web process (the editor's steady state is ~240 MB, S10)
        assert!(c.conservative * c.memory_limit_mb as f64 >= 300.0, "conservative release too early");
        assert_eq!(c.kill, 0.0, "the web process must never be killed");
        assert_eq!(c.poll_interval_s, 30.0);
    }

    #[test]
    fn s10a_release_heap_soon_schedules() {
        let before = TRIMS_SCHEDULED.load(std::sync::atomic::Ordering::Relaxed);
        release_heap_soon();
        assert!(TRIMS_SCHEDULED.load(std::sync::atomic::Ordering::Relaxed) > before);
    }

    /// The wiring lives in `run()` / the commands, which need a running app: pin it at the source.
    #[test]
    fn s10a_wiring() {
        let lib = include_str!("lib.rs");
        let b = &lib[lib.find("tauri::Builder::default()").unwrap()..];
        assert_eq!(b.find(".plugin("), b.find(".plugin(crate::memory::plugin())"), "pressure plugin first");
        let me = include_str!("memory.rs");
        let me = &me[..me.find("#[cfg(test)]").unwrap()]; // code only, not these literals
        for l in [
            "s.set_memory_limit(c.memory_limit_mb);",
            "s.set_conservative_threshold(c.conservative);",
            "s.set_strict_threshold(c.strict);",
            "s.set_kill_threshold(c.kill);",
            "s.set_poll_interval(c.poll_interval_s);",
            "webkit2gtk::WebsiteDataManager::set_memory_pressure_settings(&mut s);",
            "libc::malloc_trim(0);",
        ] {
            assert!(me.contains(l), "{l}");
        }
        assert!(me.contains(".setup(|_app, _api| {\n            install_web_memory_pressure();"));
        let cmd = include_str!("commands.rs");
        for f in ["pub async fn export_project(", "pub async fn preview_bundle("] {
            let body = &cmd[cmd.find(f).unwrap()..];
            let body = &body[..body.find("\n}\n").unwrap()];
            assert!(body.contains("crate::memory::release_heap_soon();"), "{f} must release the heap");
        }
    }
}
