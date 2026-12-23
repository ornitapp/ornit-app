// ORNIT calls the model through OpenRouter, reads its decision, then checks it like /check does.
import { after } from 'next/server';
import { flushQuietly } from '@/lib/server/alerts';
import { check, checkTest, dailyRoom } from '@/lib/server/guard';
import { askOpenRouter, openRouterKey, parseQuestion } from '@/lib/server/openrouter';
import { openGuard, readBody } from '@/lib/server/request';
import { respond } from '@/lib/server/respond';

export const maxDuration = 120;

export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) => respond(async () => {
  const { key, guard } = await openGuard(request, (await params).id);
  const secret = openRouterKey(request);
  const question = parseQuestion(await readBody(request));
  await dailyRoom(guard.id, key.test); // before spending the owner's OpenRouter credit
  const { action, text, ai } = await askOpenRouter(question, secret);
  if (!action) return Response.json({ action: null, text, answer: null });
  if (!key.test) after(flushQuietly);
  const answer = await (key.test ? checkTest : check)(guard, key.id, { action, reason: question.reason, ai: null }, ai);
  return Response.json({ action, text, answer }, { status: 201 });
});
