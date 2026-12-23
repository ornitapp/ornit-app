'use client';
import Link from 'next/link';
import { agents } from '@/lib/demo';
import { useGuards } from '@/lib/store';

export default function Agents() {
  const { guards } = useGuards();
  return (
    <>
      <div className="title"><h1>Agents</h1></div>
      <ul className="rows">
        {agents.map((a) => {
          const mine = guards.filter((g) => g.agent === a.name && g.status === 'Running');
          return (
            <li key={a.name}>
              <div>
                <span className="who"><b>{a.name}</b><small>{a.about}</small></span>
                <span className="who"><b>{a.versions[0]}</b><small>{a.versions.length === 1 ? 'only version' : `latest of ${a.versions.length}`}</small></span>
                <span className="num">{mine.map((g) => <Link key={g.id} className="link" href={`/demo/guards/${g.id}`}>Guard since {g.since}</Link>)}{!mine.length && <small>No running guard</small>}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
