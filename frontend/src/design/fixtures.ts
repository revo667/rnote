import type {
  AgentRuntimeInfo,
  CalendarEventItem,
  ChatThread,
  ContextMention,
  FolderNode,
  LayoutState,
  NoteDocument,
  NotificationItem,
  Space,
  TaskItem,
  UserPreferences,
} from './types'
import { LAYOUT_LIMITS } from './types'

export const PREVIEW_DATE = '2026-12-29'

export const INITIAL_LAYOUT_STATE: LayoutState = {
  view: 'today',
  explorerOpen: true,
  assistantOpen: true,
  focusMode: false,
  explorerWidth: LAYOUT_LIMITS.explorerDefault,
  assistantWidth: LAYOUT_LIMITS.assistantDefault,
}

export const FIXTURE_SPACES: Space[] = [
  {
    id: 'space-personal',
    name: 'Personal',
    pattern: 'orbit',
    noteCount: 4,
  },
  {
    id: 'space-work',
    name: 'Work',
    pattern: 'grid',
    noteCount: 4,
  },
]

export const FIXTURE_FOLDERS: FolderNode[] = [
  {
    id: 'folder-daily',
    spaceId: 'space-personal',
    parentId: null,
    name: 'Daily notes',
    order: 1,
  },
  {
    id: 'folder-books',
    spaceId: 'space-personal',
    parentId: null,
    name: 'Books',
    order: 2,
  },
  {
    id: 'folder-travel',
    spaceId: 'space-personal',
    parentId: null,
    name: 'Travel',
    order: 3,
  },
  {
    id: 'folder-projects',
    spaceId: 'space-work',
    parentId: null,
    name: 'Projects',
    order: 1,
  },
  {
    id: 'folder-research',
    spaceId: 'space-work',
    parentId: null,
    name: 'Research',
    order: 2,
  },
]

