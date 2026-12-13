jest.mock("../middleware/verifyToken", () => (req, res, next) => {
  req.user = { _id: "507f1f77bcf86cd799439012" };
  next();
});
jest.mock("../models/Classroom", () => ({
  findById: jest.fn(),
}));
jest.mock("../models/Booking", () => ({
  create: jest.fn(),
  findOne: jest.fn(),
}));

const express = require("express");
const request = require("supertest");
const Classroom = require("../models/Classroom");
const Booking = require("../models/Booking");
const bookingRoutes = require("../routes/booking.routes");

const classroomId = "507f1f77bcf86cd799439011";

function createApp() {
  const app = express();
  app.use(express.json());
  app.use("/bookings", bookingRoutes);
  app.use((err, req, res, next) => {
    res.status(500).json({ message: err.publicMessage });
  });
  return app;
}

describe("POST /bookings time validation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Classroom.findById.mockResolvedValue({ _id: classroomId, capacity: 30, status: "active" });
    Booking.findOne.mockResolvedValue(null);
    Booking.create.mockImplementation(async (booking) => booking);
  });

  const booking = {
    classroom: classroomId,
    date: "2026-12-13",
    startTime: "08:00",
    endTime: "09:00",
    purpose: "Study group",
    attendees: 4,
  };

  it("rejects malformed or out-of-hours times", async () => {
    await request(createApp())
      .post("/bookings")
      .send({ ...booking, startTime: "8:00" })
      .expect(400);

    await request(createApp())
      .post("/bookings")
      .send({ ...booking, startTime: "07:00" })
      .expect(400);

    expect(Booking.create).not.toHaveBeenCalled();
  });

  it("accepts a valid booking within the availability window", async () => {
    await request(createApp())
      .post("/bookings")
      .send(booking)
      .expect(201);

    expect(Booking.create).toHaveBeenCalledWith(
      expect.objectContaining({
        startTime: "08:00",
        endTime: "09:00",
        user: "507f1f77bcf86cd799439012",
      }),
    );
  });
});
