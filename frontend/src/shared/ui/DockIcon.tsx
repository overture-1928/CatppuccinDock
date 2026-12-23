// These five glyphs changed after Lucide 0.468.0. Preserve the original home artwork.
// The Lucide license is distributed in public/lucide-license.txt.
const paths = {
  search: <><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></>,
  recent: <><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16.5 12"/></>,
  calendar: <>
    <path d="M8 2v4"/><path d="M16 2v4"/>
    <rect width="18" height="18" x="3" y="4" rx="2"/>
    <path d="M3 10h18"/>
    <path d="M8 14h.01"/><path d="M12 14h.01"/><path d="M16 14h.01"/>
    <path d="M8 18h.01"/><path d="M12 18h.01"/><path d="M16 18h.01"/>
  </>,
  moon: <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>,
  settings: <>
    <path d="M20 7h-9"/><path d="M14 17H5"/>
    <circle cx="17" cy="17" r="3"/><circle cx="7" cy="7" r="3"/>
  </>,
};

export default function DockIcon({ name, size }: { name: keyof typeof paths; size: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {paths[name]}
  </svg>;
}