export const FIXTURE_NOTES: NoteDocument[] = [
  {
    id: 'note-today-2026-12-29',
    spaceId: 'space-personal',
    folderId: 'folder-daily',
    title: '29 Aralık Salı — Günlük Not',
    slug: '2026-12-29-daily',
    excerpt: 'Sabah odak bloğu: rnote ortak tasarım teslimi, SQLite şema kontrolü ve okuma notları.',
    content: `# 29 Aralık Salı

Good morning. Bugün odak noktamız **rnote** çalışma alanının sessiz, keskin ve uzun süreli yazmaya uygun mimarisini tamamlamak.

> Bilgi ve zaman aynı yüzeyde birleştiğinde sürtünme kaybolur; geriye yalnızca düşünce kalır.

## Sabah Planı

- [ ] [[rnote Mimari Notları|Mimari Notları]] içindeki FTS5 Türkçe karakter indeksini doğrula
- [ ] Tasarım incelemesi öncesi 1280px ve 1440px panel yoğunluğunu kontrol et
- [x] Sabah okuma seansı: [[Baskı Tarihi ve Kobalt Gravürler]]

## Toplantı ve Bağlantılar

Saat **14:00**'te [[Haftalık Toplantı Özeti]] üzerinden geçen haftadan kalan maddeleri kapatacağız. Ayrıca [[Q1 Ürün Yol Haritası|Yol Haritası]] için ajan izin sınırları netleştirildi.

#günlük #odak #tasarım`,
    tags: ['günlük', 'odak', 'tasarım'],
    pinned: true,
    trashed: false,
    isDaily: true,
    dailyDate: '2026-12-29',
    updatedAt: '2026-12-29T08:40:00Z',
    updatedLabel: 'Now',
    readingMinutes: 2,
    wordCount: 118,
    linkedTaskIds: ['task-fts-turkish', 'task-panel-audit', 'task-morning-reading'],
    backlinks: [
      {
        sourceNoteId: 'note-meeting-summary',
        sourceTitle: 'Haftalık Toplantı Özeti',
        spaceName: 'Work',
        excerpt: '...aksiyon kalemleri [[29 Aralık Salı — Günlük Not]] akışına bağlandı...',
        linked: true,
        updatedLabel: '2h',
      },
    ],
  },
  {
    id: 'note-architecture',
    spaceId: 'space-work',
    folderId: 'folder-projects',
    title: 'rnote Mimari Notları',
    slug: 'rnote-mimari-notlari',
    excerpt: 'Tekil görev kaydı prensibi, CodeMirror 6 katmanı, SQLite FTS5 arama ve Tauri 2 sınırları.',
    content: `# rnote Mimari Notları

Yerel-öncelikli masaüstü mimarisinde **editör**, **görevler** ve **takvim** tek bir doğruluk kaynağını paylaşır. Aynı iş için iki ayrı satır tutulmaz.

## Temel İlkeler

1. Editör içindeki \`- [ ]\` satırı ile görev ekranındaki kayıt aynı \`task_id\` üzerinden eşleşir.
2. Frontend, Tauri çalışma zamanı olmadan da tarayıcıda bağımsız açılır.
3. CLI ajanları yalnızca kullanıcının \`@\` ile açtığı veya izin verdiği çalışma alanı kapsamını okur.

\`\`\`rust
pub struct TaskSyncMutation {
    pub task_id: TaskId,
    pub source_note_id: Option<NoteId>,
    pub completed: bool,
    pub scheduled_at: Option<DateTime<Utc>>,
}
\`\`\`

## Modül Sorumluluk Tablosu

| Katman | Teknoloji | Sorumluluk |
| --- | --- | --- |
| Editör | CodeMirror 6 | Canlı Markdown, \`[[\` bağlantı, \`/\` komutları |
| Depolama | SQLite + FTS5 | Kalıcı notlar, geri bağlantılar, Türkçe tam metin arama |
| Ajanlar | Tokio CLI Drivers | \`claude\`, \`codex\`, \`agy\`, \`copilot\` süreç yönetimi |

## Açık Görevler

- [ ] [[rnote Mimari Notları]] içindeki FTS5 Türkçe karakter indeksini doğrula
- [ ] \`.ics\` dışa aktarımında saat dilimi alanlarını (\`TZID\`) test et

İlgili belgeler: [[Haftalık Toplantı Özeti]] ve [[Q1 Ürün Yol Haritası|Yol Haritası]].

#mimari #rust #sqlite`,
    tags: ['mimari', 'rust', 'sqlite'],
    pinned: true,
    trashed: false,
    updatedAt: '2026-12-29T07:15:00Z',
    updatedLabel: '1h',
    readingMinutes: 4,
    wordCount: 214,
    linkedTaskIds: ['task-fts-turkish', 'task-ics-tz'],
    attachments: [
      {
        id: 'att-schema',
        name: 'sqlite-fts5-schema.sql',
        kind: 'markdown',
        sizeLabel: '4.2 KB',
      },
      {
        id: 'att-cobalt-plate',
        name: 'cobalt-engraving-study.png',
        kind: 'image',
        sizeLabel: '312 KB',
      },
    ],
    backlinks: [
      {
        sourceNoteId: 'note-today-2026-12-29',
        sourceTitle: '29 Aralık Salı — Günlük Not',
        spaceName: 'Personal',
        excerpt: '...[[rnote Mimari Notları|Mimari Notları]] içindeki FTS5 Türkçe karakter indeksini doğrula...',
        linked: true,
        updatedLabel: 'Now',
      },
      {
        sourceNoteId: 'note-roadmap',
        sourceTitle: 'Q1 Ürün Yol Haritası',
        spaceName: 'Work',
        excerpt: '...çekirdek veritabanı sözleşmeleri [[rnote Mimari Notları]] belgesinde sabitlendi...',
        linked: true,
        updatedLabel: '1d',
      },
      {
        sourceNoteId: 'note-agent-security',
        sourceTitle: 'Yerel Ajan Güvenlik Modeli',
        spaceName: 'Work',
        excerpt: 'rnote Mimari Notları içinde belirtilen izin katmanı CLI sürücülerine uygulanacak.',
        linked: false,
        updatedLabel: '2d',
      },
    ],
  },
  {
    id: 'note-meeting-summary',
    spaceId: 'space-work',
    folderId: 'folder-projects',
    title: 'Haftalık Toplantı Özeti',
    slug: 'haftalik-toplanti-ozeti',
    excerpt: 'Geçen haftaki ürün değerlendirmesi, açık kalan aksiyonlar ve tasarım/kod devir kararları.',
    content: `# Haftalık Toplantı Özeti

Katılımcılar: Ürün, Sanat Yönetimi, Sistem Mühendisliği.
Referans: [[Q1 Ürün Yol Haritası]] · [[29 Aralık Salı — Günlük Not]]

## Alınan Kararlar

- Kart yığını görünümünden kaçınılacak; tipografik hiyerarşi ve ince sınır çizgileri kullanılacak.
- Editör metin genişliği **720 px** ölçüsünde dengelenecek, en fazla **780 px** olacak.
- AI önerileri kullanıcı onaylamadan hiçbir notu veya takvim kaydını değiştirmeyecek.

## Açık Kalan İşler

- [ ] Geçen haftaki kullanıcı görüşmesi notlarını etiketle ve arşivle
- [ ] Tasarım incelemesi öncesi 1280px ve 1440px panel yoğunluğunu kontrol et
- [x] CLI ajan keşif tablosunu \`claude\`, \`codex\`, \`agy\`, \`copilot\` için netleştir

#toplantı #kararlar #ürün`,
    tags: ['toplantı', 'kararlar', 'ürün'],
    pinned: false,
    trashed: false,
    updatedAt: '2026-12-29T06:10:00Z',
    updatedLabel: '2h',
    readingMinutes: 3,
    wordCount: 146,
    linkedTaskIds: ['task-interview-archive', 'task-panel-audit'],
    backlinks: [
      {
        sourceNoteId: 'note-today-2026-12-29',
        sourceTitle: '29 Aralık Salı — Günlük Not',
        spaceName: 'Personal',
        excerpt: 'Saat 14:00’te [[Haftalık Toplantı Özeti]] üzerinden geçen haftadan kalan maddeleri kapatacağız.',
        linked: true,
        updatedLabel: 'Now',
      },
    ],
  },
  {
    id: 'note-roadmap',
    spaceId: 'space-work',
    folderId: 'folder-projects',
    title: 'Q1 Ürün Yol Haritası',
    slug: 'q1-urun-yol-haritasi',
    excerpt: 'Masaüstü çekirdek sürümü, çevrimdışı veri taşınabilirliği ve ikinci aşama entegrasyon planı.',
    content: `# Q1 Ürün Yol Haritası

İlk sürüm tamamen yerel hız, çevrimdışı güvenilirlik ve keskin masaüstü ergonomisine odaklanır. Teknik temel için bkz. [[rnote Mimari Notları]].

## Aşama 1 — Masaüstü Çekirdek
- Günlük not, Markdown editörü, çift yönlü wiki bağlantıları
- Ortak görev ve takvim motoru (\`.ics\` ve \`.md\` aktarımı)
- Yerel CLI ajanlarıyla onaylı çalışma alanı

## Aşama 2 — Harici Köprüler
- CalDAV, Apple Calendar ve Google Calendar
- Görsel bağlantı haritası ve cihazlar arası şifreli senkronizasyon

#yolharitası #ürün`,
    tags: ['yolharitası', 'ürün'],
    pinned: true,
    trashed: false,
    updatedAt: '2026-12-28T17:20:00Z',
    updatedLabel: '1d',
    readingMinutes: 2,
    wordCount: 109,
    linkedTaskIds: [],
    backlinks: [
      {
        sourceNoteId: 'note-architecture',
        sourceTitle: 'rnote Mimari Notları',
        spaceName: 'Work',
        excerpt: 'İlgili belgeler: [[Haftalık Toplantı Özeti]] ve [[Q1 Ürün Yol Haritası|Yol Haritası]].',
        linked: true,
        updatedLabel: '1h',
      },
    ],
  },
  {
    id: 'note-agent-security',
    spaceId: 'space-work',
    folderId: 'folder-research',
    title: 'Yerel Ajan Güvenlik Modeli',
    slug: 'yerel-ajan-guvenlik-modeli',
    excerpt: 'CLI süreçlerinin bağlam sınırları, salt-okunur mod ve değişiklik önizleme protokolü.',
    content: `# Yerel Ajan Güvenlik Modeli

Kullanıcının bilgisayarında kurulu olan CLI ajanları kendi kimlik doğrulama oturumlarını kullanır; **rnote** hiçbir API anahtarını buluta taşımaz.

> Her yazma önerisi önce fark (diff) önizlemesi olarak sunulur; yalnızca onaylanan kayıtlar veritabanına işlenir.

rnote Mimari Notları içinde belirtilen izin katmanı tüm sürücülere uygulanır.

#güvenlik #ai #ajanlar`,
    tags: ['güvenlik', 'ai', 'ajanlar'],
    pinned: false,
    trashed: false,
    updatedAt: '2026-12-27T15:00:00Z',
    updatedLabel: '2d',
    readingMinutes: 2,
    wordCount: 84,
    linkedTaskIds: ['task-agent-sandbox'],
    backlinks: [],
  },
  {
    id: 'note-engraving-books',
    spaceId: 'space-personal',
    folderId: 'folder-books',
    title: 'Baskı Tarihi ve Kobalt Gravürler',
    slug: 'baski-tarihi-ve-kobalt-gravurler',
    excerpt: '19. yüzyıl astronomi atlaslarındaki tarama çizgileri, noktalama (halftone) ve mürekkep kontrastı.',
    content: `# Baskı Tarihi ve Kobalt Gravürler

Analog baskı plakalarında derinlik, rastgele renk geçişleriyle değil **çizgi sıklığı** ve **kontrollü boşlukla** üretilir.

- Karanlık kağıt üzerinde kobalt ve ultramarin mürekkep gözü yormadan odak noktası kurar.
- Okuma ve yazma yüzeyleri ise tamamen dokusuz kalmalıdır.

#kitap #estetik #baskı`,
    tags: ['kitap', 'estetik', 'baskı'],
    pinned: false,
    trashed: false,
    updatedAt: '2026-12-28T21:10:00Z',
    updatedLabel: '14h',
    readingMinutes: 2,
    wordCount: 72,
    linkedTaskIds: ['task-morning-reading'],
    backlinks: [
      {
        sourceNoteId: 'note-today-2026-12-29',
        sourceTitle: '29 Aralık Salı — Günlük Not',
        spaceName: 'Personal',
        excerpt: '- [x] Sabah okuma seansı: [[Baskı Tarihi ve Kobalt Gravürler]]',
        linked: true,
        updatedLabel: 'Now',
      },
    ],
  },
  {
    id: 'note-kyoto-travel',
    spaceId: 'space-personal',
    folderId: 'folder-travel',
    title: 'Kyoto Bahar Rotası',
    slug: 'kyoto-bahar-rotasi',
    excerpt: 'Kırtasiye dükkanları, sessiz tapınak bahçeleri ve tren bağlantıları listesi.',
    content: `# Kyoto Bahar Rotası

Sabah erken saatlerde Fushimi ve ardından Teramachi üzerindeki kağıt atölyeleri.

- [ ] JR tren kartı rezervasyonunu kontrol et

#seyahat #notlar`,
    tags: ['seyahat', 'notlar'],
    pinned: false,
    trashed: false,
    updatedAt: '2026-12-25T11:30:00Z',
    updatedLabel: '4d',
    readingMinutes: 1,
    wordCount: 54,
    linkedTaskIds: ['task-kyoto-pass'],
    backlinks: [],
  },
  {
    id: 'note-old-draft',
    spaceId: 'space-personal',
    folderId: null,
    title: 'Eski Dashboard Eskizi (İptal)',
    slug: 'eski-dashboard-eskizi',
    excerpt: 'Kart tabanlı yerleşim denemesi — editoryal görünüm lehine çöp kutusuna taşındı.',
    content: `# Eski Dashboard Eskizi\n\nÇok fazla kutu ve gereksiz kenarlık içerdiği için iptal edildi.`,
    tags: ['arşiv'],
    pinned: false,
    trashed: true,
    updatedAt: '2026-12-20T09:00:00Z',
    updatedLabel: '9d',
    readingMinutes: 1,
    wordCount: 28,
    linkedTaskIds: [],
    backlinks: [],
  },
]

