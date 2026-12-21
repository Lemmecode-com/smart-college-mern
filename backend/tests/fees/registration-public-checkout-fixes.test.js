const express = require('express');
const mongoose = require('mongoose');
const request = require('supertest');
const { connectTestDb, clearTestDb, closeTestDb } = require('../setup/testDb');
const { createCollege, createStudent } = require('../helpers/factories');
const RegistrationPayment = require('../../src/models/registrationPayment.model');
const app = require('../../app');

describe('Registration Fee Public Checkout & Receipt Fixes', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    jest.resetModules();
  });

  it('skips publicLimiter on active registration payment routes while throttling other /api/public routes at 50/5min', async () => {
    process.env.NODE_ENV = 'production';
    jest.resetModules();

    let publicLimiter;
    let registrationCheckoutLimiter;
    jest.isolateModules(() => {
      ({
        publicLimiter,
        registrationCheckoutLimiter,
      } = require('../../src/middlewares/rateLimit.middleware'));
    });

    const miniApp = express();
    miniApp.use('/api/public', publicLimiter);
    miniApp.get('/api/public/ping', (_req, res) => res.json({ ok: true }));
    miniApp.get(
      '/api/public/registration-fee/:paymentId/status',
      registrationCheckoutLimiter,
      (_req, res) => res.json({ ok: true }),
    );

    // 55 status checks across 2 paymentIds on the same IP must not hit publicLimiter's 50-req cap
    for (let i = 0; i < 30; i++) {
      const r1 = await request(miniApp).get('/api/public/registration-fee/pay_1/status');
      const r2 = await request(miniApp).get('/api/public/registration-fee/pay_2/status');
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
    }

    // Meanwhile standard /api/public/* routes still enforce 50 req / 5 min per IP
    for (let i = 0; i < 50; i++) {
      const ok = await request(miniApp).get('/api/public/ping');
      expect(ok.status).toBe(200);
    }
    const blocked = await request(miniApp).get('/api/public/ping');
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('allows PDF receipt download via verified Stripe sessionId when paymentToken is absent, and rejects mismatched sessionId', async () => {
    const college = await createCollege({ code: 'RCPT01' });
    const student = await createStudent({
      college_id: college._id,
      department_id: new mongoose.Types.ObjectId(),
      course_id: new mongoose.Types.ObjectId(),
      email: 'stripe.receipt@test.com',
      status: 'PENDING',
      registrationFeeStatus: 'PAID',
    });

    const payment = await RegistrationPayment.create({
      college_id: college._id,
      student_id: student._id,
      feeConfigSnapshot: {
        enabled: true,
        amount: 500,
        currency: 'INR',
        source: 'DEFAULT',
      },
      amount: 500,
      paidAmount: 500,
      netAmount: 500,
      currency: 'INR',
      status: 'SUCCESSFUL',
      paymentGateway: 'STRIPE',
      stripeSessionId: 'cs_test_valid_receipt_123',
      transactionId: 'pi_test_valid_123',
      receiptNumber: 'RCPT-REG-123456-2026',
      paidAt: new Date(),
    });

    // Missing both token and sessionId -> 401
    const noAuthRes = await request(app).get(
      `/api/public/registration-fee/${payment._id}/receipt`,
    );
    expect(noAuthRes.status).toBe(401);

    // Mismatched sessionId -> 403
    const mismatchRes = await request(app)
      .get(`/api/public/registration-fee/${payment._id}/receipt`)
      .query({ sessionId: 'cs_test_wrong_session' });
    expect(mismatchRes.status).toBe(403);
    expect(mismatchRes.body.error.code).toBe('SESSION_MISMATCH');

    // Matching Stripe sessionId -> 200 PDF
    const okRes = await request(app)
      .get(`/api/public/registration-fee/${payment._id}/receipt`)
      .query({ sessionId: 'cs_test_valid_receipt_123' });
    expect(okRes.status).toBe(200);
    expect(okRes.headers['content-type']).toContain('application/pdf');
  });
});
