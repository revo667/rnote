//! New plans and changes to plans as an agent writes them, turned into rows that wait for approval.

use super::records::{self, Records, TABLES};
use crate::{
    rows::Table,
    text,
    vault::{Error, Result, Vault, now},
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sqlx::SqliteConnection;
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use uuid::Uuid;

const ROW_LIMIT: usize = 2000;

/// Columns the app fills in itself
const OWN: [&str; 21] = [
    "id", "plan_id", "x", "y", "width", "height", "position", "color", "icon", "cover", "note_id", "note_ids", "task_id", "task_ids", "event_id", "created_at", "updated_at", "completed_at",
    "archived_at", "started_at", "auto",
];

/// What a table's rows belong to and the column that says so
const PARENTS: [(&str, &str, &str); 9] = [
    ("exercise_sets", "workouts", "workout_id"),
    ("course_topics", "courses", "course_id"),
    ("course_schedule", "courses", "course_id"),
    ("exams", "courses", "course_id"),
    ("study_sessions", "courses", "course_id"),
    ("habit_entries", "habits", "habit_id"),
    ("goal_milestones", "goals", "goal_id"),
    ("reading_entries", "books", "book_id"),
    ("book_quotes", "books", "book_id"),
];

const TARGETS: [&str; 9] = ["calories", "protein", "carbs", "fat", "water", "steps", "sleep", "workout", "weight"];

/// The tables that belong straight to a plan
fn roots(template: &str) -> Option<&'static [&'static str]> {
    Some(match template {
        "mindnotes" => &["mind_cards", "mind_edges"],
        "sport" => &["sport_daily", "workouts", "meals"],
        "academic" => &["courses"],
        "habit" => &["habits"],
        "goals" => &["goals"],
        "reading" => &["books"],
        _ => return None,
    })
}

fn parent(table: &str) -> Option<(&'static str, &'static str)> {
    PARENTS.iter().find(|(name, ..)| *name == table).map(|(_, parent, column)| (*parent, *column))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewRow {
    table: String,
    row: Value,
}

/// `before` holds what the agent worked from. Without `after` the row is deleted.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChangedRow {
    table: String,
    id: String,
    before: Map<String, Value>,
    after: Option<Map<String, Value>>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PlanEdit {
    plan_id: String,
    new: Vec<NewRow>,
    changed: Vec<ChangedRow>,
}

/// An edit with the words that show it to the user
#[derive(Debug)]
pub struct Draft {
    pub title: String,
    pub template: String,
    pub edit: PlanEdit,
    pub summary: String,
    pub before: String,
    pub after: String,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct PlanName {
    pub id: String,
    pub title: String,
    pub kind: String,
    pub space: String,
}

fn list<'v>(call: &'v Value, name: &str) -> Result<Vec<(&'v str, &'v Value)>> {
    let Some(tables) = call.get(name).filter(|v| !v.is_null()) else { return Ok(Vec::new()) };
    let tables = tables.as_object().ok_or_else(|| Error::msg(format!("{name} has to be an object with lists by table.")))?;
    let mut found = Vec::new();
    // Rows come after what they can refer to
    for table in TABLES {
        if let Some(rows) = tables.get(table) {
            let rows = rows.as_array().ok_or_else(|| Error::msg(format!("{table} has to be a list.")))?;
            found.extend(rows.iter().map(|r| (table, r)));
        }
    }
    match tables.keys().find(|k| !TABLES.contains(&k.as_str())) {
        Some(other) => Err(Error::msg(format!("There is no table {other}."))),
        None => Ok(found),
    }
}

fn time_ok(value: &str) -> bool {
    value.len() == 5 && chrono::NaiveTime::parse_from_str(value, "%H:%M").is_ok()
}

/// SQLite takes text for a number, the screens do not.
fn check(table: &str, name: &str, kind: &str, value: &Value) -> Result<()> {
    if value.is_null() {
        return Ok(());
    }
    let wrong = |what: &str| Err(Error::msg(format!("{table}: {name} has to be {what}, not {value}.")));
    let text = value.as_str();
    match kind {
        "INTEGER" if value.as_i64().is_none() => wrong("a whole number"),
        "REAL" if !value.is_number() => wrong("a number"),
        "BOOLEAN" if !value.is_boolean() => wrong("true or false"),
        "DATE" if text.is_none_or(|d| d.len() != 10 || chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_err()) => wrong("a date like 2026-12-31"),
        "TEXT" if text.is_none() => wrong("text"),
        "TEXT" if (name == "time" || name.ends_with("_time")) && !text.is_some_and(time_ok) => wrong("a time like 09:30"),
        "TEXT" if ["title", "name", "exercise", "content"].contains(&name) && text.is_some_and(|t| t.trim().is_empty()) => wrong("some text"),
        "JSON" if name == "schedule" && !value.as_array().is_some_and(|d| !d.is_empty() && d.iter().all(|d| d.as_i64().is_some_and(|d| (1..=7).contains(&d)))) => {
            wrong("a list of days, 1 for Monday to 7 for Sunday")
        }
        "JSON" if name == "tags" && !value.as_array().is_some_and(|t| t.iter().all(Value::is_string)) => wrong("a list of words"),
        _ => Ok(()),
    }
}

fn defaults(table: &str, today: &str) -> Value {
    match table {
        "workouts" => json!({ "status": "planned" }),
        "course_schedule" => json!({ "kind": "class", "recurrence": "weekly", "start_date": today }),
        "study_sessions" => json!({ "status": "done" }),
        "habits" => json!({ "schedule": [1, 2, 3, 4, 5, 6, 7], "start_date": today }),
        "habit_entries" => json!({ "completed": true }),
        "goals" => json!({ "priority": "medium", "status": "active" }),
        "books" => json!({ "status": "want" }),
        "mind_cards" => json!({ "width": 200, "height": 100, "x": 0, "y": 0 }),
        _ => json!({}),
    }
}

/// What follows from the fields that were given
fn complete(table: &str, row: &mut Map<String, Value>, given: &Map<String, Value>) {
    if table == "goals" {
        if given.contains_key("progress") {
            row.insert("auto".into(), false.into());
        }
        if let Some(status) = given.get("status") {
            row.insert("completed_at".into(), if status == "done" { now().into() } else { Value::Null });
        }
    }
    if table == "books" && given.get("status").is_some_and(|s| s == "finished") && !given.contains_key("pages_current") && row.get("pages_total").is_some_and(|p| !p.is_null()) {
        row.insert("pages_current".into(), row["pages_total"].clone());
    }
}

struct Builder<'c> {
    c: &'c mut SqliteConnection,
    plan_id: String,
    template: String,
    today: String,
    tables: HashMap<&'static str, Table>,
    notes: HashMap<String, String>,
    /// Rows of the plan by id, with their table
    known: HashMap<String, (&'static str, Value)>,
    positions: HashMap<&'static str, i64>,
    /// Names given to cards in this call
    refs: HashMap<String, String>,
    edit: PlanEdit,
}

fn name_of(table: &str) -> &'static str {
    TABLES.into_iter().find(|t| *t == table).expect("the table was checked")
}