export const FIXTURE_TASKS: TaskItem[] = [
  {
    id: 'task-interview-archive',
    title: 'Geçen haftaki kullanıcı görüşmesi notlarını etiketle ve arşivle',
    completed: false,
    bucket: 'today',
    priority: 'high',
    dueDate: '2026-12-28',
    dueLabel: 'Yesterday',
    overdue: true,
    linkedNoteId: 'note-meeting-summary',
    linkedNoteTitle: 'Haftalık Toplantı Özeti',
    spaceId: 'space-work',
    tags: ['toplantı', 'araştırma'],
  },
  {
    id: 'task-fts-turkish',
    title: 'FTS5 Türkçe karakter (ğ, ü, ş, ı, İ, ö, ç) arama indeksini doğrula',
    completed: false,
    bucket: 'today',
    priority: 'urgent',
    dueDate: '2026-12-29',
    dueLabel: 'Today · 11:00',
    scheduledTime: '11:00',
    durationMinutes: 60,
    linkedNoteId: 'note-architecture',
    linkedNoteTitle: 'rnote Mimari Notları',
    spaceId: 'space-work',
    tags: ['sqlite', 'mimari'],
  },
  {
    id: 'task-panel-audit',
    title: 'Tasarım incelemesi öncesi 1280px ve 1440px panel yoğunluğunu kontrol et',
    completed: false,
    bucket: 'today',
    priority: 'high',
    dueDate: '2026-12-29',
    dueLabel: 'Today · 15:30',
    scheduledTime: '15:30',
    durationMinutes: 45,
    linkedNoteId: 'note-today-2026-12-29',
    linkedNoteTitle: '29 Aralık Salı — Günlük Not',
    spaceId: 'space-personal',
    tags: ['tasarım'],
  },
  {
    id: 'task-ics-tz',
    title: '.ics dışa aktarımında saat dilimi alanlarını (TZID) test et',
    completed: false,
    bucket: 'upcoming',
    priority: 'medium',
    dueDate: '2026-12-30',
    dueLabel: 'Tomorrow · 10:00',
    scheduledTime: '10:00',
    durationMinutes: 45,
    linkedNoteId: 'note-architecture',
    linkedNoteTitle: 'rnote Mimari Notları',
    spaceId: 'space-work',
    tags: ['takvim'],
  },
  {
    id: 'task-agent-sandbox',
    title: 'CLI ajanları için salt-okunur bağlam sınırı testlerini yaz',
    completed: false,
    bucket: 'upcoming',
    priority: 'high',
    dueDate: '2026-12-31',
    dueLabel: 'Thu, Dec 31',
    linkedNoteId: 'note-agent-security',
    linkedNoteTitle: 'Yerel Ajan Güvenlik Modeli',
    spaceId: 'space-work',
    tags: ['güvenlik', 'ai'],
  },
  {
    id: 'task-inbox-font',
    title: 'Çevrimdışı paket için Oswald, Archivo ve JetBrains Mono alt kümelerini ölç',
    completed: false,
    bucket: 'inbox',
    priority: 'medium',
    dueDate: null,
    dueLabel: null,
    spaceId: 'space-work',
    tags: ['tipografi'],
  },
  {
    id: 'task-kyoto-pass',
    title: 'JR tren kartı rezervasyonunu kontrol et',
    completed: false,
    bucket: 'inbox',
    priority: 'low',
    dueDate: null,
    dueLabel: null,
    linkedNoteId: 'note-kyoto-travel',
    linkedNoteTitle: 'Kyoto Bahar Rotası',
    spaceId: 'space-personal',
    tags: ['seyahat'],
  },
  {
    id: 'task-morning-reading',
    title: 'Sabah okuma seansı: Baskı Tarihi ve Kobalt Gravürler',
    completed: true,
    bucket: 'completed',
    priority: 'low',
    dueDate: '2026-12-29',
    dueLabel: 'Today · 08:15',
    linkedNoteId: 'note-engraving-books',
    linkedNoteTitle: 'Baskı Tarihi ve Kobalt Gravürler',
    spaceId: 'space-personal',
    tags: ['kitap'],
  },
]

