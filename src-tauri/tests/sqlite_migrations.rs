use sarue_unb_lib::{app_migrations, ensure_legacy_sqlite_columns};
use sqlx::{
    migrate::{Migration as SqlxMigration, MigrationType, Migrator},
    sqlite::{SqliteConnectOptions, SqlitePoolOptions},
    Row, SqlSafeStr, SqlitePool,
};
use std::{
    borrow::Cow,
    path::{Path, PathBuf},
    str::FromStr,
};

struct TempDb {
    path: PathBuf,
}

impl TempDb {
    fn new(prefix: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "sarue_sqlite_test_{}_{}",
            prefix,
            rand::random::<u64>()
        ));
        std::fs::create_dir_all(&dir).expect("create temp dir");
        Self {
            path: dir.join("sarue_test.db"),
        }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDb {
    fn drop(&mut self) {
        if let Some(parent) = self.path.parent() {
            let _ = std::fs::remove_dir_all(parent);
        }
    }
}

fn to_sqlx_migrations(max_version: Option<i64>) -> Vec<SqlxMigration> {
    app_migrations()
        .into_iter()
        .filter(|m| max_version.map(|max| m.version <= max).unwrap_or(true))
        .map(|m| {
            SqlxMigration::new(
                m.version,
                Cow::Borrowed(m.description),
                MigrationType::Simple,
                m.sql.into_sql_str(),
                false,
            )
        })
        .collect()
}

fn build_migrator(max_version: Option<i64>) -> Migrator {
    Migrator::with_migrations(to_sqlx_migrations(max_version))
}

async fn open_pool(path: &Path) -> SqlitePool {
    let url = format!("sqlite://{}", path.display());
    let opts = SqliteConnectOptions::from_str(&url)
        .expect("parse sqlite url")
        .create_if_missing(true);
    let pool = SqlitePoolOptions::new()
        .max_connections(1)
        .connect_with(opts)
        .await
        .expect("connect sqlite");
    sqlx::query("PRAGMA journal_mode = WAL;")
        .execute(&pool)
        .await
        .expect("enable wal");
    pool
}

fn hex_encode(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[test]
fn migrations_are_ordered_and_published_checksums_never_change() {
    let migrations = to_sqlx_migrations(None);
    assert!(migrations.len() >= 9);

    for (idx, m) in migrations.iter().enumerate() {
        assert_eq!(m.version, (idx + 1) as i64);
    }

    let pinned_checksums: &[(i64, &str)] = &[
        (
            1,
            "c5f1edfeac673256dc213c0d5c84594b8eed54483dd6e510cb5e94ef364a72a14d0537d838daff94fc2c3afce9e5bb93",
        ),
        (
            2,
            "4c08afcbb7df519d32b140690b71d03ffc3a0e19d390de8381cdc5729297a94987fd830e657cfbd2faab28ba542509c8",
        ),
        (
            3,
            "6192559b1484df31084d23704d7a97d5c8c4901d8114e8f72419929ff82681c29aec490e4f899f9de3d8894dcd0bf397",
        ),
        (
            4,
            "e5928e2d1b52c64e3a1a88296069e15f7941e3f8e1db0c797ce91ad6c6413cef37b406f59afa663ac55f781af3358112",
        ),
        (
            5,
            "18fd2655294a4dd44f10ae7521e60f447814998be61364f628441a4fef9781b97f4d7c086f758a8019133ca3096ed196",
        ),
        (
            6,
            "3aa72c045758af1b6bcd269faad0c76a2b536839b9338960273fc7b4f9ffbc1b0c819da52befc255725678233f8491bb",
        ),
        (
            7,
            "3bc58b9c87aa3edafef236ec3295b9d515b05d1ba0240639511db4be4d1c9e6410c094d41b8dcd9e600782e0d7cc6231",
        ),
        (
            8,
            "1f9058effdf50dfe79a14110a906b1552a4aefb5acf644af81416903fcc7871af498fd62dc17c5f329796514174244a5",
        ),
        (
            9,
            "c4014a41b8ca5be28a39b6ba9618939d7d767c3f4f8deab90e788a0772b23577c6525bcd0688feb6c178908ab7d489db",
        ),
    ];

    for (version, expected_hex) in pinned_checksums {
        let migration = migrations
            .iter()
            .find(|m| m.version == *version)
            .unwrap_or_else(|| panic!("missing published migration v{version}"));
        assert_eq!(
            hex_encode(&migration.checksum),
            *expected_hex,
            "published migration v{version} was modified; add a new numbered migration instead"
        );
    }
}

#[tokio::test]
async fn fresh_db_migrates_cleanly_and_is_idempotent() {
    let db = TempDb::new("fresh");
    let migrator = build_migrator(None);

    let pool = open_pool(db.path()).await;
    migrator.run(&pool).await.expect("initial migrate");
    pool.close().await;

    let reopened = open_pool(db.path()).await;
    migrator
        .run(&reopened)
        .await
        .expect("idempotent re-migrate");

    let applied_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM _sqlx_migrations;")
        .fetch_one(&reopened)
        .await
        .expect("count applied migrations");
    assert_eq!(applied_count as usize, app_migrations().len());

    let indexes: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%' ORDER BY name;",
    )
    .fetch_all(&reopened)
    .await
    .expect("list indexes");

    for required in [
        "idx_courses_platform_name",
        "idx_courses_semester",
        "idx_doc_notifications_course_id",
        "idx_doc_notifications_dismissed_detected",
        "idx_feed_items_due_date",
        "idx_feed_items_hidden_created",
        "idx_feed_items_platform",
        "idx_saved_grades_semester_updated",
        "idx_user_calendar_events_date",
        "idx_user_calendar_events_date_start",
    ] {
        assert!(
            indexes.iter().any(|name| name == required),
            "missing expected index {required}; found: {indexes:?}"
        );
    }

    reopened.close().await;
}

