/**
 * Route-level booking gate (agent.md 1.4). Attached to every booking and payment route, so it applies to
 * whichever route the router matched, whatever the URL's case or encoding. Off → 404, as if the route did not exist.
 */
import { errors } from '@strapi/utils';
import { isBookingEnabled } from '../middlewares/booking-gate';

export default () => {
  if (!isBookingEnabled()) throw new errors.NotFoundError('Not Found');
  return true;
};
