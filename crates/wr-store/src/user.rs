//! `user.db`: personal data (lists, logged hikes, own rating and note per route) and settings.
//! Mirrors `UserData` of src/types.ts; import/export use the JSON format of src/logic/userio.ts.
//! Valuable: backed up daily with `VACUUM INTO`.

use crate::db::{Db, OpenOptions, Result, StoreError};
use crate::time::{iso, now_ms, ymd};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use rusqlite_migration::{Migrations, M};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};

// limits as in src/logic/hikelog.ts and src/logic/userio.ts
pub const MAX_HIKES_PER_ROUTE: usize = 500;
pub const MAX_HIKE_TEXT: usize = 2000;
pub const MAX_WITH_WHOM: usize = 200;
pub const MAX_DURATION_H: f64 = 72.0;
pub const MAX_NOTE: usize = 5000;
const MAX_SETTING_BYTES: usize = 200_000;
pub const EXPORT_APP: &str = "wanderrouten-schweiz";
pub const EXPORT_VERSION: u32 = 2;
const META_MIGRATED: &str = "migrated_localstorage";

fn migrations() -> Migrations<'static> {
    Migrations::new(vec![
        M::up(
            "CREATE TABLE route_data(
            route_id   TEXT PRIMARY KEY,
            rating     INTEGER CHECK (rating BETWEEN 1 AND 5),
            note       TEXT,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE list_entry(
            route_id TEXT NOT NULL,
            list     TEXT NOT NULL CHECK (list IN ('wish', 'bookmarked')),
            added_at INTEGER NOT NULL,
            PRIMARY KEY(route_id, list)
        );
        CREATE TABLE hike(
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            route_id   TEXT NOT NULL,
            date       TEXT NOT NULL,  -- YYYY-MM-DD
            note       TEXT,
            rating     INTEGER CHECK (rating BETWEEN 1 AND 5),
            with_whom  TEXT,
            duration_h REAL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE INDEX hike_route ON hike(route_id, date);
        CREATE TABLE setting(
            key        TEXT PRIMARY KEY,
            value      TEXT NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE meta(
            key   TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );",
        ),
        // own routes planned on the hiking network (src/state/ownroutes.ts `OwnRoute`), see ownroutes.rs
        M::up(
            "CREATE TABLE own_route(
            id         TEXT PRIMARY KEY,
            pos        INTEGER NOT NULL,  -- list order, 0 = newest
            name       TEXT NOT NULL,
            created    TEXT NOT NULL,
            data       TEXT NOT NULL,     -- the whole route as JSON
            updated_at INTEGER NOT NULL
        );",
        ),
    ])
}

/// One logged hike (src/types.ts `Hike`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Hike {
    pub date: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rating: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub with_whom: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_h: Option<f64>,
}

fn is_false(b: &bool) -> bool {
    !*b
}

/// Personal data of one route (src/types.ts `UserRouteData`). `doneOn` is derived from `hikes`:
/// accepted on input (a lone `doneOn` of v1 files becomes one hike), never stored or written.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RouteData {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rating: Option<i64>,
    #[serde(default, skip_serializing)]
    pub done_on: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub hikes: Vec<Hike>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub wish: bool,
    #[serde(default, skip_serializing_if = "is_false")]
    pub bookmarked: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

impl RouteData {
    fn is_empty(&self) -> bool {
        self.rating.is_none()
            && self.hikes.is_empty()
            && !self.wish
            && !self.bookmarked
            && self.note.is_none()
    }
}

pub type UserData = BTreeMap<String, RouteData>;

/// The export file (src/logic/userio.ts `UserExport`). `ownRoutes` is optional (files without it
/// stay valid, older app versions ignore it).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserExport {
    pub app: String,
    pub version: u32,
    pub exported: String,
    pub user: UserData,
    #[serde(rename = "ownRoutes", default, skip_serializing_if = "Vec::is_empty")]
    pub own_routes: Vec<serde_json::Value>,
}

/// Number of stored items, used to verify an import.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Counts {
    pub routes: i64,
    pub list_entries: i64,
    pub hikes: i64,
}

