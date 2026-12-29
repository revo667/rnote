//! HTML from other note apps as Markdown. Every `div` stays one line, the way those apps show it.

use super::Media;
use base64::{Engine, engine::general_purpose::STANDARD};
use scraper::{ElementRef, Html, Node, node::Element};

type NodeRef<'a> = ego_tree::NodeRef<'a, Node>;

/// Deeper nesting than any note app writes. Below it only the text is kept.
const MAX_DEPTH: usize = 200;

/// The Markdown, and the images that were written inside the HTML
pub fn to_markdown(html: &str) -> (String, Vec<Media>) {
    let page = Html::parse_document(html);
    let mut media = Vec::new();
    let mut out = Writer { lines: Vec::new(), run: String::new(), media: &mut media, plain: false, item: false };
    out.children(*page.root_element(), 0);
    let text = out.finish();
    (text, media)
}

pub fn title(html: &str) -> Option<String> {
    let page = Html::parse_document(html);
    let found = page.select(&scraper::Selector::parse("title").ok()?).next()?.text().collect::<String>();
    Some(found.trim().to_string()).filter(|t| !t.is_empty())
}

struct Writer<'m> {
    lines: Vec<String>,
    /// The line being written
    run: String,
    media: &'m mut Vec<Media>,
    /// No bold or italic marks, for headings and code
    plain: bool,
    /// Inside a list item, which has its own marker
    item: bool,
}

fn style_has(el: &Element, needles: &[&str]) -> bool {
    let style = el.attr("style").unwrap_or_default().to_lowercase().replace(' ', "");
    needles.iter().any(|n| style.contains(n))
}

fn text_of(node: NodeRef) -> String {
    node.descendants().filter_map(|n| n.value().as_text().map(|t| t.to_string())).collect()
}

/// The text of a code block, one line for each `div`, `p` or `br`
fn code_of(node: NodeRef) -> String {
    let mut out = String::new();
    for n in node.descendants().skip(1) {
        match n.value() {
            Node::Text(t) => out.push_str(t),
            Node::Element(e) if matches!(e.name(), "br" | "div" | "p") && !out.is_empty() && !(e.name() == "br" && out.ends_with('\n')) => out.push('\n'),
            _ => {}
        }
    }
    out.trim_matches('\n').to_string()
}

fn fence(code: &str) -> &'static str {
    if code.contains("```") { "~~~" } else { "```" }
}

