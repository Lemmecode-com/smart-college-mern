const express = require('express');
const request = require('supertest');

describe('Auth - Production Login Rate Limiter (1 minute)', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    jest.resetModules();
  });

  it('blocks after 5 failed attempts in 1 minute in production and returns retryAfter <= 60', async () => {
    process.env.NODE_ENV = 'production';
    jest.resetModules();

    let loginLimiter;
    jest.isolateModules(() => {
      ({ loginLimiter } = require('../../src/middlewares/rateLimit.middleware'));
    });

    const testApp = express();
    testApp.use(express.json());
    testApp.post('/api/auth/login', loginLimiter, (req, res) => {
      if (req.body.password === 'correct') {
        return res.status(200).json({ success: true });
      }
      return res.status(404).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'User not found or not approved',
      });
    });

    // Successful logins should not burn the failed-attempt quota
    for (let i = 0; i < 6; i++) {
      const okRes = await request(testApp)
        .post('/api/auth/login')
        .send({ email: 'valid@test.com', password: 'correct' });
      expect(okRes.status).toBe(200);
    }

    // 5 failed attempts with wrong email should pass through to handler
    for (let i = 0; i < 5; i++) {
      const failRes = await request(testApp)
        .post('/api/auth/login')
        .send({ email: 'wrong@test.com', password: 'bad' });
      expect(failRes.status).toBe(404);
    }

    // 6th failed attempt must trigger 429 RATE_LIMIT_EXCEEDED with 1-minute retryAfter
    const blockedRes = await request(testApp)
      .post('/api/auth/login')
      .send({ email: 'wrong@test.com', password: 'bad' });

    expect(blockedRes.status).toBe(429);
    expect(blockedRes.body.success).toBe(false);
    expect(blockedRes.body.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(blockedRes.body.message).toContain('1 minute');
    expect(blockedRes.body.retryAfter).toBeGreaterThanOrEqual(1);
    expect(blockedRes.body.retryAfter).toBeLessThanOrEqual(60);
    expect(blockedRes.body.data.retryAfter).toBe(blockedRes.body.retryAfter);
  });
});
