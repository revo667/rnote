use rnote_core::{
    Changes, Vault,
    import::{Source, apple_notes, read},
    notes::Note,
};
use std::{
    io::Write,
    path::{Path, PathBuf},
};

async fn vault() -> (Vault, PathBuf) {
    let dir = std::env::temp_dir().join(format!("rnote-test-{}", uuid::Uuid::new_v4()));
    (Vault::open(&dir).await.unwrap(), dir)
}

fn put(path: PathBuf, data: impl AsRef<[u8]>) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, data).unwrap();
}

fn zip(path: &Path, files: &[(&str, &[u8])]) -> PathBuf {
    let mut zip = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    for (name, data) in files {
        zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
        zip.write_all(data).unwrap();
    }
    zip.finish().unwrap();
    path.to_path_buf()
}

async fn bring(v: &Vault, source: Source, path: &Path) -> Changes {
    v.import(read(source, &[path.to_path_buf()]).unwrap(), "space-work").await.unwrap()
}

fn named<'a>(c: &'a Changes, title: &str) -> &'a Note {
    c.notes.iter().find(|n| n.title == title).unwrap_or_else(|| panic!("{title} is missing, there is {:?}", c.notes.iter().map(|n| &n.title).collect::<Vec<_>>()))
}

/// Folder names from the top down
fn place(c: &Changes, note: &Note) -> String {
    let folders = c.folders.as_ref().unwrap();
    let mut names = Vec::new();
    let mut at = note.folder_id.clone();
    while let Some(f) = at.and_then(|id| folders.iter().find(|f| f.id == id)) {
        names.insert(0, f.name.clone());
        at = f.parent_id.clone();
    }
    names.join("/")
}

#[tokio::test]
async fn obsidian_vault() {
    let (v, dir) = vault().await;
    let root = dir.join("Kasam");
    put(root.join(".obsidian/app.json"), "{}");
    put(root.join(".trash/Eski.md"), "çöp");
    put(root.join("img/resim 1.png"), "png");
    put(root.join("Tablo.canvas"), "{}");
    // The name on disk is decomposed, the link is not
    put(root.join("Projeler/Dag\u{306}.md"), "---\ntags:\n  - iş\n  - proje/a b\naliases: [Zirve]\ndurum: açık\n---\nGövde ![[resim 1.png|300]] ve [pdf](../yok.pdf)\n- [ ] tırman");
    put(root.join("Başla.md"), "[[Projeler/Dağ|git]] [[Dağ#Gövde]] [[Zirve]] [oku](Projeler/Da%C4%9F.md) [[Yeni]] [dış](https://a.b)\n`[[Dağ]]`\n![](img/resim%201.png)\n![x](../../../../etc/hosts)");
    let c = bring(&v, Source::Obsidian, &root).await;
    assert_eq!((c.imported, c.skipped, c.left_out.clone()), (Some(2), Some(0), vec!["Tablo.canvas".to_string()]));
    assert_eq!(c.tasks.as_ref().unwrap().len(), 1);
    let dag = named(&c, "Dağ");
    assert_eq!(place(&c, dag), "Kasam/Projeler");
    let image = &dag.attachments[0];
    assert_eq!(dag.content, format!("Gövde ![resim 1.png](attachment:{}) ve [pdf](../yok.pdf)\n- [ ] tırman\n\n```yaml\ndurum: açık\n```\n\n#iş #proje/a-b\n", image.id));
    assert_eq!(v.read_attachment(&image.id).await.unwrap(), "cG5n");
    let start = named(&c, "Başla");
    assert_eq!(start.content, format!("[[Dağ|git]] [[Dağ#Gövde]] [[Dağ|Zirve]] [[Dağ|oku]] [[Yeni]] [dış](https://a.b)\n`[[Dağ]]`\n![resim 1.png](attachment:{})\n![x](../../../../etc/hosts)", start.attachments[0].id));
    assert_eq!(v.backlinks(&dag.id).await.unwrap().len(), 1);

    // Once more: only what is new comes in, and it finds the notes that are there
    put(root.join("Sonra.md"), "[[Dağ]]");
    let c = bring(&v, Source::Obsidian, &root).await;
    assert_eq!((c.imported, c.skipped), (Some(1), Some(2)));
    assert_eq!(place(&c, &c.notes[0]), "Kasam");
}