impl Counts {
    pub fn of(user: &UserData) -> Self {
        let mut c = Counts::default();
        for e in user.values() {
            c.routes += i64::from(e.rating.is_some() || e.note.is_some());
            c.list_entries += i64::from(e.wish) + i64::from(e.bookmarked);
            c.hikes += e.hikes.len() as i64;
        }
        c
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationReport {
    /// true: imported now; false: was migrated before (nothing changed)
    pub imported: bool,
    pub counts: Counts,
}

fn valid_id(id: &str) -> bool {
    let b = id.as_bytes();
    !b.is_empty()
        && b.len() <= 100
        && (b[0].is_ascii_lowercase() || b[0].is_ascii_digit())
        && b.iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'-')
}

/// `YYYY-MM-DD`, a real calendar day between 1900 and 2100 (as `validDate` in hikelog.ts).
pub fn valid_date(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    let num = |r: std::ops::Range<usize>| s.get(r).and_then(|p| p.parse::<u32>().ok());
    let (Some(y), Some(m), Some(d)) = (num(0..4), num(5..7), num(8..10)) else {
        return false;
    };
    if !(1900..=2100).contains(&y) || !(1..=12).contains(&m) || d == 0 {
        return false;
    }
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let days = [
        31,
        if leap { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    d <= days[(m - 1) as usize]
}

fn invalid(msg: String) -> StoreError {
    StoreError::Invalid(msg)
}

fn non_empty(s: &Option<String>) -> Option<String> {
    s.as_ref().filter(|v| !v.is_empty()).cloned()
}

/// Check and normalise user data: limits as in the frontend, hikes sorted by date (stable),
/// a lone `doneOn` becomes one hike, empty fields and empty entries are dropped.
pub fn normalize(user: UserData) -> Result<UserData> {
    let mut out = UserData::new();
    for (id, mut e) in user {
        if !valid_id(&id) {
            return Err(invalid(format!(
                "Ungültige Routen-ID «{}».",
                id.chars().take(40).collect::<String>()
            )));
        }
        if let Some(r) = e.rating {
            if !(1..=5).contains(&r) {
                return Err(invalid(format!(
                    "Eintrag «{id}»: Bewertung muss 1 bis 5 sein."
                )));
            }
        }
        e.note = non_empty(&e.note);
        if e.note
            .as_ref()
            .is_some_and(|n| n.chars().count() > MAX_NOTE)
        {
            return Err(invalid(format!("Eintrag «{id}»: Notiz zu lang.")));
        }
        if let Some(d) = e.done_on.take() {
            if !valid_date(&d) {
                return Err(invalid(format!(
                    "Eintrag «{id}»: Datum muss JJJJ-MM-TT sein."
                )));
            }
            if e.hikes.is_empty() {
                e.hikes.push(Hike {
                    date: d,
                    note: None,
                    rating: None,
                    with_whom: None,
                    duration_h: None,
                });
            }
        }
        if e.hikes.len() > MAX_HIKES_PER_ROUTE {
            return Err(invalid(format!("Eintrag «{id}»: zu viele Wanderungen.")));
        }
        for h in &mut e.hikes {
            if !valid_date(&h.date) {
                return Err(invalid(format!(
                    "Eintrag «{id}»: Datum einer Wanderung muss JJJJ-MM-TT sein."
                )));
            }
            h.note = non_empty(&h.note);
            h.with_whom = non_empty(&h.with_whom);
            if h.note
                .as_ref()
                .is_some_and(|n| n.chars().count() > MAX_HIKE_TEXT)
            {
                return Err(invalid(format!(
                    "Eintrag «{id}»: Notiz einer Wanderung zu lang."
                )));
            }
            if h.with_whom
                .as_ref()
                .is_some_and(|n| n.chars().count() > MAX_WITH_WHOM)
            {
                return Err(invalid(format!("Eintrag «{id}»: «Mit wem» zu lang.")));
            }
            if h.rating.is_some_and(|r| !(1..=5).contains(&r)) {
                return Err(invalid(format!(
                    "Eintrag «{id}»: Bewertung einer Wanderung muss 1 bis 5 sein."
                )));
            }
            if h.duration_h
                .is_some_and(|d| !(d > 0.0 && d <= MAX_DURATION_H))
            {
                return Err(invalid(format!(
                    "Eintrag «{id}»: Zeit einer Wanderung ungültig."
                )));
            }
        }
        e.hikes.sort_by(|a, b| a.date.cmp(&b.date));
        if !e.is_empty() {
            out.insert(id, e);
        }
    }
    Ok(out)
}

/// Parse and check an export file (v1 or v2).
pub fn parse_export(text: &str) -> Result<UserData> {
    Ok(parse_export_full(text)?.0)
}

/// Parse and check an export file including its own routes.
pub fn parse_export_full(text: &str) -> Result<(UserData, Vec<serde_json::Value>)> {
    if text.len() > 5_000_000 {
        return Err(invalid("Datei ist zu gross.".into()));
    }
    let doc: UserExport = serde_json::from_str(text)
        .map_err(|e| invalid(format!("Keine gültige Export-Datei: {e}")))?;
    if doc.app != EXPORT_APP {
        return Err(invalid(
            "Keine Export-Datei von Wanderrouten Schweiz.".into(),
        ));
    }
    if !(1..=EXPORT_VERSION).contains(&doc.version) {
        return Err(invalid(format!(
            "Nicht unterstützte Version ({}).",
            doc.version
        )));
    }
    let own = crate::ownroutes::check_own_routes(doc.own_routes)?;
    Ok((normalize(doc.user)?, own))
}

struct Stamped<T> {
    item: T,
    created_at: i64,
    updated_at: i64,
}

fn read_all(c: &Connection) -> Result<UserData> {
    let mut user = UserData::new();
    let mut st = c.prepare("SELECT route_id, rating, note FROM route_data")?;
    let mut rows = st.query([])?;
    while let Some(r) = rows.next()? {
        let e = user.entry(r.get::<_, String>(0)?).or_default();
        e.rating = r.get(1)?;
        e.note = r.get(2)?;
    }
    let mut st = c.prepare("SELECT route_id, list FROM list_entry")?;
    let mut rows = st.query([])?;
    while let Some(r) = rows.next()? {
        let e = user.entry(r.get::<_, String>(0)?).or_default();
        match r.get::<_, String>(1)?.as_str() {
            "wish" => e.wish = true,
            _ => e.bookmarked = true,
        }
    }
    for (id, hikes) in read_hikes(c)? {
        user.entry(id).or_default().hikes = hikes.into_iter().map(|h| h.item).collect();
    }
    Ok(user)
}

fn read_hikes(c: &Connection) -> Result<HashMap<String, Vec<Stamped<Hike>>>> {
    let mut out: HashMap<String, Vec<Stamped<Hike>>> = HashMap::new();
    let mut st = c.prepare(
        "SELECT route_id, date, note, rating, with_whom, duration_h, created_at, updated_at
         FROM hike ORDER BY route_id, date, id",
    )?;
    let mut rows = st.query([])?;
    while let Some(r) = rows.next()? {
        out.entry(r.get(0)?).or_default().push(Stamped {
            item: Hike {
                date: r.get(1)?,
                note: r.get(2)?,
                rating: r.get(3)?,
                with_whom: r.get(4)?,
                duration_h: r.get(5)?,
            },
            created_at: r.get(6)?,
            updated_at: r.get(7)?,
        });
    }
    Ok(out)
}

/// Replace all user data by `user` (already normalised), keeping `added_at`/`created_at` of
/// unchanged items. Runs inside the given transaction.
fn replace_all(tx: &Transaction<'_>, user: &UserData, now: i64) -> Result<()> {
    // route_data: rating and note
    let mut old: HashMap<String, (Option<i64>, Option<String>)> = HashMap::new();
    {
        let mut st = tx.prepare("SELECT route_id, rating, note FROM route_data")?;
        let mut rows = st.query([])?;
        while let Some(r) = rows.next()? {
            old.insert(r.get(0)?, (r.get(1)?, r.get(2)?));
        }
    }
    for (id, e) in user {
        if e.rating.is_none() && e.note.is_none() {
            continue;
        }
        let cur = (e.rating, e.note.clone());
        if old.remove(id).as_ref() != Some(&cur) {
            tx.execute(
                "INSERT OR REPLACE INTO route_data(route_id, rating, note, updated_at) VALUES (?1, ?2, ?3, ?4)",
                params![id, e.rating, e.note, now],
            )?;
        }
    }
    for id in old.keys() {
        tx.execute("DELETE FROM route_data WHERE route_id = ?1", [id])?;
    }

    // list_entry
    let mut old_lists: Vec<(String, String)> = Vec::new();
    {
        let mut st = tx.prepare("SELECT route_id, list FROM list_entry")?;
        let mut rows = st.query([])?;
        while let Some(r) = rows.next()? {
            old_lists.push((r.get(0)?, r.get(1)?));
        }
    }
    for (id, list) in &old_lists {
        let keep = user
            .get(id)
            .is_some_and(|e| if list == "wish" { e.wish } else { e.bookmarked });
        if !keep {
            tx.execute(
                "DELETE FROM list_entry WHERE route_id = ?1 AND list = ?2",
                params![id, list],
            )?;
        }
    }
    for (id, e) in user {
        for (on, list) in [(e.wish, "wish"), (e.bookmarked, "bookmarked")] {
            if on {
                tx.execute(
                    "INSERT OR IGNORE INTO list_entry(route_id, list, added_at) VALUES (?1, ?2, ?3)",
                    params![id, list, now],
                )?;
            }
        }
    }

    // hikes: rewrite only routes whose hikes changed; unchanged hikes keep their time stamps
    let mut old_hikes = read_hikes(tx)?;
    for (id, e) in user {
        let mut prev = old_hikes.remove(id).unwrap_or_default();
        let same =
            prev.len() == e.hikes.len() && prev.iter().zip(&e.hikes).all(|(a, b)| &a.item == b);
        if same {
            continue;
        }
        tx.execute("DELETE FROM hike WHERE route_id = ?1", [id])?;
        for h in &e.hikes {
            let (created, updated) = match prev.iter().position(|p| &p.item == h) {
                Some(i) => {
                    let p = prev.swap_remove(i);
                    (p.created_at, p.updated_at)
                }
                None => (now, now),
            };
            tx.execute(
                "INSERT INTO hike(route_id, date, note, rating, with_whom, duration_h, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![id, h.date, h.note, h.rating, h.with_whom, h.duration_h, created, updated],
            )?;
        }
    }
    for id in old_hikes.keys() {
        tx.execute("DELETE FROM hike WHERE route_id = ?1", [id])?;
    }
    Ok(())
}

fn count(c: &Connection) -> Result<Counts> {
    let n = |sql: &str| -> Result<i64> { Ok(c.query_row(sql, [], |r| r.get(0))?) };
    Ok(Counts {
        routes: n("SELECT count(*) FROM route_data")?,
        list_entries: n("SELECT count(*) FROM list_entry")?,
        hikes: n("SELECT count(*) FROM hike")?,
    })
}

fn get_meta(c: &Connection, key: &str) -> Result<Option<String>> {
    Ok(
        c.query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0))
            .optional()?,
    )
}

pub struct UserStore {
    db: Db,
}

impl UserStore {
    pub fn open(path: &Path) -> Result<Self> {
        let m = migrations();
        let db = Db::open(
            path,
            OpenOptions {
                migrations: &m,
                readers: 2,
                on_create: "",
            },
        )?;
        Ok(Self { db })
    }

