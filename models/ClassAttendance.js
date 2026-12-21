const mongoose = require("mongoose")
const { ObjectId } = mongoose.Schema.Types

const schema = new mongoose.Schema({
  course: { type: ObjectId, ref: "Class", required: true },
  className: { type: String, required: true },
  date: { type: Date, required: true },
  markedBy: { type: ObjectId, ref: "User", required: true },
  marks: [{
    _id: false,
    student: { type: ObjectId, ref: "User", required: true },
    status: { type: String, enum: ["present", "late", "absent"], required: true },
  }],
}, { timestamps: true })

schema.index({ course: 1, date: 1 }, { unique: true })
schema.index({ "marks.student": 1, date: -1 })

module.exports = mongoose.model("ClassAttendance", schema)
