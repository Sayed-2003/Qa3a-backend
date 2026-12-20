const router = require("express").Router();
const Classroom = require("../models/Classroom");
const Booking = require("../models/Booking");
const verifyToken = require("../middleware/verifyToken");
const validateObjectId = require("../middleware/validateObjectId");
const isAdmin = require("../middleware/isAdmin");
const { OPERATING_HOURS, parseTime, formatTime } = require("../utils/bookingTime");
const { TIME_ZONE, campusToday, campusDayStart, campusNowMinutes } = require("../utils/campusTime")
const { describeBooking, notifyUser } = require("../utils/notify")

const FIELDS = ["name", "building", "floor", "capacity", "equipment", "status", "image", "description"];
const EQUIPMENT = ["projector", "computers", "whiteboard", "ac", "smartBoard"];

const pickFields = (body = {}) =>
  Object.fromEntries(FIELDS.filter((oneField) => body[oneField] !== undefined).map((oneField) => [oneField, body[oneField]]));

const notFound = (res) => res.status(404).json({ message: "Classroom not found" });
const badRequest = (res, message) => res.status(400).json({ message });
const fail = (next, err, publicMessage) => next(Object.assign(err, { publicMessage }));

function removePastTime(slots, date) {
  const today = campusToday()
  if (date < today) return []
  if (date > today) return slots

  const nowMinutes = campusNowMinutes()
  return slots
    .map((oneSlot) => ({ start: Math.max(parseTime(oneSlot.startTime), nowMinutes), end: parseTime(oneSlot.endTime) }))
    .filter((oneSlot) => oneSlot.start < oneSlot.end)
    .map((oneSlot) => ({ startTime: formatTime(oneSlot.start), endTime: formatTime(oneSlot.end) }))
}

router.get("/", async (req, res, next) => {
  try {
    const { capacity, building, status } = req.query;
    const filter = {};

    if (capacity !== undefined) {
      const min = Number(capacity);
      if (!Number.isInteger(min) || min < 1) {
        return badRequest(res, "capacity must be a positive whole number");
      }
      filter.capacity = { $gte: min };
    }
    if (building) filter.building = building;
    if (status) filter.status = status;

    for (const item of EQUIPMENT) {
      if (req.query[item] === "true") filter[`equipment.${item}`] = true;
    }

    const classrooms = await Classroom.find(filter).sort({ building: 1, name: 1 });
    return res.status(200).json(classrooms);
  } catch (err) {
    return fail(next, err, "Failed to fetch classrooms");
  }
});

router.get("/:id/availability", validateObjectId, async (req, res, next) => {
  try {
    const { date } = req.query;
    const dayStart = typeof date === "string" ? new Date(`${date}T00:00:00.000Z`) : null;
    if (
      typeof date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      Number.isNaN(dayStart.getTime()) ||
      dayStart.toISOString().slice(0, 10) !== date
    ) {
      return badRequest(res, "date must be a valid YYYY-MM-DD date");
    }

    const classroom = await Classroom.findById(req.params.id);
    if (!classroom) return notFound(res);

    const nextDay = new Date(dayStart);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    const bookings = await Booking.find({
      classroom: req.params.id,
      date: { $gte: dayStart, $lt: nextDay },
      status: { $in: ["pending", "approved"] },
    })
      .select("startTime endTime status")
      .sort({ startTime: 1 });

    const bookedSlots = bookings.map((booking) => {
      const start = parseTime(booking.startTime);
      const end = parseTime(booking.endTime);
      if (start === null || end === null || start >= end) {
        throw new Error(`Booking ${booking._id} has an invalid time range`);
      }
      return {
        bookingId: booking._id,
        startTime: booking.startTime,
        endTime: booking.endTime,
        status: booking.status,
        start,
        end,
      };
    });

    const freeSlots = [];
    let cursor = OPERATING_HOURS.start;
    for (const slot of bookedSlots.sort((a, b) => a.start - b.start)) {
      const start = Math.max(slot.start, OPERATING_HOURS.start);
      const end = Math.min(slot.end, OPERATING_HOURS.end);
      if (end <= OPERATING_HOURS.start || start >= OPERATING_HOURS.end) continue;
      if (start > cursor) {
        freeSlots.push({ startTime: formatTime(cursor), endTime: formatTime(start) });
      }
      cursor = Math.max(cursor, end);
    }
    if (cursor < OPERATING_HOURS.end) {
      freeSlots.push({ startTime: formatTime(cursor), endTime: formatTime(OPERATING_HOURS.end) });
    }

    return res.status(200).json({
      date,
      classroom: { _id: classroom._id, name: classroom.name, status: classroom.status },
      operatingHours: {
        startTime: OPERATING_HOURS.startTime,
        endTime: OPERATING_HOURS.endTime,
        timeZone: TIME_ZONE,
      },
      bookedSlots: bookedSlots.map(({ start, end, ...slot }) => slot),
      freeSlots: classroom.status === "maintenance" ? [] : removePastTime(freeSlots, date),
    });
  } catch (err) {
    return fail(next, err, "Failed to fetch classroom availability");
  }
});

