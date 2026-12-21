const mongoose = require("mongoose")

// This represents a teaching class and its roster. A Classroom remains the
// physical room that a class can be booked into.
const classSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true, uppercase: true, unique: true },
    instructor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    announcements: [{
      text: { type: String, required: true, maxlength: 3000 },
      author: { type: String, required: true },
      createdAt: { type: Date, default: Date.now },
    }],
    students: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  },
  { timestamps: true },
)

classSchema.index({ instructor: 1 })
classSchema.index({ students: 1 })

module.exports = mongoose.model("Class", classSchema)
