use crate::vault::{Changes, Error, Result, Vault, now, timezone};
use chrono::{DateTime, Datelike, Days, Duration, Months, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Utc, Weekday};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use std::collections::BTreeSet;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    pub id: String,
    pub uid: String,
    pub space_id: String,
    pub note_id: Option<String>,
    pub title: String,
    pub category: String,
    pub all_day: bool,
    pub start_date: String,
    pub start_time: String,
    /// The last day itself for all-day events
    pub end_date: String,
    pub end_time: String,
    pub timezone: String,
    pub location: Option<String>,
    pub notes: Option<String>,
    pub rrule: Option<String>,
    /// Start dates of the repeats that were taken out, separated by commas
    #[serde(skip)]
    pub exdates: String,
    #[sqlx(skip)]
    pub occurrences: Vec<Occurrence>,
}

/// Local times in the user's time zone, like `2026-12-29T09:30`
#[derive(Debug, Clone, Serialize)]
pub struct Occurrence {
    pub start: String,
    pub end: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventInput {
    pub id: String,
    pub space_id: String,
    pub note_id: Option<String>,
    pub title: String,
    pub category: String,
    #[serde(default)]
    pub all_day: bool,
    pub start_date: String,
    pub start_time: String,
    pub end_date: String,
    pub end_time: String,
    pub timezone: String,
    pub location: Option<String>,
    pub notes: Option<String>,
}

const MINUTE: &str = "%Y-%m-%dT%H:%M";

pub(crate) fn date_time(date: &str, time: &str) -> Result<NaiveDateTime> {
    NaiveDateTime::parse_from_str(&format!("{date}T{time}"), MINUTE).map_err(|_| Error::msg(format!("{date} {time} is not a valid date and time.")))
}

/// The moment a wall clock shows `at`. Times skipped by a clock change move one hour on.
pub(crate) fn moment(tz: Tz, at: NaiveDateTime) -> DateTime<Tz> {
    tz.from_local_datetime(&at)
        .earliest()
        .or_else(|| tz.from_local_datetime(&(at + Duration::hours(1))).earliest())
        .unwrap_or_else(|| tz.from_utc_datetime(&at))
}

fn day_code(code: &str) -> Option<Weekday> {
    Some(match code {
        "MO" => Weekday::Mon,
        "TU" => Weekday::Tue,
        "WE" => Weekday::Wed,
        "TH" => Weekday::Thu,
        "FR" => Weekday::Fri,
        "SA" => Weekday::Sat,
        "SU" => Weekday::Sun,
        _ => return None,
    })
}

/// `values` counted from the start (1, 2...) or from the end (-1, -2...)
fn nth<T: Copy>(values: &[T], n: i64) -> Option<T> {
    match n {
        1.. => values.get(n as usize - 1).copied(),
        0 => None,
        _ => values.len().checked_sub(n.unsigned_abs() as usize).map(|i| values[i]),
    }
}

/// Start dates of a repeating event up to `last`, for the RRULE parts calendars commonly write.
fn repeat(start: NaiveDateTime, tz: Tz, rule: &str, last: NaiveDate) -> Vec<NaiveDate> {
    let part = |name: &str| rule.split(';').find_map(|p| p.split_once('=').filter(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.to_uppercase()));
    let numbers = |name: &str| part(name).map(|v| v.split(',').filter_map(|n| n.parse::<i64>().ok()).collect::<Vec<_>>()).unwrap_or_default();
    let step = part("INTERVAL").and_then(|v| v.parse::<u32>().ok()).filter(|n| (1..=1000).contains(n)).unwrap_or(1);
    let count = part("COUNT").and_then(|v| v.parse::<usize>().ok()).unwrap_or(usize::MAX);
    let until = part("UNTIL").and_then(|v| {
        if v.ends_with('Z') {
            let utc = NaiveDateTime::parse_from_str(&v, "%Y%m%dT%H%M%SZ").ok()?;
            return Some(tz.from_utc_datetime(&utc).naive_local());
        }
        let day = NaiveDate::parse_from_str(v.get(..8)?, "%Y%m%d").ok()?;
        Some(day.and_time(NaiveTime::from_hms_opt(23, 59, 59)?))
    });
    let (months, month_days, picks) = (numbers("BYMONTH"), numbers("BYMONTHDAY"), numbers("BYSETPOS"));
    let days: Vec<(i64, Weekday)> = part("BYDAY")
        .map(|v| v.split(',').filter_map(|d| Some((d.get(..d.len().checked_sub(2)?)?.parse().unwrap_or(0), day_code(d.get(d.len() - 2..)?)?))).collect())
        .unwrap_or_default();
    let first = start.date();
    let freq = part("FREQ").unwrap_or_default();
    let week_start = part("WKST").and_then(|d| day_code(&d)).unwrap_or(Weekday::Mon);

    let month_dates = |year: i32, month: u32| -> Vec<NaiveDate> {
        let Some(day1) = NaiveDate::from_ymd_opt(year, month, 1) else { return Vec::new() };
        let all: Vec<NaiveDate> = day1.iter_days().take_while(|d| d.month() == month).collect();
        let mut found = BTreeSet::new();
        if !days.is_empty() {
            for (n, weekday) in &days {
                let same: Vec<NaiveDate> = all.iter().copied().filter(|d| d.weekday() == *weekday).collect();
                if *n == 0 { found.extend(same) } else { found.extend(nth(&same, *n)) }
            }
            if !month_days.is_empty() {
                let allowed: Vec<NaiveDate> = month_days.iter().filter_map(|n| nth(&all, *n)).collect();
                found.retain(|d| allowed.contains(d));
            }
        } else if !month_days.is_empty() {
            found.extend(month_days.iter().filter_map(|n| nth(&all, *n)));
        } else {
            found.extend(nth(&all, first.day() as i64));
        }
        found.into_iter().collect()
    };

    let mut dates = Vec::new();
    for period in 0..20_000u32 {
        let Some(shift) = period.checked_mul(step) else { break };
        let (begin, mut found) = match freq.as_str() {
            "DAILY" => {
                let Some(day) = first.checked_add_days(Days::new(shift.into())) else { break };
                let fits = (days.is_empty() || days.iter().any(|(_, w)| *w == day.weekday()))
                    && (month_days.is_empty() || month_days.contains(&(day.day() as i64)));
                (day, if fits { vec![day] } else { vec![] })
            }
            "WEEKLY" => {
                let monday = first - Days::new(first.weekday().days_since(week_start).into());
                let Some(week) = monday.checked_add_days(Days::new(shift as u64 * 7)) else { break };
                let on = |d: &NaiveDate| if days.is_empty() { d.weekday() == first.weekday() } else { days.iter().any(|(_, w)| *w == d.weekday()) };
                (week, week.iter_days().take(7).filter(on).collect())
            }
            "MONTHLY" => {
                let Some(month) = first.with_day(1).and_then(|d| d.checked_add_months(Months::new(shift))) else { break };
                (month, month_dates(month.year(), month.month()))
            }
            "YEARLY" => {
                let year = first.year() + shift as i32;
                let Some(begin) = NaiveDate::from_ymd_opt(year, 1, 1) else { break };
                let in_year = if months.is_empty() { vec![first.month() as i64] } else { months.clone() };
                (begin, in_year.iter().flat_map(|m| month_dates(year, *m as u32)).collect())
            }
            _ => return vec![first],
        };
        if begin > last {
            break;
        }
        if !months.is_empty() {
            found.retain(|d| months.contains(&(d.month() as i64)));
        }
        if !picks.is_empty() {
            found = picks.iter().filter_map(|n| nth(&found, *n)).collect::<BTreeSet<_>>().into_iter().collect();
        }
        for day in found.into_iter().filter(|d| *d >= first) {
            if dates.len() >= count || day > last || until.is_some_and(|u| day.and_time(start.time()) > u) {
                return dates;
            }
            dates.push(day);
        }
    }
    dates
}

impl Event {
    pub(crate) fn zone(&self) -> Tz {
        self.timezone.parse().unwrap_or(chrono_tz::UTC)
    }

