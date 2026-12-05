//! Phase 11 C6: app-wide `library_items` (user-saved presets).
//! Additive migration on `lumen.db`; project rows are untouched.

use crate::defaults::{NodeStates, NodeType, StyleProps};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const LIBRARY_KIND_PRESET: &str = "preset";
pub const LIBRARY_JSON_MAX_BYTES: usize = 16 * 1024;
pub const LIBRARY_MAX_ROWS: i64 = 200;

const STATE_PAINT_KEYS: &[&str] = &[
    "backgroundColor",
    "color",
    "borderColor",
    "opacity",
    "boxShadow",
    "backgroundGradient",
    "textGradient",
    "filter",
    "backdropFilter",
    "transform",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryItem {
    pub kind: String,
    pub id: String,
    pub name: String,
    pub json: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PresetSource {
    kind: String,
}

/// Serde shape for a style preset (built-in or user). Used only for validation.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StylePresetWire {
    format_version: u32,
    id: String,
    name: String,
    name_en: String,
    category: String,
    applies_to: Vec<NodeType>,
    style: StyleProps,
    #[serde(default)]
    states: Option<NodeStates>,
    source: PresetSource,
    #[serde(default)]
    note: Option<String>,
}

/// Additive: safe on fresh and existing DBs.
pub fn migrate_library(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS library_items (
            kind TEXT NOT NULL,
            id TEXT PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            json TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_library_items_kind ON library_items(kind);",
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn now_unix_ms() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn reject_layout_in_states(raw: &Value) -> Result<(), String> {
    let Some(states) = raw.get("states") else {
        return Ok(());
    };
    if states.is_null() {
        return Ok(());
    }
    let obj = states
        .as_object()
        .ok_or_else(|| "สถานะของพรีเซ็ต (states) ต้องเป็นอ็อบเจกต์".to_string())?;
    for (name, style) in obj {
        if !matches!(name.as_str(), "hover" | "active" | "focusVisible") {
            return Err(format!("พรีเซ็ตมีสถานะที่ไม่รู้จัก: {name}"));
        }
        let style_obj = style
            .as_object()
            .ok_or_else(|| format!("สถานะ {name} ของพรีเซ็ตต้องเป็นอ็อบเจกต์"))?;
        for key in style_obj.keys() {
            if !STATE_PAINT_KEYS.contains(&key.as_str()) {
                return Err(format!(
                    "สถานะ {name} ใช้คีย์ {key} ไม่ได้ (คีย์เลย์เอาต์หรือคีย์ที่ไม่อนุญาต)"
                ));
            }
        }
    }
    Ok(())
}

/// Validate preset JSON before store. Rejects hostile / oversized payloads.
pub fn validate_preset_json(json: &str) -> Result<(), String> {
    parse_preset_json(json).map(|_| ())
}

fn parse_preset_json(json: &str) -> Result<StylePresetWire, String> {
    if json.len() > LIBRARY_JSON_MAX_BYTES {
        return Err(format!(
            "ไฟล์ JSON ของพรีเซ็ตใหญ่เกิน {LIBRARY_JSON_MAX_BYTES} ไบต์"
        ));
    }
    let raw: Value =
        serde_json::from_str(json).map_err(|e| format!("อ่าน JSON ของพรีเซ็ตไม่ได้: {e}"))?;
    reject_layout_in_states(&raw)?;
    let wire: StylePresetWire =
        serde_json::from_value(raw).map_err(|e| format!("รูปแบบพรีเซ็ตไม่ถูกต้อง: {e}"))?;
    if wire.format_version != 1 {
        return Err("เวอร์ชันรูปแบบพรีเซ็ต (formatVersion) ต้องเป็น 1".into());
    }
    if wire.id.trim().is_empty() || wire.id.len() > 64 {
        return Err("รหัสพรีเซ็ต (id) ไม่ถูกต้อง".into());
    }
    if wire.name.trim().is_empty() || wire.name.len() > 80 {
        return Err("ชื่อพรีเซ็ต (name) ไม่ถูกต้อง".into());
    }
    if !matches!(
        wire.category.as_str(),
        "button" | "card" | "surface"
    ) {
        return Err("หมวดของพรีเซ็ต (category) ไม่ถูกต้อง".into());
    }
    if wire.applies_to.is_empty() {
        return Err("ยังไม่ได้ระบุชนิดองค์ประกอบที่พรีเซ็ตใช้ได้ (appliesTo)".into());
    }
    if !matches!(wire.source.kind.as_str(), "original" | "user") {
        return Err("ที่มาของพรีเซ็ต (source.kind) ไม่ถูกต้อง".into());
    }
    Ok(wire)
}

pub fn library_list(conn: &Connection, kind: &str) -> Result<Vec<LibraryItem>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT kind, id, name, json, created_at FROM library_items
             WHERE kind = ?1
             ORDER BY created_at DESC, name ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![kind], |row| {
            Ok(LibraryItem {
                kind: row.get(0)?,
                id: row.get(1)?,
                name: row.get(2)?,
                json: row.get(3)?,
                created_at: row.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn library_put(
    conn: &Connection,
    kind: &str,
    id: &str,
    name: &str,
    json: &str,
) -> Result<LibraryItem, String> {
    if kind != LIBRARY_KIND_PRESET {
        return Err(format!("ไม่รองรับคลังประเภท {kind}"));
    }
    let id = id.trim();
    let name = name.trim();
    if id.is_empty() || id.len() > 64 {
        return Err("รหัสไม่ถูกต้อง".into());
    }
    if name.is_empty() || name.len() > 80 {
        return Err("ชื่อไม่ถูกต้อง".into());
    }
    let wire = parse_preset_json(json)?;
    if wire.id != id {
        return Err("รหัสต้องตรงกับรหัสในพรีเซ็ต".into());
    }
    // Cap rows: allow update of existing without counting against the limit.
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM library_items WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    if existing.is_none() {
        let count: i64 = conn
            .query_row("SELECT count(*) FROM library_items", [], |r| r.get(0))
            .map_err(|e| e.to_string())?;
        if count >= LIBRARY_MAX_ROWS {
            return Err(format!("คลังเต็ม (สูงสุด {LIBRARY_MAX_ROWS} รายการ) ลบรายการที่ไม่ใช้ก่อนแล้วลองใหม่"));
        }
    }
    let created_at = now_unix_ms();
    conn.execute(
        "INSERT INTO library_items (kind, id, name, json, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(id) DO UPDATE SET
           kind = excluded.kind,
           name = excluded.name,
           json = excluded.json",
        params![kind, id, name, json, created_at],
    )
    .map_err(|e| e.to_string())?;
    let created_at: i64 = conn
        .query_row(
            "SELECT created_at FROM library_items WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(LibraryItem {
        kind: kind.to_string(),
        id: id.to_string(),
        name: name.to_string(),
        json: json.to_string(),
        created_at,
    })
}

pub fn library_delete(conn: &Connection, id: &str) -> Result<bool, String> {
    let n = conn
        .execute("DELETE FROM library_items WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(n > 0)
}

#[cfg(test)]
#[path = "library_tests.rs"]
mod library_tests;
