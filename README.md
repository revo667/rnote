<div align="center">

<img src="frontend/src/assets/brand/rnote.svg" width="72" alt="rnote logo">

# rnote

**Notes, tasks and a calendar in one clean, easy-to-use desktop app.**
Open source, local-first, with a Rust core.

[![License: MIT](https://img.shields.io/badge/license-MIT-4147e0.svg)](LICENSE)
![Rust](https://img.shields.io/badge/core-Rust-4147e0.svg)
![Tauri 2](https://img.shields.io/badge/desktop-Tauri%202-4147e0.svg)
![macOS 13+](https://img.shields.io/badge/macOS-13%2B-4147e0.svg)

</div>

![The Today screen, with sample data](docs/images/today.png)

## Why rnote

- **Yours.** Everything is in one SQLite file on your computer. There is no account and no server, and it all works offline. Only the AI chats and images linked from the web need a connection.
- **Clean.** A new note is an empty page. Buttons appear when you need them.
- **Easy to use.** Drag things where you want them, type Markdown or pick a style from the bar below the page, and reach everything with `⌘K`.
- **Rust inside.** Storage, search, calendar, import and the AI agents run in a Rust core, in a small native app instead of a bundled browser.
- **Open source.** MIT licensed. Read it, change it, build it yourself.

## Features

- **Notes** in Markdown with live formatting, `[[wiki links]]`, backlinks, `#tags`, images and daily notes. Renaming a note updates the links that point to it.
- **Spaces and folders** with their own icon and color. Drag to sort or move them, or pick several with `⌥`-click and move them together.
- **Tasks** that live in your notes: a `- [ ]` line in a note and the task in Tasks and Calendar are the same record.
- **Calendar** with `.ics` import and export, and reminders.
- **Planning** with seven kinds of plans, as many of each as you like:
  - *Mindnotes*, a dotted board without edges for small cards and the lines between them. A card can become a note, a task, an event or a stage of a roadmap.
  - *Sport Plan* for workouts, meals, weight and your own targets, *Academic Plan* for courses, lessons, exams and a focus timer, *Habit Tracker*, *Goals* and *Reading*.
  - *Roadmap*: stages, milestones and dependencies as a timeline, a board, a list or a progress report.
  - Plans link to your notes and tasks, their dates show in Calendar, and you pick which ones appear on Today.
- **Sync & Backup**, off until you turn it on, through a folder of iCloud Drive, Google Drive, Proton Drive or any other folder.
- **Search** over notes, tasks and events, also with Turkish letters.
- **Import** from Obsidian, Apple Notes, Notion, Evernote, Bear, Google Keep, and Markdown, text or HTML files.
- **AI, if you want it**, through the CLI agents already on your computer. It proposes changes, and nothing is saved until you apply them.

![A note, with sample data](docs/images/note.png)

## Install

rnote is an early version, made and tested on macOS. There is no ready-made download yet, so you build it yourself.

You need Node.js 22.18 or newer, Rust (stable) and the Xcode Command Line Tools.

```sh
git clone https://github.com/revo667/rnote.git
cd rnote
npm install
npm run app          # builds src-tauri/target/release/bundle/macos/rnote.app
```

Move `rnote.app` to your Applications folder and open it. It has an ad-hoc signature, so it opens on the Mac that built it. On another Mac, Gatekeeper will stop it until it is signed with a Developer ID and notarized.

## Your data

The vault is `~/Library/Application Support/com.revo667.rnote/vault.sqlite`, with attachments in the folder beside it. Quit rnote before you copy or move them. Notes are exported as Markdown, the calendar goes in and out as `.ics`.

**Import** is in Settings → Import Notes. It keeps folders, tags, links and attachments.

- Each app gets its own folder in the space you choose. Importing again skips notes that did not change.
- macOS asks once whether rnote may read Apple Notes. Locked notes stay out, and checklists arrive as plain lists because Apple Notes does not hand over the check marks.

**Sync & Backup** is in Settings → Sync & Backup. rnote writes to a folder, and the provider's own app uploads it. There is no sign-in and no rnote server.

- Back up to as many folders as you like. One of them can also sync both ways with your other Macs.
- The open vault never moves to the folder. rnote writes changes and full copies next to each other in `rnote/`, and leaves out files that have not arrived completely.
- When something was changed on two devices, both versions are kept until you choose.
- Restoring first makes a safety copy of the vault as it is.
- With a password the folder is encrypted (XChaCha20-Poly1305, Argon2id). The password is stored nowhere and cannot be recovered, the key made from it is in the Keychain.
- rnote can tell that a file was written to the folder, not that the provider has uploaded it.
- Sign-ins of the AI tools and paths on your Mac are never written there.

## AI agents

rnote looks for `claude`, `codex`, `agy` and `copilot` in the `PATH` of your login shell and uses the account you signed in with there. If one is not found, choose its file in Settings → Local CLI Agents.

- An agent can look up and read every note and plan, except notes in the Trash. Plans can hold health data. What it reads goes to that agent's provider.
- It reads tasks and the calendar only when you attach them with `@`. "All open tasks" and "Whole calendar" open all of them.
- It can propose notes, tasks, events, roadmaps and plans of every kind, and changes to notes, roadmaps and plans. Nothing is saved before you approve it. It cannot delete a whole plan.
- It cannot write to the vault. rnote refuses the agents' own permission requests.
- MCP servers you set up yourself in Codex, Antigravity or Copilot are not switched off.

## Development

```sh
npm run tauri dev    # the desktop app
npm run dev          # browser preview with sample data, kept in memory
npm run typecheck
npm test             # frontend unit tests, then the Rust tests
```

| Folder | Contents |
|---|---|
| `backend/crates/core` | SQLite vault: notes, links, tasks, calendar, planning, search, reminders, import, export and sync |
| `backend/crates/agents` | Finds the CLI agents and runs the chats |
| `backend/migrations` | Database schema |
| `src-tauri/` | Window, menu, commands, reminders and packaging |
| `frontend/` | React, TypeScript, CodeMirror 6. Screens talk only to `src/api/client.ts`. |
| `frontend/src/api/adapters/` | `tauri.ts` for the desktop app, `mock.ts` for the browser preview |

Issues and pull requests are welcome. Please run the checks above first.

## License

[MIT](LICENSE)
