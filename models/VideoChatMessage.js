const mongoose = require("mongoose")

const videoChatMessageSchema = new mongoose.Schema({
  roomId: { type: String, required: true, index: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  text: { type: String, required: true, trim: true, maxlength: 500 },
}, { timestamps: true })

videoChatMessageSchema.index({ roomId: 1, createdAt: -1, _id: -1 })

module.exports = mongoose.model("VideoChatMessage", videoChatMessageSchema)
