jest.mock("../middleware/verifyToken", () => (req, res, next) => { req.user = { _id: "user" }; next() })
jest.mock("../utils/chatSession", () => ({
  ChatAccessError: class ChatAccessError extends Error {},
  getChatAccess: jest.fn(),
  isSessionActive: jest.fn(() => false),
  sessionWindow: jest.fn(() => ({ closesAt: new Date("2026-01-01T11:30:00Z") })),
}))
jest.mock("../utils/chatMessage", () => ({ serializeChatMessage: (message) => ({ id: message._id }) }))
jest.mock("../models/ChatMessage", () => ({ find: jest.fn(), findOne: jest.fn() }))

const express = require("express")
const request = require("supertest")
const ChatMessage = require("../models/ChatMessage")
const { getChatAccess } = require("../utils/chatSession")
const router = require("./chat.routes")

const app = express()
app.use("/chat", router)

beforeEach(() => {
  jest.clearAllMocks()
  getChatAccess.mockResolvedValue({ booking: { _id: "booking-id" } })
})

test("returns a page in chronological order with a read-only history flag", async () => {
  const query = {
    sort: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    populate: jest.fn().mockResolvedValue([{ _id: "3" }, { _id: "2" }, { _id: "1" }]),
  }
  ChatMessage.find.mockReturnValue(query)

  const response = await request(app).get("/chat/booking-id/messages?limit=2")
  expect(response.status).toBe(200)
  expect(response.body).toMatchObject({ messages: [{ id: "2" }, { id: "3" }], hasMore: true, active: false })
  expect(getChatAccess).toHaveBeenCalledWith({ _id: "user" }, "booking-id", { history: true })
  expect(query.limit).toHaveBeenCalledWith(3)
})

test("rejects malformed and foreign pagination cursors", async () => {
  const malformed = await request(app).get("/chat/booking-id/messages?before=bad")
  expect(malformed.status).toBe(400)
  ChatMessage.findOne.mockResolvedValue(null)
  const foreign = await request(app).get("/chat/booking-id/messages?before=507f1f77bcf86cd799439011")
  expect(foreign.status).toBe(400)
  expect(ChatMessage.findOne).toHaveBeenCalledWith({ _id: "507f1f77bcf86cd799439011", booking: "booking-id" })
})
