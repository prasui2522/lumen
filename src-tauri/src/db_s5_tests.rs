//! S5: legacy `com.webapp.builder` import — folders first, the DB last through temp files, errors surfaced,
//! a failed import retried next launch, a finished one never redone, and the legacy data never touched.
use super::*;
use std::cell::Cell;
use std::collections::BTreeMap;

struct Tmp(PathBuf);
impl Drop for Tmp {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// `<root>/com.webapp.builder` (legacy) and `<root>/com.lumen.app` (new app data).
fn setup() -> (Tmp, PathBuf, PathBuf) {
    let root = std::env::temp_dir().join(format!("wb-s5-import-{}", Uuid::new_v4().simple()));
    let legacy = root.join(LEGACY_IDENTIFIER);
    let app = root.join("com.lumen.app");
    for (rel, body) in [
        ("web_builder.db", "DB"),
        ("web_builder.db-wal", "WAL"),
        ("databases/p1.sqlite", "T1"),
        ("sites/p1/index.html", "<h1>hi</h1>"),
        ("sites/p1/css/site.css", "body{}"),
        ("assets/a.png", "PNG"),
        ("assets/b.png", "PNG2"),
    ] {
        let f = legacy.join(rel);
        std::fs::create_dir_all(f.parent().unwrap()).unwrap();
        std::fs::write(f, body).unwrap();
    }
    (Tmp(root), legacy, app)
}

/// Every file under `dir` (relative path → contents), to prove a tree is unchanged / complete.
fn tree(dir: &Path) -> BTreeMap<String, Vec<u8>> {
    fn walk(base: &Path, d: &Path, out: &mut BTreeMap<String, Vec<u8>>) {
        for e in std::fs::read_dir(d).unwrap().flatten() {
            let p = e.path();
            if p.is_dir() {
                walk(base, &p, out);
            } else {
                out.insert(p.strip_prefix(base).unwrap().to_string_lossy().replace('\\', "/"), std::fs::read(&p).unwrap());
            }
        }
    }
    let mut out = BTreeMap::new();
    if dir.is_dir() {
        walk(dir, dir, &mut out);
    }
    out
}

fn plain_copy(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::copy(from, to).map(|_| ())
}

fn leftover_import_tmp(app: &Path) -> Vec<String> {
    std::fs::read_dir(app).unwrap().flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.contains(".import-tmp"))
        .collect()
}


fn assert_complete(legacy: &Path, app: &Path) {
    assert_eq!(std::fs::read_to_string(app.join("lumen.db")).unwrap(), "DB");
    assert_eq!(std::fs::read_to_string(app.join("lumen.db-wal")).unwrap(), "WAL");
    for folder in LEGACY_FOLDERS {
        assert_eq!(tree(&app.join(folder)), tree(&legacy.join(folder)), "{folder}");
    }
    assert!(!app.join(LEGACY_IMPORT_PENDING).exists());
    let left: Vec<_> = std::fs::read_dir(app).unwrap().flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.contains(".import-tmp"))
        .collect();
    assert!(left.is_empty(), "{left:?}");
}

#[test]
fn s5_import_copies_everything_and_leaves_legacy_untouched() {
    let (_t, legacy, app) = setup();
    let before = tree(&legacy);
    assert_eq!(import_legacy_from(&legacy, &app, &plain_copy), Ok(LegacyImport::Imported));
    assert_complete(&legacy, &app);
    assert_eq!(tree(&legacy), before, "legacy data changed");
    // no legacy data at all: nothing happens
    let empty = legacy.with_file_name("nothing-here");
    assert_eq!(import_legacy_from(&empty, &app, &plain_copy), Ok(LegacyImport::NothingToImport));
}

