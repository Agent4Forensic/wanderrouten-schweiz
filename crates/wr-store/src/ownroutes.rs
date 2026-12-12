//! Own routes ("Meine Routen", planned on the swissTLM3D hiking network) in `user.db`.
//!
//! The route is kept as the JSON object of the frontend (src/state/ownroutes.ts `OwnRoute`): the
//! planner owns its shape, Rust checks the parts every reader relies on and the size. One row per
//! route, list order in `pos` (0 = newest). Moved once from localStorage (`wr.ownroutes.v1`) like
//! the other personal data: one transaction, count verified, then marked as done.

use crate::db::{Result, StoreError};
use crate::time::{iso, now_ms};
use crate::user::UserStore;
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::Serialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

pub const MAX_OWN_ROUTES: usize = 2000;
/// one route as JSON (a 40 km walk with points every few metres stays well below)
pub const MAX_OWN_ROUTE_BYTES: usize = 4_000_000;
pub const MAX_OWN_NAME: usize = 200;
const META_MIGRATED_OWN: &str = "migrated_ownroutes";
/// the old settings mirror kept the list as a `wr.*` setting: removed once the table holds it
pub const OWN_SETTING_KEY: &str = "wr.ownroutes.v1";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnMigration {
    /// true: moved now; false: was moved before (nothing changed)
    pub imported: bool,
    pub count: usize,
}

fn invalid(msg: String) -> StoreError {
    StoreError::Invalid(msg)
}