impl<'c> Builder<'c> {
    async fn new(c: &'c mut SqliteConnection, plan_id: &str, template: &str, today: String) -> Result<Self> {
        let mut tables = HashMap::new();
        for name in TABLES {
            tables.insert(name, Table::open(c, name).await?);
        }
        let titles: Vec<(String, String)> = sqlx::query_as("SELECT title_key, id FROM notes WHERE trashed_at IS NULL").fetch_all(&mut *c).await?;
        let mut positions = HashMap::new();
        let mut known = HashMap::new();
        for (table, row) in records::inside(c, plan_id).await? {
            if let Some(p) = row["position"].as_i64() {
                let last = positions.entry(table).or_insert(p);
                *last = p.max(*last);
            }
            known.insert(row["id"].as_str().unwrap_or_default().to_string(), (table, row));
        }
        let edit = PlanEdit { plan_id: plan_id.into(), ..Default::default() };
        Ok(Self { c, plan_id: plan_id.into(), template: template.into(), today, tables, notes: titles.into_iter().collect(), known, positions, refs: HashMap::new(), edit })
    }

    fn note(&self, title: &Value) -> Result<Value> {
        let title = title.as_str().unwrap_or_default().trim().trim_start_matches("[[").trim_end_matches("]]");
        self.notes.get(&text::title_key(title)).map(|id| id.as_str().into()).ok_or_else(|| Error::msg(format!("There is no note “{title}”.")))
    }