    pub fn db(&self) -> &Db {
        &self.db
    }

    pub fn get_all(&self) -> Result<UserData> {
        self.db.read(read_all)
    }

    pub fn counts(&self) -> Result<Counts> {
        self.db.read(count)
    }

    /// Replace all personal data (checked and normalised first). Returns the stored counts.
    pub fn set_all(&self, user: UserData) -> Result<Counts> {
        let user = normalize(user)?;
        self.db.write(move |c| {
            let tx = c.transaction()?;
            replace_all(&tx, &user, now_ms())?;
            let n = count(&tx)?;
            tx.commit()?;
            Ok(n)
        })
    }

    /// Replace all personal data by the content of an export file (same format as the web app).
    /// Own routes of the file are added or replaced by id; other own routes stay.
    pub fn import_json(&self, text: &str) -> Result<Counts> {
        let (user, own) = parse_export_full(text)?;
        let n = self.set_all(user)?;
        if !own.is_empty() {
            self.merge_own_routes(own)?;
        }
        Ok(n)
    }

    /// Export file, same format as src/logic/userio.ts `exportUserData`.
    pub fn export_json(&self) -> Result<String> {
        let doc = UserExport {
            app: EXPORT_APP.into(),
            version: EXPORT_VERSION,
            exported: iso(now_ms()),
            user: self.get_all()?,
            own_routes: self.own_routes()?,
        };
        Ok(serde_json::to_string_pretty(&doc)? + "\n")
    }

