//! Reads and writes iCalendar files.

use crate::{
    calendar::{self, Event, moment},
    vault::{Changes, Error, Result, Vault, now, timezone},
};
use chrono::{DateTime, Days, Duration, NaiveDate, NaiveDateTime, Offset, TimeZone, Utc};
use chrono_tz::{OffsetComponents, Tz};
use std::collections::BTreeMap;

struct Line {
    name: String,
    params: Vec<(String, String)>,
    value: String,
}

impl Line {
    fn param(&self, name: &str) -> Option<&str> {
        self.params.iter().find(|(k, _)| k == name).map(|(_, v)| v.as_str())
    }
}

fn parse_line(text: &str) -> Option<Line> {
    let mut quoted = false;
    let mut cuts = Vec::new();
    let mut colon = None;
    for (i, c) in text.char_indices() {
        match c {
            '"' => quoted = !quoted,
            ';' if !quoted => cuts.push(i),
            ':' if !quoted => {
                colon = Some(i);
                break;
            }
            _ => {}
        }
    }
    let colon = colon?;
    cuts.push(colon);
    let params = cuts.windows(2).filter_map(|w| text[w[0] + 1..w[1]].split_once('=')).map(|(k, v)| (k.to_uppercase(), v.trim_matches('"').to_string())).collect();
    Some(Line { name: text[..cuts[0]].to_uppercase(), params, value: text[colon + 1..].to_string() })
}

/// Long lines are folded: the next line starts with a space or a tab.
fn unfold(text: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for line in text.trim_start_matches('\u{feff}').lines() {
        match (line.strip_prefix([' ', '\t']), lines.last_mut()) {
            (Some(rest), Some(last)) => last.push_str(rest),
            _ => lines.push(line.to_string()),
        }
    }
    lines
}

fn unescape(text: &str) -> String {
    let mut out = String::new();
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        match c {
            '\\' => match chars.next() {
                Some('n' | 'N') => out.push('\n'),
                Some(other) => out.push(other),
                None => {}
            },
            _ => out.push(c),
        }
    }
    out.trim().to_string()
}

fn escape(text: &str) -> String {
    text.replace('\\', "\\\\").replace(';', "\\;").replace(',', "\\,").replace("\r\n", "\\n").replace('\n', "\\n")
}

/// Some programs write names such as `/example.org/Europe/Istanbul`.
fn zone(name: &str) -> Option<Tz> {
    let parts: Vec<&str> = name.trim_matches('/').split('/').collect();
    (0..parts.len()).find_map(|i| parts[i..].join("/").parse().ok()).or(match name {
        "Turkey Standard Time" => Some(Tz::Europe__Istanbul),
        "GMT Standard Time" => Some(Tz::Europe__London),
        "W. Europe Standard Time" => Some(Tz::Europe__Berlin),
        "Romance Standard Time" => Some(Tz::Europe__Paris),
        "Eastern Standard Time" => Some(Tz::America__New_York),
        "Central Standard Time" => Some(Tz::America__Chicago),
        "Pacific Standard Time" => Some(Tz::America__Los_Angeles),
        _ => None,
    })
}

struct When {
    at: NaiveDateTime,
    tz: Tz,
    all_day: bool,
}

fn when(line: &Line, local: Tz) -> Option<When> {
    let value = line.value.trim();
    if line.param("VALUE") == Some("DATE") || value.len() == 8 {
        return Some(When { at: NaiveDate::parse_from_str(value, "%Y%m%d").ok()?.into(), tz: local, all_day: true });
    }
    let at = NaiveDateTime::parse_from_str(value.trim_end_matches('Z'), "%Y%m%dT%H%M%S").ok()?;
    if value.ends_with('Z') {
        return Some(When { at: local.from_utc_datetime(&at).naive_local(), tz: local, all_day: false });
    }
    Some(When { at, tz: line.param("TZID").and_then(zone).unwrap_or(local), all_day: false })
}

