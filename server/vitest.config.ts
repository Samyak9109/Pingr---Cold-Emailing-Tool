import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    env: {
      DATABASE_PATH: ':memory:',
      UPLOAD_DIR: '../data/test-uploads',
      ENABLE_JOBS: 'false',
      LLM_ENABLED: 'false',
      SCRAPER_CONTACT: 'test@example.com',
    },
  },
});
