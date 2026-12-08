import { Hono } from 'hono';
import type { OnAppInstallRequest, TriggerResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { getCurrentUtcDayNumber } from '../../shared/rng';
import { seedArchiveDays } from '../core/dayData';
import { createPost } from '../core/post';

export const triggers = new Hono();

triggers.post('/on-app-install', async (c) => {
  try {
    const currentDay = getCurrentUtcDayNumber();
    await seedArchiveDays(currentDay);
    const post = await createPost(currentDay);
    const input = await c.req.json<OnAppInstallRequest>();

    return c.json<TriggerResponse>(
      {
        status: 'success',
        message: `First Pier post created in r/${context.subredditName} (${post.id}) on ${input.type}`,
      },
      200
    );
  } catch (error) {
    console.error(`Error on app install: ${error}`);
    return c.json<TriggerResponse>(
      {
        status: 'error',
        message: 'Failed to create post on install',
      },
      400
    );
  }
});
