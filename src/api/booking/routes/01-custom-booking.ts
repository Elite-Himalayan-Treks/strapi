/**
 * booking custom routes (public checkout + 2C2P callbacks)
 */

export default {
  routes: [
    {
      method: 'GET',
      path: '/bookings/config',
      handler: 'booking.config',
      config: {
        auth: false,
        policies: ['global::booking-enabled'],
        middlewares: [{ name: 'global::rate-limit', config: { bucket: 'booking-config', max: 60, windowMs: 600000 } }],
      },
    },
    {
      method: 'POST',
      path: '/bookings/checkout',
      handler: 'booking.checkout',
      config: {
        policies: ['global::booking-enabled'],
        middlewares: [{ name: 'global::rate-limit', config: { bucket: 'booking-write', max: 10, windowMs: 600000 } }],
      },
    },
    {
      method: 'GET',
      path: '/bookings/status',
      handler: 'booking.status',
      config: {
        policies: ['global::booking-enabled'],
        middlewares: [{ name: 'global::rate-limit', config: { bucket: 'booking-read', max: 30, windowMs: 600000 } }],
      },
    },
    {
      method: 'POST',
      path: '/bookings/payment/confirm',
      handler: 'booking.confirmPayment',
      config: {
        policies: ['global::booking-enabled'],
        middlewares: [{ name: 'global::rate-limit', config: { bucket: 'booking-read', max: 30, windowMs: 600000 } }],
      },
    },
    {
      method: 'POST',
      path: '/bookings/pay-balance',
      handler: 'booking.payBalance',
      config: {
        policies: ['global::booking-enabled'],
        middlewares: [{ name: 'global::rate-limit', config: { bucket: 'booking-write', max: 10, windowMs: 600000 } }],
      },
    },
    {
      method: 'POST',
      path: '/bookings/payment/callback',
      handler: 'booking.paymentCallback',
      config: {
        auth: false,
        policies: ['global::booking-enabled'],
        middlewares: [],
      },
    },
  ],
};
