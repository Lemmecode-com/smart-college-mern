import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import MockAdapter from "axios-mock-adapter";
import api, {
  onTokenRefreshed,
  resetAuthInvalidationGuard,
} from "../../api/axios";
import { broadcastAuthInvalidation } from "../../utils/authSync";

vi.mock("../../utils/authSync", () => ({
  broadcastAuthInvalidation: vi.fn(),
  listenForAuthInvalidation: vi.fn(() => () => {}),
}));

describe("Axios silent token refresh interceptor", () => {
  let mock;

  beforeEach(() => {
    mock = new MockAdapter(api);
    resetAuthInvalidationGuard();
    vi.clearAllMocks();
  });

  afterEach(() => {
    mock.restore();
    resetAuthInvalidationGuard();
  });

  it("performs a single-flight POST /auth/refresh on concurrent 401 TOKEN_EXPIRED and retries all requests", async () => {
    const refreshedCallback = vi.fn();
    const unsubscribe = onTokenRefreshed(refreshedCallback);

    let firstAttempt = { a: true, b: true, c: true };

    mock.onGet("/a").reply(() => {
      if (firstAttempt.a) {
        firstAttempt.a = false;
        return [401, { error: { code: "TOKEN_EXPIRED", message: "Expired" } }];
      }
      return [200, { source: "a" }];
    });

    mock.onGet("/b").reply(() => {
      if (firstAttempt.b) {
        firstAttempt.b = false;
        return [401, { error: { code: "TOKEN_EXPIRED", message: "Expired" } }];
      }
      return [200, { source: "b" }];
    });

    mock.onGet("/c").reply(() => {
      if (firstAttempt.c) {
        firstAttempt.c = false;
        return [401, { error: { code: "TOKEN_EXPIRED", message: "Expired" } }];
      }
      return [200, { source: "c" }];
    });

    let refreshCallCount = 0;
    mock.onPost("/auth/refresh").reply(() => {
      refreshCallCount += 1;
      return [200, { success: true, message: "Token refreshed successfully" }];
    });

    const [resA, resB, resC] = await Promise.all([
      api.get("/a"),
      api.get("/b"),
      api.get("/c"),
    ]);

    expect(resA.data).toEqual({ source: "a" });
    expect(resB.data).toEqual({ source: "b" });
    expect(resC.data).toEqual({ source: "c" });
    expect(refreshCallCount).toBe(1);
    expect(refreshedCallback).toHaveBeenCalledTimes(1);
    expect(broadcastAuthInvalidation).not.toHaveBeenCalled();

    unsubscribe();
  });

  it("broadcasts auth invalidation once and does not loop when /auth/refresh fails", async () => {
    const refreshedCallback = vi.fn();
    const unsubscribe = onTokenRefreshed(refreshedCallback);

    mock.onGet("/protected").reply(401, {
      error: { code: "TOKEN_EXPIRED", message: "Access token expired" },
    });

    let refreshCalls = 0;
    mock.onPost("/auth/refresh").reply(() => {
      refreshCalls += 1;
      return [
        401,
        { error: { code: "REFRESH_TOKEN_EXPIRED", message: "Refresh expired" } },
      ];
    });

    await expect(api.get("/protected")).rejects.toMatchObject({
      response: { status: 401 },
    });

    expect(refreshCalls).toBe(1);
    expect(refreshedCallback).not.toHaveBeenCalled();
    expect(broadcastAuthInvalidation).toHaveBeenCalledTimes(1);

    unsubscribe();
  });

  it("does not re-trigger /auth/refresh if the retried request returns 401 again", async () => {
    let protectedCalls = 0;
    mock.onGet("/protected").reply(() => {
      protectedCalls += 1;
      return [
        401,
        { error: { code: "TOKEN_EXPIRED", message: "Still expired" } },
      ];
    });

    let refreshCalls = 0;
    mock.onPost("/auth/refresh").reply(() => {
      refreshCalls += 1;
      return [200, { success: true }];
    });

    await expect(api.get("/protected")).rejects.toMatchObject({
      response: { status: 401 },
    });

    expect(refreshCalls).toBe(1);
    expect(protectedCalls).toBe(2);
    expect(broadcastAuthInvalidation).toHaveBeenCalledTimes(1);
  });
});