impl Writer<'_> {
    fn line(&mut self) {
        let run = std::mem::take(&mut self.run);
        let run = run.trim();
        if !run.is_empty() {
            self.lines.push(run.to_string());
        }
    }

    /// Ends the line and leaves an empty one, never two
    fn gap(&mut self) {
        self.line();
        if self.lines.last().is_some_and(|l| !l.is_empty()) {
            self.lines.push(String::new());
        }
    }

    fn finish(mut self) -> String {
        self.line();
        self.lines.join("\n").trim_matches('\n').to_string()
    }

    /// Renders `node` on its own
    fn inside(&mut self, node: NodeRef, depth: usize, item: bool) -> String {
        let mut part = Writer { lines: Vec::new(), run: String::new(), media: &mut *self.media, plain: self.plain, item };
        part.children(node, depth);
        part.finish()
    }

    fn children(&mut self, node: NodeRef, depth: usize) {
        for child in node.children() {
            match child.value() {
                Node::Text(text) => self.text(text),
                Node::Element(el) if depth < MAX_DEPTH => self.element(child, el, depth + 1),
                Node::Element(_) => self.text(&text_of(child)),
                _ => {}
            }
        }
    }

    fn text(&mut self, text: &str) {
        for c in text.chars() {
            if c.is_whitespace() {
                if !self.run.is_empty() && !self.run.ends_with(' ') {
                    self.run.push(' ');
                }
            } else if !matches!(c, '\u{200b}' | '\u{feff}') {
                self.run.push(c);
            }
        }
    }

    /// Puts `mark` around what `node` adds to the line. Marks cannot span lines, so those are left out.
    fn marked(&mut self, node: NodeRef, mark: &str, depth: usize) {
        let (from, lines) = (self.run.len(), self.lines.len());
        self.children(node, depth);
        if self.plain || lines != self.lines.len() || from > self.run.len() {
            return;
        }
        let added = self.run.split_off(from);
        let text = added.trim();
        if text.is_empty() || text.starts_with(mark) {
            self.run.push_str(&added);
            return;
        }
        let (before, after) = (added.starts_with(' '), added.ends_with(' '));
        self.run.push_str(&format!("{}{mark}{text}{mark}{}", if before { " " } else { "" }, if after { " " } else { "" }));
    }

    fn code_block(&mut self, node: NodeRef) {
        self.gap();
        let code = code_of(node);
        let fence = fence(&code);
        self.lines.push(fence.into());
        self.lines.extend(code.split('\n').map(|l| l.trim_end().replace('\u{a0}', " ")));
        self.lines.push(fence.into());
        self.gap();
    }

    fn element(&mut self, node: NodeRef, el: &Element, depth: usize) {
        match el.name() {
            "head" | "script" | "style" | "title" | "template" | "noscript" | "svg" => {}
            "br" => {
                if self.run.trim().is_empty() {
                    self.run.clear();
                    if self.lines.last().is_some_and(|l| !l.is_empty()) {
                        self.lines.push(String::new());
                    }
                } else {
                    self.line();
                }
            }
            "hr" => {
                self.gap();
                self.lines.push("---".into());
                self.gap();
            }
            name @ ("h1" | "h2" | "h3" | "h4" | "h5" | "h6") => {
                self.gap();
                let plain = std::mem::replace(&mut self.plain, true);
                let text = self.inside(node, depth, false).replace('\n', " ");
                self.plain = plain;
                if !text.trim().is_empty() {
                    self.lines.push(format!("{} {}", "#".repeat(name[1..].parse().unwrap_or(1)), text.trim()));
                }
                self.gap();
            }
            "p" => {
                self.gap();
                self.children(node, depth);
                self.gap();
            }
            "div" if style_has(el, &["-en-codeblock:true"]) => self.code_block(node),
            "pre" => self.code_block(node),
            "ul" | "ol" => {
                let top = !self.item;
                if top { self.gap() } else { self.line() }
                self.list(node, el, depth);
                if top {
                    self.gap();
                }
            }
            "blockquote" => {
                self.gap();
                let text = self.inside(node, depth, false);
                self.lines.extend(text.split('\n').map(|l| format!("> {l}").trim_end().to_string()));
                self.gap();
            }
            "table" => self.table(node, depth),
            "div" | "section" | "article" | "header" | "footer" | "main" | "aside" | "figure" | "figcaption" | "details" | "summary" | "li" | "dl" | "dt" | "dd" | "address" | "nav" => {
                self.line();
                self.children(node, depth);
                self.line();
            }
            "b" | "strong" => self.marked(node, "**", depth),
            "i" | "em" => self.marked(node, "*", depth),
            "s" | "strike" | "del" => self.marked(node, "~~", depth),
            "span" if style_has(el, &["font-weight:bold", "font-weight:700"]) => self.marked(node, "**", depth),
            "code" | "tt" | "kbd" => {
                let text = text_of(node).replace(['\n', '\u{a0}'], " ");
                if self.plain || text.contains('`') || text.trim().is_empty() {
                    self.text(&text);
                } else {
                    self.run.push_str(&format!("`{}`", text.trim()));
                }
            }
            "input" if el.attr("type") == Some("checkbox") => self.checkbox(el.attr("checked").is_some()),
            // Not a known tag, so what follows it on the line was read as its content
            "en-todo" => {
                self.checkbox(el.attr("checked") == Some("true"));
                self.children(node, depth);
            }
            "en-media" => {
                if let Some(hash) = el.attr("hash") {
                    self.run.push_str(&format!("![](media:{hash})"));
                }
                self.children(node, depth);
            }
            "img" => self.image(el),
            "a" => {
                let from = self.run.len();
                let lines = self.lines.len();
                self.children(node, depth);
                let href = el.attr("href").unwrap_or_default().trim();
                if href.is_empty() || href.starts_with('#') || lines != self.lines.len() || from > self.run.len() {
                    return;
                }
                let added = self.run.split_off(from);
                let text = added.trim();
                if text == href || text.is_empty() {
                    self.run.push_str(if text.is_empty() { &added } else { href });
                } else {
                    let (before, after) = (if added.starts_with(' ') { " " } else { "" }, if added.ends_with(' ') { " " } else { "" });
                    self.run.push_str(&format!("{before}[{text}](<{}>){after}", href.replace(['<', '>', '\n'], "")));
                }
            }
            _ => self.children(node, depth),
        }
    }

    fn checkbox(&mut self, done: bool) {
        let mark = if done { "[x] " } else { "[ ] " };
        if self.run.trim().is_empty() {
            self.run = format!("{}{mark}", if self.item { "" } else { "- " });
        } else {
            self.run.push_str(mark);
        }
    }

    fn image(&mut self, el: &Element) {
        let src = el.attr("src").unwrap_or_default();
        let alt = el.attr("alt").unwrap_or_default().replace(['[', ']', '\n'], " ");
        if let Some(rest) = src.strip_prefix("data:") {
            let Some((kind, data)) = rest.split_once(";base64,") else { return };
            let data: String = data.chars().filter(|c| !c.is_whitespace()).collect();
            let Ok(data) = STANDARD.decode(data) else { return };
            let key = format!("inline-{}", self.media.len() + 1);
            self.run.push_str(&format!("![{alt}](media:{key})"));
            self.media.push(Media { name: format!("image-{}.{}", self.media.len() + 1, super::extension_of(kind)), key, data });
        } else if !src.is_empty() {
            self.run.push_str(&format!("![{alt}](<{}>)", src.replace(['<', '>', '\n'], "")));
        }
    }

    fn list(&mut self, node: NodeRef, el: &Element, depth: usize) {
        let todo = style_has(el, &["--en-todo:true", "-en-todo:true"]);
        let mut number = el.attr("start").and_then(|s| s.parse().ok()).unwrap_or(1usize);
        for child in node.children() {
            let Some(item) = child.value().as_element() else { continue };
            if depth >= MAX_DEPTH {
                self.text(&text_of(child));
                self.line();
                continue;
            }
            // Apple Notes puts nested lists beside the items, not inside them
            let nested = matches!(item.name(), "ul" | "ol");
            let text = if nested {
                let mut part = Writer { lines: Vec::new(), run: String::new(), media: &mut *self.media, plain: self.plain, item: true };
                part.list(child, item, depth + 1);
                part.finish()
            } else {
                self.inside(child, depth + 1, true)
            };
            let marker = match (nested, el.name()) {
                (true, _) => String::new(),
                (_, "ol") => format!("{number}. "),
                _ if todo && style_has(item, &["-en-checked:true"]) => "- [x] ".into(),
                _ if todo => "- [ ] ".into(),
                _ => "- ".into(),
            };
            if text.is_empty() {
                continue;
            }
            number += usize::from(!nested);
            let indent = if el.name() == "ol" { "   " } else { "  " };
            let mut fenced = false;
            for (i, line) in text.split('\n').enumerate() {
                fenced ^= line.trim_start().starts_with("```");
                if i == 0 && !nested {
                    self.lines.push(format!("{marker}{line}"));
                } else if fenced || !line.is_empty() {
                    self.lines.push(format!("{indent}{line}"));
                }
            }
        }
    }

    fn table(&mut self, node: NodeRef, depth: usize) {
        let mut rows: Vec<Vec<String>> = Vec::new();
        // Rows of a table inside a cell belong to that cell
        let own = |row: &NodeRef| row.ancestors().find(|a| a.value().as_element().is_some_and(|e| e.name() == "table")).is_some_and(|t| t.id() == node.id());
        for row in node.descendants().filter(|n| n.value().as_element().is_some_and(|e| e.name() == "tr")).filter(own) {
            let cells = row.children().filter_map(ElementRef::wrap).filter(|c| matches!(c.value().name(), "td" | "th"));
            rows.push(cells.map(|c| self.inside(*c, depth + 1, true)).collect());
        }
        self.gap();
        self.lines.extend(super::table(&rows).lines().map(String::from));
        self.gap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn md(html: &str) -> String {
        to_markdown(html).0
    }

    #[test]
    fn apple_notes_lines_lists_and_tables() {
        let html = "<div><h1>Başlık</h1></div>\n<div>bir <b>kalın</b> söz</div>\n<div><br></div>\n<div>iki</div>\n<ul>\n<li>a</li>\n<ul>\n<li>b</li>\n</ul>\n<li>c</li>\n</ul>\n<div><object><table><tbody><tr><td><div>x|y</div></td><td><div>2</div></td></tr><tr><td><div>3</div></td><td></td></tr></tbody></table></object><br></div>";
        assert_eq!(md(html), "# Başlık\n\nbir **kalın** söz\n\niki\n\n- a\n  - b\n- c\n\n| x\\|y | 2 |\n| --- | --- |\n| 3 |  |");
    }

    #[test]
    fn images_inside_the_html_become_files() {
        let (text, media) = to_markdown("<div>önce <img src=\"data:image/png;base64,aGk=\"></div>");
        assert_eq!(text, "önce ![](media:inline-1)");
        assert_eq!((media[0].name.as_str(), media[0].data.as_slice()), ("image-1.png", b"hi".as_slice()));
    }

    #[test]
    fn evernote_todos_old_and_new() {
        assert_eq!(md("<en-note><div><en-todo checked=\"true\"/>süt</div><div><en-todo/>ekmek</div></en-note>"), "- [x] süt\n- [ ] ekmek");
        assert_eq!(md("<en-note><ul style=\"--en-todo:true;\"><li style=\"--en-checked:true;\"><div>a</div></li><li style=\"--en-checked:false;\"><div>b</div></li></ul></en-note>"), "- [x] a\n- [ ] b");
        assert_eq!(md("<div style=\"-en-codeblock:true;\"><div>let a;</div><div>  b</div></div>"), "```\nlet a;\n  b\n```");
    }

    #[test]
    fn very_deep_html_does_not_overflow() {
        let html = format!("{}son{}", "<div>".repeat(2_000), "</div>".repeat(2_000));
        assert_eq!(md(&html), "son");
    }
}