export const FIXTURE_EVENTS: CalendarEventItem[] = [
  {
    id: 'evt-design-sync',
    eventId: 'evt-design-sync',
    title: 'Tasarım Bütünleştirme',
    date: '2026-12-29',
    startTime: '09:30',
    endTime: '10:30',
    timezone: 'Europe/Istanbul',
    location: 'Studio Room · Local',
    category: 'deep-work',
    linkedNoteId: 'note-today-2026-12-29',
    linkedNoteTitle: '29 Aralık Salı — Günlük Not',
    spaceId: 'space-work',
    notes: 'Tipografi ölçeği, kobalt gravür yerleşimi ve 1280px panel davranışı.',
  },
  {
    id: 'evt-weekly-review',
    eventId: 'evt-weekly-review',
    title: 'Haftalık Ürün & Mimari Değerlendirme',
    date: '2026-12-29',
    startTime: '14:00',
    endTime: '15:00',
    timezone: 'Europe/Istanbul',
    location: 'Desk · Audio',
    category: 'meeting',
    linkedNoteId: 'note-meeting-summary',
    linkedNoteTitle: 'Haftalık Toplantı Özeti',
    spaceId: 'space-work',
    notes: 'Açık görevlerin kapanışı ve backend listesi.',
  },
  {
    id: 'evt-deep-writing',
    eventId: 'evt-deep-writing',
    title: 'Odak Bloğu — Güvenlik Modeli Dokümantasyonu',
    date: '2026-12-29',
    startTime: '17:00',
    endTime: '18:15',
    timezone: 'Europe/Istanbul',
    category: 'deep-work',
    linkedNoteId: 'note-agent-security',
    linkedNoteTitle: 'Yerel Ajan Güvenlik Modeli',
    spaceId: 'space-work',
  },
  {
    id: 'evt-tomorrow-rust',
    eventId: 'evt-tomorrow-rust',
    title: 'SQLite FTS5 & Tauri Komut Sözleşmeleri',
    date: '2026-12-30',
    startTime: '11:30',
    endTime: '12:30',
    timezone: 'Europe/Istanbul',
    category: 'deep-work',
    linkedNoteId: 'note-architecture',
    linkedNoteTitle: 'rnote Mimari Notları',
    spaceId: 'space-work',
  },
  {
    id: 'evt-year-end',
    eventId: 'evt-year-end',
    title: 'Yıl Sonu Kişisel Arşiv & Yedekleme',
    date: '2026-12-31',
    startTime: '16:00',
    endTime: '17:00',
    timezone: 'Europe/Istanbul',
    category: 'personal',
    linkedNoteId: 'note-roadmap',
    linkedNoteTitle: 'Q1 Ürün Yol Haritası',
    spaceId: 'space-personal',
  },
]