#[tokio::test]
async fn notion_archive_in_an_archive() {
    let (v, dir) = vault().await;
    let id = "0123456789abcdef0123456789abcdef";
    let page = format!("Private/Yol haritası {id}.md");
    let child = format!("Private/Yol haritası {id}/Alt {id}.md");
    let part = zip(
        &dir.join("part.zip"),
        &[
            (&page, format!("# Yol haritası: 2027\n\nDurum: iyi\n\n[Alt sayfa](Yol%20haritas%C4%B1%20{id}/Alt%20{id}.md)\n\n![a.png](Yol%20haritas%C4%B1%20{id}/a.png)").as_bytes()),
            (&child, b"# Alt sayfa\n\nmetin"),
            (&format!("Private/Yol haritası {id}/a.png"), b"x"),
            (&format!("Private/Liste {id}.csv"), b"Ad\nbir"),
            (&format!("Private/Liste {id}_all.csv"), "Ad,Not\nbir,\"a|b\"\niki,".as_bytes()),
        ],
    );
    let outer = zip(&dir.join("out.zip"), &[("Export-Part-1.zip", &std::fs::read(part).unwrap()), ("../../kacak.md", b"disari")]);
    let c = bring(&v, Source::Notion, &outer).await;
    assert_eq!(c.imported, Some(3), "{:?}", c.notes);
    let page = named(&c, "Yol haritası: 2027");
    assert_eq!(place(&c, page), "Notion");
    assert_eq!(page.content, format!("Durum: iyi\n\n[[Alt sayfa]]\n\n![a.png](attachment:{})", page.attachments[0].id));
    assert_eq!(place(&c, named(&c, "Alt sayfa")), "Notion/Yol haritası");
    assert_eq!(named(&c, "Liste").content, "| Ad | Not |\n| --- | --- |\n| bir | a\\|b |\n| iki |  |");
    assert!(read(Source::Notion, &[dir.join("vault.sqlite")]).is_err());
}

#[tokio::test]
async fn evernote_notebook() {
    let (v, dir) = vault().await;
    let hash = format!("{:x}", md5::compute(b"hi"));
    let enex = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd">
<en-export><note><title>Al &amp; ver</title><created>20200102T030405Z</created><updated>20210102T030405Z</updated><tag>ev işi</tag>
<content><![CDATA[<?xml version="1.0"?><!DOCTYPE en-note SYSTEM "x"><en-note><div>Bak <a href="evernote:///view/1/2">İkinci</a></div><div><en-todo checked="true"/>süt</div><div><en-media hash="{hash}" type="image/png"/></div></en-note>]]></content>
<resource><data encoding="base64">
aG
k=
</data><mime>image/png</mime></resource>
<task><title>Ara</title><taskStatus>open</taskStatus></task></note>
<note><title>İkinci</title><content><![CDATA[<en-note>b</en-note>]]></content></note></en-export>"#
    );
    put(dir.join("Ev.enex"), enex);
    let c = bring(&v, Source::Evernote, &dir.join("Ev.enex")).await;
    let note = named(&c, "Al & ver");
    assert_eq!(place(&c, note), "Evernote/Ev");
    assert_eq!((note.created_at.as_str(), note.updated_at.as_str()), ("2020-01-02T03:04:05.000Z", "2021-01-02T03:04:05.000Z"));
    assert_eq!(note.content, format!("Bak [[İkinci]]\n- [x] süt\n![attachment-1.png](attachment:{})\n- [ ] Ara\n\n#ev-işi\n", note.attachments[0].id));
}

