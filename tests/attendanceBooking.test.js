jest.mock("../middleware/verifyToken", () => (req, res, next) => {
  req.user = {
    _id: req.get("x-test-user") || "507f1f77bcf86cd799439012",
    role: req.get("x-test-role") || "student",
  };
  next();
});
jest.mock("../models/Attendance", () => ({
  create: jest.fn(),
  find: jest.fn(),
}));
jest.mock("../models/Booking", () => ({
  findById: jest.fn(),
}));
jest.mock("../models/Classroom", () => ({
  findById: jest.fn(),
}));
jest.mock("../models/User", () => ({
  findById: jest.fn(),
}));

const express = require("express");
const request = require("supertest");
const Attendance = require("../models/Attendance");
const Booking = require("../models/Booking");
const Classroom = require("../models/Classroom");
const User = require("../models/User");
const attendanceRoutes = require("../routes/attendance.routes");

const bookingId = "507f1f77bcf86cd799439011";
const studentId = "507f1f77bcf86cd799439012";
const classroomId = "507f1f77bcf86cd799439013";

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/attendance", attendanceRoutes);
  return app;
}

function makeQuery(result) {
  const query = {
    sort: jest.fn(() => query),
    populate: jest.fn(() => query),
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return query;
}

describe("booking-linked attendance", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Booking.findById.mockResolvedValue({
      _id: bookingId,
      user: studentId,
      classroom: classroomId,
      date: new Date(),
      status: "approved",
    });
    Classroom.findById.mockResolvedValue({ _id: classroomId, status: "active" });
    User.findById.mockResolvedValue({ _id: studentId });
    Attendance.create.mockImplementation(async (record) => record);
  });

  it("checks a student into their own approved booking", async () => {
    const response = await request(createApp())
      .post("/attendance/check-in")
      .send({ booking: bookingId })
      .expect(201);

    expect(Attendance.create).toHaveBeenCalledWith(
      expect.objectContaining({
        booking: bookingId,
        student: studentId,
        user: studentId,
        classroom: classroomId,
      }),
    );
    expect(response.body.status).toBe("present");
  });

  it("prevents a student from checking in to someone else's booking", async () => {
    await request(createApp())
      .post("/attendance/check-in")
      .set("x-test-user", "507f1f77bcf86cd799439099")
      .send({ booking: bookingId })
      .expect(403);

    expect(Attendance.create).not.toHaveBeenCalled();
  });

  it("lets instructors mark attendance using the student on the booking", async () => {
    await request(createApp())
      .post("/attendance")
      .set("x-test-role", "instructor")
      .set("x-test-user", "507f1f77bcf86cd799439099")
      .send({ booking: bookingId, status: "absent" })
      .expect(201);

    expect(Attendance.create).toHaveBeenCalledWith(
      expect.objectContaining({
        booking: bookingId,
        student: studentId,
        status: "absent",
        method: "manual",
        markedBy: "507f1f77bcf86cd799439099",
      }),
    );
  });

  it("returns attendance for a booking only to its owner or staff", async () => {
    const query = makeQuery([]);
    Attendance.find.mockReturnValue(query);

    await request(createApp())
      .get(`/attendance/booking/${bookingId}`)
      .expect(200);
    expect(Attendance.find).toHaveBeenCalledWith({ booking: bookingId });

    Attendance.find.mockClear();
    await request(createApp())
      .get(`/attendance/booking/${bookingId}`)
      .set("x-test-user", "507f1f77bcf86cd799439099")
      .expect(403);
    expect(Attendance.find).not.toHaveBeenCalled();
  });
});
