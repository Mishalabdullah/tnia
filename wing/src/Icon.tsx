const paths = {
  profile: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0",
  trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  terminal: "M5 6l5 6-5 6m8 0h6",
  sidebar: "M3 5h18v14H3zM9 5v14",
  edit: "M11 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M13 15l-5 1 1-5 9-9 4 4z",
  plus: "M12 5v14M5 12h14",
  paperclip: "m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l10-10a4 4 0 0 1 5.7 5.7l-10 10a2 2 0 0 1-2.8-2.8l9.2-9.2",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  chat: "M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-4-.9L4 21l1.4-4.3A8.5 8.5 0 1 1 21 11.5z",
  settings: "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM10 3h4l.7 2.5 2.1 1.2 2.5-.6 2 3.5-1.8 1.9v2.4l1.8 1.9-2 3.5-2.5-.6-2.1 1.2L14 22h-4l-.7-2.1-2.1-1.2-2.5.6-2-3.5 1.8-1.9v-2.4L2.7 9.6l2-3.5 2.5.6 2.1-1.2z",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM16 16l4 4",
  code: "M8 6l-6 6 6 6m8-12l6 6-6 6m-3-14l-2 16",
  spark: "M12 2l2.8 7.2L22 12l-7.2 2.8L12 22l-2.8-7.2L2 12l7.2-2.8z",
  arrow: "M12 19V5m-6 6l6-6 6 6",
  stop: "M7 7h10v10H7z",
  close: "M6 6l12 12M18 6L6 18",
  chevron: "m6 9 6 6 6-6",
  more: "M4.5 12h1M11.5 12h1M18.5 12h1",
  book: "M4 19V5a2 2 0 0 1 2-2h14v18H6a2 2 0 1 1 0-4h14M8 7h8m-8 4h6",
  briefcase: "M8 7V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M3 7h18v13H3zM3 12a35 35 0 0 0 18 0M12 12v3",
  heart: "M20.5 9.5c0 4.5-8.5 10-8.5 10s-8.5-5.5-8.5-10a4.5 4.5 0 0 1 8.5-2 4.5 4.5 0 0 1 8.5 2z",
  globe: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM2 12h20M12 2c5 5 5 15 0 20-5-5-5-15 0-20z",
  check: "M9 6h12M9 12h12M9 18h12M3 6l1 1 2-2m-3 7 1 1 2-2m-3 7 1 1 2-2",
  keyboard: "M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10",
  palette: "M12 3a9 9 0 1 0 0 18h1.6a2.4 2.4 0 0 0 0-4.8H12a2 2 0 0 1 0-4h4a5 5 0 0 0-4-9.2zM7.5 10.5h.01M10.5 7.5h.01M14.5 7.5h.01M17 10.5h.01",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  monitor: "M3 5h18v11H3zM8 20h8M12 16v4",
};

export default function Icon(props: { name: keyof typeof paths }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
      <path d={paths[props.name]} />
    </svg>
  );
}