fn valid_own_id(id: &str) -> bool {
    let b = id.as_bytes();
    !b.is_empty()
        && b.len() <= 100
        && (b[0].is_ascii_lowercase() || b[0].is_ascii_digit())
        && b.iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

fn is_num(v: &Value) -> bool {
    v.as_f64().is_some_and(f64::is_finite)
}

/// Check one route (same rules as `valid` in src/state/ownroutes.ts plus id format and size).
/// Returns (id, name, created, JSON text).
pub fn check_own_route(v: &Value) -> Result<(String, String, String, String)> {
    let o = v
        .as_object()
        .ok_or_else(|| invalid("Eigene Route ist kein Objekt.".into()))?;
    let id = o.get("id").and_then(Value::as_str).unwrap_or_default();
    if !valid_own_id(id) {
        return Err(invalid(format!(
            "Eigene Route: ungültige ID «{}».",
            id.chars().take(40).collect::<String>()
        )));
    }
    let name = o.get("name").and_then(Value::as_str).unwrap_or_default();
    if name.trim().is_empty() || name.chars().count() > MAX_OWN_NAME {
        return Err(invalid(format!(
            "Eigene Route «{id}»: Name fehlt oder zu lang."
        )));
    }
    let walked = o.get("walked").and_then(Value::as_array);
    let walked_ok = walked.is_some_and(|w| {
        w.iter().all(|p| {
            p.as_array()
                .is_some_and(|c| c.len() == 3 && c.iter().all(is_num))
        })
    });
    if !walked_ok || !o.get("drawn").is_some_and(Value::is_array) {
        return Err(invalid(format!(
            "Eigene Route «{id}»: Strecke fehlt oder ist ungültig."
        )));
    }
    if !o.get("km").is_some_and(is_num) {
        return Err(invalid(format!("Eigene Route «{id}»: Länge fehlt.")));
    }
    let created = o
        .get("created")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .chars()
        .take(40)
        .collect::<String>();
    let text = serde_json::to_string(v)?;
    if text.len() > MAX_OWN_ROUTE_BYTES {
        return Err(invalid(format!("Eigene Route «{id}» ist zu gross.")));
    }
    Ok((id.to_owned(), name.to_owned(), created, text))
}

/// Check a whole list: each route, number of routes, no id twice.
pub fn check_own_routes(list: Vec<Value>) -> Result<Vec<Value>> {
    if list.len() > MAX_OWN_ROUTES {
        return Err(invalid(format!(
            "Zu viele eigene Routen (höchstens {MAX_OWN_ROUTES})."
        )));
    }
    let mut seen = HashSet::new();
    for v in &list {
        let (id, ..) = check_own_route(v)?;
        if !seen.insert(id.clone()) {
            return Err(invalid(format!("Eigene Route «{id}» doppelt.")));
        }
    }
    Ok(list)
}

fn read_own(c: &Connection) -> Result<Vec<Value>> {
    let mut st = c.prepare("SELECT data FROM own_route ORDER BY pos, id")?;
    let mut rows = st.query([])?;
    let mut out = Vec::new();
    while let Some(r) = rows.next()? {
        let text: String = r.get(0)?;
        match serde_json::from_str::<Value>(&text) {
            Ok(v) => out.push(v),
            Err(e) => tracing::warn!(error = %e, "Eigene Route in user.db nicht lesbar"),
        }
    }
    Ok(out)
}

/// Replace all own routes by `list` (already checked); unchanged rows keep `updated_at`.
fn replace_own(tx: &Transaction<'_>, list: &[Value], now: i64) -> Result<()> {
    let mut old: HashMap<String, (i64, String)> = HashMap::new();
    {
        let mut st = tx.prepare("SELECT id, pos, data FROM own_route")?;
        let mut rows = st.query([])?;
        while let Some(r) = rows.next()? {
            old.insert(r.get(0)?, (r.get(1)?, r.get(2)?));
        }
    }
    for (pos, v) in list.iter().enumerate() {
        let (id, name, created, text) = check_own_route(v)?;
        let pos = pos as i64;
        match old.remove(&id) {
            Some((p, d)) if d == text => {
                if p != pos {
                    tx.execute(
                        "UPDATE own_route SET pos = ?1 WHERE id = ?2",
                        params![pos, id],
                    )?;
                }
            }
            _ => {
                tx.execute(
                    "INSERT OR REPLACE INTO own_route(id, pos, name, created, data, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![id, pos, name, created, text, now],
                )?;
            }
        }
    }
    for id in old.keys() {
        tx.execute("DELETE FROM own_route WHERE id = ?1", [id])?;
    }
    Ok(())
}

fn count_own(c: &Connection) -> Result<usize> {
    let n: i64 = c.query_row("SELECT count(*) FROM own_route", [], |r| r.get(0))?;
    Ok(n as usize)
}

impl UserStore {
    /// All own routes, newest first (list order of the app).
    pub fn own_routes(&self) -> Result<Vec<Value>> {
        self.db().read(read_own)
    }

    /// Replace all own routes (write-behind from the app). Returns the stored number.
    pub fn set_own_routes(&self, list: Vec<Value>) -> Result<usize> {
        let list = check_own_routes(list)?;
        self.db().write(move |c| {
            let tx = c.transaction()?;
            replace_own(&tx, &list, now_ms())?;
            let n = count_own(&tx)?;
            tx.commit()?;
            Ok(n)
        })
    }

    /// Add or replace routes by id (import); the imported ones come first, the others keep their order.
    pub fn merge_own_routes(&self, list: Vec<Value>) -> Result<usize> {
        let list = check_own_routes(list)?;
        let ids: HashSet<String> = list
            .iter()
            .filter_map(|v| v.get("id").and_then(Value::as_str).map(str::to_owned))
            .collect();
        let mut all = list;
        all.extend(self.own_routes()?.into_iter().filter(|v| {
            v.get("id")
                .and_then(Value::as_str)
                .is_none_or(|id| !ids.contains(id))
        }));
        self.set_own_routes(all)
    }

    /// One-time move of the localStorage list into `user.db`: in one transaction, count verified,
    /// only then marked as done (and the copy in the settings mirror removed). Later calls change
    /// nothing. An invalid route aborts the move (the app keeps using localStorage).
    pub fn migrate_own_routes(&self, legacy: Vec<Value>) -> Result<OwnMigration> {
        let list = check_own_routes(legacy)?;
        self.db().write(move |c| {
            let tx = c.transaction()?;
            let done: Option<String> = tx
                .query_row(
                    "SELECT value FROM meta WHERE key = ?1",
                    [META_MIGRATED_OWN],
                    |r| r.get(0),
                )
                .optional()?;
            if done.is_some() {
                let count = count_own(&tx)?;
                return Ok(OwnMigration {
                    imported: false,
                    count,
                });
            }
            let now = now_ms();
            replace_own(&tx, &list, now)?;
            let got = count_own(&tx)?;
            if got != list.len() {
                return Err(invalid(format!(
                    "Umzug der eigenen Routen abgebrochen: erwartet {}, gespeichert {got}",
                    list.len()
                )));
            }
            tx.execute("DELETE FROM setting WHERE key = ?1", [OWN_SETTING_KEY])?;
            tx.execute(
                "INSERT INTO meta(key, value) VALUES (?1, ?2)",
                params![META_MIGRATED_OWN, iso(now)],
            )?;
            tx.commit()?;
            tracing::info!(count = got, "Eigene Routen aus localStorage übernommen");
            Ok(OwnMigration {
                imported: true,
                count: got,
            })
        })
    }
}
