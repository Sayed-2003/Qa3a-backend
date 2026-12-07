const router = require("express").Router();
const Classroom = require("../models/Classroom");
const verifyToken = require("../middleware/verifyToken");
const validateObjectId = require("../middleware/validateObjectId");

const FIELDS = ["name", "building", "floor", "capacity", "equipment", "status", "image", "description"];

const pickFields = (body = {}) =>
  Object.fromEntries(FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, body[f]]));

const notFound = (res) => res.status(404).json({ message: "Classroom not found" });

router.get("/", async (req, res) => {
  res.json(await Classroom.find().sort({ building: 1, name: 1 }));
});

module.exports = router;