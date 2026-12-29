//! Markdown and Turkish text helpers. `frontend/src/domain/markdown.ts` follows the same rules.

/// Folds case and Turkish letters. Maps every char to exactly one char so positions stay valid.
pub fn fold(text: &str) -> String {
    text.chars()
        .map(|c| match c {
            'İ' | 'I' | 'ı' | 'î' | 'Î' => 'i',
            'ğ' | 'Ğ' => 'g',
            'ü' | 'Ü' | 'û' | 'Û' => 'u',
            'ş' | 'Ş' => 's',
            'ö' | 'Ö' => 'o',
            'ç' | 'Ç' => 'c',
            'â' | 'Â' => 'a',
            _ => c.to_lowercase().next().unwrap_or(c),
        })
        .collect()
}

/// Titles with the same key name the same note in a wiki link.
pub fn title_key(title: &str) -> String {
    title.trim().chars().flat_map(|c| if matches!(c, 'İ' | 'I' | 'ı') { 'i'.to_lowercase() } else { c.to_lowercase() }).collect()
}

/// Drops the characters that would break `[[title]]`.
pub fn clean_title(title: &str) -> String {
    let kept: String = title.chars().map(|c| if matches!(c, '[' | ']' | '|' | '#') || c.is_control() { ' ' } else { c }).collect();
    let kept = kept.split_whitespace().collect::<Vec<_>>().join(" ");
    if kept.is_empty() { "Untitled".into() } else { kept }
}

/// Calls `f` with the inside of every `[[...]]` and writes back what it returns.
fn map_links(content: &str, mut f: impl FnMut(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(content.len());
    let mut rest = content;
    while let Some(start) = rest.find("[[") {
        let inside = &rest[start + 2..];
        let Some(end) = inside.find("]]").filter(|end| !inside[..*end].contains('\n')) else {
            out.push_str(&rest[..start + 2]);
            rest = inside;
            continue;
        };
        out.push_str(&rest[..start + 2]);
        out.push_str(&f(&inside[..end]).unwrap_or_else(|| inside[..end].to_string()));
        out.push_str("]]");
        rest = &inside[end + 2..];
    }
    out + rest
}

fn target(inside: &str) -> &str {
    inside.split(['|', '#']).next().unwrap_or_default().trim()
}

/// Title keys of all wiki links, without repeats.
pub fn links(content: &str) -> Vec<String> {
    let mut found = Vec::new();
    map_links(content, |inside| {
        let key = title_key(target(inside));
        if !key.is_empty() && !found.contains(&key) {
            found.push(key);
        }
        None
    });
    found
}

/// Points links at `old_key` to `title`. Aliases and headings stay.
pub fn rename_links(content: &str, old_key: &str, title: &str) -> String {
    map_links(content, |inside| {
        (title_key(target(inside)) == old_key).then(|| {
            let tail = inside.find(['|', '#']).map_or("", |at| &inside[at..]);
            format!("{title}{tail}")
        })
    })
}

#[derive(Debug, PartialEq)]
pub struct TaskLine<'a> {
    pub line: usize,
    pub done: bool,
    pub text: &'a str,
}

fn task_of(line: &str) -> Option<(bool, &str)> {
    let rest = line.trim_start().strip_prefix(['-', '*', '+'])?.trim_start().strip_prefix('[')?;
    let done = match rest.chars().next()? {
        ' ' => false,
        'x' | 'X' => true,
        _ => return None,
    };
    let text = rest[1..].strip_prefix(']')?.trim();
    (!text.is_empty()).then_some((done, text))
}

/// Checkbox lines outside code blocks. A checkbox without text is not a task yet.
pub fn task_lines(content: &str) -> Vec<TaskLine<'_>> {
    let mut fenced = false;
    let mut found = Vec::new();
    for (line, text) in content.split('\n').enumerate() {
        if text.trim_start().starts_with("```") {
            fenced = !fenced;
        } else if !fenced && let Some((done, text)) = task_of(text) {
            found.push(TaskLine { line, done, text });
        }
    }
    found
}

pub fn check_line(content: &str, line: usize, done: bool) -> String {
    let mark = if done { "[x]" } else { "[ ]" };
    let mut lines: Vec<String> = content.split('\n').map(String::from).collect();
    if let Some(text) = lines.get_mut(line)
        && let Some(at) = text.find('[')
    {
        text.replace_range(at..at + 3, mark);
    }
    lines.join("\n")
}

/// Task text as people read it: no link brackets, bold marks or tags.
pub fn plain(text: &str) -> String {
    let mut out = map_links(text, |inside| Some(inside.split('|').next_back().unwrap_or(inside).to_string()));
    out = out.replace("[[", "").replace("]]", "").replace("**", "").replace('`', "");
    let words: Vec<&str> = out.split_whitespace().filter(|w| !(w.len() > 1 && w.starts_with('#') && !w.starts_with("##"))).collect();
    words.join(" ")
}

/// A short piece of `text` around the first folded match of `needle`.
pub fn excerpt(text: &str, needle: &str) -> String {
    let chars: Vec<char> = text.chars().map(|c| if c.is_whitespace() { ' ' } else { c }).collect();
    let folded = fold(text);
    let at = folded.find(needle).map_or(0, |byte| folded[..byte].chars().count());
    let from = at.saturating_sub(50);
    let to = (at + 110).min(chars.len());
    let body: String = chars[from..to].iter().collect();
    format!("{}{}{}", if from > 0 { "…" } else { "" }, body.trim(), if to < chars.len() { "…" } else { "" })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turkish_folds_to_the_same_text() {
        assert_eq!(fold("IŞIK İğne çöl ÜST"), "isik igne col ust");
        assert_eq!(title_key(" INBOX "), title_key("inbox"));
        assert_ne!(title_key("Oda"), title_key("Öda"));
    }

    #[test]
    fn links_are_found_and_renamed() {
        let text = "[[Plan]] ve [[plan|bu]] ve [[Plan#Bölüm]] ama [[Başka]] ve [[açık\n]]";
        assert_eq!(links(text), ["plan", "başka"]);
        assert_eq!(rename_links(text, "plan", "Yol"), "[[Yol]] ve [[Yol|bu]] ve [[Yol#Bölüm]] ama [[Başka]] ve [[açık\n]]");
    }

    #[test]
    fn code_blocks_hold_no_tasks() {
        let text = "- [ ] bir\n```\n- [ ] kod\n```\n  * [x] iki\n- [ ] \n- [y] yok";
        let found: Vec<_> = task_lines(text).into_iter().map(|t| (t.line, t.done, t.text)).collect();
        assert_eq!(found, [(0, false, "bir"), (4, true, "iki")]);
        assert_eq!(check_line(text, 4, false).split('\n').nth(4), Some("  * [ ] iki"));
    }

    #[test]
    fn plain_text_and_excerpt() {
        assert_eq!(plain("[[Uzun ad|Kısa]] için **ara** #iş"), "Kısa için ara");
        assert!(excerpt(&format!("{} ŞEKER {}", "a ".repeat(60), "b ".repeat(90)), "seker").contains("ŞEKER"));
    }
}
