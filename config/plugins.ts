import type { Core } from '@strapi/strapi';

const allowedMediaTypes = [
  'image/*',
  'video/*',
  'audio/*',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.*',
  'text/plain',
  'text/csv',
];

const deniedExecutableTypes = [
  'application/vnd.microsoft.portable-executable',
  'application/x-msdownload',
  'application/x-msdos-program',
  'application/x-executable',
  'application/x-dosexec',
  'application/x-sh',
  'text/x-shellscript',
  'application/x-mach-binary',
];

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Plugin => ({
  // The OpenAPI docs (/documentation) describe every endpoint. Off in production unless explicitly enabled (T-1.14).
  documentation: {
    enabled: env.bool('DOCUMENTATION_ENABLED', env('NODE_ENV') !== 'production'),
  },
  'users-permissions': {
    config: {
      jwtManagement: 'refresh',
      sessions: {
        httpOnly: true,
      },
    },
  },
  upload: {
    config: {
      // Cloudinary when its credentials are set (D-007); otherwise Strapi's local provider (public/uploads).
      ...(env('CLOUDINARY_CLOUD_NAME')
        ? {
            provider: 'cloudinary',
            providerOptions: {
              cloud_name: env('CLOUDINARY_CLOUD_NAME'),
              api_key: env('CLOUDINARY_API_KEY'),
              api_secret: env('CLOUDINARY_API_SECRET'),
            },
            actionOptions: {
              upload: { folder: env('CLOUDINARY_FOLDER', 'elite-himalayan-treks') },
              uploadStream: { folder: env('CLOUDINARY_FOLDER', 'elite-himalayan-treks') },
              delete: {},
            },
          }
        : {}),
      security: {
        allowedTypes: allowedMediaTypes,
        deniedTypes: deniedExecutableTypes,
      },
    },
  },
});

export default config;
