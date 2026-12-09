const paths: Record<string, string> = {
  inbox:
    '<path d="M4 5h16l2 10v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-4L4 5Z"/><path d="M2 15h6l2 3h4l2-3h6"/>',
  user: '<circle cx="12" cy="8" r="3"/><path d="M5 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2"/>',
  circleCheck: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  link: '<path d="m10 13 4-4m-6 6-1 1a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m2 2 1-1a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-5 0" transform="translate(1 1)"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M10 3h4l.6 2.3 1.6.9 2.2-.7 2 3.5-1.6 1.6v1.8l1.6 1.6-2 3.5-2.2-.7-1.6.9L14 21h-4l-.6-2.3-1.6-.9-2.2.7-2-3.5 1.6-1.6v-1.8L3.6 9l2-3.5 2.2.7 1.6-.9L10 3Z"/>',
  chevrons: '<path d="m8 9 4-4 4 4m-8 6 4 4 4-4"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  instagram:
    '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 6.8 5.2a2 2 0 0 0 2.4 0L20 7"/>',
  messenger:
    '<path d="M12 3c5.1 0 9 3.7 9 8.5S17.1 20 12 20c-.9 0-1.7-.1-2.5-.3L6 21v-3.1A8.1 8.1 0 0 1 3 11.5C3 6.7 6.9 3 12 3Z"/><path d="m6.8 14.3 3.6-4.6 2.7 2.1 3.9-2.1-3.5 4.6-2.8-2.1Z" fill="currentColor" stroke="none"/>',
  tiktok:
    '<path d="M14 3h3a5 5 0 0 0 4 4v3a8 8 0 0 1-4-1.3V16a5 5 0 1 1-5-5v3a2 2 0 1 0 2 2V3Z" fill="currentColor" stroke="none"/>',
  whatsapp:
    '<path d="M21 12a9 9 0 0 1-13.4 7.8L3 21l1.2-4.6A9 9 0 1 1 21 12Z"/><path d="M9 8c.5-.4 1.2 1.2 1.1 1.7-.2.5-.9.7-.5 1.4.7 1.2 1.6 2.1 2.9 2.6.6.3 1-.4 1.3-.7.4-.4 1.9.6 2.1 1 .3.8-.7 1.6-1.5 1.7-2.2.3-6.3-2.8-6.8-5.4-.2-.9.6-2.1 1.4-2.3Z" fill="currentColor" stroke="none"/>',
  sliders:
    '<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="white"/><circle cx="15" cy="12" r="2" fill="white"/><circle cx="10" cy="17" r="2" fill="white"/>',
  more: '<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  send: '<path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/>',
  note: '<path d="M6 3h9l4 4v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M15 3v5h4M8 12h7m-7 4h5"/>',
  bolt: '<path d="m13 2-8 12h6l-1 8 9-12h-6l1-8Z"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14a4.6 4.6 0 0 0 8 0M9 9h.01M15 9h.01"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  chat: '<path d="M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  refresh:
    '<path d="M20 7v5h-5M4 17v-5h5m-4.4 0a7.5 7.5 0 0 1 12.7-5.4L20 9m-16 6 2.7 2.4A7.5 7.5 0 0 0 19.4 12"/>',
};

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: paths[name] ?? paths.chat }}
    />
  );
}
