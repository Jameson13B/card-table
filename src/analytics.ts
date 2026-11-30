import posthog from 'posthog-js';

// Product analytics (PostHog). Only runs on the built site, so local dev
// clicks don't show up in the numbers. Page views and clicks are captured
// automatically; `track` adds named events for the actions that matter.
const enabled = import.meta.env.PROD;

if (enabled) {
  posthog.init('phc_qYddvaC9fuA99MneZh2psWLpaCQ2QhZ8LynVD6NZAWj5', {
    api_host: 'https://us.i.posthog.com',
    defaults: '2025-05-24',
    person_profiles: 'identified_only',
  });
}

export function track(event: string, props?: Record<string, unknown>) {
  if (enabled) posthog.capture(event, props);
}
