function serializeChatMessage(message) {
  return {
    id: message._id.toString(),
    bookingId: message.booking.toString(),
    text: message.text,
    createdAt: message.createdAt,
    sender: message.sender
      ? {
          id: message.sender._id.toString(),
          username: message.sender.username,
          role: message.sender.role,
        }
      : null,
  }
}

module.exports = { serializeChatMessage }
