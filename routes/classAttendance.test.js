jest.mock("../middleware/verifyToken", () => (req, res, next) => {
  req.user = { _id: "teacher", role: req.headers.role || "instructor" }
  next()
})
jest.mock("../models/Class", () => ({ findOne: jest.fn() }))
jest.mock("../models/ClassAttendance", () => ({ findOne: jest.fn(), findOneAndUpdate: jest.fn() }))

const express = require("express")
const request = require("supertest")
const Class = require("../models/Class")
const Sheet = require("../models/ClassAttendance")
const { campusToday } = require("../utils/campusTime")
const app = express()
app.use(express.json())
app.use("/classes", require("./classes.routes"))
const id = "123456789012345678901234"
const path = "/classes/" + id + "/attendance"
const date = campusToday()
const marks = [{ student: "a", status: "present" }, { student: "b", status: "late" }]

beforeEach(() => {
  jest.clearAllMocks()
  Class.findOne.mockReturnValue({ select: async () => ({
    _id: id, code: "CS", name: "Computing", students: ["a", "b"],
  }) })
})

test("students cannot open or save the roll", async () => {
  await request(app).get(path).set("role", "student").expect(403)
  await request(app).put(path).set("role", "student").send({ date, marks }).expect(403)
  expect(Class.findOne).not.toHaveBeenCalled()
})

test("other instructors cannot open or change this class", async () => {
  Class.findOne.mockReturnValue({ select: async () => null })
  await request(app).get(path).expect(403)
  await request(app).put(path).send({ date, marks }).expect(403)
  expect(Class.findOne).toHaveBeenCalledWith({ _id: id, instructor: "teacher" })
  expect(Sheet.findOneAndUpdate).not.toHaveBeenCalled()
})

test("reject incomplete, duplicate, unrelated, invalid and stale marks", async () => {
  for (const second of [null, marks[0], { student: "c", status: "absent" }, { student: "b", status: "invalid" }]) {
    await request(app).put(path).send({ date, marks: [marks[0], second].filter(Boolean) }).expect(400)
  }
  await request(app).put(path).send({ date: "2000-01-01", marks }).expect(409)
  expect(Sheet.findOneAndUpdate).not.toHaveBeenCalled()
})

test("save and resume the same class and campus day", async () => {
  Sheet.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ marks })
  Sheet.findOneAndUpdate.mockResolvedValue({ marks })
  await request(app).get(path).expect(200, { date, marks: [] })
  await request(app).put(path).send({ date, marks }).expect(200, { date, marks })
  expect(Sheet.findOneAndUpdate).toHaveBeenCalledWith(
    { course: id, date },
    { $set: { markedBy: "teacher", className: "CS - Computing", marks } },
    expect.objectContaining({ upsert: true }),
  )
  await request(app).get(path).expect(200, { date, marks })
})
