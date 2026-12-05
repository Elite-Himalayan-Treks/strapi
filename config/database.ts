import fs from 'fs';
import type { Core } from '@strapi/strapi';

/**
 * PostgreSQL only (SQLite removed, see frontend repo tracking/DECISIONS.md D-006/D-007).
 *
 * Connection: DATABASE_URL (preferred) or DATABASE_HOST/PORT/NAME/USERNAME/PASSWORD.
 * SSL:
 *   DATABASE_SSL                       true/false. Defaults to true when the URL asks for sslmode=require|verify-ca|verify-full
 *   DATABASE_SSL_CA                    CA certificate PEM contents (literal "\n" sequences allowed), e.g. Aiven's ca.pem
 *   DATABASE_SSL_CA_FILE               ...or a path to the PEM file
 *   DATABASE_SSL_REJECT_UNAUTHORIZED   default true. Only set false for local/dev when no CA is available
 */
const SSL_MODES_REQUIRING_TLS = ['require', 'verify-ca', 'verify-full', 'no-verify'];

const config = ({ env }: Core.Config.Shared.ConfigParams): Core.Config.Database<'postgres'> => {
  const rawUrl = env('DATABASE_URL', '');
  let connectionString: string | undefined;
  let urlWantsSsl = false;

  if (rawUrl) {
    // pg lets the URL's sslmode override the ssl object below, so strip it and drive SSL from env.
    const url = new URL(rawUrl);
    const sslmode = url.searchParams.get('sslmode');
    urlWantsSsl = Boolean(sslmode && SSL_MODES_REQUIRING_TLS.includes(sslmode));
    url.searchParams.delete('sslmode');
    connectionString = url.toString();
  }

  const caFile = env('DATABASE_SSL_CA_FILE', '');
  const ca = caFile
    ? fs.readFileSync(caFile, 'utf8')
    : env('DATABASE_SSL_CA', '').replace(/\\n/g, '\n') || undefined;

  const ssl = env.bool('DATABASE_SSL', urlWantsSsl)
    ? {
        ca,
        rejectUnauthorized: env.bool('DATABASE_SSL_REJECT_UNAUTHORIZED', true),
      }
    : false;

  return {
    connection: {
      client: 'postgres',
      // When connectionString is set, pg uses it and ignores the discrete fields below.
      connection: {
        connectionString,
        host: env('DATABASE_HOST', 'localhost'),
        port: env.int('DATABASE_PORT', 5432),
        database: env('DATABASE_NAME', 'strapi'),
        user: env('DATABASE_USERNAME', 'strapi'),
        password: env('DATABASE_PASSWORD', 'strapi'),
        ssl,
        schema: env('DATABASE_SCHEMA', 'public'),
      },
      pool: { min: env.int('DATABASE_POOL_MIN', 0), max: env.int('DATABASE_POOL_MAX', 10) },
      acquireConnectionTimeout: env.int('DATABASE_CONNECTION_TIMEOUT', 60000),
    },
  };
};

export default config;