    /// The columns a call may set, checked, and the lists of rows inside it
    fn fields<'v>(&self, table: &'static str, given: &'v Value, new: bool) -> Result<(Map<String, Value>, Vec<(&'static str, &'v Value)>)> {
        let given = given.as_object().ok_or_else(|| Error::msg(format!("An entry of {table} has to be an object.")))?;
        let schema = &self.tables[table];
        let has = |name: &str| schema.columns.iter().any(|c| c.name == name);
        let free = |name: &str| (!OWN.contains(&name) || (table == "books" && name == "started_at")) && !schema.links.iter().any(|l| l.column == name);
        let (mut row, mut inside) = (Map::new(), Vec::new());
        for (key, value) in given {
            let child = TABLES.into_iter().find(|t| t == key && new && (parent(t).is_some_and(|(p, _)| p == table) || (table == "goals" && *t == "goals")));
            if let Some(child) = child {
                let rows = value.as_array().ok_or_else(|| Error::msg(format!("{child} has to be a list.")))?;
                inside.extend(rows.iter().map(|r| (child, r)));
            } else if key == "notes" && has("note_ids") {
                let titles = value.as_array().ok_or_else(|| Error::msg("notes has to be a list of titles."))?;
                row.insert("note_ids".into(), titles.iter().map(|t| self.note(t)).collect::<Result<Vec<_>>>()?.into());
            } else if key == "note" && has("note_id") {
                row.insert("note_id".into(), if value.is_null() { Value::Null } else { self.note(value)? });
            } else if let Some(column) = schema.columns.iter().find(|c| c.name == *key && free(&c.name)) {
                check(table, key, &column.kind, value)?;
                if !value.is_null() || !new {
                    row.insert(key.clone(), value.clone());
                }
            } else if !(new && (key == "ref" && table == "mind_cards" || key == "sets" && table == "exercise_sets" || ["from", "to"].contains(&key.as_str()) && table == "mind_edges" || parent(table).is_some_and(|(_, c)| c == key))) {
                let names: Vec<&str> = schema.columns.iter().map(|c| c.name.as_str()).filter(|n| free(n)).collect();
                return Err(Error::msg(format!("{table} has no field {key} you can set here. It has: {}.", names.join(", "))));
            }
        }
        Ok((row, inside))
    }

    fn card(&self, named: &Value) -> Result<String> {
        let name = named.as_str().unwrap_or_default().trim();
        if let Some(id) = self.refs.get(name) {
            return Ok(id.clone());
        }
        let found: Vec<&String> = self.known.iter().filter(|(id, (table, row))| *table == "mind_cards" && (*id == name || row["content"].as_str().is_some_and(|c| c.trim() == name))).map(|(id, _)| id).collect();
        match found[..] {
            [id] => Ok(id.clone()),
            [] => Err(Error::msg(format!("There is no card “{name}”."))),
            _ => Err(Error::msg(format!("Several cards say “{name}”. Give new cards a ref, or use the id."))),
        }
    }

    fn add(&mut self, table: &'static str, given: &Value, owner: Option<&str>) -> Result<()> {
        let (mut fields, inside) = self.fields(table, given, true)?;
        let link = parent(table);
        if let Some((parent, column)) = link {
            let id = owner.or(given[column].as_str()).ok_or_else(|| Error::msg(format!("{table} go inside an entry of {parent}, or give the {column} of an existing one.")))?;
            if self.known.get(id).is_none_or(|(t, _)| *t != parent) {
                return Err(Error::msg(format!("There is no entry {id} in {parent} of this plan.")));
            }
            fields.insert(column.into(), id.into());
        } else {
            if !roots(&self.template).is_some_and(|r| r.contains(&table)) {
                return Err(Error::msg(format!("A {} plan has no {table}.", self.template)));
            }
            fields.insert("plan_id".into(), self.plan_id.clone().into());
            if table == "goals" && let Some(id) = owner {
                fields.insert("parent_id".into(), id.into());
            }
        }
        // One row for a day: a second one changes the first
        let daily = match table {
            "sport_daily" => Some(self.plan_id.clone()),
            "habit_entries" => fields["habit_id"].as_str().map(String::from),
            _ => None,
        };
        let id = match daily {
            Some(owner) => format!("{owner}:{}", fields.get("date").and_then(Value::as_str).ok_or_else(|| Error::msg(format!("{table}: date is missing.")))?),
            None => Uuid::new_v4().to_string(),
        };
        if self.known.contains_key(&id) {
            fields.retain(|k, _| !["plan_id", "habit_id", "date"].contains(&k.as_str()));
            if table == "habit_entries" {
                fields.entry("completed").or_insert(true.into());
            }
            return self.update(table, &id, fields);
        }
        if table == "mind_edges" {
            for (side, column) in [("from", "source_id"), ("to", "target_id")] {
                fields.insert(column.into(), self.card(&given[side])?.into());
            }
        }
        let mut row = defaults(table, &self.today).as_object().cloned().unwrap_or_default();
        row.extend(fields.clone());
        complete(table, &mut row, &fields);
        let schema = &self.tables[table];
        for stamp in ["created_at", "updated_at"] {
            if schema.columns.iter().any(|c| c.name == stamp) {
                row.insert(stamp.into(), now().into());
            }
        }
        if table == "study_sessions" {
            row.insert("started_at".into(), format!("{}T12:00:00.000Z", row.get("date").and_then(Value::as_str).unwrap_or_default()).into());
        }
        // “sets”: 3 stands for three equal rows
        let times = given["sets"].as_u64().filter(|_| table == "exercise_sets").unwrap_or(1).clamp(1, 50);
        for n in 0..times {
            let id = if n == 0 { id.clone() } else { Uuid::new_v4().to_string() };
            let mut row = row.clone();
            row.insert("id".into(), id.clone().into());
            if self.tables[table].columns.iter().any(|c| c.name == "position") {
                let last = self.positions.entry(table).or_insert(-1);
                *last += 1;
                row.insert("position".into(), (*last).into());
            }
            let row = Value::Object(row);
            self.known.insert(id, (table, row.clone()));
            self.edit.new.push(NewRow { table: table.into(), row });
        }
        if self.edit.new.len() > ROW_LIMIT {
            return Err(Error::msg(format!("One call can add up to {ROW_LIMIT} entries.")));
        }
        if let Some(name) = given["ref"].as_str().filter(|_| table == "mind_cards")
            && self.refs.insert(name.trim().into(), id.clone()).is_some()
        {
            return Err(Error::msg(format!("Two cards have the ref “{name}”.")));
        }
        for (child, given) in inside {
            self.add(child, given, Some(&id))?;
        }
        Ok(())
    }

    fn update(&mut self, table: &'static str, id: &str, fields: Map<String, Value>) -> Result<()> {
        let missing = || Error::msg(format!("There is no entry {id} in {table} of this plan."));
        let row = self.known.get_mut(id).filter(|(t, _)| *t == table).and_then(|(_, row)| row.as_object_mut()).ok_or_else(missing)?;
        let old = row.clone();
        row.extend(fields.clone());
        complete(table, row, &fields);
        let after: Map<String, Value> = row.iter().filter(|(k, v)| old.get(*k) != Some(v)).map(|(k, v)| (k.clone(), v.clone())).collect();
        if after.is_empty() {
            return Ok(());
        }
        // An entry added in this same call is still only a draft
        if let Some(new) = self.edit.new.iter_mut().find(|n| n.row["id"] == id) {
            new.row = Value::Object(row.clone());
            return Ok(());
        }
        let before = after.keys().map(|k| (k.clone(), old.get(k).cloned().unwrap_or_default())).collect();
        self.edit.changed.push(ChangedRow { table: table.into(), id: id.into(), before, after: Some(after) });
        Ok(())
    }

    fn remove(&mut self, table: &'static str, id: &str) -> Result<()> {
        let (_, row) = self.known.get(id).filter(|(t, _)| *t == table).ok_or_else(|| Error::msg(format!("There is no entry {id} in {table} of this plan.")))?;
        let before = row.as_object().cloned().unwrap_or_default();
        self.edit.changed.push(ChangedRow { table: table.into(), id: id.into(), before, after: None });
        Ok(())
    }

    /// Puts new cards in columns that follow their connections, below what is on the board already.
    fn arrange(&mut self) {
        let of = |edit: &PlanEdit, table: &str| edit.new.iter().filter(|n| n.table == table).map(|n| n.row.clone()).collect::<Vec<_>>();
        let (cards, edges) = (of(&self.edit, "mind_cards"), of(&self.edit, "mind_edges"));
        let fresh: HashSet<&str> = cards.iter().filter_map(|c| c["id"].as_str()).collect();
        let bottom = self.known.iter().filter(|(id, (t, _))| *t == "mind_cards" && !fresh.contains(id.as_str())).map(|(_, (_, c))| c["y"].as_f64().unwrap_or(0.0) + c["height"].as_f64().unwrap_or(0.0)).fold(None, |a: Option<f64>, y| Some(a.map_or(y, |a| a.max(y))));
        let top = bottom.map_or(0.0, |y| ((y + 60.0) / 20.0).ceil() * 20.0);
        let mut depth: HashMap<&str, usize> = HashMap::new();
        let targets: HashSet<&str> = edges.iter().filter_map(|e| e["target_id"].as_str()).collect();
        // Cards without anything before them start, then whatever a circle left over
        let starts = cards.iter().filter_map(|c| c["id"].as_str()).filter(|id| !targets.contains(id)).chain(cards.iter().filter_map(|c| c["id"].as_str()));
        for start in starts {
            let mut queue = VecDeque::from([(start, 0)]);
            while let Some((id, d)) = queue.pop_front() {
                if depth.contains_key(id) || !fresh.contains(id) {
                    continue;
                }
                depth.insert(id, d);
                queue.extend(edges.iter().filter(|e| e["source_id"] == id).filter_map(|e| e["target_id"].as_str()).map(|t| (t, d + 1)));
            }
        }
        // Loose cards make a grid
        let loose = edges.is_empty();
        let mut filled: HashMap<usize, usize> = HashMap::new();
        for (i, card) in self.edit.new.iter_mut().filter(|n| n.table == "mind_cards").enumerate() {
            let column = if loose { i % 4 } else { depth.get(card.row["id"].as_str().unwrap_or_default()).copied().unwrap_or(0) };
            let line = filled.entry(column).or_default();
            card.row["x"] = json!(column as f64 * 280.0);
            card.row["y"] = json!(top + *line as f64 * 140.0);
            *line += 1;
        }
    }

    fn settings(&self, call: &Value, old: &Value) -> Result<Option<Value>> {
        let mut settings = old.as_object().cloned().unwrap_or_default();
        if let Some(targets) = call.get("targets").filter(|t| !t.is_null()) {
            let given = targets.as_object().filter(|_| self.template == "sport").ok_or_else(|| Error::msg("targets is an object, for sport plans."))?;
            let mut all = settings.get("targets").and_then(Value::as_object).cloned().unwrap_or_default();
            for (name, value) in given {
                if !TARGETS.contains(&name.as_str()) || !(value.is_null() || value.as_f64().is_some_and(|n| n > 0.0)) {
                    return Err(Error::msg(format!("targets can hold positive numbers for {}.", TARGETS.join(", "))));
                }
                all.insert(name.clone(), value.clone());
            }
            settings.insert("targets".into(), all.into());
        }
        if let Some(minutes) = call.get("daily_minutes").filter(|t| !t.is_null()) {
            if self.template != "academic" || !minutes.as_i64().is_some_and(|m| (1..=1440).contains(&m)) {
                return Err(Error::msg("daily_minutes is a number of minutes, for academic plans."));
            }
            settings.insert("dailyMinutes".into(), minutes.clone());
        }
        let settings = Value::Object(settings);
        Ok(Some(settings).filter(|s| s != old))
    }
}

