export const config = {
  port: Number(process.env.PORT ?? 4000),
  dbPath: process.env.DB_PATH ?? 'data/hrms.db',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-only-jwt-secret-change-me',
  // HMAC key used for approval signatures. In production use a KMS/HSM-held key.
  signingKey: process.env.SIGNING_KEY ?? 'dev-only-signing-key-change-me',
  jwtTtl: '8h',
};
