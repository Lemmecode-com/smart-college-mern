const normalizeEmail = require("../../src/utils/normalizeEmail");
const {
  legacyGmailKey,
  analyzeEmailRecords,
} = require("../../scripts/checkEmailCollisions");

describe("normalizeEmail shared helper (#616)", () => {
  it("trims leading/trailing whitespace and lowercases", () => {
    expect(normalizeEmail("  Testing.Admin@Gmail.com  ")).toBe(
      "testing.admin@gmail.com",
    );
  });

  it("preserves dots in Gmail addresses", () => {
    expect(normalizeEmail("a.b.c@gmail.com")).toBe("a.b.c@gmail.com");
    expect(normalizeEmail("testing.admin@gmail.com")).toBe(
      "testing.admin@gmail.com",
    );
  });

  it("preserves plus-tags in Gmail and other addresses", () => {
    expect(normalizeEmail("User+Tag@Gmail.com")).toBe("user+tag@gmail.com");
    expect(normalizeEmail("first.last+work@outlook.com")).toBe(
      "first.last+work@outlook.com",
    );
  });

  it("does NOT rewrite googlemail.com to gmail.com", () => {
    expect(normalizeEmail("Testing.User@GoogleMail.com")).toBe(
      "testing.user@googlemail.com",
    );
  });

  it("preserves non-Gmail dotted addresses", () => {
    expect(normalizeEmail("First.Last@Outlook.com")).toBe(
      "first.last@outlook.com",
    );
    expect(normalizeEmail("Dean.Office@College.Edu.In")).toBe(
      "dean.office@college.edu.in",
    );
  });

  it("handles null, undefined, empty, and non-string values safely", () => {
    expect(normalizeEmail(null)).toBe("");
    expect(normalizeEmail(undefined)).toBe("");
    expect(normalizeEmail("")).toBe("");
    expect(normalizeEmail("   ")).toBe("");
    expect(normalizeEmail(12345)).toBe("12345");
  });
});

describe("checkEmailCollisions read-only analyzer (#616)", () => {
  it("reports non-trimmed / non-lowercase records and legacy Gmail collisions", () => {
    const report = analyzeEmailRecords([
      { _id: "1", role: "COLLEGE_ADMIN", email: "testing.admin@gmail.com" },
      { _id: "2", role: "TEACHER", email: "testingadmin@gmail.com" },
      { _id: "3", role: "STUDENT", email: "  Mixed.Case@Outlook.com " },
      { _id: "4", role: "TEACHER", email: "mixed.case@outlook.com" },
      { _id: "5", role: "STUDENT", email: "user+tag@googlemail.com" },
      { _id: "6", role: "STUDENT", email: "user@gmail.com" },
    ]);

    expect(report.totalUsers).toBe(6);
    expect(report.nonNormalized).toEqual([
      {
        id: "3",
        role: "STUDENT",
        storedEmail: "  Mixed.Case@Outlook.com ",
        normalizedEmail: "mixed.case@outlook.com",
      },
    ]);
    expect(report.policyCollisions).toHaveLength(1);
    expect(report.policyCollisions[0].normalizedEmail).toBe(
      "mixed.case@outlook.com",
    );
    expect(report.legacyGmailCollisions).toHaveLength(3);
    expect(report.legacyGmailCollisions.map((c) => c.legacyGmailKey)).toEqual([
      "testingadmin@gmail.com",
      "mixed.case@outlook.com",
      "user@gmail.com",
    ]);
    expect(legacyGmailKey("Testing.Admin+tag@googlemail.com")).toBe(
      "testingadmin@gmail.com",
    );
  });
});
