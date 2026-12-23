'use client';
import { useState } from 'react';

/** Nilai rahasia yang hanya tampil sekali. */
export function Secret({ name, value }: { name: string; value: string }) {
  const [said, setSaid] = useState<{ value: string; text: string } | null>(null);
  const say = (text: string) => setSaid({ value, text });
  return (
    <div className="notice" role="status">
      <p>Copy this {name} now. It is shown only once.</p>
      <p className="mono wallet">{value}</p>
      <button type="button" className="link plain" onClick={() => navigator.clipboard.writeText(value).then(() => say('Copied'), () => say('Could not copy. Select the text instead.'))}>{said?.value === value ? said.text : 'Copy'}</button>
    </div>
  );
}
