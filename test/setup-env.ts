process.env.NODE_ENV = 'test';
process.env.CORS_ORIGINS = 'http://localhost:3000';
process.env.DATABASE_URL =
  'postgresql://user:password@pooler.example.neon.tech/database';
process.env.SWAGGER_ENABLED = 'false';
process.env.JWT_ACCESS_SECRET =
  'test-access-secret-with-at-least-32-characters';
process.env.JWT_REFRESH_SECRET =
  'test-refresh-secret-with-at-least-32-characters';
process.env.AUTH_COOKIE_SECURE = 'false';
process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
process.env.CLOUDINARY_API_KEY = 'test-api-key';
process.env.CLOUDINARY_API_SECRET = 'test-api-secret';

process.env.NOTIFICATIONS_ENABLED = 'false';
process.env.NOTIFICATION_EMAIL_ENABLED = 'false';
process.env.NOTIFICATION_WORKER_ENABLED = 'false';

process.env.CACHE_ENABLED = 'false';
