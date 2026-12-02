//! Repository for observation rows.

use crate::Database;
use crate::error::{ErrorKind, Result};
use exn::ResultExt;
use sqlx::SqlitePool;
use std::collections::HashSet;
use time::macros::format_description;
use time::{Date, UtcDateTime};

/// One work's stats as seen on one AO3 page at one time. `None` means the
/// page did not show the value, which is not the same as 0.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Observation {
    /// The client-generated UUIDv7.
    pub id: [u8; 16],
    pub work_id: u64,
    /// Unix seconds.
    pub observed_at: i64,
    pub url: String,
    pub title: String,
    pub authors: Vec<String>,
    pub fandoms: Vec<String>,
    pub rating: Option<String>,
    pub language: Option<String>,
    pub words: Option<u32>,
    pub chapters_written: Option<u32>,
    pub chapters_total: Option<u32>,
    pub kudos: Option<u32>,
    pub bookmarks: Option<u32>,
    pub comments: Option<u32>,
    pub hits: Option<u32>,
    pub completed: Option<bool>,
    pub published: Option<Date>,
    pub updated: Option<Date>,
}

/// The result of storing a batch of observations.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct InsertSummary {
    /// Rows stored by this call.
    pub accepted: usize,
    /// Rows whose ID was already stored, or repeated earlier in the batch.
    pub duplicates: usize,
}

/// Append-only access to the observations table.
///
/// When `dry_run` is enabled, inserts report what they would store without
/// writing anything.
#[derive(Debug, Clone)]
pub struct Repository {
    pool: SqlitePool,
    dry_run: bool,
}

impl From<&Database> for Repository {
    fn from(db: &Database) -> Self {
        Self { pool: db.pool().clone(), dry_run: false }
    }
}

impl Repository {
    pub fn new(pool: SqlitePool, dry_run: bool) -> Self {
        Self { pool, dry_run }
    }

    /// Store a batch of observations in one transaction. A row whose ID is
    /// already stored is skipped, so a client can safely retry a batch.
    pub async fn insert_observations(&self, observations: &[Observation]) -> Result<InsertSummary> {
        if self.dry_run {
            return self.count_new(observations).await;
        }
        let received_at = UtcDateTime::now().unix_timestamp();
        let mut tx = self.pool.begin().await.or_raise(|| ErrorKind::Database)?;
        let mut summary = InsertSummary::default();
        for observation in observations {
            let inserted = sqlx::query(include_str!("../queries/insert_observation.sql"))
                .bind(observation.id.as_slice())
                .bind(i64::try_from(observation.work_id).or_raise(|| ErrorKind::InvalidData("work_id"))?)
                .bind(observation.observed_at)
                .bind(received_at)
                .bind(&observation.url)
                .bind(&observation.title)
                .bind(serde_json::to_string(&observation.authors).or_raise(|| ErrorKind::InvalidData("authors"))?)
                .bind(serde_json::to_string(&observation.fandoms).or_raise(|| ErrorKind::InvalidData("fandoms"))?)
                .bind(&observation.rating)
                .bind(&observation.language)
                .bind(observation.words)
                .bind(observation.chapters_written)
                .bind(observation.chapters_total)
                .bind(observation.kudos)
                .bind(observation.bookmarks)
                .bind(observation.comments)
                .bind(observation.hits)
                .bind(observation.completed)
                .bind(observation.published.map(iso_date).transpose()?)
                .bind(observation.updated.map(iso_date).transpose()?)
                .execute(&mut *tx)
                .await
                .or_raise(|| ErrorKind::Database)?
                .rows_affected();
            if inserted == 0 {
                summary.duplicates += 1;
            } else {
                summary.accepted += 1;
            }
        }
        tx.commit().await.or_raise(|| ErrorKind::Database)?;
        Ok(summary)
    }

    async fn count_new(&self, observations: &[Observation]) -> Result<InsertSummary> {
        let mut seen = HashSet::new();
        let mut summary = InsertSummary::default();
        for observation in observations {
            let stored: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM observations WHERE id = ?)")
                .bind(observation.id.as_slice())
                .fetch_one(&self.pool)
                .await
                .or_raise(|| ErrorKind::Database)?;
            if stored || !seen.insert(observation.id) {
                summary.duplicates += 1;
            } else {
                summary.accepted += 1;
            }
        }
        Ok(summary)
    }
}

fn iso_date(date: Date) -> Result<String> {
    date.format(format_description!("[year]-[month]-[day]")).or_raise(|| ErrorKind::InvalidData("date"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use time::Month;

    fn observation(id: u8) -> Observation {
        Observation {
            id: [id; 16],
            work_id: 12345,
            observed_at: 1_764_633_600,
            url: "https://archiveofourown.org/tags/Example/works".to_string(),
            title: "Example".to_string(),
            authors: vec!["pseud (user)".to_string()],
            fandoms: vec!["Fandom".to_string()],
            rating: Some("Teen And Up Audiences".to_string()),
            language: None,
            words: Some(1000),
            chapters_written: Some(1),
            chapters_total: None,
            kudos: None,
            bookmarks: Some(3),
            comments: None,
            hits: Some(250),
            completed: Some(false),
            published: Some(Date::from_calendar_date(2026, Month::July, 7).unwrap()),
            updated: None,
        }
    }

    async fn make_repository(dry_run: bool) -> Repository {
        let db = Database::connect_in_memory().await.unwrap();
        Repository::new(db.pool().clone(), dry_run)
    }

    async fn count(repo: &Repository) -> i64 {
        sqlx::query_scalar("SELECT COUNT(*) FROM observations").fetch_one(&repo.pool).await.unwrap()
    }

    #[tokio::test]
    async fn test_insert_is_idempotent_on_id() {
        let repo = make_repository(false).await;
        let first = repo.insert_observations(&[observation(1), observation(2)]).await.unwrap();
        assert_eq!(InsertSummary { accepted: 2, duplicates: 0 }, first);

        let retry = repo.insert_observations(&[observation(2), observation(3), observation(3)]).await.unwrap();
        assert_eq!(InsertSummary { accepted: 1, duplicates: 2 }, retry);
        assert_eq!(3, count(&repo).await);
    }

    #[tokio::test]
    async fn test_insert_keeps_missing_values_as_null() {
        let repo = make_repository(false).await;
        repo.insert_observations(&[observation(1)]).await.unwrap();

        let row: (Option<i64>, Option<i64>, Option<String>, Option<String>, String) =
            sqlx::query_as("SELECT kudos, words, published, updated, authors FROM observations")
                .fetch_one(&repo.pool)
                .await
                .unwrap();
        assert_eq!((None, Some(1000), Some("2026-07-07".to_string()), None, r#"["pseud (user)"]"#.to_string()), row);
    }

    #[tokio::test]
    async fn test_dry_run_counts_without_writing() {
        let repo = make_repository(false).await;
        repo.insert_observations(&[observation(1)]).await.unwrap();
        let dry = Repository::new(repo.pool.clone(), true);

        let summary = dry.insert_observations(&[observation(1), observation(2), observation(2)]).await.unwrap();
        assert_eq!(InsertSummary { accepted: 1, duplicates: 2 }, summary);
        assert_eq!(1, count(&repo).await);
    }
}
