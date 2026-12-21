jest.mock("../middleware/verifyToken", () => (req, res, next) => {
  req.user = { _id: "student", role: "student" }
  next()
})
jest.mock("../models/Class", () => ({ find: jest.fn(), findById: jest.fn() }))

const express = require("express")
const request = require("supertest")
const Class = require("../models/Class")
const { createRoom } = require("../socket/videoCall")
const app = express()
app.use(express.json())
app.use("/classes", require("./classes.routes"))
app.use("/calls", require("./calls.routes"))
const id = "123456789012345678901234"

test("a student cannot read another class or publish announcements", async () => {
  Class.findById.mockReturnValue({
    populate: jest.fn().mockReturnValueOnce({
      populate: async () => ({
        instructor: { _id: "teacher" }, students: [{ _id: "another" }],
        announcements: [{ text: "private" }],
      }),
    }),
  })
  const response = await request(app).get("/classes/" + id).expect(403)
  expect(response.body.announcements).toBeUndefined()
  await request(app).post("/classes/" + id + "/announcements").send({ text: "test" }).expect(403)
})

test("call listings use current enrollment and instructor assignments", async () => {
  const teacher = { _id: "teacher", username: "Teacher" }
  const room = createRoom("Allowed", null, teacher, id)
  createRoom("Hidden", null, teacher, "another")
  createRoom("Previous teacher", null, { ...teacher, _id: "former" }, id)
  Class.find.mockReturnValue({ select: async () => [{ _id: id, instructor: teacher._id }] })
  const response = await request(app).get("/calls").expect(200)
  expect(Class.find).toHaveBeenCalledWith({ students: "student" })
  expect(response.body.map(call => call.roomId)).toEqual([room.roomId])
  await request(app).get("/calls?classId=" + id).expect(200)
  expect(Class.find).toHaveBeenCalledWith({ students: "student", _id: id })
})
