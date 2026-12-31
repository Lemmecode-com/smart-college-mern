const mongoose = require("mongoose");
const {
  connectTestDb,
  clearTestDb,
  closeTestDb,
} = require("../setup/testDb");
const {
  getFeeStructures,
} = require("../../src/controllers/feeStructure.controller");
const FeeStructure = require("../../src/models/feeStructure.model");
const Course = require("../../src/models/course.model");
const {
  createCollege,
  createCourse,
  createDepartment,
} = require("../helpers/factories");

describe("getFeeStructures department population", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  it("returns each course department and leaves missing references null within the college scope", async () => {
    const college = await createCollege({
      code: "FEEPOP",
      email: "fee-population@example.com",
    });
    const otherCollege = await createCollege({
      code: "FEEOTHER",
      email: "fee-population-other@example.com",
    });
    const departmentA = await createDepartment({
      college_id: college._id,
      name: "Applied Sciences",
      code: "AS",
    });
    const departmentB = await createDepartment({
      college_id: college._id,
      name: "Business Studies",
      code: "BS",
    });
    const courseA = await createCourse({
      college_id: college._id,
      department_id: departmentA._id,
      name: "Applied Mathematics",
      code: "AM",
    });
    const courseB = await createCourse({
      college_id: college._id,
      department_id: departmentB._id,
      name: "Business Management",
      code: "BM",
    });
    const courseWithoutDepartment = await Course.create({
      college_id: college._id,
      department_id: new mongoose.Types.ObjectId(),
      name: "Unmapped Course",
      code: "UM",
      type: "THEORY",
      programLevel: "UG",
      durationSemesters: 8,
      credits: 120,
      maxStudents: 60,
      createdBy: new mongoose.Types.ObjectId(),
    });
    const outsideDepartment = await createDepartment({
      college_id: otherCollege._id,
      name: "Outside Department",
      code: "OD",
    });
    const outsideCourse = await createCourse({
      college_id: otherCollege._id,
      department_id: outsideDepartment._id,
      name: "Outside Course",
      code: "OC",
    });

    const createStructure = (college_id, course_id, category) =>
      FeeStructure.create({
        college_id,
        course_id,
        category,
        totalFee: 1000,
        installments: [
          {
            name: "Term 1",
            amount: 1000,
            dueDate: new Date("2030-01-01"),
            order: 1,
          },
        ],
      });

    await createStructure(college._id, courseA._id, "GEN");
    await createStructure(college._id, courseB._id, "OBC");
    await createStructure(
      college._id,
      courseWithoutDepartment._id,
      "SC",
    );
    await createStructure(otherCollege._id, outsideCourse._id, "GEN");

    let response;
    const next = jest.fn();
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn((body) => {
        response = body;
        return body;
      }),
    };

    await getFeeStructures({ college_id: college._id }, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(response.data.fees).toHaveLength(3);

    const feesByCourse = new Map(
      response.data.fees.map((fee) => [fee.course_id.name, fee]),
    );
    expect(
      feesByCourse.get("Applied Mathematics").course_id.department_id.name,
    ).toBe("Applied Sciences");
    expect(
      feesByCourse.get("Business Management").course_id.department_id.name,
    ).toBe("Business Studies");
    expect(
      feesByCourse.get("Unmapped Course").course_id.department_id,
    ).toBeNull();
    expect(feesByCourse.get("Applied Mathematics").category).toBe("GEN");
    expect(feesByCourse.get("Applied Mathematics").totalFee).toBe(1000);
    expect(
      feesByCourse.get("Applied Mathematics").installments,
    ).toHaveLength(1);
    expect(
      response.data.fees.some(
        (fee) => fee.course_id.name === "Outside Course",
      ),
    ).toBe(false);
  });
});
