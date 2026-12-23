import Link from 'next/link';
import { Nav } from '@/components/ui';

export default function NotFound() {
  return <><Nav /><main id="main" className="wrap empty"><h1>Page not found</h1><p>The address may be wrong, or the page was moved.</p><Link className="btn" href="/">Go home</Link></main></>;
}