fn duration(text: &str) -> Option<Duration> {
    let mut total = Duration::zero();
    let mut number = 0;
    for c in text.trim_start_matches(['+', 'P']).chars() {
        match c {
            '0'..='9' => number = number * 10 + c.to_digit(10)? as i64,
            'T' => continue,
            _ => {
                total += match c {
                    'W' => Duration::try_weeks(number)?,
                    'D' => Duration::try_days(number)?,
                    'H' => Duration::try_hours(number)?,
                    'M' => Duration::try_minutes(number)?,
                    'S' => Duration::try_seconds(number)?,
                    _ => return None,
                };
                number = 0;
            }
        }
    }
    Some(total)
}

/// An event as the file describes it. `cancelled` ones only take a repeat out.
struct Parsed {
    uid: String,
    instance: Option<NaiveDate>,
    cancelled: bool,
    event: Event,
}

fn parse(text: &str, local: Tz) -> Vec<Parsed> {
    let mut found = Vec::new();
    let mut inside: Option<Vec<Line>> = None;
    let mut nested = 0;
    for line in unfold(text).iter().filter_map(|l| parse_line(l)) {
        match (line.name.as_str(), &mut inside) {
            ("BEGIN", None) if line.value == "VEVENT" => inside = Some(Vec::new()),
            // Alarms inside an event have their own fields
            ("BEGIN", Some(_)) => nested += 1,
            ("END", Some(_)) if nested > 0 => nested -= 1,
            ("END", Some(_)) => found.extend(inside.take().and_then(|lines| event(&lines, local))),
            (_, Some(lines)) if nested == 0 => lines.push(line),
            _ => {}
        }
    }
    found
}

fn event(lines: &[Line], local: Tz) -> Option<Parsed> {
    let line = |name: &str| lines.iter().find(|l| l.name == name);
    let text = |name: &str| line(name).map(|l| unescape(&l.value)).filter(|t| !t.is_empty());
    let start = when(line("DTSTART")?, local)?;
    let end = match (line("DTEND").and_then(|l| when(l, local)), line("DURATION").and_then(|l| duration(&l.value))) {
        (Some(end), _) if start.all_day => end.at - Duration::days(1),
        (Some(end), _) => moment(end.tz, end.at).with_timezone(&start.tz).naive_local(),
        (None, Some(length)) if start.all_day => start.at + length - Duration::days(1),
        (None, Some(length)) => start.at + length,
        (None, None) if start.all_day => start.at,
        (None, None) => start.at + Duration::minutes(30),
    };
    let end = if end < start.at || (end == start.at && !start.all_day) { start.at + if start.all_day { Duration::zero() } else { Duration::minutes(30) } } else { end };
    let local_day = |w: When| moment(w.tz, w.at).with_timezone(&start.tz).date_naive();
    let day = |w: When| if w.all_day { w.at.date() } else { local_day(w) };
    let exdates: Vec<String> = lines
        .iter()
        .filter(|l| l.name == "EXDATE")
        .flat_map(|l| l.value.split(',').map(|v| Line { name: String::new(), params: l.params.clone(), value: v.into() }))
        .filter_map(|l| when(&l, local))
        .map(|w| day(w).to_string())
        .collect();
    let instance = line("RECURRENCE-ID").and_then(|l| when(l, local)).map(day);
    let base = text("UID").unwrap_or_else(|| format!("{}@rnote", uuid::Uuid::new_v4()));
    let known = ["meeting", "deep-work", "personal", "deadline"];
    let category = text("CATEGORIES").map(|c| c.to_lowercase()).filter(|c| known.contains(&c.as_str()));
    Some(Parsed {
        cancelled: text("STATUS").is_some_and(|s| s.eq_ignore_ascii_case("CANCELLED")),
        event: Event {
            id: uuid::Uuid::new_v4().to_string(),
            uid: instance.map_or(base.clone(), |d| format!("{base}/{d}")),
            space_id: String::new(),
            note_id: None,
            title: text("SUMMARY").unwrap_or_else(|| "Untitled event".into()),
            category: category.unwrap_or_else(|| "meeting".into()),
            all_day: start.all_day,
            start_date: start.at.date().to_string(),
            start_time: start.at.format("%H:%M").to_string(),
            end_date: end.date().to_string(),
            end_time: end.format("%H:%M").to_string(),
            timezone: start.tz.name().into(),
            location: text("LOCATION"),
            notes: text("DESCRIPTION"),
            rrule: line("RRULE").filter(|_| instance.is_none()).map(|l| l.value.trim().to_string()),
            exdates: exdates.join(","),
            occurrences: Vec::new(),
        },
        uid: base,
        instance,
    })
}

