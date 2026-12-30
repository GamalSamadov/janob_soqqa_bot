// Тесты не должны дотянуться до настоящей базы и бота, даже если рядом лежит .env
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://unused';
process.env.DIRECT_URL = process.env.DATABASE_URL;
process.env.BOT_TOKEN = '123456:test';
process.env.ADMIN_PASSWORD = 'test';
process.env.WEBAPP_URL = 'https://app.example';
process.env.TIMEZONE = 'Asia/Tashkent';
delete process.env.RENDER_EXTERNAL_URL;
