'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { brand } from '@/lib/brand';
import { Symbol, Wordmark } from './Logo';
import { Socials } from './Site';

const ICONS = {
  clock: ['.#####.', '#..#..#', '#..#..#', '#..###.', '#.....#', '#.....#', '.#####.'],
  percent: ['##...#.', '##..#..', '...#...', '..#....', '.#..##.', '#...##.', '.......'],
  chain: ['###....', '#.#....', '#.####.', '###..#.', '..####.', '.......', '.......'],
  key: ['.###...', '#...#..', '#...###', '#...#.#', '.###..#', '.......', '.......'],
  seal: ['..###..', '.#####.', '#######', '#######', '.#####.', '..###..', '.##.##.'],
  check: ['.......', '......#', '.....#.', '#...#..', '.#.#...', '..#....', '.......'],
  cross: ['.......', '.#...#.', '..#.#..', '...#...', '..#.#..', '.#...#.', '.......'],
  menu: ['.......', '#######', '.......', '#######', '.......', '#######', '.......'],
} as const;

/** build: the icon's pixels are placed one by one. */
export function Pix({ name, size = 21, build }: { name: keyof typeof ICONS; size?: number; build?: boolean }) {
  return (
    <svg className={build ? 'pix-build' : undefined} width={size} height={size} viewBox="0 0 7 7" fill="currentColor" aria-hidden="true" shapeRendering="geometricPrecision">
      {ICONS[name].flatMap((row, y) =>
        [...row].map((c, x) => (c === '#' ? <rect key={`${x}-${y}`} x={x + 0.06} y={y + 0.06} width=".88" height=".88" style={build ? { animationDelay: `${0.7 + ((x * 5 + y * 3) % 11) * 0.06}s` } : undefined} /> : null)),
      )}
    </svg>
  );
}

const SITE = [['/', 'Home'], ['/#how', 'How it works'], ['/#record', 'Record'], ['/docs', 'Docs']] as const;
const APP = [['/app', 'Guards'], ['/app/agents', 'Agents'], ['/app/new', 'Set limits'], ['/app/alerts', 'Alerts'], ['/app/account', 'Account'], ['/docs', 'Docs']] as const;
const DEMO = [['/demo', 'Guards'], ['/demo/agents', 'Agents'], ['/demo/new', 'Set limits'], ['/docs', 'Docs']] as const;

export function Nav({ area = 'site' }: { area?: 'site' | 'app' | 'demo' }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('keydown', close);
    return () => removeEventListener('keydown', close);
  }, [open]);
  const links = area === 'app' ? APP : area === 'demo' ? DEMO : SITE;
  const current = (href: string) => path === href || (area !== 'site' && href === `/${area}` && path.startsWith(`/${area}/guards`));
  return (
    <nav className="nav" aria-label="Main">
      <Link className="nav-logo" href="/" aria-label={`${brand.name} home`}><Symbol size={30} /></Link>
      <div className="nav-links" id="nav-links" data-open={open}>
        {links.map(([href, label]) => (
          <Link key={href} href={href} aria-current={current(href) ? 'page' : undefined} onClick={() => setOpen(false)}>{label}</Link>
        ))}
      </div>
      <Link className="nav-cta" href={area === 'app' ? '/demo' : '/app'}>{area === 'app' ? 'Demo' : 'Open app'}</Link>
      <Socials />
      <button className="nav-menu" type="button" aria-label="Menu" aria-expanded={open} aria-controls="nav-links" onClick={() => setOpen(!open)}>
        <Pix name={open ? 'cross' : 'menu'} size={17} />
      </button>
    </nav>
  );
}

export function Footer() {
  return (
    <footer className="footer wrap">
      <div className="footer-brand"><Wordmark height={44} label={brand.name} /><p>{brand.name} answers before an action and reads the wallet after it. It holds no keys and cannot stop a transaction. Not investment advice.</p></div>
      <div className="footer-links"><Link href="/docs">Docs</Link><Link href="/demo">Demo</Link></div>
    </footer>
  );
}

const TONE: Record<string, string> = {
  checked: 'ok', allow: 'ok', Verified: 'ok', Trusted: 'ok', Running: 'ok',
  'after a block': 'bad', block: 'bad', 'not checked': 'warn', 'not approved': 'warn', wait: 'warn', 'not read': 'dim', 'No badge': 'dim', Stopped: 'dim',
  Test: 'dim', Delivered: 'ok', 'Trying again': 'warn', Failed: 'bad',
};
export function Tag({ children }: { children: string }) {
  return <span className={`tag ${TONE[children] ?? 'dim'}`}>{children[0].toUpperCase() + children.slice(1)}</span>;
}
