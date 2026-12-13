jest.mock("../models/Classroom", () => ({
  find: jest.fn(),
  findById: jest.fn(),
}));
jest.mock("../models/Booking", () => ({
  find: jest.fn(),
}));

const express = require("express");
const request = require("supertest");
const Classroom = require("../models/Classroom");
const Booking = require("../models/Booking");
const classroomRoutes = require("../routes/classroom.routes");

const classroomId = "507f1f77bcf86cd799439011";

function createApp() {
  const app = express();
  app.use("/classrooms", classroomRoutes);
  app.use((err, req, res, next) => {
    res.status(500).json({ message: err.publicMessage });
  });
  return app;
}

function mockBookings(bookings) {
  const query = {
    select: jest.fn().mockReturnThis(),
    sort: jest.fn().mockResolvedValue(bookings),
  };
  Booking.find.mockReturnValue(query);
  return query;
}

describe("GET /classrooms/:id/availability", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Classroom.findById.mockResolvedValue({
      _id: classroomId,
      name: "Room 1",
      status: "active",
    });
  });

  it("returns booked slots and contiguous free gaps for the requested UTC day", async () => {
    const query = mockBookings([
      { _id: "booking-1", startTime: "09:00", endTime: "10:00", status: "approved" },
      { _id: "booking-2", startTime: "12:00", endTime: "13:30", status: "pending" },
    ]);

    const response = await request(createApp())
      .get(`/classrooms/${classroomId}/availability?date=2026-12-13`)
      .expect(200);

    expect(query.select).toHaveBeenCalledWith("startTime endTime status");
    expect(Booking.find).toHaveBeenCalledWith({
      classroom: classroomId,
      date: {
        $gte: new Date("2026-12-13T00:00:00.000Z"),
        $lt: new Date("2026-12-14T00:00:00.000Z"),
      },
      status: { $in: ["pending", "approved"] },
    });
    expect(response.body.bookedSlots).toEqual([
      { bookingId: "booking-1", startTime: "09:00", endTime: "10:00", status: "approved" },
      { bookingId: "booking-2", startTime: "12:00", endTime: "13:30", status: "pending" },
    ]);
    expect(response.body.freeSlots).toEqual([
      { startTime: "08:00", endTime: "09:00" },
      { startTime: "10:00", endTime: "12:00" },
      { startTime: "13:30", endTime: "22:00" },
    ]);
  });

  it("returns no free slots for a classroom under maintenance", async () => {
    Classroom.findById.mockResolvedValue({
      _id: classroomId,
      name: "Room 1",
      status: "maintenance",
    });
    mockBookings([]);

    const response = await request(createApp())
      .get(`/classrooms/${classroomId}/availability?date=2026-12-13`)
      .expect(200);

    expect(response.body.freeSlots).toEqual([]);
  });

  it("rejects malformed or impossible dates", async () => {
    await request(createApp())
      .get(`/classrooms/${classroomId}/availability?date=2026-02-30`)
      .expect(400);

    expect(Classroom.findById).not.toHaveBeenCalled();
    expect(Booking.find).not.toHaveBeenCalled();
  });
});
