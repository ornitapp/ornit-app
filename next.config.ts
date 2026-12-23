import type { NextConfig } from 'next';

const config: NextConfig = { turbopack: { root: import.meta.dirname }, poweredByHeader: false, serverExternalPackages: ['@electric-sql/pglite', 'pg', '@phala/aci-verifier'] };
export default config;
