import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { GeistPixelGrid, GeistPixelSquare } from 'geist/font/pixel';
import { GeistMono } from 'geist/font/mono';
import { brand } from '@/lib/brand';
import { SiteProvider } from '@/components/Site';
import { getSite } from '@/lib/server/site';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });

export const metadata: Metadata = {
  title: { default: `${brand.name} | ${brand.tagline}`, template: `%s | ${brand.name}` },
  description: brand.description,
};
export const viewport: Viewport = { themeColor: '#000000', colorScheme: 'dark' };

// Build tidak membaca database, jadi halaman statis menyusul paling lambat semenit setelahnya.
export const revalidate = 60;

export default async function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" className={`${inter.variable} ${GeistPixelGrid.variable} ${GeistPixelSquare.variable} ${GeistMono.variable}`}>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <SiteProvider site={await getSite()}>{children}</SiteProvider>
      </body>
    </html>
  );
}