/// Deletes come last, so an edit may change something next to what it deletes.
pub(crate) async fn apply(c: &mut SqliteConnection, edit: &PlanEdit, records: &mut Records, removed: &mut Vec<String>) -> Result<()> {
    let creates = edit.new.iter().any(|n| n.row["id"] == edit.plan_id.as_str());
    let plans = Table::open(c, "plans").await?;
    if !creates && plans.one(c, false, &edit.plan_id).await?.is_none() {
        return Err(Error::msg("This plan no longer exists."));
    }
    let mut written: Vec<(&str, &str)> = Vec::new();
    for NewRow { table, row } in &edit.new {
        let open = Table::open(c, table).await?;
        let id = row["id"].as_str().unwrap_or_default();
        let owner = parent(table).map(|(parent, column)| (parent, &row[column]));
        if let Some((parent, id)) = owner
            && Table::open(c, parent).await?.one(c, false, id.as_str().unwrap_or_default()).await?.is_none()
        {
            return Err(Error::msg(format!("What a new entry of {table} belongs to no longer exists.")));
        }
        if open.one(c, false, id).await?.is_some() {
            return Err(Error::msg("This plan has changed since the agent read it. Ask the agent again to work from the current plan."));
        }
        open.put(c, false, row).await?;
        written.push((table, id));
    }
    for ChangedRow { table, id, before, after } in edit.changed.iter().filter(|e| e.after.is_some()).chain(edit.changed.iter().filter(|e| e.after.is_none())) {
        records::known(table)?;
        let open = Table::open(c, table).await?;
        let Some(mut row) = open.one(c, false, id).await? else {
            // It went with something deleted just before
            if after.is_none() && removed.contains(id) {
                continue;
            }
            return Err(Error::msg(format!("An entry of {table} no longer exists. Ask the agent again to work from the current plan.")));
        };
        // A later change in the same edit may build on an earlier one
        if after.is_some() && before.iter().any(|(k, v)| row[k] != *v) {
            return Err(Error::msg(format!("“{}” has changed since the agent read it. Ask the agent again to work from the current plan.", line(table, &row))));
        }
        match after {
            Some(after) => {
                for (k, v) in after {
                    row[k] = v.clone();
                }
                if open.columns.iter().any(|c| c.name == "updated_at") {
                    row["updated_at"] = now().into();
                }
                open.put(c, false, &row).await?;
                written.push((table, id));
            }
            None => {
                removed.extend(below(c, table, id).await?);
                open.delete(c, id).await?;
            }
        }
    }
    if !creates {
        sqlx::query("UPDATE plans SET updated_at = ? WHERE id = ?").bind(now()).bind(&edit.plan_id).execute(&mut *c).await?;
        written.push(("plans", &edit.plan_id));
    }
    let mut seen = HashSet::new();
    for (table, id) in written {
        if seen.insert((table, id))
            && let Some(row) = Table::open(c, table).await?.one(c, true, id).await?
        {
            records.entry(table.into()).or_default().push(row);
        }
    }
    Ok(())
}