export const FIXTURE_AGENTS: AgentRuntimeInfo[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    command: 'claude',
    installed: true,
    binaryPath: '/opt/homebrew/bin/claude',
    version: '1.0.42',
    accountLabel: 'CLI session · Pro/Max',
    status: 'awaiting_approval',
    defaultModelId: 'claude-opus-4-6',
    models: [
      {
        id: 'claude-opus-4-6',
        name: 'Claude Opus',
        summary: 'Deep synthesis across linked notes & schedules',
        supportsThinking: true,
      },
      {
        id: 'claude-sonnet-4-6',
        name: 'Claude Sonnet',
        summary: 'Fast daily planning & note refactoring',
        supportsThinking: true,
      },
    ],
  },
  {
    id: 'codex',
    name: 'Codex',
    command: 'codex',
    installed: true,
    binaryPath: '/opt/homebrew/bin/codex',
    version: '0.39.0',
    accountLabel: 'CLI session · Active',
    status: 'idle',
    defaultModelId: 'gpt-5.3-codex',
    models: [
      {
        id: 'gpt-5.3-codex',
        name: 'Codex 5.3',
        summary: 'Structured action extraction & technical notes',
        supportsThinking: true,
      },
    ],
  },
  {
    id: 'agy',
    name: 'Antigravity',
    command: 'agy',
    installed: true,
    binaryPath: '/usr/local/bin/agy',
    version: '0.18.4',
    accountLabel: 'Google Workspace · Local CLI',
    status: 'idle',
    defaultModelId: 'gemini-pro',
    models: [
      {
        id: 'gemini-pro',
        name: 'Gemini Pro',
        summary: 'Long-context vault reasoning & multilingual search',
        supportsThinking: true,
      },
    ],
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot',
    command: 'copilot',
    installed: false,
    binaryPath: null,
    version: null,
    accountLabel: 'Not found in PATH',
    status: 'offline',
    defaultModelId: 'copilot-default',
    models: [
      {
        id: 'copilot-default',
        name: 'Copilot CLI',
        summary: 'Install `copilot` in PATH to enable',
        supportsThinking: false,
      },
    ],
  },
]

