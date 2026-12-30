//! Reads and writes the rows of any table as JSON. The database itself says which columns there are.

use crate::vault::{Error, Result};
use serde_json::Value;
use sqlx::{AssertSqlSafe, SqliteConnection};

#[derive(Debug, Clone)]
pub(crate) struct Column {
    pub name: String,
    pub kind: String,
}

/// A column that names a row of another table
#[derive(Debug, Clone)]
pub(crate) struct Link {
    pub column: String,
    pub table: String,
    pub required: bool,
    pub cascade: bool,
}

#[derive(Debug, Clone)]
pub(crate) struct Table {
    pub name: String,
    pub key: String,
    pub columns: Vec<Column>,
    pub links: Vec<Link>,
}

/// `space_id` to `spaceId`
fn camel(name: &str) -> String {
    let mut out = String::new();
    let mut up = false;
    for c in name.chars() {
        match c {
            '_' => up = true,
            c if up => {
                out.push(c.to_ascii_uppercase());
                up = false;
            }
            c => out.push(c),
        }
    }
    out
}

impl Table {
    /// `name` has to come from a list in the code.
    pub async fn open(c: &mut SqliteConnection, name: &str) -> Result<Self> {
        let info: Vec<(String, String, bool, i64)> = sqlx::query_as("SELECT name, type, \"notnull\", pk FROM pragma_table_info(?) ORDER BY cid").bind(name).fetch_all(&mut *c).await?;
        let links: Vec<(String, String, String)> = sqlx::query_as("SELECT \"from\", \"table\", on_delete FROM pragma_foreign_key_list(?)").bind(name).fetch_all(c).await?;
        let key = info.iter().find(|(.., pk)| *pk == 1).map(|(name, ..)| name.clone()).ok_or_else(|| Error::msg(format!("There is no table {name}.")))?;
        let links = links
            .into_iter()
            .map(|(column, table, on_delete)| {
                let required = info.iter().any(|(name, _, required, _)| *name == column && *required);
                Link { column, table, required, cascade: on_delete == "CASCADE" }
            })
            .collect();
        let columns = info.into_iter().map(|(name, kind, ..)| Column { name, kind }).collect();
        Ok(Self { name: name.into(), key, columns, links })
    }

    pub fn drop_columns(&mut self, names: &[&str]) {
        self.columns.retain(|c| !names.contains(&c.name.as_str()));
        self.links.retain(|l| !names.contains(&l.column.as_str()));
    }

    fn json(&self, camel_case: bool) -> String {
        let fields = self.columns.iter().map(|Column { name, kind }| {
            let shown = if camel_case { camel(name) } else { name.clone() };
            let value = match kind.as_str() {
                "JSON" => format!("json(\"{name}\")"),
                "BOOLEAN" => format!("json(iif(\"{name}\", 'true', 'false'))"),
                _ => format!("\"{name}\""),
            };
            format!("'{shown}', {value}")
        });
        format!("json_object({})", fields.collect::<Vec<_>>().join(", "))
    }

    async fn read(&self, c: &mut SqliteConnection, camel_case: bool, id: Option<&str>) -> Result<Vec<Value>> {
        let sql = format!("SELECT {} FROM \"{}\" WHERE ?1 IS NULL OR \"{}\" = ?1 ORDER BY rowid", self.json(camel_case), self.name, self.key);
        let rows: Vec<String> = sqlx::query_scalar(AssertSqlSafe(sql)).bind(id).fetch_all(c).await?;
        rows.iter().map(|r| serde_json::from_str(r).map_err(|e| Error::msg(format!("A row of {} could not be read: {e}", self.name)))).collect()
    }

    pub async fn all(&self, c: &mut SqliteConnection, camel_case: bool) -> Result<Vec<Value>> {
        self.read(c, camel_case, None).await
    }

    pub async fn one(&self, c: &mut SqliteConnection, camel_case: bool, id: &str) -> Result<Option<Value>> {
        Ok(self.read(c, camel_case, Some(id)).await?.pop())
    }

    /// Adds the row or replaces the columns that are given.
    pub async fn put(&self, c: &mut SqliteConnection, camel_case: bool, row: &Value) -> Result<()> {
        let shown = |name: &str| if camel_case { camel(name) } else { name.to_string() };
        let given: Vec<&Column> = self.columns.iter().filter(|col| row.get(shown(&col.name)).is_some()).collect();
        for col in given.iter().filter(|col| col.kind == "DATE") {
            if let Some(date) = row[shown(&col.name)].as_str()
                && chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").is_err()
            {
                return Err(Error::msg(format!("{date} is not a valid date.")));
            }
        }
        let list = |f: &dyn Fn(&str) -> String| given.iter().map(|col| f(&col.name)).collect::<Vec<_>>().join(", ");
        let sql = format!(
            "INSERT INTO \"{}\" ({}) VALUES ({}) ON CONFLICT(\"{}\") DO UPDATE SET {}",
            self.name,
            list(&|n| format!("\"{n}\"")),
            list(&|n| format!("json_extract(?1, '$.{}')", shown(n))),
            self.key,
            list(&|n| format!("\"{n}\" = excluded.\"{n}\"")),
        );
        match sqlx::query(AssertSqlSafe(sql)).bind(row.to_string()).execute(c).await {
            Ok(_) => Ok(()),
            Err(sqlx::Error::Database(e)) if e.is_check_violation() => Err(Error::msg(format!("One of the values is out of range ({}).", e.message().trim_start_matches("CHECK constraint failed: ")))),
            Err(sqlx::Error::Database(e)) if e.kind() == sqlx::error::ErrorKind::NotNullViolation => {
                Err(Error::msg(format!("{} is missing.", e.message().trim_start_matches("NOT NULL constraint failed: "))))
            }
            Err(e) => Err(e.into()),
        }
    }

    pub async fn delete(&self, c: &mut SqliteConnection, id: &str) -> Result<()> {
        sqlx::query(AssertSqlSafe(format!("DELETE FROM \"{}\" WHERE \"{}\" = ?", self.name, self.key))).bind(id).execute(c).await?;
        Ok(())
    }
}