fn offset(seconds: i32) -> String {
    let minutes = seconds.abs() / 60;
    format!("{}{:02}{:02}", if seconds < 0 { '-' } else { '+' }, minutes / 60, minutes % 60)
}

/// Every clock change of the zone in the years the events cover
fn vtimezone(tz: Tz, from: NaiveDate, to: NaiveDate) -> Vec<String> {
    let seconds = |at: DateTime<Utc>| at.with_timezone(&tz).offset().fix().local_minus_utc();
    let block = |at: DateTime<Utc>, before: i32| {
        let local = at.with_timezone(&tz);
        let kind = if local.offset().dst_offset().is_zero() { "STANDARD" } else { "DAYLIGHT" };
        let wall = at.naive_utc() + Duration::seconds(before.into());
        [
            format!("BEGIN:{kind}"),
            format!("DTSTART:{}", wall.format("%Y%m%dT%H%M%S")),
            format!("TZOFFSETFROM:{}", offset(before)),
            format!("TZOFFSETTO:{}", offset(seconds(at))),
            format!("END:{kind}"),
        ]
    };
    let mut at = Utc.from_utc_datetime(&from.into());
    let end = Utc.from_utc_datetime(&to.into());
    let mut out = vec!["BEGIN:VTIMEZONE".to_string(), format!("TZID:{}", tz.name())];
    out.extend(block(at, seconds(at)));
    while at < end {
        let next = at + Duration::days(1);
        if seconds(next) != seconds(at) {
            let before = seconds(at);
            let change = (1..=1440).map(|m| at + Duration::minutes(m)).find(|t| seconds(*t) != before).unwrap_or(next);
            out.extend(block(change, before));
        }
        at = next;
    }
    out.push("END:VTIMEZONE".into());
    out
}

/// Lines may hold 75 bytes, the rest goes to lines that start with a space.
fn fold_line(line: &str) -> String {
    let mut out = String::new();
    let mut width = 0;
    for c in line.chars() {
        if width + c.len_utf8() > 74 {
            out.push_str("\r\n ");
            width = 1;
        }
        out.push(c);
        width += c.len_utf8();
    }
    out + "\r\n"
}

fn write(events: &[Event]) -> Result<String> {
    let mut lines = vec!["BEGIN:VCALENDAR".to_string(), "VERSION:2.0".into(), "PRODID:-//revo667//rnote//EN".into(), "CALSCALE:GREGORIAN".into()];
    let mut zones: BTreeMap<&str, (Tz, NaiveDate, NaiveDate)> = BTreeMap::new();
    for e in events.iter().filter(|e| !e.all_day) {
        let start = calendar::date_time(&e.start_date, &e.start_time)?.date();
        let end = calendar::date_time(&e.end_date, &e.end_time)?.date() + Days::new(if e.rrule.is_some() { 3653 } else { 1 });
        let from = start - Days::new(1);
        let span = zones.entry(e.zone().name()).or_insert((e.zone(), from, end));
        (span.1, span.2) = (span.1.min(from), span.2.max(end));
    }
    for (tz, from, to) in zones.into_values() {
        lines.extend(vtimezone(tz, from, to));
    }
    let stamp = Utc::now().format("%Y%m%dT%H%M%SZ");
    for e in events {
        let start = calendar::date_time(&e.start_date, &e.start_time)?;
        let end = calendar::date_time(&e.end_date, &e.end_time)?;
        let time = |name: &str, at: NaiveDateTime| {
            if e.all_day { format!("{name};VALUE=DATE:{}", at.format("%Y%m%d")) } else { format!("{name};TZID={}:{}", e.zone().name(), at.format("%Y%m%dT%H%M%S")) }
        };
        lines.extend(["BEGIN:VEVENT".into(), format!("UID:{}", e.uid), format!("DTSTAMP:{stamp}"), time("DTSTART", start)]);
        lines.push(time("DTEND", if e.all_day { end + Duration::days(1) } else { end }));
        lines.push(format!("SUMMARY:{}", escape(&e.title)));
        lines.push(format!("CATEGORIES:{}", e.category));
        lines.extend(e.location.as_ref().map(|t| format!("LOCATION:{}", escape(t))));
        lines.extend(e.notes.as_ref().map(|t| format!("DESCRIPTION:{}", escape(t))));
        lines.extend(e.rrule.as_ref().map(|r| format!("RRULE:{r}")));
        for day in e.exdates.split(',').filter_map(|d| d.parse::<NaiveDate>().ok()) {
            lines.push(time("EXDATE", day.and_time(start.time())));
        }
        lines.push("END:VEVENT".into());
    }
    lines.push("END:VCALENDAR".into());
    Ok(lines.iter().map(|l| fold_line(l)).collect())
}