#[test]
fn s5_failure_midway_is_reported_and_retried_next_launch() {
    let (_t, legacy, app) = setup();
    let before = tree(&legacy);
    // copy #4 fails (inside the folders): an error comes back, no lumen.db, the marker stays
    let n = Cell::new(0);
    let failing = |from: &Path, to: &Path| {
        n.set(n.get() + 1);
        if n.get() == 4 {
            return Err(std::io::Error::other("injected copy failure"));
        }
        plain_copy(from, to)
    };
    let err = import_legacy_from(&legacy, &app, &failing).unwrap_err();
    assert!(err.contains("injected copy failure"), "{err}");
    assert!(!app.join("lumen.db").exists(), "lumen.db written although the import failed");
    assert!(app.join(LEGACY_IMPORT_PENDING).exists());
    let left = leftover_import_tmp(&app);
    assert!(left.is_empty(), "folder-copy error left tmp behind: {left:?}");
    // the app then starts anyway and opens a fresh, empty lumen.db (what open_db does)
    std::fs::write(app.join("lumen.db"), "FRESH").unwrap();
    // next launch: retried, and the fresh DB is kept aside, not deleted
    assert_eq!(import_legacy_from(&legacy, &app, &plain_copy), Ok(LegacyImport::Imported));
    assert_complete(&legacy, &app);
    let aside: Vec<_> = std::fs::read_dir(&app).unwrap().flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with("lumen.db.pre-import-"))
        .map(|e| std::fs::read_to_string(e.path()).unwrap())
        .collect();
    assert_eq!(aside, vec!["FRESH".to_string()]);
    assert_eq!(tree(&legacy), before, "legacy data changed");
}

#[test]
fn s5_failure_on_the_db_copy_leaves_no_db_and_no_wal() {
    let (_t, legacy, app) = setup();
    let failing = |from: &Path, to: &Path| {
        if from.file_name().is_some_and(|n| n == "web_builder.db") {
            return Err(std::io::Error::other("injected db failure"));
        }
        plain_copy(from, to)
    };
    assert!(import_legacy_from(&legacy, &app, &failing).unwrap_err().contains("injected db failure"));
    assert!(!app.join("lumen.db").exists());
    assert!(!app.join("lumen.db-wal").exists(), "a -wal without its DB was left behind");
    assert!(app.join(LEGACY_IMPORT_PENDING).exists());
    assert_eq!(import_legacy_from(&legacy, &app, &plain_copy), Ok(LegacyImport::Imported));
    assert_complete(&legacy, &app);
}

#[test]
fn s5_finished_import_is_not_redone() {
    let (_t, legacy, app) = setup();
    assert_eq!(import_legacy_from(&legacy, &app, &plain_copy), Ok(LegacyImport::Imported));
    // the user works in Lumen; the legacy data changes later
    std::fs::write(app.join("lumen.db"), "USER-WORK").unwrap();
    std::fs::write(legacy.join("web_builder.db"), "NEWER-LEGACY").unwrap();
    let calls = Cell::new(0);
    let counting = |from: &Path, to: &Path| {
        calls.set(calls.get() + 1);
        plain_copy(from, to)
    };
    assert_eq!(import_legacy_from(&legacy, &app, &counting), Ok(LegacyImport::AlreadyDone));
    assert_eq!(calls.get(), 0);
    assert_eq!(std::fs::read_to_string(app.join("lumen.db")).unwrap(), "USER-WORK");
}