/// A row and everything that goes with it
async fn below(c: &mut SqliteConnection, table: &str, id: &str) -> Result<Vec<String>> {
    let mut found = vec![id.to_string()];
    let mut ids: HashSet<(String, String)> = HashSet::from([(table.into(), id.into())]);
    for name in &TABLES[1..] {
        let open = Table::open(c, name).await?;
        let rows = open.all(c, false).await?;
        // Goals lie inside goals to any depth
        loop {
            let size = ids.len();
            for row in &rows {
                let key = row["id"].as_str().unwrap_or_default().to_string();
                if open.links.iter().any(|l| l.cascade && row[&l.column].as_str().is_some_and(|to| ids.contains(&(l.table.clone(), to.into())))) && ids.insert((name.to_string(), key.clone())) {
                    found.push(key);
                }
            }
            if ids.len() == size {
                break;
            }
        }
    }
    Ok(found)
}

const DAYS: [&str; 7] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

fn shown(name: &str, value: &Value) -> Option<String> {
    let day = |d: &Value| d.as_u64().and_then(|d| DAYS.get(d as usize - 1)).copied().unwrap_or_default();
    let label = name.replace('_', " ");
    Some(match value {
        Value::Null => return None,
        Value::String(s) if s.is_empty() => return None,
        Value::String(s) if ["title", "name", "exercise", "content", "author", "date", "status", "meal_type", "time", "start_time", "end_time", "kind", "recurrence", "term", "label"].contains(&name) => s.clone(),
        Value::String(s) => format!("{label} {s}"),
        Value::Number(_) if name == "weekday" => day(value).into(),
        Value::Array(list) if list.is_empty() => return None,
        Value::Array(list) if name == "schedule" => list.iter().map(day).collect::<Vec<_>>().join(", "),
        Value::Array(list) if name == "note_ids" => format!("{} linked notes", list.len()),
        Value::Array(list) => format!("{label} {}", list.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(", ")),
        Value::Object(inside) if name == "settings" => inside.iter().filter_map(|(k, v)| shown(if k == "dailyMinutes" { "daily_minutes" } else { k }, v)).collect::<Vec<_>>().join(", "),
        Value::Object(inside) => format!("{label}: {}", inside.iter().filter(|(_, v)| !v.is_null()).map(|(k, v)| format!("{k} {v}")).collect::<Vec<_>>().join(", ")),
        Value::Bool(b) => format!("{label} {}", if *b { "yes" } else { "no" }),
        other => format!("{label} {other}"),
    })
}