impl Vault {
    pub async fn export_ics(&self) -> Result<String> {
        write(&self.events().await?)
    }

    /// Adds the events of the file. An event that was imported before is updated.
    pub async fn import_ics(&self, text: &str, space_id: &str) -> Result<Changes> {
        if !text.contains("BEGIN:VCALENDAR") {
            return Err(Error::msg("This file is not an iCalendar (.ics) file."));
        }
        let mut tx = self.pool.begin().await?;
        let local = timezone(&mut tx).await;
        let mut parsed = parse(text, local);
        let changed: Vec<(String, String)> = parsed.iter().filter_map(|p| Some((p.uid.clone(), p.instance?.to_string()))).collect();
        for p in parsed.iter_mut().filter(|p| p.instance.is_none()) {
            let mut out: Vec<String> = p.event.exdates.split(',').filter(|d| !d.is_empty()).map(String::from).collect();
            out.extend(changed.iter().filter(|(uid, _)| *uid == p.uid).map(|(_, day)| day.clone()));
            p.event.exdates = out.join(",");
        }
        let mut imported = 0;
        for p in &parsed {
            let e = &p.event;
            if p.cancelled {
                let gone: Option<String> = sqlx::query_scalar("DELETE FROM events WHERE uid = ? RETURNING id").bind(&e.uid).fetch_optional(&mut *tx).await?;
                if let Some(id) = gone {
                    crate::search::remove(&mut tx, "event", &id).await?;
                }
                continue;
            }
            let id: String = sqlx::query_scalar(
                "INSERT INTO events (id, uid, space_id, title, category, all_day, start_date, start_time, end_date, end_time, timezone, location, notes, rrule, exdates, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)
                 ON CONFLICT(uid) DO UPDATE SET title = ?4, all_day = ?6, start_date = ?7, start_time = ?8, end_date = ?9, end_time = ?10, timezone = ?11,
                   location = ?12, notes = ?13, rrule = ?14, exdates = ?15, updated_at = ?16, version = version + 1 RETURNING id",
            )
            .bind(&e.id)
            .bind(&e.uid)
            .bind(space_id)
            .bind(&e.title)
            .bind(&e.category)
            .bind(e.all_day)
            .bind(&e.start_date)
            .bind(&e.start_time)
            .bind(&e.end_date)
            .bind(&e.end_time)
            .bind(&e.timezone)
            .bind(&e.location)
            .bind(&e.notes)
            .bind(&e.rrule)
            .bind(&e.exdates)
            .bind(now())
            .fetch_one(&mut *tx)
            .await?;
            let body = [e.location.as_deref(), e.notes.as_deref()].into_iter().flatten().collect::<Vec<_>>().join(" ");
            crate::search::put(&mut tx, "event", &id, &e.title, &body).await?;
            imported += 1;
        }
        let events = calendar::all(&mut tx).await?;
        tx.commit().await?;
        Ok(Changes { events: Some(events), imported: Some(imported), ..Default::default() })
    }
}