router.get("/:id", validateObjectId, async (req, res, next) => {
  try {
    const classroom = await Classroom.findById(req.params.id);
    if (!classroom) return notFound(res);
    return res.status(200).json(classroom);
  } catch (err) {
    return fail(next, err, "Failed to fetch the classroom");
  }
});

router.post("/", verifyToken, isAdmin, async (req, res, next) => {
  try {
    const data = pickFields(req.body);
    const classroom = await Classroom.create(data);
    return res.status(201).json(classroom);
  } catch (err) {
    return fail(next, err, "Failed to create the classroom");
  }
});

router.put("/:id", verifyToken, isAdmin, validateObjectId, async (req, res, next) => {
  try {
    const data = pickFields(req.body);
    if (Object.keys(data).length === 0) return badRequest(res, "No valid fields to update");

    const classroom = await Classroom.findById(req.params.id);
    if (!classroom) return notFound(res);

    const { equipment, ...updates } = data;
    classroom.set(updates);
    for (const [key, value] of Object.entries(equipment || {})) {
      classroom.set(`equipment.${key}`, value);
    }

    const updatedClassroom = await classroom.save();
    return res.status(200).json(updatedClassroom);
  } catch (err) {
    return fail(next, err, "Failed to update the classroom");
  }
});

router.put("/:id/maintenance", verifyToken, isAdmin, validateObjectId, async (req, res, next) => {
  try {
    const status = req.body?.status || "maintenance";
    const classroom = await Classroom.findByIdAndUpdate(
      req.params.id,
      { status },
      { returnDocument: "after", runValidators: true }
    );
    if (!classroom) return notFound(res);

    if (classroom.status === "maintenance") {
      const affectedBookings = await Booking.find({
        classroom: classroom._id,
        status: { $in: ["pending", "approved"] },
        date: { $gte: campusDayStart() },
      })
      for (const oneBooking of affectedBookings) {
        await notifyUser(oneBooking.user, `${classroom.name} is now under maintenance. Your booking for ${describeBooking(oneBooking, classroom.name)} may be affected`, "/my-bookings")
      }
    }

    return res.status(200).json(classroom);
  } catch (err) {
    return fail(next, err, "Failed to update the classroom status");
  }
});

router.delete("/:id", verifyToken, isAdmin, validateObjectId, async (req, res, next) => {
  try {
    const today = campusDayStart()
    const upcomingBooking = await Booking.exists({
      classroom: req.params.id,
      status: { $in: ["pending", "approved"] },
      date: { $gte: today },
    })
    if (upcomingBooking) {
      return badRequest(res, "This classroom has upcoming bookings. Set it to maintenance instead")
    }

    const deletedClassroom = await Classroom.findByIdAndDelete(req.params.id);
    if (!deletedClassroom) return notFound(res);
    return res.status(200).json({ message: "Classroom deleted", classroom: deletedClassroom });
  } catch (err) {
    return fail(next, err, "Failed to delete the classroom");
  }
});

module.exports = router;