/// A row in a few words
fn line(table: &str, row: &Value) -> String {
    let hidden = |k: &str| k != "note_ids" && (OWN.contains(&k) || k.ends_with("_id"));
    let first = ["date", "weekday", "start_time", "end_time", "title", "name", "exercise", "content"];
    let Some(row) = row.as_object() else { return String::new() };
    let mut parts: Vec<String> = first.iter().filter_map(|k| shown(k, row.get(*k)?)).collect();
    parts.extend(row.iter().filter(|(k, v)| !hidden(k) && !first.contains(&k.as_str()) && **v != json!(false) && !(table == "goals" && *k == "progress" && **v == json!(0))).filter_map(|(k, v)| shown(k, v)));
    parts.join(" · ")
}

/// New rows below what they belong to. Equal ones that follow each other become one line.
fn outline(edit: &PlanEdit) -> Vec<String> {
    let fresh: HashSet<&str> = edit.new.iter().filter_map(|n| n.row["id"].as_str()).collect();
    let owner = |n: &NewRow| {
        let id = if n.table == "goals" { n.row["parent_id"].as_str() } else { parent(&n.table).and_then(|(_, column)| n.row[column].as_str()) };
        id.filter(|id| fresh.contains(id)).map(String::from)
    };
    let mut children: BTreeMap<Option<String>, Vec<&NewRow>> = BTreeMap::new();
    for n in edit.new.iter().filter(|n| n.table != "plans") {
        children.entry(owner(n)).or_default().push(n);
    }
    let content: HashMap<&str, &str> = edit.new.iter().filter(|n| n.table == "mind_cards").filter_map(|n| Some((n.row["id"].as_str()?, n.row["content"].as_str()?))).collect();
    fn walk(at: Option<String>, depth: usize, children: &BTreeMap<Option<String>, Vec<&NewRow>>, cards: &HashMap<&str, &str>, out: &mut Vec<(String, usize)>) {
        let mut heading = "";
        for n in children.get(&at).into_iter().flatten() {
            if depth == 0 && n.table != heading {
                heading = &n.table;
                out.push((format!("{}:", heading.replace('_', " ")), 1));
            }
            let mut text = line(&n.table, &n.row);
            if n.table == "mind_edges" {
                let card = |side: &str| n.row[side].as_str().and_then(|id| cards.get(id)).map_or("existing card", |c| c.lines().next().unwrap_or_default());
                text = format!("{} → {}{}", card("source_id"), card("target_id"), if text.is_empty() { text } else { format!(" ({text})") });
            }
            let text = format!("{}{}", "  ".repeat(depth + 1), text.replace('\n', " / "));
            match out.last_mut() {
                Some((last, times)) if *last == text => *times += 1,
                _ => out.push((text, 1)),
            }
            walk(n.row["id"].as_str().map(String::from), depth + 1, children, cards, out);
        }
    }
    let mut out = Vec::new();
    walk(None, 0, &children, &content, &mut out);
    out.into_iter().map(|(text, times)| if times > 1 { format!("{text} ×{times}") } else { text }).collect()
}

