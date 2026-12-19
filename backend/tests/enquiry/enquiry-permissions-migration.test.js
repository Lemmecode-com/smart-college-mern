const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const Permission = require("../../src/models/permission.model");
const {
  ENQUIRY_PERMISSIONS,
  upsertEnquiryPermissions,
} = require("../../src/migrations/004-enquiry-permissions");

describe("Migration — enquiry permissions idempotency", () => {
  beforeAll(async () => {
    await connectTestDb();
  });
  afterAll(async () => {
    await closeTestDb();
  });
  beforeEach(async () => {
    await clearTestDb();
  });

  const countEnquiryPerms = async () => {
    return Permission.countDocuments({
      resource: { $in: ["enquiry-config", "enquiry"] },
    });
  };

  it("first run inserts all expected permissions", async () => {
    const res = await upsertEnquiryPermissions();
    expect(res.inserted).toBe(ENQUIRY_PERMISSIONS.length);

    const count = await countEnquiryPerms();
    expect(count).toBe(ENQUIRY_PERMISSIONS.length);
  });

  it("second run changes nothing (idempotent)", async () => {
    const first = await upsertEnquiryPermissions();
    expect(first.inserted).toBe(ENQUIRY_PERMISSIONS.length);
    const count1 = await countEnquiryPerms();

    const second = await upsertEnquiryPermissions();
    expect(second.inserted).toBe(0);
    const count2 = await countEnquiryPerms();

    expect(count2).toBe(count1);
  });
});