#[test]
fn s5_errors_are_logged_by_the_launch_entry_point() {
    let (_t, legacy, app) = setup();
    // a plain file where the app data folder must be: the import cannot even start, and says why
    std::fs::create_dir_all(app.parent().unwrap()).unwrap();
    std::fs::write(&app, "not a folder").unwrap();
    assert!(import_legacy_from(&legacy, &app, &plain_copy).unwrap_err().contains(&app.display().to_string()));
    std::fs::remove_file(&app).unwrap();
    // an unreadable legacy file: the launch entry point logs the failure (it used to be ignored) and retries later
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let png = legacy.join("assets/a.png");
        std::fs::set_permissions(&png, std::fs::Permissions::from_mode(0o000)).unwrap();
        if std::fs::read(&png).is_err() {
            import_legacy_app_data(&app);
            let log = std::fs::read_to_string(app.join(LEGACY_IMPORT_LOG)).unwrap();
            assert!(log.contains("legacy import failed, will retry next launch: copy "), "{log}");
            assert!(!app.join("lumen.db").exists());
        }
        std::fs::set_permissions(&png, std::fs::Permissions::from_mode(0o644)).unwrap();
    }
    import_legacy_app_data(&app);
    let log = std::fs::read_to_string(app.join(LEGACY_IMPORT_LOG)).unwrap();
    assert!(log.contains("legacy import imported from "), "{log}");
    assert_complete(&legacy, &app);
}


/// S19 (FOLLOWUPS 99.6): a mid-folder copy must not leave this run's tmp behind.
#[test]
fn s19_folder_copy_error_leaves_no_import_tmp() {
    let (_t, legacy, app) = setup();
    let n = Cell::new(0);
    let failing = |from: &Path, to: &Path| {
        n.set(n.get() + 1);
        if n.get() == 1 {
            return Err(std::io::Error::other("injected copy failure"));
        }
        plain_copy(from, to)
    };
    let err = import_legacy_from(&legacy, &app, &failing).unwrap_err();
    assert!(err.contains("injected copy failure"), "{err}");
    assert!(!app.join("databases").exists(), "partial dest folder should not have been renamed in");
    let left = leftover_import_tmp(&app);
    assert!(left.is_empty(), "this run's tmp must be removed: {left:?}");
}

/// S19: a pre-existing `<name>.import-tmp` is not ours — it must survive a failed import.
#[test]
fn s19_preexisting_import_tmp_is_left_untouched() {
    let (_t, legacy, app) = setup();
    std::fs::create_dir_all(&app).unwrap();
    let preexisting = app.join("databases.import-tmp");
    std::fs::create_dir_all(&preexisting).unwrap();
    std::fs::write(preexisting.join("marker.txt"), "KEEP").unwrap();
    let n = Cell::new(0);
    let failing = |from: &Path, to: &Path| {
        n.set(n.get() + 1);
        if n.get() == 1 {
            return Err(std::io::Error::other("injected copy failure"));
        }
        plain_copy(from, to)
    };
    let err = import_legacy_from(&legacy, &app, &failing).unwrap_err();
    assert!(err.contains("injected copy failure"), "{err}");
    assert_eq!(std::fs::read_to_string(preexisting.join("marker.txt")).unwrap(), "KEEP");
    assert!(preexisting.is_dir(), "pre-existing tmp was deleted");
    // this run may have created a sibling tmp and must have removed that one
    let left = leftover_import_tmp(&app);
    assert_eq!(left, vec!["databases.import-tmp".to_string()], "{left:?}");
}

/// S19: if cleanup of this run's tmp fails, the original copy error is still the returned error.
#[test]
fn s19_cleanup_failure_keeps_the_original_error() {
    let (_t, legacy, app) = setup();
    let n = Cell::new(0);
    let failing = |from: &Path, to: &Path| {
        n.set(n.get() + 1);
        if n.get() == 1 {
            return Err(std::io::Error::other("injected copy failure"));
        }
        plain_copy(from, to)
    };
    let remove = |p: &Path| {
        Err(std::io::Error::other(format!("injected cleanup failure for {}", p.display())))
    };
    let err = import_legacy_from_ex(&legacy, &app, &failing, &remove).unwrap_err();
    assert!(err.contains("injected copy failure"), "original error lost: {err}");
    assert!(!err.contains("injected cleanup failure"), "cleanup error replaced the original: {err}");
    let log = std::fs::read_to_string(app.join(LEGACY_IMPORT_LOG)).unwrap();
    assert!(log.contains("failed to remove "), "{log}");
    assert!(log.contains("injected cleanup failure"), "{log}");
}