export const FIXTURE_CONTEXT_MENTIONS: ContextMention[] = [
  {
    id: 'note-meeting-summary',
    kind: 'note',
    label: 'Haftalık Toplantı Özeti',
    meta: 'Work · Projects',
  },
  {
    id: 'note-today-2026-12-29',
    kind: 'note',
    label: '29 Aralık Salı — Günlük Not',
    meta: 'Personal · Daily notes',
  },
  {
    id: 'note-architecture',
    kind: 'note',
    label: 'rnote Mimari Notları',
    meta: 'Work · Projects',
  },
  {
    id: 'task-interview-archive',
    kind: 'task',
    label: 'Kullanıcı görüşmesi notlarını etiketle',
    meta: 'Overdue · High',
  },
  {
    id: 'evt-weekly-review',
    kind: 'event',
    label: 'Haftalık Ürün & Mimari Değerlendirme',
    meta: 'Today · 14:00–15:00',
  },
]

export const FIXTURE_THREADS: ChatThread[] = [
  {
    id: 'thread-weekly-plan',
    title: 'Toplantı aksiyonlarını haftaya dağıt',
    agentId: 'claude',
    modelId: 'claude-opus-4-6',
    thinking: 'high',
    updatedLabel: 'Now',
    messages: [
      {
        id: 'msg-1',
        role: 'user',
        timestamp: '09:12',
        content:
          'Geçen haftaki toplantı notlarımı incele, tamamlanmamış işleri bul ve bu haftaya dağıt.',
        mentions: [
          {
            id: 'note-meeting-summary',
            kind: 'note',
            label: 'Haftalık Toplantı Özeti',
            meta: 'Work',
          },
          {
            id: 'note-architecture',
            kind: 'note',
            label: 'rnote Mimari Notları',
            meta: 'Work',
          },
        ],
      },
      {
        id: 'msg-2',
        role: 'assistant',
        timestamp: '09:12',
        content:
          'İzin verilen 2 notu ve bugünkü takvim yoğunluğunu inceledim. Geciken görüşme arşivi işini bugünkü 14:00 toplantısından önceye, `.ics` saat dilimi doğrulamasını ise Çarşamba sabah odak bloğuna yerleştirmeyi öneriyorum.',
        traceSteps: [
          'Read [[Haftalık Toplantı Özeti]] and [[rnote Mimari Notları]]',
          'Matched 3 unchecked markdown tasks against SQLite task records',
          'Checked free slots on Dec 29–31 (Europe/Istanbul)',
        ],
        proposals: [
          {
            id: 'prop-reschedule-archive',
            kind: 'create_task',
            title: 'Geciken görüşme arşivini bugüne planla',
            targetLabel: 'Tasks · Today 12:30',
            summary: 'Overdue durumundaki görevi 14:00 toplantısı öncesine taşır.',
            diffBefore: 'Due: 2026-12-28 (Overdue) · Unscheduled',
            diffAfter: 'Due: 2026-12-29 · 12:30–13:00 (Linked: Haftalık Toplantı Özeti)',
            status: 'pending',
          },
          {
            id: 'prop-calendar-ics',
            kind: 'schedule_event',
            title: 'Takvime .ics TZID doğrulama bloğu ekle',
            targetLabel: 'Calendar · Wed Dec 30, 10:00–10:45',
            summary: 'Mimari notlardaki açık görevi takvimde 45 dakikalık odak bloğuna bağlar.',
            diffAfter: '+ Event: .ics TZID Test Bloğu · 10:00–10:45 · [[rnote Mimari Notları]]',
            status: 'pending',
          },
          {
            id: 'prop-note-append',
            kind: 'update_note',
            title: 'Günlük nota haftalık dağılım özetini ekle',
            targetLabel: 'Note · 29 Aralık Salı — Günlük Not',
            summary: 'Sabah planı altına onaylanan haftalık odak sırasını ekler.',
            diffAfter: '+ ## Haftalık Dağılım\n+ - Salı 12:30 → Görüşme arşivi\n+ - Çarşamba 10:00 → .ics TZID testi',
            status: 'pending',
          },
        ],
      },
    ],
  },
  {
    id: 'thread-fts-audit',
    title: 'SQLite FTS5 Türkçe karakter sorguları',
    agentId: 'agy',
    modelId: 'gemini-pro',
    thinking: 'medium',
    updatedLabel: 'Yesterday',
    messages: [
      {
        id: 'msg-fts-1',
        role: 'user',
        timestamp: '18:20',
        content: '`İ/i` ve `I/ı` dönüşümlerinde FTS5 tokenizer nasıl davranmalı?',
        mentions: [
          {
            id: 'note-architecture',
            kind: 'note',
            label: 'rnote Mimari Notları',
            meta: 'Work',
          },
        ],
      },
      {
        id: 'msg-fts-2',
        role: 'assistant',
        timestamp: '18:21',
        content:
          'Standart Unicode case-folding `İ -> i̇` ikili kod noktası üretebildiği için sorgu ve indeksleme katmanında Türkçe duyarlı normalizasyon (`İ->i`, `I->ı`) artı diakritik-esnek gölge sütun önerilir.',
        traceSteps: ['Inspected [[rnote Mimari Notları]] section: Modül Sorumluluk Tablosu'],
      },
    ],
  },
]

