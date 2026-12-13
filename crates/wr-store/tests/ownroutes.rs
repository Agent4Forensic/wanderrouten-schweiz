use serde_json::{json, Value};
use wr_store::user::{parse_export_full, UserStore};

fn store() -> (tempfile::TempDir, UserStore) {
    let dir = tempfile::tempdir().unwrap();
    let s = UserStore::open(&dir.path().join("user.db")).unwrap();
    (dir, s)
}

fn route(id: &str, name: &str) -> Value {
    json!({
        "id": id,
        "name": name,
        "created": "2026-12-12T10:00:00.000Z",
        "a": { "name": "First", "lon": 8.054, "lat": 46.659 },
        "b": { "name": "Faulhorn", "lon": 8.017, "lat": 46.677 },
        "mode": "back",
        "avoidAlpine": true,
        "walked": [[8.054, 46.659, 2167.0], [8.017, 46.677, 2680.5]],
        "drawn": [{ "cat": 1, "coords": [[8.054, 46.659], [8.017, 46.677]] }],
        "bKm": 5.6,
        "km": 11.2,
        "minutes": 215,
        "up": 535,
        "down": 535,
        "high": 2681,
        "catKm": { "wanderweg": 0, "bergwanderweg": 11.2, "alpinwanderweg": 0 },
        "network": "swissTLM3D Wanderwege 2026-07-28"
    })
}

#[test]
fn migration_once_and_settings_copy_removed() {
    let (_d, s) = store();
    let mut m = std::collections::BTreeMap::new();
    m.insert(
        "wr.ownroutes.v1".to_string(),
        "[]".to_string(), // the old settings mirror
    );
    m.insert("wr.sort.v2".to_string(), "\"near\"".to_string());
    s.set_settings(m).unwrap();

    let legacy = vec![route("own-b", "Zwei"), route("own-a", "Eins")];
    let r = s.migrate_own_routes(legacy.clone()).unwrap();
    assert!(r.imported);
    assert_eq!(r.count, 2);
    assert_eq!(s.own_routes().unwrap(), legacy);
    assert!(!s.settings().unwrap().contains_key("wr.ownroutes.v1"));
    assert!(s.settings().unwrap().contains_key("wr.sort.v2"));
    // second start: nothing moves again
    let r2 = s.migrate_own_routes(vec![]).unwrap();
    assert!(!r2.imported);
    assert_eq!(s.own_routes().unwrap().len(), 2);
}

#[test]
fn invalid_route_aborts_migration() {
    let (_d, s) = store();
    let mut bad = route("own-a", "Eins");
    bad["walked"] = json!([[8.0, 46.0]]); // no height
    assert!(s
        .migrate_own_routes(vec![route("own-b", "Zwei"), bad])
        .is_err());
    assert!(s.own_routes().unwrap().is_empty());
    // not marked: the next start tries again
    assert!(
        s.migrate_own_routes(vec![route("own-b", "Zwei")])
            .unwrap()
            .imported
    );
    assert!(s.set_own_routes(vec![route("Own A!", "x")]).is_err());
    assert!(s
        .set_own_routes(vec![route("own-a", "x"), route("own-a", "y")])
        .is_err());
}

#[test]
fn set_replaces_keeps_order_and_unchanged_rows() {
    let (_d, s) = store();
    s.set_own_routes(vec![route("own-a", "Eins"), route("own-b", "Zwei")])
        .unwrap();
    let stamp = |s: &UserStore, id: &str| -> i64 {
        let id = id.to_owned();
        s.db()
            .read(move |c| {
                Ok(c.query_row(
                    "SELECT updated_at FROM own_route WHERE id = ?1",
                    [id],
                    |r| r.get(0),
                )?)
            })
            .unwrap()
    };
    let b0 = stamp(&s, "own-b");
    std::thread::sleep(std::time::Duration::from_millis(5));
    // new route first, "own-a" renamed, "own-b" unchanged
    let list = vec![
        route("own-c", "Drei"),
        route("own-a", "Eins neu"),
        route("own-b", "Zwei"),
    ];
    assert_eq!(s.set_own_routes(list.clone()).unwrap(), 3);
    assert_eq!(s.own_routes().unwrap(), list);
    assert_eq!(stamp(&s, "own-b"), b0);
    assert_eq!(s.set_own_routes(vec![route("own-b", "Zwei")]).unwrap(), 1);
}

#[test]
fn export_and_import_carry_own_routes() {
    let (_d, s) = store();
    s.set_own_routes(vec![route("own-a", "Eins")]).unwrap();
    let out = s.export_json().unwrap();
    let v: Value = serde_json::from_str(&out).unwrap();
    assert_eq!(v["version"], 2);
    assert_eq!(v["ownRoutes"][0]["name"], "Eins");

    // import merges by id: "own-a" replaced, "own-x" stays
    let (_d2, s2) = store();
    s2.set_own_routes(vec![route("own-x", "Andere"), route("own-a", "Alt")])
        .unwrap();
    s2.import_json(&out).unwrap();
    let names: Vec<String> = s2
        .own_routes()
        .unwrap()
        .iter()
        .map(|r| r["name"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(names, ["Eins", "Andere"]);

    // files without ownRoutes still parse
    let (_, own) = parse_export_full(
        r#"{"app":"wanderrouten-schweiz","version":2,"exported":"2026-12-01T10:00:00Z","user":{}}"#,
    )
    .unwrap();
    assert!(own.is_empty());
    // the hikes of an own route live in "user" under its id
    let (user, _) = parse_export_full(
        r#"{"app":"wanderrouten-schweiz","version":2,"exported":"2026-12-01T10:00:00Z","user":{"own-a":{"hikes":[{"date":"2026-08-01"}]}}}"#,
    )
    .unwrap();
    assert_eq!(user["own-a"].hikes.len(), 1);
}

/// Format 2 of the planner (DECISIONS Nr. 93): point list, end, rides per section and the
/// sections are extra fields – stored and returned unchanged next to format-1 routes.
#[test]
fn format_2_with_rides_is_kept_as_is() {
    let (_d, s) = store();
    let mut v2 = route("own-v2", "Grindelwald – Faulhorn mit Firstbahn");
    let o = v2.as_object_mut().unwrap();
    o.insert("v".into(), json!(2));
    o.insert("end".into(), json!("loop"));
    o.insert(
        "points".into(),
        json!([
            { "name": "Grindelwald (Firstbahn)", "lon": 8.0418, "lat": 46.625 },
            { "name": "First", "lon": 8.0538, "lat": 46.6599, "ride": true },
            { "name": "Faulhorn", "lon": 8.0185, "lat": 46.6767 }
        ]),
    );
    o.insert(
        "sectionRides".into(),
        json!(["w25076686:0>1|w1526161604:0>1|w675817101:0>1", null, null]),
    );
    o.insert(
        "legs".into(),
        json!([
            { "mode": "lift", "ride": "w25076686:0>1", "name": "Firstbahn", "fromName": "Grindelwald (Firstbahn)",
              "toName": "First", "minutes": null, "lines": [[[8.0418, 46.625], [8.0538, 46.6599]]] },
            { "mode": "walk", "from": 0, "to": 1 }
        ]),
    );
    s.set_own_routes(vec![route("own-a", "Alt (Format 1)"), v2.clone()])
        .unwrap();
    let back = s.own_routes().unwrap();
    assert_eq!(back[1], v2);
    assert_eq!(back[0]["mode"], "back");
}
