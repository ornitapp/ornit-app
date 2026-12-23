import Link from 'next/link';
import { Tag } from '@/components/ui';
import { badgeOf, count, short, type Guard } from '@/lib/demo';

export function GuardRows({ guards, home }: { guards: Guard[]; home: string }) {
  return (
    <ul className="rows">
      {guards.map((g) => (
        <li key={g.id}>
          <Link href={`${home}/guards/${g.id}`}>
            <span className="who"><b>{g.agent} <small>{g.version}</small></b><small className="mono">{short(g.wallet)}</small></span>
            <span className="tags"><Tag>{g.status}</Tag><Tag>{badgeOf(g)}</Tag></span>
            <span className="num"><b>{g.entries.length ? `${count(g, 'checked')} of ${g.entries.length}` : 'None yet'}</b><small>actions checked</small></span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
