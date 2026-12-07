type IconName =
  | "search" | "download" | "sheet" | "pdf" | "walk" | "transit" | "pin" | "layers" | "expand" | "collapse"
  | "home" | "chat" | "close" | "send" | "play" | "pause" | "external" | "target" | "plus" | "trash" | "info" | "reset"
  | "image" | "doc" | "shape";

const paths: Record<IconName, React.ReactNode> = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" /></>,
  download: <><path d="M12 4v11" /><path d="m7.5 11 4.5 4.5 4.5-4.5" /><path d="M5 20h14" /></>,
  sheet: <><rect x="4" y="3.5" width="16" height="17" rx="1.5" /><path d="M4 9.5h16M4 15h16M10 9.5v11" /></>,
  pdf: <><path d="M6.5 3.5h8l4 4v13h-12z" /><path d="M14.5 3.5v4h4" /><path d="M9 13h6M9 16.5h6" /></>,
  walk: <><circle cx="12.5" cy="4.5" r="1.8" /><path d="m10 21 1.2-6.2-2.2-2.8 1.8-4.2 4 1.4 2.4 3" /><path d="m11.2 14.8 4.3 6.2M10.6 7.8l-3 3" /></>,
  transit: <><rect x="5.5" y="3.5" width="13" height="14" rx="2.5" /><path d="M5.5 11.5h13M9 14.5h.01M15 14.5h.01M8.5 17.5 7 20.5M15.5 17.5l1.5 3" /></>,
  pin: <><path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 1 0-13 0c0 5.4 6.5 11 6.5 11Z" /><circle cx="12" cy="10" r="2.4" /></>,
  layers: <><path d="m12 3.5 8.5 4.5-8.5 4.5L3.5 8z" /><path d="m3.5 12 8.5 4.5 8.5-4.5" /><path d="m3.5 16 8.5 4.5 8.5-4.5" /></>,
  expand: <><path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" /></>,
  collapse: <><path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5" /></>,
  home: <><path d="M4 11.5 12 4l8 7.5" /><path d="M6.5 10v10h11V10" /></>,
  chat: <><path d="M4.5 5.5h15v11h-8l-4.5 3.5v-3.5h-2.5z" /><path d="M8.5 9.5h7M8.5 12.5h4.5" /></>,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  send: <><path d="M12 19V5" /><path d="m6 11 6-6 6 6" /></>,
  play: <path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none" />,
  pause: <path d="M7.5 5.5h3v13h-3zM13.5 5.5h3v13h-3z" fill="currentColor" stroke="none" />,
  external: <><path d="M10 5H5v14h14v-5" /><path d="M13 4h7v7M20 4l-9 9" /></>,
  target: <><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  trash: <><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" /></>,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5.5M12 7.8h.01" /></>,
  image: <><rect x="3.5" y="5" width="17" height="14" rx="1.5" /><circle cx="9" cy="10" r="1.6" /><path d="m4 17 5-4.5 3.5 3 3-2.5 4.5 4" /></>,
  doc: <><path d="M6.5 3.5h8l4 4v13h-12z" /><path d="M14.5 3.5v4h4" /><path d="m9 12 1.2 5 1.8-4 1.8 4 1.2-5" /></>,
  shape: <><path d="M6 7.5 17 5l2 10-9 4.5z" /><circle cx="6" cy="7.5" r="1.7" fill="#fff" /><circle cx="17" cy="5" r="1.7" fill="#fff" /><circle cx="19" cy="15" r="1.7" fill="#fff" /><circle cx="10" cy="19.5" r="1.7" fill="#fff" /></>,
  reset: <><path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5" /><path d="M4 4.5v4.5h4.5" /></>,
};

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="square"
      strokeLinejoin="miter"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
      width={size}
    >
      {paths[name]}
    </svg>
  );
}
