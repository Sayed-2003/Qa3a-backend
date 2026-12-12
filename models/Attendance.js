const mongoose = require("mongoose");

// One record = one user was (or was not) in one classroom on one day
const attendanceSchema = new mongoose.Schema(
  {
    classroom: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Classroom",
      required: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    // we always save the start of the day (00:00 UTC) so one day = one value
    date: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ["present", "late", "absent"],
      default: "present",
    },
    checkInTime: {
      type: Date,
    },
    // qr = the user checked himself in , manual = instructor/admin marked him
    method: {
      type: String,
      enum: ["qr", "manual"],
      default: "manual",
    },
    markedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    notes: {
      type: String,
      trim: true,
      maxLength: 200,
    },
  },
  { timestamps: true },
);

// a user can't have two records for the same classroom on the same day
attendanceSchema.index({ user: 1, classroom: 1, date: 1 }, { unique: true });

const Attendance = mongoose.model("Attendance", attendanceSchema);

module.exports = Attendance;