#[tokio::test]
async fn bear_backup_and_google_keep() {
    let (v, dir) = vault().await;
    let bear = zip(
        &dir.join("b.bear2bk"),
        &[
            ("Bear Notes/n1.textbundle/text.md", b"# Fikir\nmetin #etiket\n![](assets/k%C3%B6k.png)" as &[u8]),
            ("Bear Notes/n1.textbundle/assets/kök.png", b"x"),
            ("Bear Notes/n1.textbundle/info.json", br#"{"net.shinyfrog.bear":{"pinned":1,"creationDate":"2024-05-01T10:00:00Z"}}"#),
            ("Bear Notes/n2.textbundle/text.md", b"# Silinmis"),
            ("Bear Notes/n2.textbundle/info.json", br#"{"net.shinyfrog.bear":{"trashed":1}}"#),
        ],
    );
    let c = bring(&v, Source::Bear, &bear).await;
    assert_eq!(c.imported, Some(1));
    let note = named(&c, "Fikir");
    assert!(note.pinned && note.created_at.starts_with("2024-05-01"));
    assert_eq!((place(&c, note), note.content.clone()), ("Bear".into(), format!("metin #etiket\n![kök.png](attachment:{})", note.attachments[0].id)));

    let keep = zip(
        &dir.join("takeout.zip"),
        &[
            ("Takeout/Keep/a.json", r#"{"title":"","listContent":[{"text":"süt","isChecked":true},{"text":"un","isChecked":false}],"labels":[{"name":"Alışveriş"}],"attachments":[{"filePath":"f.jpeg","mimetype":"image/jpeg"}],"isPinned":false,"isTrashed":false,"userEditedTimestampUsec":1700000000000000,"createdTimestampUsec":1600000000000000}"#.as_bytes()),
            ("Takeout/Keep/a.html", b"<p>same note</p>"),
            ("Takeout/Keep/f.jpg", b"x"),
            ("Takeout/Keep/b.json", br#"{"title":"Silinmis","isTrashed":true,"userEditedTimestampUsec":1700000000000000}"#),
        ],
    );
    let c = bring(&v, Source::Keep, &keep).await;
    assert_eq!(c.imported, Some(1));
    let note = named(&c, "süt");
    assert_eq!(note.content, format!("- [x] süt\n- [ ] un\n\n![f.jpg](attachment:{})\n\n#Alışveriş\n", note.attachments[0].id));
    assert!(note.updated_at.starts_with("2023-11-14"));
}

#[tokio::test]
async fn apple_notes_from_the_script() {
    let (v, _) = vault().await;
    let line = |id: &str, name: &str, body: serde_json::Value| serde_json::json!({ "id": id, "name": name, "folder": ["iCloud", "Tarifler"], "created": "2022-01-01T00:00:00.000Z", "modified": "2023-01-01T00:00:00.000Z", "body": body }).to_string();
    let output = [line("x/1", "Çorba", "<div><h1>Çorba</h1></div><div>su</div><div><img src=\"data:image/jpeg;base64,aGk=\"></div>".into()), line("x/2", "Kilitli", serde_json::Value::Null)].join("\n");
    let c = v.import(apple_notes(&output), "space-work").await.unwrap();
    let note = named(&c, "Çorba");
    assert_eq!((c.imported, c.left_out.clone(), place(&c, note)), (Some(1), vec!["Kilitli".to_string()], "Apple Notes/Tarifler".to_string()));
    assert_eq!(note.content, format!("su\n![image-1.jpg](attachment:{})", note.attachments[0].id));
    assert!(note.updated_at.starts_with("2023-01-01"));
    let again = v.import(apple_notes(&output), "space-work").await.unwrap();
    assert_eq!((again.imported, again.skipped), (Some(0), Some(1)));
}

#[tokio::test]
async fn single_files_keep_their_attachments() {
    let (v, dir) = vault().await;
    put(dir.join("s/a.md"), "![r](r.png) [diğer](b.md)");
    put(dir.join("s/r.png"), "x");
    put(dir.join("s/b.md"), "b");
    put(dir.join("s/c.html"), "<title>Sayfa</title><h1>Sayfa</h1><p>bir</p><p>iki</p>");
    let c = v.import(read(Source::Files, &[dir.join("s/a.md"), dir.join("s/c.html")]).unwrap(), "space-work").await.unwrap();
    let a = named(&c, "a");
    assert_eq!((a.folder_id.clone(), a.content.clone()), (None, format!("![r](attachment:{}) [diğer](b.md)", a.attachments[0].id)));
    assert_eq!(named(&c, "Sayfa").content, "bir\n\niki");
}
