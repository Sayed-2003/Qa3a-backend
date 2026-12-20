const mongoose = require("mongoose")

const waitlistEntrySchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },
  classroom: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Classroom",
    required: true,
  },
  date: {
    type: Date,
    required: true,
  },
  startTime: {
    type: String,
    required: true,
    trim: true,
  },
  endTime: {
    type: String,
    required: true,
    trim: true,
  },
  purpose: {
    type: String,
    required: true,
    trim: true,
  },
  attendees: {
    type: Number,
    required: true,
    min: 1,
  },
  status: {
    type: String,
    enum: ["waiting", "booked", "left", "expired"],
    default: "waiting",
  },
  booking: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Booking",
  },
}, { timestamps: true })

waitlistEntrySchema.index({ classroom: 1, date: 1, status: 1, createdAt: 1 })

module.exports = mongoose.model("WaitlistEntry", waitlistEntrySchema)