#[tokio::test]
async fn upgrade_from_v1_preserves_all_legacy_user_data() {
    let db = TempDb::new("from_v1");

    {
        let pool = open_pool(db.path()).await;
        build_migrator(Some(1)).run(&pool).await.expect("apply v1");

        sqlx::query("INSERT INTO academic_profile (id, payload, updated_at) VALUES (?, ?, ?);")
            .bind("current")
            .bind(r#"{"matricula":"211000001","ira":4.15}"#)
            .bind("2026-01-10T12:00:00Z")
            .execute(&pool)
            .await
            .expect("seed academic_profile");

        sqlx::query(
            "INSERT INTO courses (id, code, name, semester, platform, professor) VALUES (?, ?, ?, ?, ?, ?);",
        )
        .bind("sigaa-101")
        .bind("CIC0004")
        .bind("ALGORITMOS E PROGRAMAÇÃO DE COMPUTADORES")
        .bind("2026.1")
        .bind("sigaa")
        .bind("Prof. Teste")
        .execute(&pool)
        .await
        .expect("seed courses");

        sqlx::query(
            "INSERT INTO saved_grades (id, name, semester, data, updated_at) VALUES (?, ?, ?, ?, ?);",
        )
        .bind("grade-1")
        .bind("Grade Principal")
        .bind("2026.1")
        .bind(r#"[{"id":"CIC0004-01"}]"#)
        .bind("2026-01-11T10:00:00Z")
        .execute(&pool)
        .await
        .expect("seed saved_grades");

        sqlx::query(
            "INSERT INTO feed_items (id, platform, title, content, course_name, course_code, item_type, created_at, is_completed, is_hidden)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);",
        )
        .bind("item-1")
        .bind("aprender3")
        .bind("Lista 1")
        .bind("Entregar até sexta")
        .bind("APC")
        .bind("CIC0004")
        .bind("assignment")
        .bind("2026-01-12T08:00:00Z")
        .bind(1_i64)
        .bind(0_i64)
        .execute(&pool)
        .await
        .expect("seed feed_items");

        sqlx::query(
            "INSERT INTO course_associations (aprender_course_id, sigaa_course_id, is_ignored, updated_at) VALUES (?, ?, ?, ?);",
        )
        .bind("a3-55")
        .bind("sigaa-101")
        .bind(0_i64)
        .bind("2026-01-12T09:00:00Z")
        .execute(&pool)
        .await
        .expect("seed course_associations");

        sqlx::query("INSERT INTO ira_scenario (id, payload, updated_at) VALUES (?, ?, ?);")
            .bind("default")
            .bind(r#"{"semesters":[{"label":"2026.1"}]}"#)
            .bind("2026-01-12T10:00:00Z")
            .execute(&pool)
            .await
            .expect("seed ira_scenario");

        pool.close().await;
    }

    let pool = open_pool(db.path()).await;
    build_migrator(None)
        .run(&pool)
        .await
        .expect("upgrade v1 -> latest");

    let profile: String =
        sqlx::query_scalar("SELECT payload FROM academic_profile WHERE id = 'current';")
            .fetch_one(&pool)
            .await
            .expect("read academic_profile");
    assert_eq!(profile, r#"{"matricula":"211000001","ira":4.15}"#);

    let grade_name: String =
        sqlx::query_scalar("SELECT name FROM saved_grades WHERE id = 'grade-1';")
            .fetch_one(&pool)
            .await
            .expect("read saved_grades");
    assert_eq!(grade_name, "Grade Principal");

    let feed_row = sqlx::query(
        "SELECT title, is_completed, is_hidden, manually_unarchived, semester, attachments
         FROM feed_items WHERE id = 'item-1';",
    )
    .fetch_one(&pool)
    .await
    .expect("read upgraded feed_items");
    assert_eq!(feed_row.get::<String, _>("title"), "Lista 1");
    assert_eq!(feed_row.get::<i64, _>("is_completed"), 1);
    assert_eq!(feed_row.get::<i64, _>("is_hidden"), 0);
    assert_eq!(feed_row.get::<i64, _>("manually_unarchived"), 0);
    assert_eq!(feed_row.get::<Option<String>, _>("semester"), None);
    assert_eq!(feed_row.get::<Option<String>, _>("attachments"), None);

    let course_docs: Option<String> =
        sqlx::query_scalar("SELECT documents FROM courses WHERE id = 'sigaa-101';")
            .fetch_one(&pool)
            .await
            .expect("read courses.documents");
    assert_eq!(course_docs, None);

    let assoc_sigaa: Option<String> = sqlx::query_scalar(
        "SELECT sigaa_course_id FROM course_associations WHERE aprender_course_id = 'a3-55';",
    )
    .fetch_one(&pool)
    .await
    .expect("read course_associations");
    assert_eq!(assoc_sigaa.as_deref(), Some("sigaa-101"));

    pool.close().await;
}

#[tokio::test]
async fn upgrade_from_v3_preserves_manual_events_and_settings() {
    let db = TempDb::new("from_v3");

    {
        let pool = open_pool(db.path()).await;
        build_migrator(Some(3))
            .run(&pool)
            .await
            .expect("apply v1..v3");

        sqlx::query("INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?);")
            .bind("theme")
            .bind("dark")
            .bind("2026-02-01T12:00:00Z")
            .execute(&pool)
            .await
            .expect("seed app_settings");

        sqlx::query(
            "INSERT INTO user_calendar_events (
                id, title, description, date, start_time, end_time, all_day, category,
                course_code, notify, is_completed, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);",
        )
        .bind("ev-manual-1")
        .bind("Prova 1 de Cálculo 2")
        .bind("Capítulos 1 a 4")
        .bind("2026-05-18")
        .bind("14:00")
        .bind("15:50")
        .bind(0_i64)
        .bind("exam")
        .bind("MAT0026")
        .bind(1_i64)
        .bind(0_i64)
        .bind("2026-02-01T12:00:00Z")
        .bind("2026-02-01T12:00:00Z")
        .execute(&pool)
        .await
        .expect("seed user_calendar_events");

        pool.close().await;
    }

    let pool = open_pool(db.path()).await;
    build_migrator(None)
        .run(&pool)
        .await
        .expect("upgrade v3 -> latest");

    let theme: String = sqlx::query_scalar("SELECT value FROM app_settings WHERE key = 'theme';")
        .fetch_one(&pool)
        .await
        .expect("read app_settings");
    assert_eq!(theme, "dark");

    let event_row = sqlx::query(
        "SELECT title, date, start_time, category, course_code, notify
         FROM user_calendar_events WHERE id = 'ev-manual-1';",
    )
    .fetch_one(&pool)
    .await
    .expect("read user_calendar_events");
    assert_eq!(event_row.get::<String, _>("title"), "Prova 1 de Cálculo 2");
    assert_eq!(event_row.get::<String, _>("date"), "2026-05-18");
    assert_eq!(
        event_row.get::<Option<String>, _>("start_time").as_deref(),
        Some("14:00")
    );
    assert_eq!(event_row.get::<String, _>("category"), "exam");
    assert_eq!(
        event_row.get::<Option<String>, _>("course_code").as_deref(),
        Some("MAT0026")
    );
    assert_eq!(event_row.get::<i64, _>("notify"), 1);

    pool.close().await;
}

#[tokio::test]
async fn upgrade_from_v4_migrates_ru_and_wallet_schema_without_losing_events() {
    let db = TempDb::new("from_v4");

    {
        let pool = open_pool(db.path()).await;
        build_migrator(Some(4))
            .run(&pool)
            .await
            .expect("apply v1..v4");

        sqlx::query(
            "INSERT INTO ru_menus (campus, date, breakfast_json, lunch_json, dinner_json) VALUES (?, ?, ?, ?, ?);",
        )
        .bind("Darcy Ribeiro")
        .bind("2026-03-01")
        .bind("[]")
        .bind("[]")
        .bind("[]")
        .execute(&pool)
        .await
        .expect("seed legacy v4 ru_menus");

        sqlx::query("INSERT INTO student_wallet (matricula, ru_balance) VALUES (?, ?);")
            .bind("211000001")
            .bind(18.5_f64)
            .execute(&pool)
            .await
            .expect("seed legacy v4 student_wallet");

        sqlx::query(
            "INSERT INTO user_calendar_events (
                id, title, date, all_day, category, notify, is_completed, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);",
        )
        .bind("ev-v4")
        .bind("Apresentação de Projeto")
        .bind("2026-06-10")
        .bind(1_i64)
        .bind("presentation")
        .bind(1_i64)
        .bind(0_i64)
        .bind("2026-03-01T10:00:00Z")
        .bind("2026-03-01T10:00:00Z")
        .execute(&pool)
        .await
        .expect("seed event before v5");

        pool.close().await;
    }

    let pool = open_pool(db.path()).await;
    build_migrator(None)
        .run(&pool)
        .await
        .expect("upgrade v4 -> latest");

    let surviving_event: String =
        sqlx::query_scalar("SELECT title FROM user_calendar_events WHERE id = 'ev-v4';")
            .fetch_one(&pool)
            .await
            .expect("event must survive v5");
    assert_eq!(surviving_event, "Apresentação de Projeto");

    sqlx::query("INSERT INTO ru_menus (campus, date, payload, updated_at) VALUES (?, ?, ?, ?);")
        .bind("Darcy Ribeiro")
        .bind("2026-03-02")
        .bind(r#"{"date":"2026-03-02"}"#)
        .bind("2026-03-02T08:00:00Z")
        .execute(&pool)
        .await
        .expect("new v5 ru_menus schema accepts inserts");

    sqlx::query("INSERT INTO student_wallet (id, payload, updated_at) VALUES (?, ?, ?);")
        .bind("current")
        .bind(r#"{"balance":20.0}"#)
        .bind("2026-03-02T08:00:00Z")
        .execute(&pool)
        .await
        .expect("new v5 student_wallet schema accepts inserts");

    pool.close().await;
}

#[tokio::test]
async fn upgrade_from_v6_preserves_google_calendar_and_supports_batch_updates() {
    let db = TempDb::new("from_v6");

    {
        let pool = open_pool(db.path()).await;
        build_migrator(Some(6))
            .run(&pool)
            .await
            .expect("apply v1..v6");

        sqlx::query(
            "INSERT INTO google_calendar_event_map (local_event_id, google_event_id, content_hash, updated_at)
             VALUES (?, ?, ?, ?);",
        )
        .bind("ev-1")
        .bind("gcal-abc-123")
        .bind("hash-1")
        .bind("2026-04-01T12:00:00Z")
        .execute(&pool)
        .await
        .expect("seed google_calendar_event_map");

        for (id, title) in [("f-1", "Tarefa A"), ("f-2", "Tarefa B")] {
            sqlx::query(
                "INSERT INTO feed_items (id, platform, title, content, course_name, course_code, item_type, created_at, is_completed, is_hidden)
                 VALUES (?, 'aprender3', ?, 'desc', 'OAC', 'CIC0099', 'assignment', '2026-04-01T12:00:00Z', 0, 0);",
            )
            .bind(id)
            .bind(title)
            .execute(&pool)
            .await
            .expect("seed feed item");
        }

        pool.close().await;
    }

    let pool = open_pool(db.path()).await;
    build_migrator(None)
        .run(&pool)
        .await
        .expect("upgrade v6 -> latest");

    let gcal_id: String = sqlx::query_scalar(
        "SELECT google_event_id FROM google_calendar_event_map WHERE local_event_id = 'ev-1';",
    )
    .fetch_one(&pool)
    .await
    .expect("read google_calendar_event_map");
    assert_eq!(gcal_id, "gcal-abc-123");

    sqlx::query(
        "UPDATE feed_items
         SET is_completed = CASE id WHEN $1 THEN $2 WHEN $5 THEN $6 ELSE is_completed END,
             is_hidden = CASE id WHEN $1 THEN $3 WHEN $5 THEN $7 ELSE is_hidden END,
             manually_unarchived = CASE id WHEN $1 THEN $4 WHEN $5 THEN $8 ELSE manually_unarchived END
         WHERE id IN ($1, $5);",
    )
    .bind("f-1")
    .bind(1_i64)
    .bind(0_i64)
    .bind(1_i64)
    .bind("f-2")
    .bind(0_i64)
    .bind(1_i64)
    .bind(0_i64)
    .execute(&pool)
    .await
    .expect("batch update feed states");

    let row1 = sqlx::query(
        "SELECT is_completed, is_hidden, manually_unarchived FROM feed_items WHERE id = 'f-1';",
    )
    .fetch_one(&pool)
    .await
    .expect("read f-1");
    assert_eq!(row1.get::<i64, _>("is_completed"), 1);
    assert_eq!(row1.get::<i64, _>("is_hidden"), 0);
    assert_eq!(row1.get::<i64, _>("manually_unarchived"), 1);

    let row2 = sqlx::query(
        "SELECT is_completed, is_hidden, manually_unarchived FROM feed_items WHERE id = 'f-2';",
    )
    .fetch_one(&pool)
    .await
    .expect("read f-2");
    assert_eq!(row2.get::<i64, _>("is_completed"), 0);
    assert_eq!(row2.get::<i64, _>("is_hidden"), 1);
    assert_eq!(row2.get::<i64, _>("manually_unarchived"), 0);

    pool.close().await;
}

fn extract_insert_columns(source: &str, marker: &str) -> Vec<String> {
    let start = source
        .find(marker)
        .unwrap_or_else(|| panic!("missing marker `{marker}` in sqlite-feed.repo.ts"))
        + marker.len();
    let rest = &source[start..];
    let end = rest
        .find(')')
        .unwrap_or_else(|| panic!("missing closing `)` after `{marker}`"));
    rest[..end]
        .split(',')
        .map(|col| col.trim().to_string())
        .filter(|col| !col.is_empty())
        .collect()
}

#[tokio::test]
async fn migrated_schema_matches_sqlite_feed_repo_columns_and_queries() {
    let db = TempDb::new("repo_contract");
    let pool = open_pool(db.path()).await;
    build_migrator(None)
        .run(&pool)
        .await
        .expect("migrate latest");
    ensure_legacy_sqlite_columns(&pool)
        .await
        .expect("ensure legacy columns");

    let repo_src = include_str!("../../src/core/infrastructure/sqlite-feed.repo.ts");
    let events_repo_src = include_str!("../../src/core/infrastructure/sqlite-user-events.repo.ts");

    assert!(
        !repo_src.contains("eslint-disable"),
        "sqlite-feed.repo.ts must not suppress DDL lint rules"
    );

    let checks: [(&str, &str, &str, &str); 5] = [
        (
            "feed_items",
            repo_src,
            "INSERT INTO feed_items (",
            "PRAGMA table_info(feed_items);",
        ),
        (
            "courses",
            repo_src,
            "INSERT OR REPLACE INTO courses (",
            "PRAGMA table_info(courses);",
        ),
        (
            "course_document_notifications",
            repo_src,
            "INSERT OR IGNORE INTO course_document_notifications (",
            "PRAGMA table_info(course_document_notifications);",
        ),
        (
            "course_associations",
            repo_src,
            "INSERT OR REPLACE INTO course_associations (",
            "PRAGMA table_info(course_associations);",
        ),
        (
            "user_calendar_events",
            events_repo_src,
            "INSERT INTO user_calendar_events (",
            "PRAGMA table_info(user_calendar_events);",
        ),
    ];

    for (table, src, marker, pragma_sql) in checks {
        let expected_cols = extract_insert_columns(src, marker);
        assert!(
            !expected_cols.is_empty(),
            "expected non-empty columns for {table}"
        );

        let rows = sqlx::query(pragma_sql)
            .fetch_all(&pool)
            .await
            .unwrap_or_else(|e| panic!("PRAGMA table_info({table}) failed: {e}"));
        let actual_cols: Vec<String> = rows.iter().map(|r| r.get::<String, _>("name")).collect();

        for col in &expected_cols {
            assert!(
                actual_cols.iter().any(|c| c == col),
                "table `{table}` missing column `{col}` required by repository; actual={actual_cols:?}"
            );
        }
    }

    // Executa exatamente a query de saveCourses (incluindo absences, max_absences, teaching_plan e documents)
    sqlx::query(
        "INSERT OR REPLACE INTO courses (
            id, code, name, semester, platform, professor, classroom, schedule, turma,
            unread_count, pending_assignments_count, url, absences, max_absences, teaching_plan, documents
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16);",
    )
    .bind("aprender-31429")
    .bind("CIC0099")
    .bind("CIC0099 - OAC")
    .bind("2026.2")
    .bind("aprender3")
    .bind(Option::<String>::None)
    .bind(Option::<String>::None)
    .bind(Option::<String>::None)
    .bind(Option::<String>::None)
    .bind(0_i64)
    .bind(1_i64)
    .bind(Some("https://aprender3.unb.br/course/view.php?id=31429"))
    .bind(Some(0_i64))
    .bind(Some(7_i64))
    .bind(Option::<String>::None)
    .bind(Some("[]"))
    .execute(&pool)
    .await
    .expect("saveCourses upsert query must succeed against migrated schema");

    // Executa exatamente a query de saveItems (com attachments e semester) contra o schema migrado
    sqlx::query(
        "INSERT INTO feed_items (
            id, platform, title, content, course_name, course_code, author, item_type,
            created_at, due_date, is_completed, is_hidden, external_url, semester, attachments
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            content = excluded.content,
            course_name = excluded.course_name,
            course_code = excluded.course_code,
            author = excluded.author,
            item_type = excluded.item_type,
            created_at = excluded.created_at,
            due_date = excluded.due_date,
            is_completed = MAX(feed_items.is_completed, excluded.is_completed),
            external_url = excluded.external_url,
            semester = COALESCE(excluded.semester, feed_items.semester),
            attachments = COALESCE(excluded.attachments, feed_items.attachments);",
    )
    .bind("aprender-cm-1628446")
    .bind("aprender3")
    .bind("Exercícios RARS - 1")
    .bind("Questionário")
    .bind("CIC0099 - OAC")
    .bind("CIC0099")
    .bind(Option::<String>::None)
    .bind("assignment")
    .bind("2026-12-18T00:00:00Z")
    .bind(Some("2026-12-26T18:49:00Z"))
    .bind(0_i64)
    .bind(0_i64)
    .bind(Some(
        "https://aprender3.unb.br/mod/quiz/view.php?id=1628446",
    ))
    .bind(Some("2026.2"))
    .bind(Some(
        r#"[{"name":"roteiro.pdf","url":"https://aprender3.unb.br/x"}]"#,
    ))
    .execute(&pool)
    .await
    .expect("saveItems upsert query must succeed against migrated schema");

    pool.close().await;
}

#[tokio::test]
async fn upgrade_from_v073_prod_with_preexisting_js_columns_cleans_legacy_data() {
    let db = TempDb::new("from_v073_prod");

    {
        let pool = open_pool(db.path()).await;
        build_migrator(Some(7))
            .run(&pool)
            .await
            .expect("apply v1..v7");

        // Simula colunas que a v0.7.3 já havia adicionado via housekeeping JS
        for sql in [
            "ALTER TABLE courses ADD COLUMN absences INTEGER;",
            "ALTER TABLE courses ADD COLUMN max_absences INTEGER;",
            "ALTER TABLE courses ADD COLUMN teaching_plan TEXT;",
        ] {
            sqlx::query(sql)
                .execute(&pool)
                .await
                .expect("add v0.7.3 cols");
        }

        sqlx::query(
            "INSERT INTO courses (id, code, name, semester, platform, absences, max_absences)
             VALUES ('moodlemat-1', 'MM1', 'Old', '2025.1', 'moodlemat', 0, 10),
                    ('aprender-31429', 'CIC0099', 'CIC0099 - OAC', '2026.2', 'aprender3', 0, 7);",
        )
        .execute(&pool)
        .await
        .expect("seed courses");

        sqlx::query(
            "INSERT INTO feed_items (id, platform, title, content, course_name, course_code, item_type, created_at, is_completed, is_hidden)
             VALUES ('mm-item', 'moodlemat', 'Old', '', 'Old', 'MM1', 'post', '2025-01-01T00:00:00Z', 0, 0),
                    ('teams-banner', 'teams', 'Stay in the know', '', 'Teams', 'TEAMS', 'post', '2026-01-01T00:00:00Z', 0, 0),
                    ('teams-post-1', 'teams', 'Aviso', 'oi', 'OAC', 'CIC0099', 'post', '2026-09-01T10:00:00Z', 0, 0),
                    ('teams-dom-1', 'teams', 'Aviso DOM', 'oi', 'OAC', 'CIC0099', 'post', '2026-09-01T10:00:00Z', 0, 0),
                    ('sigaa-junk', 'sigaa', 'SimpleTogglePanelManager', '', 'OAC', 'CIC0099', 'post', '2026-09-02T10:00:00Z', 0, 0),
                    ('aprender-cm-1628446', 'aprender3', 'Exercícios RARS - 1', '', 'CIC0099 - OAC', 'CIC0099', 'assignment', '2026-12-18T00:00:00Z', 0, 0);",
        )
        .execute(&pool)
        .await
        .expect("seed feed_items");

        pool.close().await;
    }

    let pool = open_pool(db.path()).await;
    build_migrator(None)
        .run(&pool)
        .await
        .expect("upgrade v0.7.3 -> latest must not fail");
    ensure_legacy_sqlite_columns(&pool)
        .await
        .expect("ensure_legacy_sqlite_columns must be idempotent on v0.7.3");

    let surviving_courses: Vec<String> = sqlx::query_scalar("SELECT id FROM courses ORDER BY id;")
        .fetch_all(&pool)
        .await
        .expect("list courses");
    assert_eq!(surviving_courses, vec!["aprender-31429"]);

    let surviving_items: Vec<String> = sqlx::query_scalar("SELECT id FROM feed_items ORDER BY id;")
        .fetch_all(&pool)
        .await
        .expect("list feed_items");
    assert_eq!(surviving_items, vec!["aprender-cm-1628446", "teams-post-1"]);

    pool.close().await;
}

#[tokio::test]
async fn upgrade_from_v6_with_preexisting_courses_documents_recovers_attachments() {
    let db = TempDb::new("from_v6_dirty_362d7af");

    {
        let pool = open_pool(db.path()).await;
        build_migrator(Some(6))
            .run(&pool)
            .await
            .expect("apply v1..v6");

        // Simula o estado do commit 362d7af (courses.documents criado em JS antes da migration 07)
        sqlx::query("ALTER TABLE courses ADD COLUMN documents TEXT;")
            .execute(&pool)
            .await
            .expect("add courses.documents like 362d7af");

        pool.close().await;
    }

    let pool = open_pool(db.path()).await;
    // Mesmo que a migration 07 falhe por duplicate column name: documents,
    // ensure_legacy_sqlite_columns garante todas as colunas necessárias no banco dev.
    let _ = build_migrator(None).run(&pool).await;
    ensure_legacy_sqlite_columns(&pool)
        .await
        .expect("recover missing columns when v7 collided with 362d7af");

    let feed_cols: Vec<String> = sqlx::query("PRAGMA table_info(feed_items);")
        .fetch_all(&pool)
        .await
        .expect("pragma feed_items")
        .into_iter()
        .map(|r| r.get::<String, _>("name"))
        .collect();
    assert!(feed_cols.iter().any(|c| c == "attachments"));
    assert!(feed_cols.iter().any(|c| c == "semester"));
    assert!(feed_cols.iter().any(|c| c == "manually_unarchived"));

    pool.close().await;
}
