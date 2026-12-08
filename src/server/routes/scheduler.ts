import { Hono } from 'hono';
import { getCurrentUtcDayNumber } from '../../shared/rng';
import { ensureDaySeeded } from '../core/dayData';
import { createPost } from '../core/post';

export const scheduler = new Hono();

scheduler.post('/daily-post', async (c) => {
  try {
    const dayNumber = getCurrentUtcDayNumber();
    await ensureDaySeeded(dayNumber);
    const post = await createPost(dayNumber);
    return c.json({ status: 'ok', postId: post.id, dayNumber }, 200);
  } catch (error) {
    console.error('Daily scheduler post error:', error);
    return c.json({ status: 'error' }, 500);
  }
});
