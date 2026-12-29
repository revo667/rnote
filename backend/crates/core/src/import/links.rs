//! Finds links in Markdown and lets the caller replace them. Code stays as it is.

pub enum Link<'a> {
    /// `[[target#heading|alias]]` or the same with `!`. `rest` starts with `#`, `|` or is empty.
    Wiki { target: &'a str, rest: &'a str },
    /// `[label](target)`
    Inline { image: bool, label: &'a str, target: &'a str },
}

/// `f` returns the new text of a link, or None to leave it.
pub fn rewrite(content: &str, f: &mut impl FnMut(Link) -> Option<String>) -> String {
    let mut fence: Option<&str> = None;
    let lines: Vec<String> = content
        .split('\n')
        .map(|line| {
            let start = line.trim_start();
            let mark = ["```", "~~~"].into_iter().find(|m| start.starts_with(m));
            match (fence, mark) {
                (None, Some(m)) => fence = Some(m),
                (Some(open), Some(m)) if open == m => fence = None,
                (None, None) => return rewrite_line(line, f),
                _ => {}
            }
            line.to_string()
        })
        .collect();
    lines.join("\n")
}

fn rewrite_line(line: &str, f: &mut impl FnMut(Link) -> Option<String>) -> String {
    let mut out = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(at) = rest.find(['`', '[', '!', '\\']) {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let used = if rest.starts_with('`') {
            let ticks = rest.len() - rest.trim_start_matches('`').len();
            let end = rest[ticks..].find(&rest[..ticks]).map_or(ticks, |e| e + 2 * ticks);
            out.push_str(&rest[..end]);
            end
        } else if rest.starts_with('\\') {
            let end = 1 + rest[1..].chars().next().map_or(0, char::len_utf8);
            out.push_str(&rest[..end]);
            end
        } else if let Some((new, used)) = wiki(rest, f).or_else(|| inline(rest, f)) {
            out.push_str(&new);
            used
        } else {
            out.push_str(&rest[..1]);
            1
        };
        rest = &rest[used..];
    }
    out + rest
}

fn wiki(text: &str, f: &mut impl FnMut(Link) -> Option<String>) -> Option<(String, usize)> {
    let from = usize::from(text.starts_with('!')) + 2;
    let inside = text[from - 2..].strip_prefix("[[")?;
    let end = inside.find("]]")?;
    let inside = &inside[..end];
    let used = from + end + 2;
    let at = inside.find(['#', '|']).unwrap_or(inside.len());
    let (target, mut rest) = inside.split_at(at);
    // In a table the bar is written \|, which has no meaning here
    let target = target.strip_suffix('\\').inspect(|_| rest = "").unwrap_or(target);
    Some((f(Link::Wiki { target: target.trim(), rest }).unwrap_or_else(|| text[..used].to_string()), used))
}

fn inline(text: &str, f: &mut impl FnMut(Link) -> Option<String>) -> Option<(String, usize)> {
    let image = text.starts_with('!');
    let from = usize::from(image);
    if !text[from..].starts_with('[') {
        return None;
    }
    let label_end = from + closing(&text[from..], '[', ']')?;
    let label = &text[from + 1..label_end];
    let after = &text[label_end + 1..];
    if !after.starts_with('(') {
        return None;
    }
    let (target, used) = if after[1..].starts_with('<') {
        let end = after.find('>')?;
        (&after[2..end], end + after[end..].find(')')? + 1)
    } else {
        let end = closing(after, '(', ')')?;
        (after[1..end].split(" \"").next().unwrap_or_default().trim(), end + 1)
    };
    let used = label_end + 1 + used;
    // A picture can be the label of a link
    let inner = rewrite_line(label, f);
    let new = f(Link::Inline { image, label: &inner, target }).unwrap_or_else(|| format!("{}[{inner}]{}", &text[..from], &text[label_end + 1..used]));
    Some((new, used))
}

/// Where the bracket that opens `text` closes
fn closing(text: &str, open: char, close: char) -> Option<usize> {
    let mut depth = 0;
    for (i, c) in text.char_indices() {
        if c == open {
            depth += 1;
        } else if c == close {
            depth -= 1;
            if depth == 0 {
                return Some(i);
            }
        }
    }
    None
}

/// `%20` and the like as text
pub fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = (bytes[i] == b'%').then(|| bytes.get(i + 1..i + 3)).flatten().and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok());
        out.push(hex.unwrap_or(bytes[i]));
        i += if hex.is_some() { 3 } else { 1 };
    }
    String::from_utf8(out).unwrap_or_else(|_| text.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_are_found_outside_code() {
        let mut seen = Vec::new();
        let text = "[[A/B#h|c]] ![[r.png|300]] `[[kod]]` [x](a%20b.md \"t\") ![i](<p (1).png>) [ ] [y](z(1).md)\n```\n[[kod]]\n```\n| [[T\\|u]] | [![k](l.png)](m)";
        let same = rewrite(text, &mut |l| {
            seen.push(match l {
                Link::Wiki { target, rest } => format!("{target} {rest}"),
                Link::Inline { image, target, .. } => format!("{image} {}", decode(target)),
            });
            None
        });
        assert_eq!(same, text);
        assert_eq!(seen, ["A/B #h|c", "r.png |300", "false a b.md", "true p (1).png", "false z(1).md", "T ", "true l.png", "false m"]);
    }
}
