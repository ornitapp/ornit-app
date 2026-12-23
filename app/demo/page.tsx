'use client';
import Link from 'next/link';
import { GuardRows } from '@/components/GuardRows';
import { useGuards } from '@/lib/store';

export default function Guards() {
  const { guards } = useGuards();
  return (
    <>
      <div className="title"><h1>Guards</h1><Link className="btn" href="/demo/new">Set limits</Link></div>
      <GuardRows guards={guards} home="/demo" />
    </>
  );
}
