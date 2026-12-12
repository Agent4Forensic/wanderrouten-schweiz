use wr_store::user::{parse_export, Counts, UserStore};

const EXPORT: &str = r#"{
  "app": "wanderrouten-schweiz",
  "version": 2,
  "exported": "2026-12-01T10:00:00.000Z",
  "user": {
    "eiger-trail": {
      "rating": 5,
      "hikes": [
        { "date": "2025-08-02", "note": "Nebel", "rating": 4, "withWhom": "Anna", "durationH": 2.5 },
        { "date": "2024-07-01" }
      ],
      "bookmarked": true,
      "note": "schön"
    },
    "lavaux": { "wish": true },
    "old-v1": { "doneOn": "2023-05-04" }
  }
}"#;

fn store() -> (tempfile::TempDir, UserStore) {
    let dir = tempfile::tempdir().unwrap();
    let s = UserStore::open(&dir.path().join("user.db")).unwrap();
    (dir, s)
}

#[test]
fn migration_once_with_verified_counts() {
    let (_d, s) = store();
    assert!(!s.is_migrated().unwrap());
    let r = s.migrate_from_local_storage(EXPORT).unwrap();
    assert!(r.imported);
    assert_eq!(
        r.counts,
        Counts {
            routes: 1,
            list_entries: 2,
            hikes: 3
        }
    );
    assert!(s.is_migrated().unwrap());
    // second start: nothing is imported again, even with other content
    let r2 = s
        .migrate_from_local_storage(
            r#"{"app":"wanderrouten-schweiz","version":2,"exported":"2026-12-01T10:00:00Z","user":{}}"#,
        )
        .unwrap();
    assert!(!r2.imported);
    assert_eq!(s.counts().unwrap().hikes, 3);
    let u = s.get_all().unwrap();
    // hikes sorted by date, v1 doneOn became a hike
    assert_eq!(u["eiger-trail"].hikes[0].date, "2024-07-01");
    assert_eq!(u["old-v1"].hikes[0].date, "2023-05-04");
    assert_eq!(u["eiger-trail"].hikes[1].with_whom.as_deref(), Some("Anna"));
}

#[test]
fn invalid_import_changes_nothing() {
    let (_d, s) = store();
    let bad = EXPORT.replace("\"rating\": 5", "\"rating\": 9");
    assert!(s.migrate_from_local_storage(&bad).is_err());
    assert!(!s.is_migrated().unwrap());
    assert_eq!(s.counts().unwrap(), Counts::default());
    assert!(parse_export(r#"{"app":"x","version":2,"exported":"","user":{}}"#).is_err());
    assert!(parse_export(&EXPORT.replace("lavaux", "Lavaux!")).is_err());
}

#[test]
fn export_round_trip_same_format() {
    let (_d, s) = store();
    s.import_json(EXPORT).unwrap();
    let out = s.export_json().unwrap();
    let v: serde_json::Value = serde_json::from_str(&out).unwrap();
    assert_eq!(v["app"], "wanderrouten-schweiz");
    assert_eq!(v["version"], 2);
    // doneOn is not written (derived from hikes), false/empty fields are left out
    assert!(v["user"]["old-v1"].get("doneOn").is_none());
    assert!(v["user"]["lavaux"].get("bookmarked").is_none());
    assert_eq!(v["user"]["eiger-trail"]["hikes"][1]["durationH"], 2.5);
    let (_d2, s2) = store();
    s2.import_json(&out).unwrap();
    assert_eq!(s2.get_all().unwrap(), s.get_all().unwrap());
}

#[test]
fn set_all_replaces_and_keeps_timestamps() {
    let (_d, s) = store();
    s.import_json(EXPORT).unwrap();
    let created = |s: &UserStore| -> Vec<i64> {
        s.db()
            .read(|c| {
                let mut st = c.prepare("SELECT created_at FROM hike ORDER BY id")?;
                let v = st
                    .query_map([], |r| r.get(0))?
                    .collect::<Result<Vec<i64>, _>>()?;
                Ok(v)
            })
            .unwrap()
    };
    let before = created(&s);
    std::thread::sleep(std::time::Duration::from_millis(5));
    let mut u = s.get_all().unwrap();
    u.remove("lavaux");
    u.get_mut("old-v1").unwrap().wish = true;
    let n = s.set_all(u.clone()).unwrap();
    assert_eq!(
        n,
        Counts {
            routes: 1,
            list_entries: 2,
            hikes: 3
        }
    );
    assert_eq!(s.get_all().unwrap(), u);
    assert_eq!(created(&s), before);
}

#[test]
fn settings_replace() {
    let (_d, s) = store();
    let mut m = std::collections::BTreeMap::new();
    m.insert("wr.sort.v2".to_string(), "\"near\"".to_string());
    m.insert("wr.map.v2".to_string(), "{}".to_string());
    s.set_settings(m.clone()).unwrap();
    assert_eq!(s.settings().unwrap(), m);
    m.remove("wr.map.v2");
    s.set_settings(m.clone()).unwrap();
    assert_eq!(s.settings().unwrap(), m);
    let mut bad = m.clone();
    bad.insert("secret".into(), "1".into());
    assert!(s.set_settings(bad).is_err());
}

#[test]
fn daily_backup_keeps_14() {
    let (d, s) = store();
    s.import_json(EXPORT).unwrap();
    let dir = d.path().join("backups");
    for day in 1..=20 {
        s.backup_for_day(&dir, &format!("2026-11-{day:02}"), 14)
            .unwrap();
    }
    // same day again: no new file
    assert!(s.backup_for_day(&dir, "2026-11-20", 14).unwrap().is_none());
    let mut files: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().file_name())
        .collect();
    files.sort();
    assert_eq!(files.len(), 14);
    assert_eq!(files[0].to_str().unwrap(), "user-2026-11-07.db");
    // a backup is a complete database
    let b = UserStore::open(&dir.join("user-2026-11-20.db")).unwrap();
    assert_eq!(b.counts().unwrap().hikes, 3);
}