fn counted(table: &str, count: usize) -> String {
    let one = match table {
        "mind_cards" => "card",
        "mind_edges" => "connection",
        "sport_daily" => "day",
        "exercise_sets" => "set",
        "course_topics" => "topic",
        "course_schedule" => "weekly slot",
        "goal_milestones" => "milestone",
        "habit_entries" => "habit check",
        "reading_entries" => "reading entry",
        "book_quotes" => "quote",
        "study_sessions" => "study session",
        other => other.trim_end_matches('s'),
    };
    match one {
        one if count == 1 => one.into(),
        "reading entry" => "reading entries".into(),
        one => format!("{one}s"),
    }
}

fn counts(edit: &PlanEdit) -> String {
    let mut found: Vec<(&str, usize)> = Vec::new();
    for n in edit.new.iter().filter(|n| n.table != "plans") {
        match found.iter_mut().find(|(t, _)| *t == n.table) {
            Some((_, count)) => *count += 1,
            None => found.push((&n.table, 1)),
        }
    }
    let changed = edit.changed.iter().filter(|e| e.after.is_some()).count();
    let new = if edit.new.first().is_some_and(|n| n.table == "plans") { "" } else { "new " };
    let mut parts: Vec<String> = found.iter().map(|(t, n)| format!("{n} {new}{}", counted(t, *n))).collect();
    parts.extend((changed > 0).then(|| format!("{changed} changed")));
    parts.extend((edit.changed.len() > changed).then(|| format!("{} deleted", edit.changed.len() - changed)));
    parts.join(" · ")
}

impl Vault {
    /// All plans, roadmaps too
    pub async fn plan_names(&self) -> Result<Vec<PlanName>> {
        let sql = "SELECT p.id, p.title, p.template AS kind, s.name AS space FROM plans p JOIN spaces s ON s.id = p.space_id
                   UNION ALL SELECT r.id, r.title, 'roadmap', s.name FROM roadmaps r JOIN spaces s ON s.id = r.space_id ORDER BY 2";
        Ok(sqlx::query_as(sql).fetch_all(&self.pool).await?)
    }

