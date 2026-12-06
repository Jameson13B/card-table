import type { PostHog } from 'posthog-js';

// Product analytics (PostHog). Only runs on the built site, so local dev
// clicks don't show up in the numbers. Page views and clicks are captured
// automatically; `track` adds named events for the actions that matter.
//
// posthog-js is most of the bundle's weight, so it loads in its own chunk once
// the page has finished loading and the browser is idle. Events tracked before
// then wait in a queue.
const enabled = import.meta.env.PROD;

let client: PostHog | null = null;
const queue: [string, Record<string, unknown> | undefined][] = [];

async function start() {
  const { default: posthog } = await import('posthog-js');
  posthog.init('phc_qYddvaC9fuA99MneZh2psWLpaCQ2QhZ8LynVD6NZAWj5', {
    api_host: 'https://us.i.posthog.com',
    defaults: '2025-05-24',
    person_profiles: 'identified_only',
  });
  client = posthog;
  for (const [event, props] of queue.splice(0)) posthog.capture(event, props);
}

if (enabled) {
  const idle = () => ('requestIdleCallback' in window ? requestIdleCallback(() => start(), { timeout: 4000 }) : setTimeout(start, 1));
  if (document.readyState === 'complete') idle();
  else addEventListener('load', idle, { once: true });
}

export function track(event: string, props?: Record<string, unknown>) {
  if (!enabled) return;
  if (client) client.capture(event, props);
  else queue.push([event, props]);
}
