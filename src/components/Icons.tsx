import type { CSSProperties, ReactNode } from 'react';

export type IconName =
  | 'play'
  | 'pause'
  | 'prev'
  | 'next'
  | 'repeat'
  | 'search'
  | 'close'
  | 'more'
  | 'user'
  | 'music'
  | 'memo'
  | 'playlist'
  | 'trash'
  | 'video'
  | 'jacket'
  | 'logout';

interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
}

function paths(name: IconName): ReactNode {
  switch (name) {
    case 'play':
      return <path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8A.8.8 0 0 0 8 5.2Z" fill="currentColor" stroke="none" />;
    case 'pause':
      return (
        <>
          <rect x="6.5" y="5" width="4" height="14" rx="1.4" fill="currentColor" stroke="none" />
          <rect x="13.5" y="5" width="4" height="14" rx="1.4" fill="currentColor" stroke="none" />
        </>
      );
    case 'prev':
      return (
        <>
          <rect x="5" y="5.5" width="2.6" height="13" rx="1.2" fill="currentColor" stroke="none" />
          <path d="M19 6.4v11.2a.8.8 0 0 1-1.2.7L9.6 12.7a.8.8 0 0 1 0-1.4l8.2-5.6a.8.8 0 0 1 1.2.7Z" fill="currentColor" stroke="none" />
        </>
      );
    case 'next':
      return (
        <>
          <rect x="16.4" y="5.5" width="2.6" height="13" rx="1.2" fill="currentColor" stroke="none" />
          <path d="M5 6.4v11.2a.8.8 0 0 0 1.2.7l8.2-5.6a.8.8 0 0 0 0-1.4L6.2 5.7A.8.8 0 0 0 5 6.4Z" fill="currentColor" stroke="none" />
        </>
      );
    case 'repeat':
      return (
        <>
          <path d="M17 3.2 20 6l-3 2.8" />
          <path d="M4 12.5V10.6A4.6 4.6 0 0 1 8.6 6H20" />
          <path d="M7 20.8 4 18l3-2.8" />
          <path d="M20 11.5v1.9A4.6 4.6 0 0 1 15.4 18H4" />
        </>
      );
    case 'search':
      return (
        <>
          <circle cx="10.5" cy="10.5" r="6.4" />
          <path d="m15.4 15.4 4.6 4.6" />
        </>
      );
    case 'close':
      return (
        <>
          <path d="M6 6l12 12" />
          <path d="M18 6 6 18" />
        </>
      );
    case 'more':
      return (
        <>
          <circle cx="5.5" cy="12" r="1.7" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none" />
          <circle cx="18.5" cy="12" r="1.7" fill="currentColor" stroke="none" />
        </>
      );
    case 'user':
      return (
        <>
          <circle cx="12" cy="8.2" r="3.9" />
          <path d="M4.6 20.2a7.6 7.6 0 0 1 14.8 0" />
        </>
      );
    case 'music':
      return (
        <>
          <path d="M9 18V5.6L19 3.5v12" />
          <circle cx="6.4" cy="18" r="2.7" />
          <circle cx="16.4" cy="15.5" r="2.7" />
        </>
      );
    case 'memo':
      return <path d="M20.5 11.6a8.2 8.2 0 0 1-8.2 8.2H7.2L3.8 22v-3.9a8.2 8.2 0 0 1-.3-2.2V11.6a8.2 8.2 0 0 1 8.2-8.2h.6a8.2 8.2 0 0 1 8.2 8.2Z" />;
    case 'playlist':
      return (
        <>
          <path d="M4 6.5h11" />
          <path d="M4 11.5h11" />
          <path d="M4 16.5h7" />
          <circle cx="17.2" cy="17.2" r="2.6" />
          <path d="M19.8 17.2V8.5l2 .5" />
        </>
      );
    case 'trash':
      return (
        <>
          <path d="M4.5 7h15" />
          <path d="M9.5 7V4.5h5V7" />
          <path d="m6.5 7 1 12.5h9L17.5 7" />
          <path d="M10.2 10.8v5.4M13.8 10.8v5.4" />
        </>
      );
    case 'video':
      return (
        <>
          <rect x="3" y="5.5" width="13" height="13" rx="2.4" />
          <path d="m16 10.4 4.6-2.6v8.4L16 13.6Z" fill="currentColor" stroke="none" />
        </>
      );
    case 'jacket':
      return (
        <>
          <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
          <circle cx="9" cy="9.3" r="1.7" />
          <path d="m4.5 17 4.6-4.4 3.4 3.2 2.6-2.3 4.4 4" />
        </>
      );
    case 'logout':
      return (
        <>
          <path d="M10 4.5H6.5A2 2 0 0 0 4.5 6.5v11a2 2 0 0 0 2 2H10" />
          <path d="m15 8 4 4-4 4" />
          <path d="M19 12H9.5" />
        </>
      );
    default:
      return null;
  }
}

export function Icon({ name, size = 22, className, style }: IconProps) {
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths(name)}
    </svg>
  );
}

/** Google 'G' 로고 (로그인 버튼 전용 — 브랜드 색은 고정) */
export function GoogleMark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.6 39.6 16.3 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.3-2.3 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
