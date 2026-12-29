use crate::{
    text,
    vault::{Result, Vault},
};
use serde::Serialize;
use sqlx::SqliteConnection;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub kind: String,
    pub id: String,
    pub excerpt: String,
}

pub(crate) async fn remove(c: &mut SqliteConnection, kind: &str, id: &str) -> Result<()> {
    let row: Option<i64> = sqlx::query_scalar("DELETE FROM search_rows WHERE kind = ? AND id = ? RETURNING row").bind(kind).bind(id).fetch_optional(&mut *c).await?;
    if let Some(row) = row {
        sqlx::query("DELETE FROM search WHERE rowid = ?").bind(row).execute(c).await?;
    }
    Ok(())
}

pub(crate) async fn put(c: &mut SqliteConnection, kind: &str, id: &str, title: &str, body: &str) -> Result<()> {
    remove(c, kind, id).await?;
    let done = sqlx::query("INSERT INTO search VALUES (?, ?, ?, ?)").bind(kind).bind(id).bind(text::fold(title)).bind(text::fold(body)).execute(&mut *c).await?;
    sqlx::query("INSERT INTO search_rows VALUES (?, ?, ?)").bind(kind).bind(id).bind(done.last_insert_rowid()).execute(c).await?;
    Ok(())
}

impl Vault {
    /// Finds every word of the query in any order. The last letters may be missing.
    /// Items that hold the query exactly as typed come first.
    pub async fn search(&self, query: &str, limit: i64) -> Result<Vec<Hit>> {
        let folded = text::fold(query);
        let words: Vec<&str> = folded.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect();
        if words.is_empty() {
            return Ok(Vec::new());
        }
        let matching = words.iter().map(|w| format!("\"{w}\"*")).collect::<Vec<_>>().join(" ");
        let mut c = self.pool.acquire().await?;
        let rows: Vec<(String, String, Option<String>, Option<String>)> = sqlx::query_as(
            "SELECT s.kind, s.id, COALESCE(n.title, t.title, e.title), COALESCE(n.content, t.title, e.notes, e.title)
             FROM search s
             LEFT JOIN notes n ON s.kind = 'note' AND n.id = s.id
             LEFT JOIN tasks t ON s.kind = 'task' AND t.id = s.id
             LEFT JOIN events e ON s.kind = 'event' AND e.id = s.id
             WHERE search MATCH ? ORDER BY bm25(search, 0, 0, 8, 1) LIMIT ?",
        )
        .bind(matching)
        .bind(limit)
        .fetch_all(&mut *c)
        .await?;
        let exact = query.trim().to_lowercase();
        let mut hits: Vec<(bool, Hit)> = rows
            .into_iter()
            .map(|(kind, id, title, body)| {
                let (title, body) = (title.unwrap_or_default(), body.unwrap_or_default());
                let same = title.to_lowercase().contains(&exact) || body.to_lowercase().contains(&exact);
                (!same, Hit { kind, id, excerpt: text::excerpt(&body, words[0]) })
            })
            .collect();
        hits.sort_by_key(|(other, _)| *other);
        Ok(hits.into_iter().map(|(_, hit)| hit).collect())
    }
}