    pub fn is_migrated(&self) -> Result<bool> {
        Ok(self.db.read(|c| get_meta(c, META_MIGRATED))?.is_some())
    }

    /// One-time move of the browser data (export JSON of localStorage) into this database: imported
    /// in one transaction, counts verified, only then marked as done. Later calls change nothing.
    pub fn migrate_from_local_storage(&self, export_json: &str) -> Result<MigrationReport> {
        let user = parse_export(export_json)?;
        let expected = Counts::of(&user);
        self.db.write(move |c| {
            let tx = c.transaction()?;
            if get_meta(&tx, META_MIGRATED)?.is_some() {
                let counts = count(&tx)?;
                return Ok(MigrationReport {
                    imported: false,
                    counts,
                });
            }
            let now = now_ms();
            replace_all(&tx, &user, now)?;
            let got = count(&tx)?;
            if got != expected {
                // dropping `tx` rolls back
                return Err(invalid(format!(
                    "Umzug abgebrochen: erwartet {expected:?}, gespeichert {got:?}"
                )));
            }
            tx.execute(
                "INSERT INTO meta(key, value) VALUES (?1, ?2)",
                params![META_MIGRATED, iso(now)],
            )?;
            tx.commit()?;
            tracing::info!(?got, "Nutzerdaten aus localStorage übernommen");
            Ok(MigrationReport {
                imported: true,
                counts: got,
            })
        })
    }