    /// Works out what a call would write and tries it, without keeping anything. No `plan_id` makes a new plan.
    pub async fn draft_plan(&self, space_id: &str, plan_id: Option<&str>, call: &Value) -> Result<Draft> {
        let today = chrono::Utc::now().with_timezone(&self.timezone().await).format("%Y-%m-%d").to_string();
        let mut tx = self.pool.begin().await?;
        let title = call["title"].as_str().map(str::trim).filter(|t| !t.is_empty());
        let old = match plan_id {
            Some(id) => Some(Table::open(&mut tx, "plans").await?.one(&mut tx, false, id).await?.ok_or_else(|| Error::msg("This plan no longer exists."))?),
            None => None,
        };
        let template = old.as_ref().map_or(&call["kind"], |p| &p["template"]).as_str().unwrap_or_default().to_string();
        if roots(&template).is_none() {
            return Err(Error::msg("kind has to be sport, academic, habit, goals, reading or mindnotes. For a roadmap use create_roadmap."));
        }
        let id = plan_id.map_or_else(|| Uuid::new_v4().to_string(), String::from);
        let mut b = Builder::new(&mut tx, &id, &template, today).await?;
        let title = match &old {
            None => {
                let title = title.ok_or_else(|| Error::msg("title is missing."))?;
                let settings = b.settings(call, &json!({}))?.unwrap_or(json!({}));
                let row = json!({ "id": id, "space_id": space_id, "template": template, "title": title, "settings": settings, "created_at": now(), "updated_at": now() });
                b.edit.new.push(NewRow { table: "plans".into(), row });
                title.to_string()
            }
            Some(plan) => {
                let mut fields = Map::new();
                fields.extend(title.map(|t| ("title".to_string(), t.into())));
                fields.extend(b.settings(call, &plan["settings"])?.map(|s| ("settings".to_string(), s)));
                b.known.insert(id.clone(), ("plans", plan.clone()));
                b.update("plans", &id, fields)?;
                plan["title"].as_str().unwrap_or_default().to_string()
            }
        };
        for (table, row) in list(call, "add")? {
            b.add(name_of(table), row, None)?;
        }
        b.arrange();
        let mut before = Vec::new();
        let mut after = Vec::new();
        for (table, given) in list(call, "change")? {
            let table = name_of(table);
            let id = given["id"].as_str().ok_or_else(|| Error::msg(format!("{table}: id is missing. read_plan shows the ids.")))?;
            let mut given = given.clone();
            given.as_object_mut().map(|g| g.remove("id"));
            let (fields, _) = b.fields(table, &given, false)?;
            if table == "plans" {
                return Err(Error::msg("Give title, targets or daily_minutes next to plan to change the plan itself."));
            }
            b.update(table, id, fields)?;
        }
        for (table, id) in list(call, "remove")? {
            let id = id.as_str().or(id["id"].as_str()).ok_or_else(|| Error::msg("remove holds lists of ids."))?;
            if table == "plans" {
                return Err(Error::msg("Only the user can delete a whole plan."));
            }
            b.remove(name_of(table), id)?;
        }
        let edit = std::mem::take(&mut b.edit);
        let names: HashMap<String, String> = b.known.iter().map(|(id, (table, row))| (id.clone(), line(table, row))).collect();
        if edit.new.is_empty() && edit.changed.is_empty() {
            return Err(Error::msg("This would not change the plan."));
        }
        let inside = |fields: &Map<String, Value>| {
            let shown = fields.iter().filter(|(k, _)| !["auto", "completed_at"].contains(&k.as_str())).map(|(k, v)| match v {
                Value::Null => format!("{} none", k.replace('_', " ")),
                Value::String(s) => format!("{} {s}", k.replace('_', " ")),
                v => shown(k, v).unwrap_or_else(|| format!("{} none", k.replace('_', " "))),
            });
            shown.filter(|t| !t.is_empty()).collect::<Vec<_>>().join(" · ")
        };
        for e in &edit.changed {
            let name = if e.table == "plans" { "Plan".into() } else { names.get(&e.id).cloned().unwrap_or_default() };
            match &e.after {
                Some(fields) => {
                    // The old line shows the old values
                    let mut old = b.known.get(&e.id).map(|(_, row)| row.clone()).unwrap_or_default();
                    for (k, v) in &e.before {
                        old[k] = v.clone();
                    }
                    let old = if e.table == "plans" { "Plan".into() } else { line(&e.table, &old) };
                    before.push(format!("{old}\n    {}", inside(&e.before)));
                    after.push(format!("{name}\n    {}", inside(fields)));
                }
                None => {
                    let more = below(b.c, &e.table, &e.id).await?.len() - 1;
                    before.push(format!("Deletes {}: {name}{}", e.table.replace('_', " "), if more > 0 { format!(" and {more} entries in it") } else { String::new() }));
                }
            }
        }
        if plan_id.is_none() && let Some(settings) = shown("settings", &edit.new[0].row["settings"]).filter(|s| !s.is_empty()) {
            after.push(settings);
        }
        after.extend(outline(&edit));
        apply(&mut tx, &edit, &mut Records::new(), &mut Vec::new()).await?;
        tx.rollback().await?;
        let summary = counts(&edit);
        Ok(Draft { title, template, summary: if summary.is_empty() { "An empty plan".into() } else { summary }, edit, before: before.join("\n"), after: after.join("\n") })
    }
}