export const FIXTURE_NOTIFICATIONS: NotificationItem[] = [
  {
    id: 'notif-ai-approval',
    kind: 'agent_approval',
    title: 'Claude Code 3 değişiklik onayı bekliyor',
    detail: 'Haftalık toplantı aksiyonları için görev, takvim ve günlük not önerisi hazır.',
    timeLabel: '4m ago',
    read: false,
    targetView: 'ai',
    targetId: 'thread-weekly-plan',
    actionLabel: 'Önerileri incele',
  },
  {
    id: 'notif-overdue',
    kind: 'overdue',
    title: 'Geciken görev: Kullanıcı görüşmesi notlarını etiketle',
    detail: '[[Haftalık Toplantı Özeti]] notuna bağlı görev dün tamamlanmadı.',
    timeLabel: '2h ago',
    read: false,
    targetView: 'tasks',
    targetId: 'task-interview-archive',
    actionLabel: 'Göreve git',
  },
  {
    id: 'notif-meeting',
    kind: 'calendar',
    title: '14:00 — Haftalık Ürün & Mimari Değerlendirme',
    detail: 'macOS yerel hatırlatıcı 15 dakika önce tetiklenecek.',
    timeLabel: 'Today · 13:45',
    read: false,
    targetView: 'calendar',
    targetId: 'evt-weekly-review',
    actionLabel: 'Takvimde aç',
  },
  {
    id: 'notif-backup',
    kind: 'reminder',
    title: 'Yerel Markdown anlık görüntüsü doğrulandı',
    detail: '8 not ve 5 takvim kaydı çevrimdışı SQLite deposuyla eşleşiyor.',
    timeLabel: 'Yesterday',
    read: true,
    targetView: 'settings',
  },
]

export const DEFAULT_PREFERENCES: UserPreferences = {
  editorMaxWidth: 720,
  editorFontSize: 16,
  density: 'compact',
  reducedMotion: false,
  timezone: 'Europe/Istanbul',
  macosNotifications: true,
  reminderLeadMinutes: 15,
  agentWriteApproval: 'always_ask',
  vaultPath: '~/Library/Application Support/com.revo667.rnote/vault.sqlite',
}
