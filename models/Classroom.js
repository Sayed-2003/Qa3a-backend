const mongoose = require('mongoose')

const equipmentSchema = new mongoose.Schema(
  {
    projector: { type: Boolean, default: false },
    computers: { type: Boolean, default: false },
    whiteboard: { type: Boolean, default: false },
    ac: { type: Boolean, default: false },
    smartBoard: { type: Boolean, default: false },
  },
  { _id: false }
)

const classroomSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    building: {
      type: String,
      required: true,
      trim: true,
    },
    floor: {
      type: Number,
    },
    capacity: {
      type: Number,
      required: true,
      min: 1,
    },
    equipment: {
      type: equipmentSchema,
      default: () => ({}),
    },
    status: {
      type: String,
      enum: ['active', 'maintenance'],
      default: 'active',
    },
    image: {
      type: String,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
    },
  },
  { timestamps: true }
)

module.exports = mongoose.model('Classroom', classroomSchema)