import { context, reddit } from '@devvit/web/server';
import { getDayInfo } from '../../shared/rng';

export const createPost = async (overrideDay?: number) => {
  const dayInfo = getDayInfo(Date.now(), overrideDay);
  const title = `First Pier #${dayInfo.dayNumber} · ${dayInfo.weather.weekdayName} ${dayInfo.weather.name} · Daily Delta`;
  const subredditName = context.subredditName;

  if (subredditName) {
    return await reddit.submitCustomPost({
      subredditName,
      title,
      postData: {
        dayNumber: dayInfo.dayNumber,
        utcDate: dayInfo.utcDate,
      },
      textFallback: {
        text: `First Pier: Daily Delta — Day #${dayInfo.dayNumber} (${dayInfo.weather.name}). Open on Reddit to steer your skiff and claim the first piers!`,
      },
    });
  }

  return await reddit.submitCustomPost({
    title,
    postData: {
      dayNumber: dayInfo.dayNumber,
      utcDate: dayInfo.utcDate,
    },
    textFallback: {
      text: `First Pier: Daily Delta — Day #${dayInfo.dayNumber} (${dayInfo.weather.name}). Open on Reddit to steer your skiff and claim the first piers!`,
    },
  });
};