    pub fn settings(&self) -> Result<BTreeMap<String, String>> {
        self.db.read(|c| {
            let mut st = c.prepare("SELECT key, value FROM setting")?;
            let rows = st
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect::<std::result::Result<BTreeMap<_, _>, _>>()?;
            Ok(rows)
        })
    }

    /// Replace all settings (keys `wr.*`, values JSON text as in localStorage).
    pub fn set_settings(&self, settings: BTreeMap<String, String>) -> Result<()> {
        for (k, v) in &settings {
            if !k.starts_with("wr.") || k.len() > 100 || v.len() > MAX_SETTING_BYTES {
                return Err(invalid(format!(
                    "Ungültige Einstellung «{}».",
                    k.chars().take(40).collect::<String>()
                )));
            }
        }
        self.db.write(move |c| {
            let tx = c.transaction()?;
            let old: BTreeMap<String, String> = {
                let mut st = tx.prepare("SELECT key, value FROM setting")?;
                let rows = st
                    .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
                    .collect::<std::result::Result<_, _>>()?;
                rows
            };
            let now = now_ms();
            for (k, v) in &settings {
                if old.get(k) != Some(v) {
                    tx.execute(
                        "INSERT OR REPLACE INTO setting(key, value, updated_at) VALUES (?1, ?2, ?3)",
                        params![k, v, now],
                    )?;
                }
            }
            for k in old.keys().filter(|k| !settings.contains_key(*k)) {
                tx.execute("DELETE FROM setting WHERE key = ?1", [k])?;
            }
            tx.commit()?;
            Ok(())
        })
    }

    pub fn meta(&self, key: &str) -> Result<Option<String>> {
        self.db.read(|c| get_meta(c, key))
    }

    pub fn set_meta(&self, key: &str, value: &str) -> Result<()> {
        let (k, v) = (key.to_owned(), value.to_owned());
        self.db.write(move |c| {
            c.execute(
                "INSERT OR REPLACE INTO meta(key, value) VALUES (?1, ?2)",
                params![k, v],
            )?;
            Ok(())
        })
    }

    /// Daily backup: `VACUUM INTO <dir>/user-YYYY-MM-DD.db` unless today's file exists; keeps the
    /// newest `keep` backups. Returns the new file, if one was written.
    pub fn backup_daily(&self, dir: &Path, keep: usize) -> Result<Option<PathBuf>> {
        self.backup_for_day(dir, &ymd(now_ms()), keep)
    }

    pub fn backup_for_day(&self, dir: &Path, day: &str, keep: usize) -> Result<Option<PathBuf>> {
        std::fs::create_dir_all(dir)?;
        let file = dir.join(format!("user-{day}.db"));
        let mut written = None;
        if !file.exists() {
            let tmp = dir.join(format!("user-{day}.db.tmp"));
            let _ = std::fs::remove_file(&tmp);
            let target = tmp.to_string_lossy().into_owned();
            self.db.write(move |c| {
                c.execute("VACUUM INTO ?1", [target])?;
                Ok(())
            })?;
            std::fs::rename(&tmp, &file)?;
            tracing::info!(?file, "Sicherung der Nutzerdaten geschrieben");
            written = Some(file);
        }
        let mut all: Vec<PathBuf> = std::fs::read_dir(dir)?
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .is_some_and(|n| n.starts_with("user-") && n.ends_with(".db"))
            })
            .collect();
        all.sort();
        if all.len() > keep {
            for old in &all[..all.len() - keep] {
                std::fs::remove_file(old)?;
            }
        }
        Ok(written)
    }
}
