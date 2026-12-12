const router = require("express").Router();
const mongoose = require("mongoose");
const verifyToken = require("../middleware/verifyToken");
const authorizeRoles = require("../middleware/authorizeRoles");
const validateObjectId = require("../middleware/validateObjectId");
const Attendance = require("../models/Attendance");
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
    .populate("user", "username email role")
    .populate("classroom", "name building")
    .populate("markedBy", "username");
}

// same error handling for all routes
function handleError(res, err) {
  console.log(err);
  if (err.code === 11000) {
    return res.status(409).json({ message: "Attendance for this user, classroom and day already exists" });
  }
  if (err.name === "ValidationError" || err.name === "CastError") {
    return res.status(400).json({ message: err.message });
  }
  return res.status(500).json({ message: "Internal Server Error" });
}


// student / instructor checks himself in (today)
router.post("/check-in", authorizeRoles("student", "instructor"), async (req, res) => {
  try {
    const { classroom, notes } = req.body;

    if (!mongoose.Types.ObjectId.isValid(classroom)) {
      return res.status(400).json({ message: "A valid classroom id is required" });
    }

    const room = await Classroom.findById(classroom);
    if (!room) {
      return res.status(404).json({ message: "Classroom not found" });
    }
    if (room.status === "maintenance") {
      return res.status(400).json({ message: "Classroom is under maintenance" });
    }

    // the user always comes from the token, never from req.body
    const attendance = await Attendance.create({
      classroom,
      user: req.user._id,
      date: startOfDay(),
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
      Attendance.find({ user: req.user._id }).sort({ date: -1 }),
    );
    res.status(200).json(myAttendance);
  } catch (err) {
    handleError(res, err);
  }
});


// instructor / admin marks a user manually
router.post("/", authorizeRoles("instructor", "admin"), async (req, res) => {
  try {
    const { user, classroom, date, status, notes } = req.body;

    if (!mongoose.Types.ObjectId.isValid(user) || !mongoose.Types.ObjectId.isValid(classroom)) {
      return res.status(400).json({ message: "A valid user id and classroom id are required" });
    }
    if (status && !STATUSES.includes(status)) {
      return res.status(400).json({ message: "Status must be present, late or absent" });
    }

    const day = startOfDay(date);
    if (!day) {
      return res.status(400).json({ message: "Invalid date" });
    }

    const userExists = await User.findById(user);
    if (!userExists) {
      return res.status(404).json({ message: "User not found" });
    }
    const room = await Classroom.findById(classroom);
    if (!room) {
      return res.status(404).json({ message: "Classroom not found" });
    }

    const attendance = await Attendance.create({
      classroom,
      user,
      date: day,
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
    const { classroom, date, user, status } = req.query;
    const filter = {};

    if (classroom) {
      if (!mongoose.Types.ObjectId.isValid(classroom)) return res.status(400).json({ message: "Invalid classroom id" });
      filter.classroom = classroom;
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
