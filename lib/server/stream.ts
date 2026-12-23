/** Mengubah potongan teks menjadi isi respons yang dikirim bertahap. */
export function streamOf(parts: AsyncGenerator<string>) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async pull(c) { const { value, done } = await parts.next(); if (done) c.close(); else c.enqueue(encoder.encode(value)); },
    async cancel() { await parts.return(undefined); },
  });
}
