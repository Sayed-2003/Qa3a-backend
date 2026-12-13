const mongoose = require("mongoose");

const attendanceSchema = new mongoose.Schema(
  {
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    // Kept optional so existing attendance records remain readable.
    classroom: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Classroom",
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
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

attendanceSchema.index(
  { booking: 1 },
  {
    unique: true,
    partialFilterExpression: { booking: { $type: "objectId" } },
  },
);

const Attendance = mongoose.model("Attendance", attendanceSchema);

module.exports = Attendance;
