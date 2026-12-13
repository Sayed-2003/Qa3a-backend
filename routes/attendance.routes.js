const router = require("express").Router();
const mongoose = require("mongoose");
const verifyToken = require("../middleware/verifyToken");
const authorizeRoles = require("../middleware/authorizeRoles");
const validateObjectId = require("../middleware/validateObjectId");
const Attendance = require("../models/Attendance");
const Booking = require("../models/Booking");
const Classroom = require("../models/Classroom");
const User = require("../models/User");

const STATUSES = ["present", "late", "absent"];

// every attendance route needs login
router.use(verifyToken);


// turn any date into the start of that day (00:00 UTC)
// returns null if the date is not valid
function startOfDay(dateInput) {
  const day = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(day.getTime())) return null;
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

// show the names instead of only ids
function populateAttendance(query) {
  return query
    .populate("booking", "date startTime endTime purpose status")
    .populate("student", "username email role")
    .populate("user", "username email role")
    .populate("classroom", "name building")
    .populate("markedBy", "username");
}

// same error handling for all routes
function handleError(res, err) {
  console.log(err);
  if (err.code === 11000) {
    return res.status(409).json({ message: "Attendance for this booking already exists" });
  }
  if (err.name === "ValidationError" || err.name === "CastError") {
    return res.status(400).json({ message: err.message });
  }
  return res.status(500).json({ message: "Internal Server Error" });
}


// A student or instructor checks in for their approved booking today.
router.post("/check-in", authorizeRoles("student", "instructor"), async (req, res) => {
  try {
    const { booking: bookingId, notes } = req.body;
    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({ message: "A valid booking id is required" });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }
    if (booking.user.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "This booking does not belong to you" });
    }
    if (booking.status !== "approved") {
      return res.status(400).json({ message: "Only approved bookings can be checked in" });
    }

    const day = startOfDay(booking.date);
    if (!day || day.getTime() !== startOfDay().getTime()) {
      return res.status(400).json({ message: "Check-in is only available on the booking date" });
    }

    const room = await Classroom.findById(booking.classroom);
    if (!room) {
      return res.status(404).json({ message: "Classroom not found" });
    }
    if (room.status === "maintenance") {
      return res.status(400).json({ message: "Classroom is under maintenance" });
    }

    const attendance = await Attendance.create({
      booking: booking._id,
      student: booking.user,
      classroom: booking.classroom,
      user: booking.user,
      date: day,
      status: "present",
      checkInTime: new Date(),
      method: "qr",
      notes,
    });

    res.status(201).json(attendance);
  } catch (err) {
    handleError(res, err);
  }
});


// my attendance history
router.get("/me", async (req, res) => {
  try {
    const myAttendance = await populateAttendance(
      Attendance.find({
        $or: [{ student: req.user._id }, { user: req.user._id }],
      }).sort({ date: -1 }),
    );
    res.status(200).json(myAttendance);
  } catch (err) {
    handleError(res, err);
  }
});

// A booking owner may see their record; instructors/admins may view any booking.
router.get("/booking/:id", validateObjectId, async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }
    if (
      !["instructor", "admin"].includes(req.user.role) &&
      booking.user.toString() !== req.user._id.toString()
    ) {
      return res.status(403).json({ message: "You are not allowed to view this booking's attendance" });
    }

    const attendance = await populateAttendance(
      Attendance.find({ booking: booking._id }).sort({ date: -1 }),
    );
    return res.status(200).json(attendance);
  } catch (err) {
    return handleError(res, err);
  }
});


// instructor / admin marks a user manually
router.post("/", authorizeRoles("instructor", "admin"), async (req, res) => {
  try {
    const { booking: bookingId, status, notes } = req.body;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({ message: "A valid booking id is required" });
    }
    if (status && !STATUSES.includes(status)) {
      return res.status(400).json({ message: "Status must be present, late or absent" });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }
    if (booking.status !== "approved") {
      return res.status(400).json({ message: "Attendance can only be marked for approved bookings" });
    }

    const userExists = await User.findById(booking.user);
    if (!userExists) {
      return res.status(404).json({ message: "User not found" });
    }
    const room = await Classroom.findById(booking.classroom);
    if (!room) {
      return res.status(404).json({ message: "Classroom not found" });
    }

    const attendance = await Attendance.create({
      booking: booking._id,
      student: booking.user,
      classroom: booking.classroom,
      user: booking.user,
      date: startOfDay(booking.date),
      status: status || "present",
      // absent users did not check in
      checkInTime: status === "absent" ? undefined : new Date(),
      method: "manual",
      markedBy: req.user._id,
      notes,
    });

    res.status(201).json(attendance);
  } catch (err) {
    handleError(res, err);
  }
});


// all attendance (filters: ?classroom=&date=&user=&status=)
router.get("/", authorizeRoles("instructor", "admin"), async (req, res) => {
  try {
    const { booking, classroom, date, student, user, status } = req.query;
    const filter = {};

    if (booking) {
      if (!mongoose.Types.ObjectId.isValid(booking)) return res.status(400).json({ message: "Invalid booking id" });
      filter.booking = booking;
    }
    if (classroom) {
      if (!mongoose.Types.ObjectId.isValid(classroom)) return res.status(400).json({ message: "Invalid classroom id" });
      filter.classroom = classroom;
    }
    if (student) {
      if (!mongoose.Types.ObjectId.isValid(student)) return res.status(400).json({ message: "Invalid student id" });
      filter.student = student;
    }
    if (user) {
      if (!mongoose.Types.ObjectId.isValid(user)) return res.status(400).json({ message: "Invalid user id" });
      filter.user = user;
    }
    if (date) {
      const day = startOfDay(date);
      if (!day) return res.status(400).json({ message: "Invalid date" });
      filter.date = day;
    }
    if (status) {
      if (!STATUSES.includes(status)) return res.status(400).json({ message: "Status must be present, late or absent" });
      filter.status = status;
    }

    const allAttendance = await populateAttendance(
      Attendance.find(filter).sort({ date: -1, createdAt: -1 }),
    );
    res.status(200).json(allAttendance);
  } catch (err) {
    handleError(res, err);
  }
});


// instructor / admin changes the status or notes
router.put("/:id", authorizeRoles("instructor", "admin"), validateObjectId, async (req, res) => {
  try {
    const { status, notes } = req.body;
    const updates = {};

    if (status !== undefined) {
      if (!STATUSES.includes(status)) {
        return res.status(400).json({ message: "Status must be present, late or absent" });
      }
      updates.status = status;
    }
    if (notes !== undefined) updates.notes = notes;

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: "Send status or notes to update" });
    }

    updates.markedBy = req.user._id;

    const updatedAttendance = await populateAttendance(
      Attendance.findByIdAndUpdate(req.params.id, updates, { returnDocument: "after", runValidators: true }),
    );
    if (!updatedAttendance) {
      return res.status(404).json({ message: "Attendance not found" });
    }
    res.status(200).json(updatedAttendance);
  } catch (err) {
    handleError(res, err);
  }
});


// admin deletes a record
router.delete("/:id", authorizeRoles("admin"), validateObjectId, async (req, res) => {
  try {
    const deletedAttendance = await Attendance.findByIdAndDelete(req.params.id);
    if (!deletedAttendance) {
      return res.status(404).json({ message: "Attendance not found" });
    }
    res.status(200).json({ message: "Attendance deleted", attendance: deletedAttendance });
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;
