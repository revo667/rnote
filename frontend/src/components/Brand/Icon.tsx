import type { IconProps } from '../../design/types'

const ICON_PATHS: Record<string, string> = {
  planning: 'M3 3h6v5H3zM11 12h6v5h-6zM6 8v6.5h5M12 5h5M14.5 2.5v5',
  roadmap: 'M2 17h4v-4h4V9h4M15 2l3 3-3 3-3-3z',
  today: 'M2 14h16M5 14a5 5 0 0 1 10 0M10 3v3M3 6l2 2M17 6l-2 2M6 17h8',
  notes: 'M4.5 2.5h7.5l3.5 3.5v11.5h-11zM12 2.5V6h3.5M7 9.5h6M7 12.5h6M7 15h4',
  tasks: 'M3.5 4.5h13v11h-13zM7 10.2l2.1 2.1L13.5 8',
  calendar: 'M3 4.5h14v12.5H3zM3 8.5h14M6.5 2.5v3M13.5 2.5v3M6.5 11.5h2M11.5 11.5h2M6.5 14h2',
  ai: 'M3 6h14v9H3zM7 9v3M13 9v3M10 3v3M8 3h4M1 9v3M19 9v3',
  search: 'M8.5 3a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11M12.5 12.5L17 17',
  notifications:
    'M10 3a4.5 4.5 0 0 1 4.5 4.5v3.8l1.5 2.2H4l1.5-2.2V7.5A4.5 4.5 0 0 1 10 3zM8.2 16a2 2 0 0 0 3.6 0',
  settings: 'M3 5.5h14M3 10h14M3 14.5h14M6.5 3.5v4M13 8v4M8.5 12.5v4',
  plus: 'M10 3.5v13M3.5 10h13',
  close: 'M5 5l10 10M15 5L5 15',
  'chevron-down': 'M5.5 7.5L10 12l4.5-4.5',
  'chevron-right': 'M7.5 5.5L12 10l-4.5 4.5',
  'chevron-up': 'M5.5 12.5L10 8l4.5 4.5',
  'chevron-left': 'M12.5 5.5L8 10l4.5 4.5',
  more: 'M10 4.5v.8M10 9.6v.8M10 14.7v.8',
  pin: 'M6.5 3.5h7l-1 4.5 2 2v1.5h-9V10l2-2zM10 11.5v5.5',
  trash: 'M4.5 5.5h11M7.5 5.5v-2h5v2M6 5.5l.8 11h6.4l.8-11',
  folder: 'M2.5 5h5l1.8 2h8.2v9h-15z',
  file: 'M5 3h7l3 3v11H5zM12 3v3h3',
  check: 'M4.5 10.5l3.5 3.5 7.5-7.5',
  clock: 'M10 3a7 7 0 1 0 0 14a7 7 0 1 0 0-14M10 6.5V10l2.6 1.8',
  link: 'M8 12l4-4M6.5 13.5l-1.5 1.5a2.8 2.8 0 0 1-4-4l2.5-2.5a2.8 2.8 0 0 1 4 0M13.5 6.5L15 5a2.8 2.8 0 0 1 4 4l-2.5 2.5a2.8 2.8 0 0 1-4 0',
  tag: 'M3.5 10.2V4h6.2l6.8 6.8-6.2 6.2zM6.8 6.8h.1',
  slash: 'M12.5 3.5l-5 13',
  send: 'M10 16.5V3.5M4.5 9l5.5-5.5L15.5 9',
  stop: 'M5.5 5.5h9v9h-9z',
  list: 'M7.5 5.5h9M7.5 10h9M7.5 14.5h9M3.5 5.5h.8M3.5 10h.8M3.5 14.5h.8',
  quote: 'M4 4v12M8 6h8M8 10h8M8 14h5',
  code: 'M7 5.5L2.5 10L7 14.5M13 5.5L17.5 10L13 14.5',
  table: 'M3 4.5h14v11.5H3zM3 8.5h14M3 12.2h14M10 4.5V16',
  school: 'M10 4L1.5 8L10 12L18.5 8zM5 9.8v4.4c2.8 2.4 7.2 2.4 10 0V9.8M18.5 8v5',
  developer: 'M2.5 4h15v12.5h-15zM5.5 8l2.8 2.4L5.5 12.8M10.5 13h4',
  finance: 'M3 16.5h14M4.5 13.5v-3M8.2 13.5v-6M11.8 13.5V9M15.5 13.5V4',
  work: 'M2.5 6.5h15v10h-15zM7 6.5v-3h6v3M2.5 11h15M10 10v2',
  home: 'M2.5 10L10 3.5L17.5 10M4.5 8.5v8h11v-8M8.3 16.5v-4.5h3.4v4.5',
  health: 'M10 16.5C-1 9.5 5 1.5 10 6.5C15 1.5 21 9.5 10 16.5z',
  books: 'M10 5.5C7.5 3.8 5 3.8 2.5 4.5v11c2.5-.7 5-.7 7.5 1c2.5-1.7 5-1.7 7.5-1v-11C15 3.8 12.5 3.8 10 5.5zM10 5.5v11',
  ideas: 'M7.5 13.5c0-2-2.5-2.8-2.5-6a5 5 0 0 1 10 0c0 3.2-2.5 4-2.5 6zM8 16.5h4',
  science: 'M7.5 3h5M8.5 3v5L3.8 16.5h12.4L11.5 8V3M6 12.5h8',
  design: 'M3 17l1-4L13.5 3.5l3 3L7 16zM11.5 5.5l3 3',
  music: 'M7.5 14.5V4.5l9-1.5v10M7.5 14.5a2.3 2 0 1 1-4.6 0a2.3 2 0 1 1 4.6 0M16.5 13a2.3 2 0 1 1-4.6 0a2.3 2 0 1 1 4.6 0',
  photo: 'M2.5 5.5h4l1.5-2h4l1.5 2h4v11h-15zM10 7.8a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  travel: 'M10 2.5a7.5 7.5 0 1 0 0 15a7.5 7.5 0 1 0 0-15M2.5 10h15M10 2.5c-4 4.5-4 10.5 0 15c4-4.5 4-10.5 0-15',
  food: 'M5 3v14M2.8 3v3.5a2.2 2.2 0 0 0 4.4 0V3M14 17v-5.5M14 11.5c-3.5-1-3-8.5 0-8.5s3.5 7.5 0 8.5',
  shopping: 'M4 6.5h12l1 10.5H3zM7 8.5V6a3 3 0 0 1 6 0v2.5',
  people: 'M7.5 4a2.8 2.8 0 1 0 0 5.6a2.8 2.8 0 1 0 0-5.6M2 16.5c0-6 11-6 11 0M13 4.2a2.7 2.7 0 0 1 0 5.2M15 11.7c2 .8 3 2.5 3 4.8',
  goals: 'M5 17.5V3M5 3.5h10.5l-2.5 3.7 2.5 3.8H5',
  games: 'M5.5 5.5h9c4 0 4.5 9.5 2 9.5c-2 0-2-2.5-4-2.5h-5c-2 0-2 2.5-4 2.5c-2.5 0-2-9.5 2-9.5M7 7.8v3M5.5 9.3h3M13 9.3h.1',
  private: 'M4 9h12v8H4zM6.5 9V6.5a3.5 3.5 0 0 1 7 0V9M10 12v2',
  archive: 'M2.5 4h15v4h-15zM4 8v8.5h12V8M8 11h4',
  at: 'M13 10a3 3 0 1 1-6 0a3 3 0 1 1 6 0M13 7v3.8a1.7 1.7 0 0 0 3.4 0V10a6.5 6.5 0 1 0-2.6 5.2',
  sidebar: 'M2.5 4h15v12h-15zM7.5 4v12',
  assistant: 'M2.5 4h15v12h-15zM12.5 4v12',
  focus: 'M3.5 7V3.5H7M13 3.5h3.5V7M16.5 13v3.5H13M7 16.5H3.5V13',
  external: 'M11 3.5h5.5V9M16 4L9 11M14 11.5v5H3.5V6h5',
  download: 'M10 3.5v9M6 9l4 4 4-4M4 16h12',
  upload: 'M10 12.5v-9M6 7.5l4-4 4 4M4 16h12',
  refresh: 'M16 10a6 6 0 1 1-1.8-4.3M16 3v3.8h-3.8',
  alert: 'M10 3.2l7.2 13H2.8zM10 8.5v3.5M10 14.2v.4',
}

export function Icon({ name, size = 16, className = '' }: IconProps) {
  const path = ICON_PATHS[name] ?? 'M4 4h12v12H4z'
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      className={`rn-icon rn-icon--${name} ${className}`.trim()}
      aria-hidden="true"
      data-visual-slot="icon"
      data-icon-name={name}
    >
      <path d={path} />
    </svg>
  )
}