    /// Fills `occurrences` from one year ago to two years ahead.
    fn expand(&mut self, local: Tz, today: NaiveDate) -> Result<()> {
        let tz = self.zone();
        let start = date_time(&self.start_date, &self.start_time)?;
        let length = date_time(&self.end_date, &self.end_time)? - start;
        let dates = match &self.rrule {
            None => vec![start.date()],
            Some(rule) => {
                let from = today - Days::new(366);
                let mut dates = repeat(start, tz, rule, today + Days::new(731));
                dates.retain(|d| *d >= from && !self.exdates.split(',').any(|x| x == d.to_string()));
                dates
            }
        };
        self.occurrences = dates
            .into_iter()
            .map(|day| {
                let start = day.and_time(start.time());
                let show = |at: NaiveDateTime| {
                    let at = if self.all_day { at } else { moment(tz, at).with_timezone(&local).naive_local() };
                    at.format(MINUTE).to_string()
                };
                Occurrence { start: show(start), end: show(start + length) }
            })
            .collect();
        Ok(())
    }
}

pub(crate) async fn all(c: &mut SqliteConnection) -> Result<Vec<Event>> {
    let local = timezone(c).await;
    let today = Utc::now().with_timezone(&local).date_naive();
    let mut events: Vec<Event> = sqlx::query_as(
        "SELECT id, uid, space_id, note_id, title, category, all_day, start_date, start_time, end_date, end_time, timezone, location, notes, rrule, exdates
         FROM events ORDER BY start_date, start_time",
    )
    .fetch_all(c)
    .await?;
    for event in &mut events {
        event.expand(local, today)?;
    }
    Ok(events)
}

/// Adds the event or replaces the one with the same id. Repeat rules stay as they are.
pub(crate) async fn save(c: &mut SqliteConnection, e: &EventInput) -> Result<()> {
    let title = e.title.trim();
    if title.is_empty() {
        return Err(Error::msg("Type a title for the event first."));
    }
    if e.timezone.parse::<Tz>().is_err() {
        return Err(Error::msg(format!("{} is not a known time zone.", e.timezone)));
    }
    let (start, end) = (date_time(&e.start_date, &e.start_time)?, date_time(&e.end_date, &e.end_time)?);
    if end < start || (end == start && !e.all_day) {
        return Err(Error::msg("The event has to end after it starts."));
    }
    sqlx::query(
        "INSERT INTO events (id, uid, space_id, note_id, title, category, all_day, start_date, start_time, end_date, end_time, timezone, location, notes, created_at, updated_at)
         VALUES (?1, ?1 || '@rnote', ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)
         ON CONFLICT(id) DO UPDATE SET space_id = ?2, note_id = ?3, title = ?4, category = ?5, all_day = ?6, start_date = ?7, start_time = ?8,
           end_date = ?9, end_time = ?10, timezone = ?11, location = ?12, notes = ?13, updated_at = ?14, version = version + 1",
    )
    .bind(&e.id)
    .bind(&e.space_id)
    .bind(&e.note_id)
    .bind(title)
    .bind(&e.category)
    .bind(e.all_day)
    .bind(&e.start_date)
    .bind(&e.start_time)
    .bind(&e.end_date)
    .bind(&e.end_time)
    .bind(&e.timezone)
    .bind(&e.location)
    .bind(&e.notes)
    .bind(now())
    .execute(&mut *c)
    .await?;
    index(c, &e.id).await
}

/// Brings the search in line with the event, also when it is gone.
pub(crate) async fn index(c: &mut SqliteConnection, id: &str) -> Result<()> {
    let found: Option<(String, String)> = sqlx::query_as("SELECT title, TRIM(COALESCE(location, '') || ' ' || COALESCE(notes, '')) FROM events WHERE id = ?").bind(id).fetch_optional(&mut *c).await?;
    match found {
        Some((title, body)) => crate::search::put(c, "event", id, &title, &body).await,
        None => crate::search::remove(c, "event", id).await,
    }
}

impl Vault {
    pub async fn events(&self) -> Result<Vec<Event>> {
        all(&mut *self.pool.acquire().await?).await
    }

