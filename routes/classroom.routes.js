const router = require("express").Router();
const Classroom = require("../models/Classroom");
const verifyToken = require("../middleware/verifyToken");
const validateObjectId = require("../middleware/validateObjectId");

const FIELDS = ["name", "building", "floor", "capacity", "equipment", "status", "image", "description"];

const pickFields = (body = {}) =>
  Object.fromEntries(FIELDS.filter((oneField) => body[oneField] !== undefined).map((oneField) => [oneField, body[oneField]]));

const notFound = (res) => res.status(404).json({ message: "Classroom not found" });

router.get("/", async (req, res) => {
  const classrooms = await Classroom.find().sort({ building: 1, name: 1 });
  res.json(classrooms);
});

router.get("/:id", validateObjectId, async (req, res) => {
  const classroom = await Classroom.findById(req.params.id);
  if (!classroom) return notFound(res);
  res.json(classroom);
});

router.post("/", verifyToken, async (req, res) => {
  const data = pickFields(req.body);
  const classroom = await Classroom.create(data);
  res.status(201).json(classroom);
});

router.put("/:id", verifyToken, validateObjectId, async (req, res) => {
  const classroom = await Classroom.findById(req.params.id);
  if (!classroom) return notFound(res);

  const { equipment, ...updates } = pickFields(req.body);
  classroom.set(updates);
  for (const [key, value] of Object.entries(equipment || {})) {
    classroom.set(`equipment.${key}`, value);
  }

  const updatedClassroom = await classroom.save();
  res.json(updatedClassroom);
});

router.delete("/:id", verifyToken, validateObjectId, async (req, res) => {
  const deletedClassroom = await Classroom.findByIdAndDelete(req.params.id);
  if (!deletedClassroom) return notFound(res);
  res.json(deletedClassroom);
});

module.exports = router;