    pub async fn save_event(&self, event: EventInput) -> Result<Changes> {
        let mut c = self.pool.acquire().await?;
        save(&mut c, &event).await?;
        Ok(Changes { events: Some(all(&mut c).await?), ..Default::default() })
    }

    pub async fn delete_event(&self, id: &str) -> Result<Changes> {
        let mut c = self.pool.acquire().await?;
        sqlx::query("DELETE FROM events WHERE id = ?").bind(id).execute(&mut *c).await?;
        crate::search::remove(&mut c, "event", id).await?;
        Ok(Changes { events: Some(all(&mut c).await?), ..Default::default() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dates(start: &str, rule: &str, last: &str) -> Vec<String> {
        let start = date_time(start, "09:00").unwrap();
        repeat(start, chrono_tz::Europe::Istanbul, rule, last.parse().unwrap()).iter().map(|d| d.to_string()).collect()
    }

    #[test]
    fn repeats() {
        assert_eq!(dates("2026-12-29", "FREQ=DAILY;COUNT=3", "2027-12-31"), ["2026-12-29", "2026-12-30", "2026-12-31"]);
        assert_eq!(dates("2026-12-29", "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;UNTIL=20270114T060000Z", "2027-12-31"), ["2026-12-29", "2026-12-31", "2027-01-12", "2027-01-14"]);
        assert_eq!(dates("2027-01-31", "FREQ=MONTHLY", "2027-05-31"), ["2027-01-31", "2027-03-31", "2027-05-31"]);
        assert_eq!(dates("2027-01-29", "FREQ=MONTHLY;BYDAY=-1FR", "2027-03-31"), ["2027-01-29", "2027-02-26", "2027-03-26"]);
        assert_eq!(dates("2027-01-29", "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1", "2027-02-28"), ["2027-01-29", "2027-02-26"]);
        assert_eq!(dates("2028-02-29", "FREQ=YEARLY", "2033-01-01"), ["2028-02-29", "2032-02-29"]);
    }
}
